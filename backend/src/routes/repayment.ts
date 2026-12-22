import { Router } from 'express';
import { query } from '../config/database';
import { authenticate } from '../middleware/auth';

const router = Router();

const round2 = (n: number) => Math.round(n * 100) / 100;

const fmtMonth = (idx: number) => `${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, '0')}`;

interface DueEntry {
  monthIndex: number; // year*12 + (month-1)
  amount: number;
  period: number;     // 第几期
}

/**
 * 根据设备档案字段推导还款计划（与设备档案数据实时同步，不落库）：
 * - 首付在签收当月支付，之后按还款方式（按月付/按季付）每 1/3 个月支付一期
 * - 期数优先取 installment_periods；缺失时按 (总价-首付)/每期金额 推算
 * - 末期金额补齐尾差，保证各期合计 = 总价 - 首付
 */
function buildSchedule(eq: any): DueEntry[] {
  const monthly = Number(eq.monthly_payment) || 0;
  const totalPrice = Number(eq.total_price) || 0;
  const down = Number(eq.down_payment) || 0;
  if (!(monthly > 0) || !eq.purchase_date || !(totalPrice > 0)) return [];

  const p = new Date(eq.purchase_date);
  if (isNaN(p.getTime())) return [];

  const monthsPerPeriod = eq.repayment_method === '按季付' ? 3 : 1;
  const remain = Math.max(totalPrice - down, 0);
  let periods = Number(eq.installment_periods) || 0;
  if (!(periods > 0)) periods = Math.ceil(remain / monthly);
  if (!(periods > 0)) return [];
  // 防御：期数异常大时截断（50 年），避免生成海量条目
  periods = Math.min(periods, 600);

  const startIdx = p.getFullYear() * 12 + p.getMonth();
  const result: DueEntry[] = [];
  for (let k = 1; k <= periods; k++) {
    let amount = monthly;
    if (k === periods) {
      const last = remain - monthly * (periods - 1);
      amount = last > 0 ? last : 0; // 尾差为负说明档案数据超付，末期不再计
    }
    if (!(amount > 0)) continue;
    result.push({
      monthIndex: startIdx + k * monthsPerPeriod,
      amount: round2(amount),
      period: k
    });
  }
  return result;
}

/**
 * 计算各期剩余未还金额：total_paid 先冲首付，再按期次顺序冲抵（允许单期部分冲抵）
 * 返回 map（期次 → 剩余未还）+ 已结清期数
 */
function buildRemainingByPeriod(schedule: DueEntry[], paid: number, down: number) {
  const map = new Map<number, number>();
  for (const d of schedule) map.set(d.period, d.amount);
  let remainingPaid = Math.max(paid - down, 0);
  let paidPeriods = 0;
  for (const d of schedule) {
    if (remainingPaid <= 0.005) break;
    const cover = Math.min(remainingPaid, d.amount);
    const rem = d.amount - cover;
    map.set(d.period, rem);
    if (rem <= 0.005) paidPeriods++;
    remainingPaid -= cover;
  }
  return { map, paidPeriods };
}

/**
 * 设备还款总览
 * GET /api/repayment/overview?start_month=2026-01&end_month=2026-12&status=all|unsettled|settled&purchase_contract_no=xx&equipment_type_id=1&equipment_id=xx&page=1&page_size=20
 * 年月区间：优先 start_month/end_month（YYYY-MM）；兼容旧 year 参数（整年）；缺省当前年；区间最长 36 个月（超出按起始截断）
 * 返回：summary（5 张卡片数据，全量统计）+ data（分页后的行，每行含区间内逐月还款金额）+ total（筛选后总条数）
 */
router.get('/overview', authenticate, async (req, res) => {
  try {
    const now = new Date();
    // YYYY-MM → 月索引（year*12 + month-1），非法返回 null
    const parseMonth = (v: any): number | null => {
      const m = /^(\d{4})-(\d{2})$/.exec(String(v || '').trim());
      if (!m) return null;
      const mo = Number(m[2]);
      if (mo < 1 || mo > 12) return null;
      return Number(m[1]) * 12 + (mo - 1);
    };
    const yearParam = parseInt(String(req.query.year)) || now.getFullYear();
    let startIdx = parseMonth(req.query.start_month);
    let endIdx = parseMonth(req.query.end_month);
    if (startIdx == null || endIdx == null) {
      startIdx = yearParam * 12;
      endIdx = yearParam * 12 + 11;
    }
    if (startIdx > endIdx) return res.status(400).json({ error: '起始年月不能晚于结束年月' });
    const MAX_RANGE = 36;
    if (endIdx - startIdx + 1 > MAX_RANGE) endIdx = startIdx + MAX_RANGE - 1;
    const monthCount = endIdx - startIdx + 1;
    const year = Math.floor(startIdx / 12); // 兼容旧响应字段（区间起始年）
    const status = String(req.query.status || 'all'); // all | unsettled | settled
    const equipmentId = String(req.query.equipment_id || '').trim();
    const contractNo = String(req.query.purchase_contract_no || '').trim();
    const typeId = parseInt(String(req.query.equipment_type_id)) || 0;
    const page = Math.max(parseInt(String(req.query.page)) || 1, 1);
    const pageSize = Math.min(Math.max(parseInt(String(req.query.page_size)) || 20, 1), 500);

    let sql = `
      SELECT e.id, e.equipment_id, e.equipment_type_id, t.type_name AS equipment_type_name,
             e.model, e.brand, e.purchase_contract_no, e.purchase_date,
             e.total_price, e.down_payment, e.repayment_method,
             e.monthly_payment, e.installment_periods, e.total_paid, e.is_paid_off
      FROM equipment e
      LEFT JOIN equipment_types t ON e.equipment_type_id = t.id
      ORDER BY e.equipment_id ASC
    `;

    const rows: any = await query(sql);

    const curIdx = now.getFullYear() * 12 + now.getMonth();
    const nextIdx = curIdx + 1;

    let totalAmount = 0;
    let totalPaid = 0;
    let totalOwed = 0;
    let totalOverdue = 0;
    let currentMonthDue = 0;
    let nextMonthDue = 0;
    let unsettledCount = 0;
    let settledCount = 0;

    const data: any[] = [];

    for (const eq of rows) {
      const totalPrice = Number(eq.total_price) || 0;
      const paid = Number(eq.total_paid) || 0;
      const schedule = buildSchedule(eq);
      const hasPlan = schedule.length > 0;

      // 结清判定：有还款计划的设备以 已还总额>=设备总价 为准（档案 is_paid_off 历史数据未维护）；
      // 无计划（全款采购）的设备以档案 is_paid_off 为准
      const settled = hasPlan
        ? (totalPrice > 0 && paid >= totalPrice)
        : Number(eq.is_paid_off) === 1;

      const owed = settled ? 0 : Math.max(round2(totalPrice - paid), 0);

      // 已还期数：total_paid 先冲首付，再按期次顺序冲抵每期金额，允许单期部分冲抵；
      // 月份格：已还→显示该期全额（浅绿）；未还→显示剩余未还金额（逾期浅红/待还无底色）；
      // 逾期/当月应还均按剩余未还部分计算，保证「当前逾期金额 ≤ 设备总欠款」
      const remainingByPeriod = new Map<number, number>();
      let paidPeriods = 0;
      if (hasPlan && !settled) {
        const calc = buildRemainingByPeriod(schedule, paid, Number(eq.down_payment) || 0);
        for (const [k, v] of calc.map) remainingByPeriod.set(k, v);
        paidPeriods = calc.paidPeriods;
      }

      // 区间内逐月金额（仅未结清设备展示计划；已结清设备无待还款）
      const months = new Array(monthCount).fill(0);
      const periods: (number | null)[] = new Array(monthCount).fill(null);
      const monthStates: (string | null)[] = new Array(monthCount).fill(null); // paid=已还 | overdue=到期未还 | due=待还
      let rangeTotal = 0;
      let curDue = 0;
      let nextDue = 0;
      let overdueAmount = 0;   // 当前逾期金额（到期未还期次合计）
      let curMonthDueAmt = 0;  // 当月该还金额（当月到期的未还期次合计）
      if (!settled) {
        for (const d of schedule) {
          const rem = remainingByPeriod.get(d.period) ?? d.amount;
          const isPaid = rem <= 0.005;
          const displayAmt = isPaid ? d.amount : rem;
          if (d.monthIndex >= startIdx && d.monthIndex <= endIdx) {
            const slot = d.monthIndex - startIdx;
            months[slot] = round2(months[slot] + displayAmt);
            periods[slot] = d.period;
            monthStates[slot] = isPaid ? 'paid' : (d.monthIndex < curIdx ? 'overdue' : 'due');
          }
          if (!isPaid) {
            if (d.monthIndex === curIdx) curDue += rem;
            if (d.monthIndex === nextIdx) nextDue += rem;
            if (d.monthIndex < curIdx) overdueAmount += rem;
            if (d.monthIndex === curIdx) curMonthDueAmt += rem;
          }
        }
        rangeTotal = round2(months.reduce((a: number, b: number) => a + b, 0));
      }

      // 卡片汇总：统计全部设备，不受状态筛选/搜索影响
      totalAmount = round2(totalAmount + totalPrice);
      totalPaid = round2(totalPaid + paid);
      totalOwed = round2(totalOwed + owed);
      totalOverdue = round2(totalOverdue + overdueAmount);
      currentMonthDue = round2(currentMonthDue + curDue);
      nextMonthDue = round2(nextMonthDue + nextDue);
      if (settled) settledCount++; else unsettledCount++;

      // 状态/采购合同/设备类型/设备编码筛选只影响表格数据（汇总卡片始终统计全部设备）
      if (status === 'unsettled' && settled) continue;
      if (status === 'settled' && !settled) continue;
      if (contractNo && String(eq.purchase_contract_no || '') !== contractNo) continue;
      if (typeId && Number(eq.equipment_type_id) !== typeId) continue;
      if (equipmentId && !String(eq.equipment_id).toLowerCase().includes(equipmentId.toLowerCase())) continue;

      data.push({
        id: eq.id,
        equipment_id: eq.equipment_id,
        equipment_type_name: eq.equipment_type_name || '-',
        model: eq.model,
        brand: eq.brand,
        purchase_contract_no: eq.purchase_contract_no || '',
        purchase_date: eq.purchase_date,
        repayment_method: eq.repayment_method || '',
        total_price: totalPrice,
        down_payment: Number(eq.down_payment) || 0,
        monthly_payment: Number(eq.monthly_payment) || 0,
        installment_periods: eq.installment_periods,
        total_paid: paid,
        owed,
        overdue_amount: round2(overdueAmount),
        cur_month_due: round2(curMonthDueAmt),
        settled,
        has_plan: hasPlan,
        paid_periods: paidPeriods,
        // 总期数取最后一期的序号（中间可能有金额为 0 被跳过的期次），供前端悬浮提示显示「第 x/total 期」
        total_periods: hasPlan ? (schedule[schedule.length - 1]?.period || schedule.length) : 0,
        months,
        periods,
        month_states: monthStates,
        range_total: rangeTotal
      });
    }

    // 分页：对筛选后的结果切片
    const total = data.length;
    const start = (page - 1) * pageSize;
    const pageData = data.slice(start, start + pageSize);

    res.json({
      year,
      start_month: fmtMonth(startIdx),
      end_month: fmtMonth(endIdx),
      month_count: monthCount,
      page,
      page_size: pageSize,
      total,
      summary: {
        total_amount: totalAmount,
        total_paid: totalPaid,
        total_owed: totalOwed,
        total_overdue: totalOverdue,
        current_month_due: currentMonthDue,
        next_month_due: nextMonthDue,
        current_month: fmtMonth(curIdx),
        next_month: fmtMonth(nextIdx),
        unsettled_count: unsettledCount,
        settled_count: settledCount,
        equipment_count: rows.length
      },
      data: pageData
    });
  } catch (error: any) {
    console.error('获取设备还款数据错误:', error.message);
    res.status(500).json({ error: '获取设备还款数据失败' });
  }
});

/**
 * 某月待还设备明细（可视化大屏「当月待还 / 下月待还」卡片下钻）
 * GET /api/repayment/due-detail?month=current|next
 * 返回当月（或下月）到期且尚未还完的设备及各自待还金额，合计与还款总览卡片的当月/下月待还一致
 */
router.get('/due-detail', authenticate, async (req, res) => {
  try {
    const now = new Date();
    const curIdx = now.getFullYear() * 12 + now.getMonth();
    const isNext = String(req.query.month) === 'next';
    const targetIdx = isNext ? curIdx + 1 : curIdx;
    const monthLabel = fmtMonth(targetIdx);

    const rows: any = await query(`
      SELECT e.equipment_id, e.equipment_name, e.model, e.repayment_method,
             e.purchase_date, e.total_price, e.down_payment, e.monthly_payment,
             e.installment_periods, e.total_paid, e.is_paid_off,
             t.type_name AS equipment_type_name,
             COALESCE(p.project_name, '-') AS project_name
      FROM equipment e
      LEFT JOIN equipment_types t ON e.equipment_type_id = t.id
      LEFT JOIN projects p ON e.current_project_id = p.id
      ORDER BY e.equipment_id ASC
    `);

    const list: any[] = [];
    let total = 0;
    for (const eq of rows) {
      const totalPrice = Number(eq.total_price) || 0;
      const paid = Number(eq.total_paid) || 0;
      const schedule = buildSchedule(eq);
      if (!schedule.length) continue;
      // 已结清设备无待还款
      if (totalPrice > 0 && paid >= totalPrice) continue;

      const { map } = buildRemainingByPeriod(schedule, paid, Number(eq.down_payment) || 0);
      // 总期数取最后一期的序号（中间可能有金额为 0 被跳过的期次）
      const totalPeriods = schedule[schedule.length - 1]?.period || schedule.length;
      for (const d of schedule) {
        if (d.monthIndex !== targetIdx) continue;
        const rem = map.get(d.period) ?? d.amount;
        if (rem <= 0.005) continue;
        total = round2(total + rem);
        list.push({
          设备编号: eq.equipment_id,
          设备名称: eq.equipment_name,
          型号: eq.model || '-',
          设备类型: eq.equipment_type_name || '-',
          还款方式: eq.repayment_method || '-',
          所属项目: eq.project_name || '-',
          待还金额: round2(rem),
          期次: `${d.period}/${totalPeriods}期`
        });
      }
    }
    list.sort((a, b) => b.待还金额 - a.待还金额);

    res.json({
      month: monthLabel,
      columns: ['设备编号', '设备名称', '型号', '设备类型', '还款方式', '所属项目', '待还金额', '期次'],
      rows: list,
      count: list.length,
      total: round2(total)
    });
  } catch (error: any) {
    console.error('获取待还设备明细错误:', error.message);
    res.status(500).json({ error: '获取待还设备明细失败' });
  }
});

/**
 * 单台设备的完整还款日历（设备档案编辑 / 详情弹窗）
 * GET /api/repayment/schedule/:id
 * 与还款总览同源：同样由设备档案字段实时推导还款计划（不落库），
 * 从首付（签收当月）一直列到最后一期，逐期给出应还/已还/剩余与状态。
 */
router.get('/schedule/:id', authenticate, async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: '设备参数不正确' });
    }

    const rows: any = await query(`
      SELECT e.id, e.equipment_id, e.equipment_name, e.model, e.brand, e.purchase_contract_no,
             e.purchase_date, e.total_price, e.down_payment, e.repayment_method,
             e.monthly_payment, e.installment_periods, e.total_paid, e.is_paid_off,
             t.type_name AS equipment_type_name
      FROM equipment e
      LEFT JOIN equipment_types t ON e.equipment_type_id = t.id
      WHERE e.id = ?
    `, [id]);
    if (!rows.length) return res.status(404).json({ error: '设备不存在' });

    const eq = rows[0];
    const now = new Date();
    const curIdx = now.getFullYear() * 12 + now.getMonth();

    const totalPrice = Number(eq.total_price) || 0;
    const down = Number(eq.down_payment) || 0;
    const paid = Number(eq.total_paid) || 0;
    const monthly = Number(eq.monthly_payment) || 0;
    const monthsPerPeriod = eq.repayment_method === '按季付' ? 3 : 1;

    const schedule = buildSchedule(eq);
    const hasPlan = schedule.length > 0;
    // 结清判定与还款总览一致：有计划看已还总额≥总价，无计划（全款采购）看档案 is_paid_off
    const settled = hasPlan
      ? (totalPrice > 0 && paid >= totalPrice)
      : Number(eq.is_paid_off) === 1;

    // 缺少哪些字段才能推导出分期计划（前端空态直接提示补全）
    const missing: string[] = [];
    if (!(totalPrice > 0)) missing.push('total_price');
    if (!eq.purchase_date) missing.push('purchase_date');
    if (!(monthly > 0)) missing.push('monthly_payment');
    if (!eq.repayment_method) missing.push('repayment_method');
    const fullyDownpaid = totalPrice > 0 && down >= totalPrice;

    const { map: remainingByPeriod } = buildRemainingByPeriod(schedule, paid, down);

    const statusOf = (monthIndex: number, amount: number, remaining: number) => {
      if (amount <= 0.005 || remaining <= 0.005) return 'paid';
      if (remaining < amount - 0.005) return 'partial';
      if (monthIndex < curIdx) return 'overdue';
      if (monthIndex === curIdx) return 'due';
      return 'future';
    };

    const periods: any[] = [];
    let cumulativeDue = 0;
    let cumulativePaid = 0;
    let planTotal = 0;
    let paidPeriods = 0;
    let partialPeriods = 0;
    let overduePeriods = 0;
    let overdueAmount = 0;
    let currentMonthDue = 0;
    let downRemaining = 0;
    let downStatus = 'none';

    const pushPeriod = (kind: 'down' | 'installment', period: number, monthIndex: number, amount: number, remaining: number) => {
      const covered = round2(Math.max(amount - remaining, 0));
      const status = statusOf(monthIndex, amount, remaining);
      cumulativeDue = round2(cumulativeDue + amount);
      cumulativePaid = round2(cumulativePaid + covered);
      planTotal = round2(planTotal + amount);
      // 期数/逾期类汇总只统计分期，与「还款管理」总览口径一致；首付单独列示
      if (kind === 'installment') {
        if (status === 'paid') paidPeriods++;
        if (status === 'partial') partialPeriods++;
        if (monthIndex < curIdx && remaining > 0.005) {
          overduePeriods++;
          overdueAmount = round2(overdueAmount + remaining);
        }
        if (monthIndex === curIdx && remaining > 0.005) currentMonthDue = round2(currentMonthDue + remaining);
      } else {
        downRemaining = round2(Math.max(remaining, 0));
        downStatus = status;
      }
      periods.push({
        period,
        kind,
        month: fmtMonth(monthIndex),
        month_index: monthIndex,
        amount: round2(amount),
        paid: covered,
        remaining: round2(Math.max(remaining, 0)),
        status,
        is_current: monthIndex === curIdx,
        is_overdue: monthIndex < curIdx && remaining > 0.005,
        cumulative_due: cumulativeDue,
        cumulative_paid: cumulativePaid
      });
    };

    // 首付：签收当月支付，先于各分期冲抵
    const purchase = eq.purchase_date ? new Date(eq.purchase_date) : null;
    if (down > 0 && purchase && !isNaN(purchase.getTime())) {
      const downIdx = purchase.getFullYear() * 12 + purchase.getMonth();
      pushPeriod('down', 0, downIdx, down, Math.max(down - paid, 0));
    }

    for (const d of schedule) {
      pushPeriod('installment', d.period, d.monthIndex, d.amount, remainingByPeriod.get(d.period) ?? d.amount);
    }

    const totalPeriods = hasPlan ? (schedule[schedule.length - 1]?.period || schedule.length) : 0;
    const financed = round2(Math.max(totalPrice - down, 0));
    const remainingAmount = settled ? 0 : round2(Math.max(totalPrice - paid, 0));
    const next = periods.find(p => p.remaining > 0.005 && p.month_index >= curIdx) || null;

    res.json({
      equipment: {
        id: eq.id,
        equipment_id: eq.equipment_id,
        equipment_name: eq.equipment_name,
        equipment_type_name: eq.equipment_type_name || '',
        model: eq.model || '',
        brand: eq.brand || '',
        purchase_contract_no: eq.purchase_contract_no || '',
        purchase_date: eq.purchase_date,
        repayment_method: eq.repayment_method || '',
        months_per_period: monthsPerPeriod,
        total_price: totalPrice,
        down_payment: down,
        monthly_payment: monthly,
        installment_periods: eq.installment_periods,
        total_paid: paid,
        is_paid_off: Number(eq.is_paid_off) === 1
      },
      has_plan: hasPlan,
      settled,
      fully_downpaid: fullyDownpaid,
      missing_fields: missing,
      current_month: fmtMonth(curIdx),
      summary: {
        total_price: totalPrice,
        down_payment: down,
        financed_amount: financed,
        total_paid: paid,
        remaining_amount: remainingAmount,
        plan_total: planTotal,
        down_remaining: downRemaining,
        down_status: downStatus,
        total_periods: totalPeriods,
        paid_periods: paidPeriods,
        partial_periods: partialPeriods,
        overdue_periods: overduePeriods,
        overdue_amount: round2(overdueAmount),
        current_month_due: currentMonthDue,
        progress: totalPrice > 0 ? Math.min(Math.round((paid / totalPrice) * 100), 100) : 0,
        first_month: periods.length ? periods[0].month : '',
        last_month: periods.length ? periods[periods.length - 1].month : '',
        next_period: next ? { period: next.period, kind: next.kind, month: next.month, amount: next.amount, remaining: next.remaining } : null
      },
      periods
    });
  } catch (error: any) {
    console.error('获取设备还款日历错误:', error.message);
    res.status(500).json({ error: '获取设备还款日历失败' });
  }
});

export default router;
