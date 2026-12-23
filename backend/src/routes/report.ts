import { Router } from 'express';
import { query } from '../config/database';
import { authenticate } from '../middleware/auth';
import { calculateMonthlyDepreciation } from '../utils/depreciation';

const router = Router();

// 项目维度盈亏统计：按年/按月汇总收入(income_records)、支出(cost_records)、盈利
router.get('/project-profit', authenticate, async (req, res) => {
  try {
    const { granularity = 'month', project_id, year } = req.query;
    const fmt = granularity === 'year' ? '%Y' : '%Y-%m';

    // 构造过滤条件（报表以子项目为维度：排除母项目 parent 与平台支出 platform 的记录；
    // 平台费用不单独统计，后续按折旧比例平摊；p 为 LEFT JOIN projects 别名）
    const buildWhere = (alias: string, dateCol: string) => {
      const where: string[] = [
        `${alias}.status = 'active'`,
        `${alias}.${dateCol} IS NOT NULL`,
        `(p.id IS NULL OR p.project_type NOT IN ('parent', 'platform'))`
      ];
      const params: any[] = [];
      if (project_id) {
        where.push(`${alias}.project_id = ?`);
        params.push(Number(project_id));
      }
      if (year && /^\d{4}$/.test(String(year))) {
        where.push(`YEAR(${alias}.${dateCol}) = ?`);
        params.push(Number(year));
      }
      return { clause: `WHERE ${where.join(' AND ')}`, params };
    };

    const incomeFilter = buildWhere('i', 'income_date');
    const costFilter = buildWhere('c', 'cost_date');

    // 收入按 项目+期间 汇总（含回款金额，用于收入报表回款率展示；不含母项目）
    const incomeRows: any = await query(`
      SELECT i.project_id,
             DATE_FORMAT(i.income_date, ?) AS period,
             SUM(i.amount) AS total,
             COALESCE(SUM(i.payment_amount), 0) AS payment_total
      FROM income_records i
      LEFT JOIN projects p ON p.id = i.project_id
      ${incomeFilter.clause}
      GROUP BY i.project_id, DATE_FORMAT(i.income_date, ?)
    `, [fmt, ...incomeFilter.params, fmt]);

    // 支出按 项目+期间 汇总（不含母项目）
    const costRows: any = await query(`
      SELECT c.project_id,
             DATE_FORMAT(c.cost_date, ?) AS period,
             SUM(c.amount) AS total
      FROM cost_records c
      LEFT JOIN projects p ON p.id = c.project_id
      ${costFilter.clause}
      GROUP BY c.project_id, DATE_FORMAT(c.cost_date, ?)
    `, [fmt, ...costFilter.params, fmt]);

    // 项目名称与类型（含母项目名称）
    const projects: any = await query(`
      SELECT p.id, p.project_name, p.project_type, p.parent_id,
             parent.project_name AS parent_project_name
      FROM projects p
      LEFT JOIN projects parent ON p.parent_id = parent.id
      ORDER BY p.id
    `);
    const projectNameMap = new Map<number, string>();
    const parentNameMap = new Map<number, string>();
    for (const p of projects) {
      projectNameMap.set(Number(p.id), p.project_name);
      if (p.parent_project_name) parentNameMap.set(Number(p.id), p.parent_project_name);
    }
    const resolveName = (pid: any) =>
      pid == null ? '未指定项目' : (projectNameMap.get(Number(pid)) || `项目#${pid}`);
    const resolveParentName = (pid: any) =>
      pid == null ? '' : (parentNameMap.get(Number(pid)) || '');
    // 平摊目标项目：非母项目、非平台项目
    const allocTargets: number[] = projects
      .filter((p: any) => p.project_type !== 'parent' && p.project_type !== 'platform')
      .map((p: any) => Number(p.id));

    // 合并收入/支出到 项目×期间（含平台费用按月分摊明细）
    type AllocDetail = { kind: 'income' | 'cost'; month: string; platform_total: number; ratio: number; amount: number };
    type MergedItem = {
      project_id: number | null; project_name: string; parent_name: string; period: string;
      income: number; cost: number; payment: number;
      income_direct: number; cost_direct: number; payment_direct: number;
      income_alloc: number; cost_alloc: number;
      alloc_detail: AllocDetail[];
    };
    const merged = new Map<string, MergedItem>();
    const put = (pid: any, period: string, o: {
      income?: number; cost?: number; payment?: number;
      incomeDirect?: number; costDirect?: number; paymentDirect?: number;
      incomeAlloc?: number; costAlloc?: number; detail?: AllocDetail;
    }) => {
      const key = `${pid == null ? 'null' : pid}|${period}`;
      if (!merged.has(key)) {
        merged.set(key, {
          project_id: pid == null ? null : Number(pid),
          project_name: resolveName(pid),
          parent_name: resolveParentName(pid),
          period,
          income: 0, cost: 0, payment: 0,
          income_direct: 0, cost_direct: 0, payment_direct: 0,
          income_alloc: 0, cost_alloc: 0,
          alloc_detail: []
        });
      }
      const item = merged.get(key)!;
      item.income += o.income || 0;
      item.cost += o.cost || 0;
      item.payment += o.payment || 0;
      item.income_direct += o.incomeDirect || 0;
      item.cost_direct += o.costDirect || 0;
      item.payment_direct += o.paymentDirect || 0;
      item.income_alloc += o.incomeAlloc || 0;
      item.cost_alloc += o.costAlloc || 0;
      if (o.detail) item.alloc_detail.push(o.detail);
    };
    for (const r of incomeRows) {
      const inc = Number(r.total) || 0, pay = Number(r.payment_total) || 0;
      put(r.project_id, r.period, { income: inc, payment: pay, incomeDirect: inc, paymentDirect: pay });
    }
    for (const r of costRows) {
      const cst = Number(r.total) || 0;
      put(r.project_id, r.period, { cost: cst, costDirect: cst });
    }

    // ===== 平台收入/支出按月平摊 =====
    // 平台项目（project_type='platform'）的收入/支出不单独统计；
    // 每个月底根据「当时各项目使用设备的折旧成本」占比分摊到各项目当月：
    // 权重优先取当月 cost_records 折旧分摊记录（月底 cron 按设备日历生成），
    // 无记录时回退到 equipment_daily_log 实时计算当月折旧；再无则在当月有业务的项目间平均分摊。
    const platformIncomeByMonth: any = await query(`
      SELECT DATE_FORMAT(i.income_date, '%Y-%m') AS month,
             SUM(i.amount) AS total,
             COALESCE(SUM(i.payment_amount), 0) AS payment_total
      FROM income_records i
      JOIN projects p ON p.id = i.project_id
      WHERE i.status = 'active' AND p.project_type = 'platform'
        ${year && /^\d{4}$/.test(String(year)) ? 'AND YEAR(i.income_date) = ?' : ''}
      GROUP BY DATE_FORMAT(i.income_date, '%Y-%m')
    `, year && /^\d{4}$/.test(String(year)) ? [Number(year)] : []);

    const platformCostByMonth: any = await query(`
      SELECT DATE_FORMAT(c.cost_date, '%Y-%m') AS month,
             SUM(c.amount) AS total
      FROM cost_records c
      JOIN projects p ON p.id = c.project_id
      WHERE c.status = 'active' AND p.project_type = 'platform'
        ${year && /^\d{4}$/.test(String(year)) ? 'AND YEAR(c.cost_date) = ?' : ''}
      GROUP BY DATE_FORMAT(c.cost_date, '%Y-%m')
    `, year && /^\d{4}$/.test(String(year)) ? [Number(year)] : []);

    // 汇总平台月份 → { income, payment, cost }
    const platformMonths = new Map<string, { income: number; payment: number; cost: number }>();
    for (const r of platformIncomeByMonth) {
      // 平台收入默认视为全额回款：分摊回款额与分摊收入额保持一致（不取记录上的 payment_amount，
      // 否则会出现「平台分摊回款」小于「平台分摊收入」的缺口，导致顶部未回款与表格不一致）
      const inc = Number(r.total) || 0;
      platformMonths.set(r.month, { income: inc, payment: inc, cost: 0 });
    }
    for (const r of platformCostByMonth) {
      const cur = platformMonths.get(r.month) || { income: 0, payment: 0, cost: 0 };
      cur.cost = Number(r.total) || 0;
      platformMonths.set(r.month, cur);
    }

    // 计算某月各项目折旧权重
    const monthlyWeightsCache = new Map<string, { weights: Array<{ project_id: number; dep: number }>; source: string }>();
    const getMonthlyWeights = async (month: string): Promise<{ weights: Array<{ project_id: number; dep: number }>; source: string }> => {
      if (monthlyWeightsCache.has(month)) return monthlyWeightsCache.get(month)!;
      const [y, m] = month.split('-').map(Number);
      let weights: Array<{ project_id: number; dep: number }> = [];
      let source = 'none';

      // 1) 当月已生成的折旧分摊记录（权威）
      const depRows: any = await query(`
        SELECT c.project_id, SUM(c.amount) AS dep_total
        FROM cost_records c
        JOIN projects p ON p.id = c.project_id
        WHERE c.status = 'active' AND c.cost_type = 'depreciation'
          AND p.project_type NOT IN ('parent', 'platform')
          AND DATE_FORMAT(c.cost_date, '%Y-%m') = ?
        GROUP BY c.project_id
      `, [month]);
      for (const r of depRows) {
        const amt = Number(r.dep_total) || 0;
        if (amt > 0) weights.push({ project_id: Number(r.project_id), dep: amt });
      }
      if (weights.length > 0) source = 'depreciation_records';

      // 2) 回退：用设备日历实时计算当月各项目折旧
      if (weights.length === 0) {
        const daysInMonth = new Date(y, m, 0).getDate();
        const firstDay = `${month}-01`;
        const lastDay = `${month}-${String(daysInMonth).padStart(2, '0')}`;
        const eqRows: any = await query(`
          SELECT e.id, e.equipment_type_id, e.total_price, e.purchase_date
          FROM equipment e
          WHERE e.status != '报废' AND e.purchase_date IS NOT NULL AND e.total_price IS NOT NULL AND e.total_price > 0
        `);
        const logRows: any = await query(`
          SELECT l.equipment_id, l.project_id, COUNT(*) AS days
          FROM equipment_daily_log l
          JOIN projects p ON p.id = l.project_id
          WHERE l.log_date BETWEEN ? AND ? AND l.project_id IS NOT NULL
            AND p.project_type NOT IN ('parent', 'platform')
          GROUP BY l.equipment_id, l.project_id
        `, [firstDay, lastDay]);
        const depByEq = new Map<number, number>();
        for (const eq of eqRows) {
          depByEq.set(Number(eq.id), calculateMonthlyDepreciation(Number(eq.total_price), eq.purchase_date, eq.equipment_type_id, y, m));
        }
        const wMap = new Map<number, number>();
        for (const l of logRows) {
          const dep = depByEq.get(Number(l.equipment_id)) || 0;
          if (dep <= 0) continue;
          const share = Math.round((dep / daysInMonth) * Number(l.days) * 100) / 100;
          const pid = Number(l.project_id);
          wMap.set(pid, (wMap.get(pid) || 0) + share);
        }
        for (const [pid, dep] of wMap) if (dep > 0) weights.push({ project_id: pid, dep });
        if (weights.length > 0) source = 'equipment_calendar';
      }

      const result = { weights, source };
      monthlyWeightsCache.set(month, result);
      return result;
    };

    // 逐月分摊平台收入/支出
    const allocMonths: any[] = [];
    for (const [month, pf] of platformMonths) {
      if (pf.income === 0 && pf.cost === 0) continue;
      const { weights, source } = await getMonthlyWeights(month);
      let effWeights = weights;
      let effSource = source;

      // 3) 兜底：当月无任何折旧/使用数据 → 在当月有业务的目标项目间平均分摊
      if (effWeights.length === 0) {
        const periodKey = granularity === 'year' ? month.slice(0, 4) : month;
        const activePids = new Set<number>();
        for (const key of merged.keys()) {
          const [pidStr, period] = key.split('|');
          if (period !== periodKey || pidStr === 'null') continue;
          activePids.add(Number(pidStr));
        }
        effWeights = allocTargets.filter(pid => activePids.has(pid)).map(pid => ({ project_id: pid, dep: 1 }));
        if (effWeights.length > 0) effSource = 'even_split';
      }

      const wSum = effWeights.reduce((s, w) => s + w.dep, 0);
      const monthAlloc: any = {
        month,
        platform_income: Number(pf.income.toFixed(2)),
        platform_cost: Number(pf.cost.toFixed(2)),
        weight_source: effSource,
        allocations: [] as any[],
        unallocated_income: Number(pf.income.toFixed(2)),
        unallocated_cost: Number(pf.cost.toFixed(2))
      };

      if (wSum > 0) {
        // 先按比例算份额（分位取整），尾差补给权重最大的项目，保证总额不变
        const shares = effWeights.map(w => {
          const ratio = w.dep / wSum;
          return {
            project_id: w.project_id,
            dep: w.dep,
            ratio,
            income: Math.round(pf.income * ratio * 100) / 100,
            payment: Math.round(pf.payment * ratio * 100) / 100,
            cost: Math.round(pf.cost * ratio * 100) / 100
          };
        });
        shares.sort((a, b) => b.dep - a.dep);
        const fix = (field: 'income' | 'payment' | 'cost', poolTotal: number) => {
          const sum = shares.reduce((s, x) => s + x[field], 0);
          const diff = Math.round((poolTotal - sum) * 100) / 100;
          if (Math.abs(diff) >= 0.01 && shares.length > 0) shares[0][field] = Math.round((shares[0][field] + diff) * 100) / 100;
        };
        fix('income', pf.income); fix('payment', pf.payment); fix('cost', pf.cost);

        for (const s of shares) {
          monthAlloc.allocations.push({
            project_id: s.project_id,
            project_name: resolveName(s.project_id),
            depreciation: Number(s.dep.toFixed(2)),
            ratio: Number(s.ratio.toFixed(6)),
            income: s.income,
            cost: s.cost
          });
          if (project_id && Number(project_id) !== s.project_id) continue;
          const period = granularity === 'year' ? month.slice(0, 4) : month;
          const mkDetail = (kind: 'income' | 'cost'): AllocDetail => ({
            kind, month, platform_total: Number((kind === 'income' ? pf.income : pf.cost).toFixed(2)),
            ratio: Number(s.ratio.toFixed(6)), amount: Number((kind === 'income' ? s.income : s.cost).toFixed(2))
          });
          if (s.income !== 0 || s.payment !== 0) {
            put(s.project_id, period, {
              income: s.income, payment: s.payment, incomeAlloc: s.income,
              detail: mkDetail('income')
            });
          }
          if (s.cost !== 0) {
            put(s.project_id, period, { cost: s.cost, costAlloc: s.cost, detail: mkDetail('cost') });
          }
        }
        monthAlloc.unallocated_income = 0;
        monthAlloc.unallocated_cost = 0;
      }
      allocMonths.push(monthAlloc);
    }
    allocMonths.sort((a, b) => a.month.localeCompare(b.month));

    // 排序：按项目名（未指定项目排最后），期间升序
    const rows = Array.from(merged.values()).map(r => ({
      ...r,
      income: Number(r.income.toFixed(2)),
      cost: Number(r.cost.toFixed(2)),
      payment: Number(r.payment.toFixed(2)),
      income_direct: Number(r.income_direct.toFixed(2)),
      cost_direct: Number(r.cost_direct.toFixed(2)),
      payment_direct: Number(r.payment_direct.toFixed(2)),
      income_alloc: Number(r.income_alloc.toFixed(2)),
      cost_alloc: Number(r.cost_alloc.toFixed(2)),
      profit: Number((r.income - r.cost).toFixed(2))
    }));
    rows.sort((a, b) => {
      const pa = a.project_id == null ? 1 : 0;
      const pb = b.project_id == null ? 1 : 0;
      if (pa !== pb) return pa - pb;
      const na = a.project_name.localeCompare(b.project_name, 'zh-CN');
      if (na !== 0) return na;
      return a.period.localeCompare(b.period);
    });

    // 项目小计
    const projectTotalsMap = new Map<string, { project_id: number | null; project_name: string; income: number; cost: number; profit: number }>();
    for (const r of rows) {
      const key = r.project_id == null ? 'null' : String(r.project_id);
      if (!projectTotalsMap.has(key)) {
        projectTotalsMap.set(key, { project_id: r.project_id, project_name: r.project_name, income: 0, cost: 0, profit: 0 });
      }
      const t = projectTotalsMap.get(key)!;
      t.income += r.income;
      t.cost += r.cost;
    }
    const projectTotals = Array.from(projectTotalsMap.values()).map(t => ({
      ...t,
      income: Number(t.income.toFixed(2)),
      cost: Number(t.cost.toFixed(2)),
      profit: Number((t.income - t.cost).toFixed(2))
    }));

    // 总计（回款合计 = 全部 rows 的 payment 字段之和）
    const totals = projectTotals.reduce(
      (acc, t) => ({ income: acc.income + t.income, cost: acc.cost + t.cost, profit: acc.profit + t.profit }),
      { income: 0, cost: 0, profit: 0 }
    );
    const paymentTotal = rows.reduce((s, r) => s + r.payment, 0);

    res.json({
      data: {
        granularity: granularity === 'year' ? 'year' : 'month',
        rows,
        project_totals: projectTotals,
        totals: {
          income: Number(totals.income.toFixed(2)),
          cost: Number(totals.cost.toFixed(2)),
          profit: Number(totals.profit.toFixed(2)),
          payment: Number(paymentTotal.toFixed(2))
        },
        // 平台费用按月平摊信息（逐月展示权重/分摊明细）
        platform_allocation: {
          months: allocMonths,
          // 汇总所有月份的折旧权重（便于概览）
          weight_months: allocMonths.length
        }
      }
    });
  } catch (error: any) {
    console.error('项目盈亏统计错误:', error.message);
    res.status(500).json({ error: '获取项目盈亏统计失败' });
  }
});

// ===== 报表下钻：项目设备维度明细（年份，可选月份）=====
// 在场天数/结算/折旧/直接支出 按设备汇总；结算金额与结算模块 monthly-summary 同公式按月计算后求和
router.get('/project-equipment-detail', authenticate, async (req, res) => {
  try {
    const pid = Number(req.query.project_id);
    const y = Number(req.query.year);
    const m = req.query.month ? Number(req.query.month) : null;
    if (!pid || !/^\d{4}$/.test(String(req.query.year)) || (m !== null && !(m >= 1 && m <= 12))) {
      return res.status(400).json({ error: '参数错误' });
    }
    const pad = (n: number) => String(n).padStart(2, '0');
    const firstDay = m ? `${y}-${pad(m)}-01` : `${y}-01-01`;
    const lastDay = m ? `${y}-${pad(m)}-${pad(new Date(y, m, 0).getDate())}` : `${y}-12-31`;

    // 项目计价规则
    const projRows: any = await query(
      'SELECT project_name, rental_mode, base_hours, base_price, overtime_rate, unit_price FROM projects WHERE id = ?',
      [pid]
    );
    const proj = projRows[0] || {};
    const rentalMode = proj.rental_mode;
    const baseHours = Number(proj.base_hours) || 200;
    const basePrice = Number(proj.base_price) || 0;
    const overtimeRate = Number(proj.overtime_rate) || 0;
    const unitPrice = Number(proj.unit_price) || 0;

    // 每设备每月在场天数（设备日历）
    const monthDayRows: any = await query(`
      SELECT equipment_id, YEAR(log_date) AS y, MONTH(log_date) AS m, COUNT(*) AS days
      FROM equipment_daily_log
      WHERE project_id = ? AND log_date BETWEEN ? AND ?
      GROUP BY equipment_id, YEAR(log_date), MONTH(log_date)
    `, [pid, firstDay, lastDay]);

    // 每设备每月结算（按设备状态排除维修天的工时/工作量，与 monthly-summary 一致）
    const settleMonthRows: any = await query(`
      SELECT equipment_id, YEAR(settlement_date) AS y, MONTH(settlement_date) AS m,
             COUNT(*) AS settle_days,
             SUM(CASE WHEN equipment_status != 'maintenance' THEN COALESCE(work_hours, 0) ELSE 0 END) AS work_hours,
             SUM(CASE WHEN equipment_status != 'maintenance' THEN COALESCE(work_quantity, 0) ELSE 0 END) AS work_quantity,
             SUM(CASE WHEN equipment_status = 'maintenance' THEN 1 ELSE 0 END) AS maintenance_days
      FROM project_settlement
      WHERE project_id = ? AND settlement_date BETWEEN ? AND ?
      GROUP BY equipment_id, YEAR(settlement_date), MONTH(settlement_date)
    `, [pid, firstDay, lastDay]);

    // 设备直接支出（cost_records 带 equipment_id 的记录），按月分组
    const costRows: any = await query(`
      SELECT equipment_id, MONTH(cost_date) AS m, SUM(amount) AS total
      FROM cost_records
      WHERE project_id = ? AND equipment_id IS NOT NULL AND status = 'active'
        AND cost_date BETWEEN ? AND ?
      GROUP BY equipment_id, MONTH(cost_date)
    `, [pid, firstDay, lastDay]);

    const eqIds = Array.from(new Set<number>([
      ...monthDayRows.map((r: any) => Number(r.equipment_id)),
      ...settleMonthRows.map((r: any) => Number(r.equipment_id)),
      ...costRows.map((r: any) => Number(r.equipment_id))
    ])).filter(id => !isNaN(id));

    if (eqIds.length === 0) {
      return res.json({ data: { project_name: proj.project_name || '', rows: [], totals: null } });
    }

    const eqRows: any = await query(`
      SELECT e.id, e.equipment_id AS equipment_code, e.equipment_name, e.model, e.brand,
             t.type_name, e.tonnage, e.total_price, e.purchase_date, e.equipment_type_id
      FROM equipment e
      LEFT JOIN equipment_types t ON e.equipment_type_id = t.id
      WHERE e.id IN (${eqIds.map(() => '?').join(',')})
      ORDER BY e.equipment_id ASC
    `, eqIds);
    const eqInfo = new Map<number, any>(eqRows.map((e: any) => [Number(e.id), e]));

    type Agg = {
      on_site_days: number; settle_days: number; maintenance_days: number;
      work_hours: number; work_quantity: number; settle_income: number; depreciation: number;
    };
    const aggMap = new Map<number, Agg>();
    const getAgg = (id: number) => {
      if (!aggMap.has(id)) {
        aggMap.set(id, { on_site_days: 0, settle_days: 0, maintenance_days: 0, work_hours: 0, work_quantity: 0, settle_income: 0, depreciation: 0 });
      }
      return aggMap.get(id)!;
    };

    // 每设备逐月聚合（报表展开设备行时 1-12 月列使用）
    type MonthAgg = { settle_income: number; depreciation: number; direct_cost: number };
    const monthAggMap = new Map<number, MonthAgg[]>();
    const getMonthAgg = (id: number): MonthAgg[] => {
      if (!monthAggMap.has(id)) {
        monthAggMap.set(id, Array.from({ length: 12 }, () => ({ settle_income: 0, depreciation: 0, direct_cost: 0 })));
      }
      return monthAggMap.get(id)!;
    };

    // 在场天数 + 折旧分摊（月折旧 × 在场天数 / 当月天数，与设备日历折旧归属逻辑一致）
    for (const r of monthDayRows) {
      const id = Number(r.equipment_id);
      const days = Number(r.days) || 0;
      const agg = getAgg(id);
      agg.on_site_days += days;
      const eq = eqInfo.get(id);
      if (!eq) continue;
      const dep = calculateMonthlyDepreciation(Number(eq.total_price), eq.purchase_date, eq.equipment_type_id, Number(r.y), Number(r.m));
      if (dep <= 0) continue;
      const dim = new Date(Number(r.y), Number(r.m), 0).getDate();
      const share = (dep / dim) * days;
      agg.depreciation = Math.round((agg.depreciation + share) * 100) / 100;
      const mm = Number(r.m);
      if (mm >= 1 && mm <= 12) getMonthAgg(id)[mm - 1].depreciation += share;
    }

    // 结算：按月套项目计价公式（time：起步价/起步工时 + 超时加班费；ton/square：单价×工作量）
    for (const r of settleMonthRows) {
      const id = Number(r.equipment_id);
      const agg = getAgg(id);
      const hours = Number(r.work_hours) || 0;
      const qty = Number(r.work_quantity) || 0;
      agg.settle_days += Number(r.settle_days) || 0;
      agg.maintenance_days += Number(r.maintenance_days) || 0;
      agg.work_hours = Math.round((agg.work_hours + hours) * 100) / 100;
      agg.work_quantity = Math.round((agg.work_quantity + qty) * 100) / 100;
      let amt = 0;
      if (rentalMode === 'time') {
        if (hours > baseHours) amt = basePrice + (hours - baseHours) * overtimeRate;
        else if (hours > 0) amt = (basePrice / baseHours) * hours;
      } else if (rentalMode === 'ton' || rentalMode === 'square') {
        amt = qty * unitPrice;
      }
      agg.settle_income = Math.round((agg.settle_income + amt) * 100) / 100;
      const mm = Number(r.m);
      if (mm >= 1 && mm <= 12) getMonthAgg(id)[mm - 1].settle_income += amt;
    }

    // 直接支出：年度合计 + 逐月归入 monthAgg
    const costMap = new Map<number, number>();
    for (const r of costRows) {
      const id = Number(r.equipment_id);
      const amt = Number(r.total) || 0;
      costMap.set(id, (costMap.get(id) || 0) + amt);
      const mm = Number(r.m);
      if (mm >= 1 && mm <= 12) getMonthAgg(id)[mm - 1].direct_cost += amt;
    }

    const rows = eqRows.map((eq: any) => {
      const id = Number(eq.id);
      const agg = aggMap.get(id) || getAgg(id);
      const directCost = Math.round((costMap.get(id) || 0) * 100) / 100;
      const totalCost = Math.round((agg.depreciation + directCost) * 100) / 100;
      // 逐月收入/支出/盈利（1-12 月，报表展开设备行时直接使用）；
      // 收入 = 结算模块计价公式估算，与项目行的审批同步实际收入分属不同口径，不要求相等
      const ma = monthAggMap.get(id) || [];
      const mIncome = Array.from({ length: 12 }, (_, i) => Math.round((ma[i]?.settle_income || 0) * 100) / 100);
      const mCost = Array.from({ length: 12 }, (_, i) => Math.round(((ma[i]?.depreciation || 0) + (ma[i]?.direct_cost || 0)) * 100) / 100);
      const mProfit = mIncome.map((v, i) => Math.round((v - mCost[i]) * 100) / 100);
      return {
        equipment_id: id,
        equipment_code: eq.equipment_code,
        equipment_name: eq.equipment_name,
        model: eq.model,
        type_name: eq.type_name,
        tonnage: eq.tonnage,
        on_site_days: agg.on_site_days,
        settle_days: agg.settle_days,
        maintenance_days: agg.maintenance_days,
        work_hours: agg.work_hours,
        work_quantity: agg.work_quantity,
        settle_income: agg.settle_income,
        depreciation: agg.depreciation,
        direct_cost: directCost,
        total_cost: totalCost,
        profit: Math.round((agg.settle_income - totalCost) * 100) / 100,
        monthly: { income: mIncome, cost: mCost, profit: mProfit }
      };
    });

    const totals = rows.reduce((acc: any, r: any) => ({
      on_site_days: acc.on_site_days + r.on_site_days,
      settle_days: acc.settle_days + r.settle_days,
      maintenance_days: acc.maintenance_days + r.maintenance_days,
      work_hours: Math.round((acc.work_hours + r.work_hours) * 100) / 100,
      work_quantity: Math.round((acc.work_quantity + r.work_quantity) * 100) / 100,
      settle_income: Math.round((acc.settle_income + r.settle_income) * 100) / 100,
      depreciation: Math.round((acc.depreciation + r.depreciation) * 100) / 100,
      direct_cost: Math.round((acc.direct_cost + r.direct_cost) * 100) / 100,
      total_cost: Math.round((acc.total_cost + r.total_cost) * 100) / 100,
      profit: Math.round((acc.profit + r.profit) * 100) / 100
    }), { on_site_days: 0, settle_days: 0, maintenance_days: 0, work_hours: 0, work_quantity: 0, settle_income: 0, depreciation: 0, direct_cost: 0, total_cost: 0, profit: 0 });

    res.json({ data: { project_name: proj.project_name || '', rows, totals } });
  } catch (error: any) {
    console.error('项目设备明细错误:', error.message);
    res.status(500).json({ error: '获取项目设备明细失败' });
  }
});

// ===== 收入汇总：总收入×回款 12 个月对比（收入汇总页）=====
// 口径：总收入/回款 = income_records 确认收入与实际收款（归属月份口径，项目范围排除母项目/平台）
// 设备构成范围 = 当年在场或有结算的全部设备；逐月收入记录下钻供月份柱条点击
router.get('/income-summary', authenticate, async (req, res) => {
  try {
    const pid = req.query.project_id ? Number(req.query.project_id) : 0;
    const y = Number(req.query.year);
    if ((req.query.project_id && !pid) || !/^\d{4}$/.test(String(req.query.year))) {
      return res.status(400).json({ error: '参数错误' });
    }
    const firstDay = `${y}-01-01`;
    const lastDay = `${y}-12-31`;

    // 每设备×项目×月结算聚合（仅用于设备构成范围：当年有结算的设备）
    const settleRows: any = pid
      ? await query(`
          SELECT project_id, equipment_id, MONTH(settlement_date) AS m,
                 COUNT(*) AS settle_days,
                 SUM(CASE WHEN equipment_status != 'maintenance' THEN COALESCE(work_hours, 0) ELSE 0 END) AS work_hours,
                 SUM(CASE WHEN equipment_status != 'maintenance' THEN COALESCE(work_quantity, 0) ELSE 0 END) AS work_quantity
          FROM project_settlement
          WHERE project_id = ? AND settlement_date BETWEEN ? AND ?
          GROUP BY project_id, equipment_id, MONTH(settlement_date)
        `, [pid, firstDay, lastDay])
      : await query(`
          SELECT s.project_id, s.equipment_id, MONTH(s.settlement_date) AS m,
                 COUNT(*) AS settle_days,
                 SUM(CASE WHEN s.equipment_status != 'maintenance' THEN COALESCE(s.work_hours, 0) ELSE 0 END) AS work_hours,
                 SUM(CASE WHEN s.equipment_status != 'maintenance' THEN COALESCE(s.work_quantity, 0) ELSE 0 END) AS work_quantity
          FROM project_settlement s
          LEFT JOIN projects p ON p.id = s.project_id
          WHERE s.settlement_date BETWEEN ? AND ?
            AND (p.id IS NULL OR p.project_type NOT IN ('parent', 'platform'))
          GROUP BY s.project_id, s.equipment_id, MONTH(s.settlement_date)
        `, [firstDay, lastDay]);

    // 每设备×月在场天数（设备日历）
    const dayRows: any = pid
      ? await query(`
          SELECT equipment_id, MONTH(log_date) AS m, COUNT(*) AS days
          FROM equipment_daily_log
          WHERE project_id = ? AND log_date BETWEEN ? AND ?
          GROUP BY equipment_id, MONTH(log_date)
        `, [pid, firstDay, lastDay])
      : await query(`
          SELECT l.equipment_id, MONTH(l.log_date) AS m, COUNT(*) AS days
          FROM equipment_daily_log l
          LEFT JOIN projects p ON p.id = l.project_id
          WHERE l.log_date BETWEEN ? AND ?
            AND (p.id IS NULL OR p.project_type NOT IN ('parent', 'platform'))
          GROUP BY l.equipment_id, MONTH(l.log_date)
        `, [firstDay, lastDay]);

    // 总收入/实际收款：income_records 确认收入与回款金额（归属月份口径，项目范围同结算）
    const round2 = (v: number) => Math.round(v * 100) / 100;
    const incomeRows: any = pid
      ? await query(`
          SELECT COALESCE(belong_month, DATE_FORMAT(income_date, '%Y-%m')) AS bm,
                 SUM(amount) AS amt, SUM(payment_amount) AS pay
          FROM income_records
          WHERE project_id = ? AND status = 'active'
            AND COALESCE(belong_month, DATE_FORMAT(income_date, '%Y-%m')) LIKE ?
          GROUP BY bm
        `, [pid, `${y}-%`])
      : await query(`
          SELECT COALESCE(ir.belong_month, DATE_FORMAT(ir.income_date, '%Y-%m')) AS bm,
                 SUM(ir.amount) AS amt, SUM(ir.payment_amount) AS pay
          FROM income_records ir
          LEFT JOIN projects p ON p.id = ir.project_id
          WHERE ir.status = 'active'
            AND COALESCE(ir.belong_month, DATE_FORMAT(ir.income_date, '%Y-%m')) LIKE ?
            AND (p.id IS NULL OR p.project_type NOT IN ('parent', 'platform'))
          GROUP BY bm
        `, [`${y}-%`]);
    const monthlyActual: number[] = new Array(12).fill(0);
    const monthlyReceived: number[] = new Array(12).fill(0);
    let received = 0;
    for (const r of incomeRows) {
      const m = parseInt(String(r.bm).slice(5, 7), 10);
      if (m >= 1 && m <= 12) {
        monthlyActual[m - 1] = round2(Number(r.amt) || 0);
        monthlyReceived[m - 1] = round2(Number(r.pay) || 0);
      }
      received += Number(r.pay) || 0;
    }
    received = round2(received);
    const grandActual = round2(monthlyActual.reduce((a, b) => a + b, 0));

    // 逐月收入记录（月份柱条下钻）：确认收入/回款/未回款，归属月份归桶
    const recordRows: any = pid
      ? await query(`
          SELECT ir.income_id, DATE_FORMAT(ir.income_date, '%Y-%m-%d') AS income_date, ir.amount, ir.payment_amount, ir.description,
                 COALESCE(ir.belong_month, DATE_FORMAT(ir.income_date, '%Y-%m')) AS bm, p.project_name
          FROM income_records ir
          LEFT JOIN projects p ON p.id = ir.project_id
          WHERE ir.project_id = ? AND ir.status = 'active'
            AND COALESCE(ir.belong_month, DATE_FORMAT(ir.income_date, '%Y-%m')) LIKE ?
          ORDER BY ir.income_date, ir.id
        `, [pid, `${y}-%`])
      : await query(`
          SELECT ir.income_id, DATE_FORMAT(ir.income_date, '%Y-%m-%d') AS income_date, ir.amount, ir.payment_amount, ir.description,
                 COALESCE(ir.belong_month, DATE_FORMAT(ir.income_date, '%Y-%m')) AS bm, p.project_name
          FROM income_records ir
          LEFT JOIN projects p ON p.id = ir.project_id
          WHERE ir.status = 'active'
            AND COALESCE(ir.belong_month, DATE_FORMAT(ir.income_date, '%Y-%m')) LIKE ?
            AND (p.id IS NULL OR p.project_type NOT IN ('parent', 'platform'))
          ORDER BY ir.income_date, ir.id
        `, [`${y}-%`]);
    const recordsByMonth: any[][] = Array.from({ length: 12 }, () => []);
    for (const r of recordRows) {
      const m = parseInt(String(r.bm).slice(5, 7), 10);
      if (m >= 1 && m <= 12) {
        recordsByMonth[m - 1].push({
          income_id: r.income_id,
          project_name: r.project_name || '',
          income_date: r.income_date,
          amount: round2(Number(r.amount) || 0),
          payment_amount: round2(Number(r.payment_amount) || 0),
          description: r.description || ''
        });
      }
    }

    const eqIds = Array.from(new Set<number>([
      ...settleRows.map((r: any) => Number(r.equipment_id)),
      ...dayRows.map((r: any) => Number(r.equipment_id))
    ])).filter(id => !isNaN(id) && id > 0);
    if (eqIds.length === 0) {
      return res.json({ data: { equipment_groups: [], totals: { monthly_actual: monthlyActual, grand_actual: grandActual, monthly_received: monthlyReceived, received }, records_by_month: recordsByMonth } });
    }

    const eqRows: any = await query(`
      SELECT e.id, e.equipment_id AS equipment_code, e.equipment_name, e.model, t.type_name
      FROM equipment e
      LEFT JOIN equipment_types t ON e.equipment_type_id = t.id
      WHERE e.id IN (${eqIds.map(() => '?').join(',')})
      ORDER BY t.type_name ASC, e.equipment_id ASC
    `, eqIds);

    // 左表设备清单：按类型+规格分组计数（范围与结算/日历一致）
    const groupMap = new Map<string, { type_name: string; model: string; count: number }>();
    for (const eq of eqRows) {
      const tn = String(eq.type_name || '未分类').trim();
      const md = String(eq.model || '').trim();
      const key = `${tn}||${md}`;
      const g = groupMap.get(key);
      if (g) g.count++;
      else groupMap.set(key, { type_name: tn, model: md, count: 1 });
    }
    const equipment_groups = Array.from(groupMap.values()).sort((a, b) =>
      a.type_name === b.type_name ? a.model.localeCompare(b.model) : a.type_name.localeCompare(b.type_name));

    res.json({ data: { equipment_groups, totals: { monthly_actual: monthlyActual, grand_actual: grandActual, monthly_received: monthlyReceived, received }, records_by_month: recordsByMonth } });
  } catch (error: any) {
    console.error('收入汇总错误:', error.message);
    res.status(500).json({ error: '获取收入汇总失败' });
  }
});

// ===== 收入汇总下钻：单台设备某月逐日结算明细（收入汇总页月份单元格点击）=====
// 行 = project_settlement 原始日结算记录；收入与汇总矩阵同口径：先按项目月度计价公式估算，再按当日工时/工作量占比分摊到日（尾差归末日，保证合计=矩阵单元格）
router.get('/income-daily', authenticate, async (req, res) => {
  try {
    const eid = Number(req.query.equipment_id);
    const y = Number(req.query.year);
    const m = Number(req.query.month);
    const pid = req.query.project_id ? Number(req.query.project_id) : 0;
    if (!eid || !/^\d{4}$/.test(String(req.query.year)) || !(m >= 1 && m <= 12) || (req.query.project_id && !pid)) {
      return res.status(400).json({ error: '参数错误' });
    }
    const pad = (n: number) => String(n).padStart(2, '0');
    const firstDay = `${y}-${pad(m)}-01`;
    const lastDay = `${y}-${pad(m)}-${pad(new Date(y, m, 0).getDate())}`;
    const r2 = (v: number) => Math.round(v * 100) / 100;

    const eqRows: any = await query(`
      SELECT e.id, e.equipment_id AS equipment_code, e.equipment_name, e.model, t.type_name
      FROM equipment e
      LEFT JOIN equipment_types t ON e.equipment_type_id = t.id
      WHERE e.id = ?
    `, [eid]);
    const empty = { equipment: null, year: y, month: m, rows: [], totals: { days: 0, income: 0, hours: 0, qty: 0 } };
    if (!eqRows.length) return res.json({ data: empty });

    // 逐日结算记录（含项目计价规则）；全部项目 scope 排除母项目/平台，与汇总矩阵一致
    const dayRows: any = pid
      ? await query(`
          SELECT s.project_id, DATE_FORMAT(s.settlement_date, '%Y-%m-%d') AS settlement_date,
                 s.work_hours, s.work_quantity, s.equipment_status, s.remarks, s.submitted,
                 p.project_name, p.rental_mode, p.base_hours, p.base_price, p.overtime_rate, p.unit_price
          FROM project_settlement s
          LEFT JOIN projects p ON p.id = s.project_id
          WHERE s.equipment_id = ? AND s.project_id = ? AND s.settlement_date BETWEEN ? AND ?
          ORDER BY s.settlement_date ASC, s.project_id ASC
        `, [eid, pid, firstDay, lastDay])
      : await query(`
          SELECT s.project_id, DATE_FORMAT(s.settlement_date, '%Y-%m-%d') AS settlement_date,
                 s.work_hours, s.work_quantity, s.equipment_status, s.remarks, s.submitted,
                 p.project_name, p.rental_mode, p.base_hours, p.base_price, p.overtime_rate, p.unit_price
          FROM project_settlement s
          LEFT JOIN projects p ON p.id = s.project_id
          WHERE s.equipment_id = ? AND s.settlement_date BETWEEN ? AND ?
            AND (p.id IS NULL OR p.project_type NOT IN ('parent', 'platform'))
          ORDER BY s.settlement_date ASC, s.project_id ASC
        `, [eid, firstDay, lastDay]);

    // 按项目聚合月度工时/工作量（维修天不计，与矩阵同口径）套计价公式，再按日分摊
    type ProjAgg = { rows: any[]; hours: number; qty: number; mode: string; baseHours: number; basePrice: number; overtimeRate: number; unitPrice: number };
    const projAgg = new Map<number, ProjAgg>();
    for (const r of dayRows) {
      const key = Number(r.project_id);
      if (!projAgg.has(key)) {
        projAgg.set(key, {
          rows: [], hours: 0, qty: 0,
          mode: r.rental_mode || '',
          baseHours: Number(r.base_hours) || 200,
          basePrice: Number(r.base_price) || 0,
          overtimeRate: Number(r.overtime_rate) || 0,
          unitPrice: Number(r.unit_price) || 0
        });
      }
      const agg = projAgg.get(key)!;
      agg.rows.push(r);
      if (r.equipment_status !== 'maintenance') {
        agg.hours = r2(agg.hours + (Number(r.work_hours) || 0));
        agg.qty = r2(agg.qty + (Number(r.work_quantity) || 0));
      }
    }

    const rows: any[] = [];
    for (const agg of projAgg.values()) {
      let monthAmt = 0;
      if (agg.mode === 'time') {
        if (agg.hours > agg.baseHours) monthAmt = agg.basePrice + (agg.hours - agg.baseHours) * agg.overtimeRate;
        else if (agg.hours > 0) monthAmt = (agg.basePrice / agg.baseHours) * agg.hours;
      } else if (agg.mode === 'ton' || agg.mode === 'square') {
        monthAmt = agg.qty * agg.unitPrice;
      }
      monthAmt = r2(monthAmt);
      const denom = agg.mode === 'time' ? agg.hours : agg.qty;
      let allocated = 0;
      agg.rows.forEach((r: any, i: number) => {
        const rawHours = Number(r.work_hours) || 0;
        const rawQty = Number(r.work_quantity) || 0;
        const effHours = r.equipment_status !== 'maintenance' ? rawHours : 0;
        const effQty = r.equipment_status !== 'maintenance' ? rawQty : 0;
        const share = denom > 0 ? (agg.mode === 'time' ? effHours : effQty) / denom : 1 / agg.rows.length;
        // 末行吸收尾差，保证逐日合计与汇总矩阵单元格完全一致
        const income = i === agg.rows.length - 1 ? r2(monthAmt - allocated) : r2(monthAmt * share);
        allocated = r2(allocated + income);
        rows.push({
          settlement_date: r.settlement_date,
          project_id: Number(r.project_id),
          project_name: r.project_name || '',
          equipment_status: r.equipment_status || '',
          work_hours: rawHours,
          work_quantity: rawQty,
          remarks: r.remarks || '',
          submitted: Number(r.submitted) || 0,
          income
        });
      });
    }
    rows.sort((a, b) => a.settlement_date < b.settlement_date ? -1 : a.settlement_date > b.settlement_date ? 1 : a.project_id - b.project_id);

    const eq = eqRows[0];
    res.json({
      data: {
        equipment: { equipment_id: Number(eq.id), equipment_code: eq.equipment_code, equipment_name: eq.equipment_name, model: eq.model, type_name: eq.type_name || '未分类' },
        year: y, month: m, rows,
        totals: {
          days: rows.length,
          income: r2(rows.reduce((a, r) => a + r.income, 0)),
          hours: r2(rows.reduce((a, r) => a + r.work_hours, 0)),
          qty: r2(rows.reduce((a, r) => a + r.work_quantity, 0))
        }
      }
    });
  } catch (error: any) {
    console.error('收入逐日明细错误:', error.message);
    res.status(500).json({ error: '获取收入逐日明细失败' });
  }
});

// ===== 盈利汇总：设备×12 月 收入/折旧/直接成本/盈利矩阵（收支汇总页盈利标签）=====
// 收入与收入汇总同口径（结算按项目计价公式估算）；成本 = 折旧分摊（月折旧×在场天数/当月天数）+ 设备直接支出；盈利 = 收入 - 成本
router.get('/profit-summary', authenticate, async (req, res) => {
  try {
    const pid = req.query.project_id ? Number(req.query.project_id) : 0;
    const y = Number(req.query.year);
    if ((req.query.project_id && !pid) || !/^\d{4}$/.test(String(req.query.year))) {
      return res.status(400).json({ error: '参数错误' });
    }
    const firstDay = `${y}-01-01`;
    const lastDay = `${y}-12-31`;
    const r2 = (v: number) => Math.round(v * 100) / 100;

    // 项目计价规则（全部项目 scope 需逐项目套公式）
    const projRows: any = await query(
      'SELECT id, rental_mode, base_hours, base_price, overtime_rate, unit_price FROM projects'
    );
    const projMap = new Map<number, any>(projRows.map((p: any) => [Number(p.id), p]));

    // 每设备×项目×月结算聚合（维修天不计工时/工作量）
    const settleRows: any = pid
      ? await query(`
          SELECT project_id, equipment_id, MONTH(settlement_date) AS m,
                 SUM(CASE WHEN equipment_status != 'maintenance' THEN COALESCE(work_hours, 0) ELSE 0 END) AS work_hours,
                 SUM(CASE WHEN equipment_status != 'maintenance' THEN COALESCE(work_quantity, 0) ELSE 0 END) AS work_quantity
          FROM project_settlement
          WHERE project_id = ? AND settlement_date BETWEEN ? AND ?
          GROUP BY project_id, equipment_id, MONTH(settlement_date)
        `, [pid, firstDay, lastDay])
      : await query(`
          SELECT s.project_id, s.equipment_id, MONTH(s.settlement_date) AS m,
                 SUM(CASE WHEN s.equipment_status != 'maintenance' THEN COALESCE(s.work_hours, 0) ELSE 0 END) AS work_hours,
                 SUM(CASE WHEN s.equipment_status != 'maintenance' THEN COALESCE(s.work_quantity, 0) ELSE 0 END) AS work_quantity
          FROM project_settlement s
          LEFT JOIN projects p ON p.id = s.project_id
          WHERE s.settlement_date BETWEEN ? AND ?
            AND (p.id IS NULL OR p.project_type NOT IN ('parent', 'platform'))
          GROUP BY s.project_id, s.equipment_id, MONTH(s.settlement_date)
        `, [firstDay, lastDay]);

    // 每设备×月在场天数（折旧分摊依据）
    const dayRows: any = pid
      ? await query(`
          SELECT equipment_id, MONTH(log_date) AS m, COUNT(*) AS days
          FROM equipment_daily_log
          WHERE project_id = ? AND log_date BETWEEN ? AND ?
          GROUP BY equipment_id, MONTH(log_date)
        `, [pid, firstDay, lastDay])
      : await query(`
          SELECT l.equipment_id, MONTH(l.log_date) AS m, COUNT(*) AS days
          FROM equipment_daily_log l
          LEFT JOIN projects p ON p.id = l.project_id
          WHERE l.log_date BETWEEN ? AND ?
            AND (p.id IS NULL OR p.project_type NOT IN ('parent', 'platform'))
          GROUP BY l.equipment_id, MONTH(l.log_date)
        `, [firstDay, lastDay]);

    // 设备直接支出（cost_records 挂 equipment_id 的 active 记录）
    const costRows: any = pid
      ? await query(`
          SELECT equipment_id, MONTH(cost_date) AS m, SUM(amount) AS total
          FROM cost_records
          WHERE project_id = ? AND equipment_id IS NOT NULL AND status = 'active'
            AND cost_date BETWEEN ? AND ?
          GROUP BY equipment_id, MONTH(cost_date)
        `, [pid, firstDay, lastDay])
      : await query(`
          SELECT c.equipment_id, MONTH(c.cost_date) AS m, SUM(c.amount) AS total
          FROM cost_records c
          LEFT JOIN projects p ON p.id = c.project_id
          WHERE c.equipment_id IS NOT NULL AND c.status = 'active'
            AND c.cost_date BETWEEN ? AND ?
            AND (p.id IS NULL OR p.project_type NOT IN ('parent', 'platform'))
          GROUP BY c.equipment_id, MONTH(c.cost_date)
        `, [firstDay, lastDay]);

    // 实际已收款：income_records 回款金额合计（归属月份口径，与收入明细页一致；项目范围同上述规则）
    const receivedRows: any = pid
      ? await query(`
          SELECT COALESCE(SUM(payment_amount), 0) AS total
          FROM income_records
          WHERE project_id = ? AND status = 'active'
            AND COALESCE(belong_month, DATE_FORMAT(income_date, '%Y-%m')) LIKE ?
        `, [pid, `${y}-%`])
      : await query(`
          SELECT COALESCE(SUM(ir.payment_amount), 0) AS total
          FROM income_records ir
          LEFT JOIN projects p ON p.id = ir.project_id
          WHERE ir.status = 'active'
            AND COALESCE(ir.belong_month, DATE_FORMAT(ir.income_date, '%Y-%m')) LIKE ?
            AND (p.id IS NULL OR p.project_type NOT IN ('parent', 'platform'))
        `, [`${y}-%`]);
    const received = r2(Number(receivedRows[0]?.total) || 0);

    const eqIds = Array.from(new Set<number>([
      ...settleRows.map((r: any) => Number(r.equipment_id)),
      ...dayRows.map((r: any) => Number(r.equipment_id)),
      ...costRows.map((r: any) => Number(r.equipment_id))
    ])).filter(id => !isNaN(id) && id > 0);
    if (eqIds.length === 0) {
      return res.json({ data: { rows: [], totals: { monthly: new Array(12).fill(0), monthly_income: new Array(12).fill(0), monthly_cost: new Array(12).fill(0), grand: 0, grand_income: 0, grand_cost: 0, received } } });
    }

    const eqRows: any = await query(`
      SELECT e.id, e.equipment_id AS equipment_code, e.equipment_name, e.model, t.type_name,
             e.total_price, e.purchase_date, e.equipment_type_id
      FROM equipment e
      LEFT JOIN equipment_types t ON e.equipment_type_id = t.id
      WHERE e.id IN (${eqIds.map(() => '?').join(',')})
      ORDER BY t.type_name ASC, e.equipment_id ASC
    `, eqIds);

    type Cell = { income: number; depreciation: number; direct: number };
    const matrix = new Map<number, Cell[]>();
    const getRow = (id: number): Cell[] => {
      if (!matrix.has(id)) matrix.set(id, Array.from({ length: 12 }, () => ({ income: 0, depreciation: 0, direct: 0 })));
      return matrix.get(id)!;
    };

    // 折旧：月折旧 × 在场天数 / 当月天数（与设备日历折旧归属一致）
    for (const r of dayRows) {
      const m = Number(r.m);
      if (m < 1 || m > 12) continue;
      const eq = eqRows.find((e: any) => Number(e.id) === Number(r.equipment_id));
      if (!eq) continue;
      const dep = calculateMonthlyDepreciation(Number(eq.total_price), eq.purchase_date, eq.equipment_type_id, y, m);
      if (dep <= 0) continue;
      const dim = new Date(y, m, 0).getDate();
      getRow(Number(r.equipment_id))[m - 1].depreciation += (dep / dim) * (Number(r.days) || 0);
    }
    // 直接支出
    for (const r of costRows) {
      const m = Number(r.m);
      if (m >= 1 && m <= 12) getRow(Number(r.equipment_id))[m - 1].direct += Number(r.total) || 0;
    }
    // 收入：逐项目套计价公式
    for (const r of settleRows) {
      const m = Number(r.m);
      if (m < 1 || m > 12) continue;
      const hours = Number(r.work_hours) || 0;
      const qty = Number(r.work_quantity) || 0;
      const proj = projMap.get(Number(r.project_id)) || {};
      const baseHours = Number(proj.base_hours) || 200;
      const basePrice = Number(proj.base_price) || 0;
      const overtimeRate = Number(proj.overtime_rate) || 0;
      const unitPrice = Number(proj.unit_price) || 0;
      let amt = 0;
      if (proj.rental_mode === 'time') {
        if (hours > baseHours) amt = basePrice + (hours - baseHours) * overtimeRate;
        else if (hours > 0) amt = (basePrice / baseHours) * hours;
      } else if (proj.rental_mode === 'ton' || proj.rental_mode === 'square') {
        amt = qty * unitPrice;
      }
      getRow(Number(r.equipment_id))[m - 1].income += amt;
    }

    const rows = eqRows.map((eq: any) => {
      const cells = getRow(Number(eq.id));
      const monthly_income = cells.map(c => r2(c.income));
      const monthly_depreciation = cells.map(c => r2(c.depreciation));
      const monthly_direct = cells.map(c => r2(c.direct));
      const monthly_cost = cells.map((c, i) => r2(monthly_depreciation[i] + monthly_direct[i]));
      const monthly = cells.map((c, i) => r2(monthly_income[i] - monthly_cost[i]));
      return {
        equipment_id: Number(eq.id),
        equipment_code: eq.equipment_code,
        equipment_name: eq.equipment_name,
        model: eq.model,
        type_name: eq.type_name || '未分类',
        monthly,
        monthly_income,
        monthly_depreciation,
        monthly_direct,
        monthly_cost,
        total: r2(monthly.reduce((a, b) => a + b, 0)),
        total_income: r2(monthly_income.reduce((a, b) => a + b, 0)),
        total_cost: r2(monthly_cost.reduce((a, b) => a + b, 0))
      };
    });
    const sum = (key: string, i: number) => r2(rows.reduce((a: number, r: any) => a + r[key][i], 0));
    const monthly = Array.from({ length: 12 }, (_, i) => sum('monthly', i));
    const monthly_income = Array.from({ length: 12 }, (_, i) => sum('monthly_income', i));
    const monthly_cost = Array.from({ length: 12 }, (_, i) => sum('monthly_cost', i));
    res.json({
      data: {
        rows,
        totals: {
          monthly, monthly_income, monthly_cost,
          grand: r2(monthly.reduce((a, b) => a + b, 0)),
          grand_income: r2(monthly_income.reduce((a, b) => a + b, 0)),
          grand_cost: r2(monthly_cost.reduce((a, b) => a + b, 0)),
          received
        }
      }
    });
  } catch (error: any) {
    console.error('盈利汇总错误:', error.message);
    res.status(500).json({ error: '获取盈利汇总失败' });
  }
});

// ===== 报表下钻：项目支出类别明细（支出标签页展开/支出汇总页：支出类别×消费类型×12 个月）=====
// project_id 可选：不传时汇总全部子项目（排除母项目/平台，与报表口径一致），并附平台支出汇总行
// 按类型汇总折旧，兼容逐台和按项目入账的记录
router.get('/project-cost-detail', authenticate, async (req, res) => {
  try {
    const pid = req.query.project_id ? Number(req.query.project_id) : null;
    const y = Number(req.query.year);
    if ((req.query.project_id && !pid) || !/^\d{4}$/.test(String(req.query.year))) {
      return res.status(400).json({ error: '参数错误' });
    }
    const firstDay = `${y}-01-01`;
    const lastDay = `${y}-12-31`;

    const costRows: any = pid
      ? await query(`
          SELECT c.expense_category, c.expense_type, MONTH(c.cost_date) AS m, SUM(c.amount) AS total
          FROM cost_records c
          WHERE c.project_id = ? AND c.status = 'active' AND c.cost_date BETWEEN ? AND ?
          GROUP BY c.expense_category, c.expense_type, MONTH(c.cost_date)
        `, [pid, firstDay, lastDay])
      : await query(`
          SELECT c.expense_category, c.expense_type, MONTH(c.cost_date) AS m, SUM(c.amount) AS total
          FROM cost_records c
          LEFT JOIN projects p ON p.id = c.project_id
          WHERE c.status = 'active' AND c.cost_date BETWEEN ? AND ?
            AND (p.id IS NULL OR p.project_type NOT IN ('parent', 'platform'))
          GROUP BY c.expense_category, c.expense_type, MONTH(c.cost_date)
        `, [firstDay, lastDay]);

    // 字典：类别/类型显示名与排序（与支出明细页同源，仅启用项，按 sort_order 展示）
    const [catDict, typeDict] = await Promise.all([
      query(`SELECT item_value, item_label, sort_order FROM dict_items WHERE type_code = 'expense_category' AND enabled = 1 ORDER BY sort_order, id`),
      query(`SELECT item_value, item_label, sort_order, parent_value FROM dict_items WHERE type_code = 'expense_type' AND enabled = 1 ORDER BY sort_order, id`)
    ]) as any[];
    const catMap = new Map<string, any>(catDict.map((d: any, i: number) => [d.item_value, { ...d, order: i }]));
    const typeMap = new Map<string, any>(typeDict.map((d: any, i: number) => [d.item_value, { ...d, order: i }]));

    // 聚合：类别×类型 → 1-12 月金额；类别优先取字典归属（与字典项一致），字典无该类型时回退记账类别，再兜底「未分类」
    type CatAgg = { category: string; category_label: string; type: string; type_label: string; monthly: number[] };
    const agg = new Map<string, CatAgg>();
    for (const r of costRows) {
      const type = r.expense_type || '未分类';
      const category = typeMap.get(type)?.parent_value || r.expense_category || '未分类';
      const key = `${category}|${type}`;
      if (!agg.has(key)) {
        agg.set(key, {
          category,
          category_label: catMap.get(category)?.item_label || category,
          type,
          type_label: typeMap.get(type)?.item_label || type,
          monthly: new Array(12).fill(0)
        });
      }
      const mm = Number(r.m);
      if (mm >= 1 && mm <= 12) {
        const item = agg.get(key)!;
        item.monthly[mm - 1] = Math.round((item.monthly[mm - 1] + (Number(r.total) || 0)) * 100) / 100;
      }
    }

    // 以字典为基准生成行：每个类别下全部启用费用类型都展开（无支出也显示 0），
    // 记录中存在但字典没有的类型（历史/停用）补在对应类别末尾，保证明细合计与项目行一致
    const CAT_ORDER = ['材料支出', '人员支出', '其他支出', '设备车辆成本'];
    const aggCats = new Set(Array.from(agg.values()).map(a => a.category));
    const categories: string[] = [];
    for (const c of CAT_ORDER) if (catMap.has(c) || aggCats.has(c)) categories.push(c);
    for (const c of catMap.keys()) if (!categories.includes(c)) categories.push(c);
    for (const c of aggCats) if (!categories.includes(c)) categories.push(c);

    const mkRow = (category: string, type: string, typeLabel: string, monthly?: number[]) => {
      const vals = monthly || new Array(12).fill(0);
      return {
        category,
        category_label: catMap.get(category)?.item_label || category,
        type,
        type_label: typeLabel,
        monthly: vals,
        total: Number(vals.reduce((s, v) => s + v, 0).toFixed(2))
      };
    };
    const rows: any[] = [];
    const used = new Set<string>();
    for (const category of categories) {
      const group: any[] = [];
      // 字典类型：按字典顺序全量列出
      for (const d of typeDict) {
        if ((d.parent_value || '') !== category) continue;
        const key = `${category}|${d.item_value}`;
        used.add(key);
        group.push(mkRow(category, d.item_value, d.item_label || d.item_value, agg.get(key)?.monthly));
      }
      // 记录有、字典无的类型：补在组尾
      const extra = Array.from(agg.entries())
        .filter(([key, a]) => a.category === category && !used.has(key))
        .map(([key, a]) => { used.add(key); return a; })
        .sort((a, b) => (typeMap.get(a.type)?.order ?? 999) - (typeMap.get(b.type)?.order ?? 999) || a.type.localeCompare(b.type, 'zh-CN'));
      for (const a of extra) group.push(mkRow(category, a.type, a.type_label, a.monthly));
      if (group.length) rows.push(...group);
    }

    // 全部项目 scope：平台支出不拆进类别，单独附一行汇总（与报表「平台分摊」口径一致，合计=报表支出总计）
    if (!pid) {
      const pfRows: any = await query(`
        SELECT MONTH(c.cost_date) AS m, SUM(c.amount) AS total
        FROM cost_records c
        JOIN projects p ON p.id = c.project_id
        WHERE c.status = 'active' AND p.project_type = 'platform' AND c.cost_date BETWEEN ? AND ?
        GROUP BY MONTH(c.cost_date)
      `, [firstDay, lastDay]);
      const pfMonthly = new Array(12).fill(0);
      for (const r of pfRows) {
        const mm = Number(r.m);
        if (mm >= 1 && mm <= 12) pfMonthly[mm - 1] = Math.round((Number(r.total) || 0) * 100) / 100;
      }
      if (pfMonthly.some(v => v !== 0)) {
        rows.push({
          category: '平台分摊',
          category_label: '平台分摊',
          type: '平台费用分摊',
          type_label: '平台费用分摊',
          monthly: pfMonthly,
          total: Number(pfMonthly.reduce((s, v) => s + v, 0).toFixed(2))
        });
      }
    }

    res.json({ data: { rows } });
  } catch (error: any) {
    console.error('项目支出类别明细错误:', error.message);
    res.status(500).json({ error: '获取项目支出类别明细失败' });
  }
});

// ===== 支出汇总下钻：设备折旧 / 平台费用分摊 的原始记录明细 =====
// kind=depreciation：按确认快照还原逐台折旧（含设备编码/名称/所属项目）；kind=platform：平台项目原始支出（分摊来源）
router.get('/cost-type-detail', authenticate, async (req, res) => {
  try {
    const pid = req.query.project_id ? Number(req.query.project_id) : null;
    const y = Number(req.query.year);
    const kind = String(req.query.kind || '');
    if ((req.query.project_id && !pid) || !/^\d{4}$/.test(String(req.query.year)) || !['depreciation', 'platform'].includes(kind)) {
      return res.status(400).json({ error: '参数错误' });
    }
    // 折旧明细按设备×月展示，必须指定项目
    if (kind === 'depreciation' && !pid) {
      return res.status(400).json({ error: '设备折旧明细需指定项目' });
    }
    const firstDay = `${y}-01-01`;
    const lastDay = `${y}-12-31`;
    let rows: any;
    if (kind === 'depreciation') {
      // 新版项目合计只展开最后一次已确认快照；历史逐台记录和手工费用沿用原值。
      const grouped: any = await query(`
        SELECT d.equipment_id, e.equipment_id AS equipment_code, e.equipment_name,
               t.type_name AS equipment_type, d.m, SUM(d.amount) AS total
        FROM (
          SELECT COALESCE(l.equipment_id, c.equipment_id) AS equipment_id,
                 MONTH(c.cost_date) AS m, COALESCE(l.amount, c.amount) AS amount
          FROM cost_records c
          LEFT JOIN monthly_cost_reviews r
            ON c.cost_type = 'depreciation' AND c.equipment_id IS NULL
            AND c.cost_id = CONCAT('DEPR-', DATE_FORMAT(c.cost_date,'%Y-%m'), '-', c.project_id)
            AND r.task_id = (
              SELECT MAX(prev.task_id) FROM monthly_cost_reviews prev
              WHERE prev.cost_type = 'depreciation' AND prev.confirmed_at IS NOT NULL
                AND prev.period_month = DATE_FORMAT(c.cost_date,'%Y-%m')
            )
          LEFT JOIN JSON_TABLE(COALESCE(r.snapshot, JSON_OBJECT()), '$.lines[*]' COLUMNS (
            project_id INT PATH '$.projectId', equipment_id INT PATH '$.equipmentId',
            amount DECIMAL(15,2) PATH '$.amount'
          )) AS l ON l.project_id = c.project_id
          WHERE c.status = 'active' AND c.expense_type = '设备折旧' AND c.project_id = ? AND c.cost_date BETWEEN ? AND ?
        ) d
        LEFT JOIN equipment e ON e.id = d.equipment_id
        LEFT JOIN equipment_types t ON t.id = e.equipment_type_id
        GROUP BY d.equipment_id, e.equipment_id, e.equipment_name, t.type_name, d.m
        ORDER BY e.equipment_id, d.m
      `, [pid, firstDay, lastDay]);
      // 透视：设备 × 1-12 月折旧矩阵（未挂设备的记录归入“未指定设备”行）
      const eqMap = new Map<string, any>();
      for (const r of grouped) {
        const key = String(r.equipment_id ?? 0);
        let item = eqMap.get(key);
        if (!item) {
          item = {
            equipment_id: r.equipment_id,
            equipment_code: r.equipment_code,
            equipment_name: r.equipment_name,
            equipment_type: r.equipment_type,
            monthly: new Array(12).fill(0),
            total: 0
          };
          eqMap.set(key, item);
        }
        const mm = Number(r.m);
        if (mm >= 1 && mm <= 12) item.monthly[mm - 1] = Math.round((Number(r.total) || 0) * 100) / 100;
      }
      rows = Array.from(eqMap.values());
      for (const item of rows) item.total = Math.round(item.monthly.reduce((s: number, v: number) => s + v, 0) * 100) / 100;
      rows.sort((a: any, b: any) => (a.equipment_id ? 0 : 1) - (b.equipment_id ? 0 : 1) || String(a.equipment_code || '').localeCompare(String(b.equipment_code || '')));
    } else {
      rows = await query(`
        SELECT c.cost_id, DATE_FORMAT(c.cost_date, '%Y-%m-%d') AS cost_date, c.expense_category, c.expense_type, c.amount, c.payment_description
        FROM cost_records c
        JOIN projects p ON p.id = c.project_id
        WHERE c.status = 'active' AND p.project_type = 'platform' AND c.cost_date BETWEEN ? AND ?
        ORDER BY c.cost_date, c.id
      `, [firstDay, lastDay]);
    }
    res.json({ data: { rows } });
  } catch (error: any) {
    console.error('费用类型明细错误:', error.message);
    res.status(500).json({ error: '获取费用类型明细失败' });
  }
});

// ===== 报表下钻：项目某月每日明细 =====
// 每天：在场设备数 / 结算（设备数、工时、工作量）/ 直接收入回款 / 直接支出（不含平台分摊）
router.get('/project-daily-detail', authenticate, async (req, res) => {
  try {
    const pid = Number(req.query.project_id);
    const y = Number(req.query.year);
    const m = Number(req.query.month);
    if (!pid || !/^\d{4}$/.test(String(req.query.year)) || !(m >= 1 && m <= 12)) {
      return res.status(400).json({ error: '参数错误' });
    }
    const pad = (n: number) => String(n).padStart(2, '0');
    const dim = new Date(y, m, 0).getDate();
    const firstDay = `${y}-${pad(m)}-01`;
    const lastDay = `${y}-${pad(m)}-${pad(dim)}`;

    const projRows: any = await query('SELECT project_name FROM projects WHERE id = ?', [pid]);

    const [incomeRows, costRows, logRows, settleRows] = await Promise.all([
      query(`
        SELECT DATE_FORMAT(income_date, '%Y-%m-%d') AS d, SUM(amount) AS income,
               SUM(COALESCE(payment_amount, 0)) AS payment
        FROM income_records
        WHERE project_id = ? AND status = 'active' AND income_date BETWEEN ? AND ?
        GROUP BY DATE_FORMAT(income_date, '%Y-%m-%d')
      `, [pid, firstDay, lastDay]),
      query(`
        SELECT DATE_FORMAT(cost_date, '%Y-%m-%d') AS d, SUM(amount) AS cost
        FROM cost_records
        WHERE project_id = ? AND status = 'active' AND cost_date BETWEEN ? AND ?
        GROUP BY DATE_FORMAT(cost_date, '%Y-%m-%d')
      `, [pid, firstDay, lastDay]),
      query(`
        SELECT DATE_FORMAT(log_date, '%Y-%m-%d') AS d, COUNT(DISTINCT equipment_id) AS cnt
        FROM equipment_daily_log
        WHERE project_id = ? AND log_date BETWEEN ? AND ?
        GROUP BY DATE_FORMAT(log_date, '%Y-%m-%d')
      `, [pid, firstDay, lastDay]),
      query(`
        SELECT DATE_FORMAT(settlement_date, '%Y-%m-%d') AS d,
               COUNT(DISTINCT equipment_id) AS eq_cnt,
               SUM(CASE WHEN equipment_status != 'maintenance' THEN COALESCE(work_hours, 0) ELSE 0 END) AS work_hours,
               SUM(CASE WHEN equipment_status != 'maintenance' THEN COALESCE(work_quantity, 0) ELSE 0 END) AS work_quantity
        FROM project_settlement
        WHERE project_id = ? AND settlement_date BETWEEN ? AND ?
        GROUP BY DATE_FORMAT(settlement_date, '%Y-%m-%d')
      `, [pid, firstDay, lastDay])
    ]) as any[];

    const toMap = (arr: any[]) => new Map<string, any>(arr.map((r: any) => [String(r.d), r]));
    const incMap = toMap(incomeRows);
    const cstMap = toMap(costRows);
    const logMap = toMap(logRows);
    const stlMap = toMap(settleRows);

    const days: any[] = [];
    for (let day = 1; day <= dim; day++) {
      const d = `${y}-${pad(m)}-${pad(day)}`;
      const inc = incMap.get(d);
      const cst = cstMap.get(d);
      const lg = logMap.get(d);
      const st = stlMap.get(d);
      const income = Math.round((Number(inc?.income) || 0) * 100) / 100;
      const cost = Math.round((Number(cst?.cost) || 0) * 100) / 100;
      days.push({
        date: d,
        equip_count: Number(lg?.cnt) || 0,
        settle_equip_count: Number(st?.eq_cnt) || 0,
        work_hours: Math.round((Number(st?.work_hours) || 0) * 100) / 100,
        work_quantity: Math.round((Number(st?.work_quantity) || 0) * 100) / 100,
        income,
        payment: Math.round((Number(inc?.payment) || 0) * 100) / 100,
        cost,
        profit: Math.round((income - cost) * 100) / 100
      });
    }

    res.json({ data: { project_name: projRows[0]?.project_name || '', days } });
  } catch (error: any) {
    console.error('项目每日明细错误:', error.message);
    res.status(500).json({ error: '获取项目每日明细失败' });
  }
});

// ===== 报表：某月全部项目逐日矩阵（月份表头下钻：前端把 12 个月列换成当月逐日列） =====
// 仅统计直接归属项目的记录（排除母项目/平台项目，不含平台分摊），与 project-daily-detail 口径一致
router.get('/project-daily-matrix', authenticate, async (req, res) => {
  try {
    const y = Number(req.query.year);
    const m = Number(req.query.month);
    if (!/^\d{4}$/.test(String(req.query.year)) || !(m >= 1 && m <= 12)) {
      return res.status(400).json({ error: '参数错误' });
    }
    const pad = (n: number) => String(n).padStart(2, '0');
    const dim = new Date(y, m, 0).getDate();
    const firstDay = `${y}-${pad(m)}-01`;
    const lastDay = `${y}-${pad(m)}-${pad(dim)}`;

    const [incomeRows, costRows] = await Promise.all([
      query(`
        SELECT i.project_id, DAY(i.income_date) AS d,
               SUM(i.amount) AS income,
               SUM(COALESCE(i.payment_amount, 0)) AS payment
        FROM income_records i
        LEFT JOIN projects p ON p.id = i.project_id
        WHERE i.status = 'active' AND i.income_date BETWEEN ? AND ?
          AND (p.id IS NULL OR p.project_type NOT IN ('parent', 'platform'))
        GROUP BY i.project_id, DAY(i.income_date)
      `, [firstDay, lastDay]),
      query(`
        SELECT c.project_id, DAY(c.cost_date) AS d, SUM(c.amount) AS cost
        FROM cost_records c
        LEFT JOIN projects p ON p.id = c.project_id
        WHERE c.status = 'active' AND c.cost_date BETWEEN ? AND ?
          AND (p.id IS NULL OR p.project_type NOT IN ('parent', 'platform'))
        GROUP BY c.project_id, DAY(c.cost_date)
      `, [firstDay, lastDay])
    ]) as any[];

    const map = new Map<string, any>();
    const get = (pid: any) => {
      const key = pid == null ? 'null' : String(pid);
      if (!map.has(key)) {
        map.set(key, {
          project_id: pid == null ? null : Number(pid),
          income: new Array(dim).fill(0),
          payment: new Array(dim).fill(0),
          cost: new Array(dim).fill(0),
          profit: new Array(dim).fill(0)
        });
      }
      return map.get(key);
    };
    for (const r of incomeRows) {
      const e = get(r.project_id);
      const idx = Number(r.d) - 1;
      e.income[idx] = Math.round((Number(r.income) || 0) * 100) / 100;
      e.payment[idx] = Math.round((Number(r.payment) || 0) * 100) / 100;
    }
    for (const r of costRows) {
      const e = get(r.project_id);
      e.cost[Number(r.d) - 1] = Math.round((Number(r.cost) || 0) * 100) / 100;
    }
    for (const e of map.values()) {
      for (let i = 0; i < dim; i++) e.profit[i] = Math.round((e.income[i] - e.cost[i]) * 100) / 100;
    }

    // ===== 逐设备逐日（逐日视图展开项目时显示单台设备每天收益） =====
    // 结算收入：按设备×天套项目计价公式；折旧：月折旧/当月天数 按在场天计入；直接支出：cost_records 带 equipment_id
    const priceRows: any = await query('SELECT id, rental_mode, base_hours, base_price, overtime_rate, unit_price FROM projects');
    const priceMap = new Map<number, any>(priceRows.map((p: any) => [Number(p.id), p]));

    const [settleDayRows, logDayRows, costDayRows] = await Promise.all([
      query(`
        SELECT s.project_id, s.equipment_id, DAY(s.settlement_date) AS d,
               SUM(CASE WHEN s.equipment_status != 'maintenance' THEN COALESCE(s.work_hours, 0) ELSE 0 END) AS work_hours,
               SUM(CASE WHEN s.equipment_status != 'maintenance' THEN COALESCE(s.work_quantity, 0) ELSE 0 END) AS work_quantity
        FROM project_settlement s
        JOIN projects p ON p.id = s.project_id
        WHERE s.settlement_date BETWEEN ? AND ? AND s.equipment_id IS NOT NULL
          AND p.project_type NOT IN ('parent', 'platform')
        GROUP BY s.project_id, s.equipment_id, DAY(s.settlement_date)
      `, [firstDay, lastDay]),
      query(`
        SELECT l.project_id, l.equipment_id, DAY(l.log_date) AS d
        FROM equipment_daily_log l
        JOIN projects p ON p.id = l.project_id
        WHERE l.log_date BETWEEN ? AND ? AND l.project_id IS NOT NULL
          AND p.project_type NOT IN ('parent', 'platform')
        GROUP BY l.project_id, l.equipment_id, DAY(l.log_date)
      `, [firstDay, lastDay]),
      query(`
        SELECT c.project_id, c.equipment_id, DAY(c.cost_date) AS d, SUM(c.amount) AS total
        FROM cost_records c
        JOIN projects p ON p.id = c.project_id
        WHERE c.equipment_id IS NOT NULL AND c.status = 'active' AND c.cost_date BETWEEN ? AND ?
          AND p.project_type NOT IN ('parent', 'platform')
        GROUP BY c.project_id, c.equipment_id, DAY(c.cost_date)
      `, [firstDay, lastDay])
    ]) as any[];

    const eqIdSet = new Set<number>();
    for (const r of settleDayRows) eqIdSet.add(Number(r.equipment_id));
    for (const r of logDayRows) eqIdSet.add(Number(r.equipment_id));
    for (const r of costDayRows) eqIdSet.add(Number(r.equipment_id));
    const eqInfoRows: any = eqIdSet.size
      ? await query(
          `SELECT id, total_price, purchase_date, equipment_type_id FROM equipment WHERE id IN (${Array.from(eqIdSet).map(() => '?').join(',')})`,
          Array.from(eqIdSet)
        )
      : [];
    const eqInfoMap = new Map<number, any>(eqInfoRows.map((e: any) => [Number(e.id), e]));

    type EqDay = { income: number[]; cost: number[]; profit: number[] };
    const eqMap = new Map<string, EqDay>();
    const getEqDay = (pid: number, eid: number): EqDay => {
      const key = `${pid}:${eid}`;
      if (!eqMap.has(key)) eqMap.set(key, { income: new Array(dim).fill(0), cost: new Array(dim).fill(0), profit: new Array(dim).fill(0) });
      return eqMap.get(key)!;
    };
    // 设备×月结算工时/工作量汇总 + 当日权重（用于把月度结算金额分摊到各天）
    const settleAgg = new Map<string, { hours: number; qty: number }>();
    const dayWeight = new Map<string, number>();
    for (const r of settleDayRows) {
      const pr = priceMap.get(Number(r.project_id));
      if (!pr) continue;
      const pid = Number(r.project_id);
      const eid = Number(r.equipment_id);
      const idx = Number(r.d) - 1;
      const hours = Number(r.work_hours) || 0;
      const qty = Number(r.work_quantity) || 0;
      // 累加设备×月汇总（与 project-equipment-detail 同口径：月度工时/工作量套一次计价公式）
      let agg = settleAgg.get(`${pid}:${eid}`);
      if (!agg) { agg = { hours: 0, qty: 0 }; settleAgg.set(`${pid}:${eid}`, agg); }
      agg.hours += hours;
      agg.qty += qty;
      dayWeight.set(`${pid}:${eid}:${idx}`, pr.rental_mode === 'time' ? hours : qty);
    }
    // 月度结算金额按当日工时/工作量占比分摊到各天（保证逐日合计 = 月度视图设备行数值）
    for (const [key, agg] of settleAgg) {
      const [pidStr, eidStr] = key.split(':');
      const pr = priceMap.get(Number(pidStr));
      if (!pr) continue;
      const bH = Number(pr.base_hours) || 200;
      const bP = Number(pr.base_price) || 0;
      const oR = Number(pr.overtime_rate) || 0;
      const uP = Number(pr.unit_price) || 0;
      let amt = 0;
      if (pr.rental_mode === 'time') {
        if (agg.hours > bH) amt = bP + (agg.hours - bH) * oR;
        else if (agg.hours > 0) amt = (bP / bH) * agg.hours;
      } else if (pr.rental_mode === 'ton' || pr.rental_mode === 'square') {
        amt = agg.qty * uP;
      }
      if (amt === 0) continue;
      const wTotal = pr.rental_mode === 'time' ? agg.hours : agg.qty;
      if (wTotal <= 0) continue;
      const e = getEqDay(Number(pidStr), Number(eidStr));
      let acc = 0;
      let bestIdx = -1;
      let bestVal = -1;
      for (let i = 0; i < dim; i++) {
        const w = dayWeight.get(`${pidStr}:${eidStr}:${i}`) || 0;
        if (w <= 0) continue;
        const v = Math.round((amt * (w / wTotal)) * 100) / 100;
        e.income[i] = Math.round((e.income[i] + v) * 100) / 100;
        acc = Math.round((acc + v) * 100) / 100;
        if (v > bestVal) { bestVal = v; bestIdx = i; }
      }
      // 尾差补给占比最大的一天，保证逐日合计 = 月度金额
      const diff = Math.round((amt - acc) * 100) / 100;
      if (Math.abs(diff) >= 0.01 && bestIdx >= 0) {
        e.income[bestIdx] = Math.round((e.income[bestIdx] + diff) * 100) / 100;
      }
    }
    for (const r of logDayRows) {
      const eq = eqInfoMap.get(Number(r.equipment_id));
      if (!eq) continue;
      const dep = calculateMonthlyDepreciation(Number(eq.total_price), eq.purchase_date, eq.equipment_type_id, y, m);
      if (dep <= 0) continue;
      const e = getEqDay(Number(r.project_id), Number(r.equipment_id));
      const idx = Number(r.d) - 1;
      e.cost[idx] = Math.round((e.cost[idx] + dep / dim) * 100) / 100;
    }
    for (const r of costDayRows) {
      const e = getEqDay(Number(r.project_id), Number(r.equipment_id));
      const idx = Number(r.d) - 1;
      e.cost[idx] = Math.round((e.cost[idx] + (Number(r.total) || 0)) * 100) / 100;
    }
    const equipRows = Array.from(eqMap.entries()).map(([key, v]) => {
      const [pidStr, eidStr] = key.split(':');
      for (let i = 0; i < dim; i++) v.profit[i] = Math.round((v.income[i] - v.cost[i]) * 100) / 100;
      return { project_id: Number(pidStr), equipment_id: Number(eidStr), income: v.income, cost: v.cost, profit: v.profit };
    });

    res.json({ data: { year: y, month: m, dim, rows: Array.from(map.values()), equip_rows: equipRows } });
  } catch (error: any) {
    console.error('项目逐日矩阵错误:', error.message);
    res.status(500).json({ error: '获取项目逐日明细失败' });
  }
});

// 仪表盘统计
router.get('/dashboard', authenticate, async (req, res) => {
  try {
    // 设备统计（使用字符串状态）
    const equipmentStats: any = await query(`
      SELECT 
        COUNT(*) as total,
        SUM(CASE WHEN status = '闲置中' THEN 1 ELSE 0 END) as idle_count,
        SUM(CASE WHEN status = '使用正常' THEN 1 ELSE 0 END) as using_count,
        SUM(CASE WHEN status = '故障维修' THEN 1 ELSE 0 END) as fault_maintenance_count, SUM(CASE WHEN status = '维修待件' THEN 1 ELSE 0 END) as waiting_parts_count, SUM(CASE WHEN status IN ('故障', '故障维修', '维修待件') THEN 1 ELSE 0 END) as maintenance_count,
        SUM(CASE WHEN status = '报废' THEN 1 ELSE 0 END) as scrapped_count
      FROM equipment
    `);

    // 项目统计
    const projectStats: any = await query(`
      SELECT 
        COUNT(*) as total,
        SUM(CASE WHEN status = 1 THEN 1 ELSE 0 END) as ongoing_count,
        SUM(CASE WHEN status = 2 THEN 1 ELSE 0 END) as completed_count
      FROM projects
    `);

    // 设备总价 & 累计折旧
    const assetStats: any = await query(`
      SELECT
        COALESCE(SUM(total_price), 0) as total_equipment_price,
        COALESCE(SUM(
          CASE
            WHEN purchase_date IS NOT NULL AND total_price > 0 THEN
              ROUND(total_price / 60 * GREATEST(0, LEAST(TIMESTAMPDIFF(MONTH, purchase_date, CURDATE()), 60)), 2)
            ELSE 0
          END
        ), 0) as total_depreciation
      FROM equipment
    `);

    // 当前使用中的设备数
    const activeUsage: any = await query(`
      SELECT COUNT(*) as count
      FROM equipment_usage
      WHERE usage_status = 'using'
    `);

    // 使用中设备列表
    const usingEquipment: any = await query(`
      SELECT 
        e.id,
        e.equipment_id,
        e.equipment_name,
        e.model,
        t.type_name as category,
        e.status,
        e.primary_operator_id,
        e.secondary_operator_id,
        e.current_project_id,
        eu.usage_id,
        eu.checkin_time,
        op1.name as primary_operator_name,
        op2.name as secondary_operator_name,
        p.project_name,
        p.project_id as project_code
      FROM equipment e
      INNER JOIN equipment_usage eu ON e.id = eu.equipment_id AND eu.usage_status = 'using'
      LEFT JOIN equipment_types t ON e.equipment_type_id = t.id
      LEFT JOIN personnel op1 ON e.primary_operator_id = op1.id
      LEFT JOIN personnel op2 ON e.secondary_operator_id = op2.id
      LEFT JOIN projects p ON e.current_project_id = p.id
      ORDER BY eu.checkin_time DESC
    `);

    // 获取每台设备的历史使用状态统计
    const equipmentStatusStats: any = await query(`
      SELECT 
        e.id,
        e.equipment_id,
        e.equipment_name,
        t.type_name as category,
        e.status as current_status,
        SUM(CASE WHEN eu.usage_status IS NULL THEN 1 ELSE 0 END) as idle_count,
        SUM(CASE WHEN eu.usage_status = 'using' THEN 1 ELSE 0 END) as using_count,
        SUM(CASE WHEN eu.usage_status = 'completed' THEN 1 ELSE 0 END) as completed_count,
        COUNT(DISTINCT CASE WHEN eu.usage_status IS NOT NULL THEN eu.id END) as total_usage_records
      FROM equipment e
      LEFT JOIN equipment_types t ON e.equipment_type_id = t.id
      LEFT JOIN equipment_usage eu ON e.id = eu.equipment_id
      GROUP BY e.id, e.equipment_id, e.equipment_name, t.type_name, e.status
      ORDER BY e.id
    `);

    // 按设备类型统计状态分布（包含所有设备类型，即使没有设备）
    const categoryStatusStats: any = await query(`
      SELECT 
        t.type_name as category,
        COUNT(e.id) as total_count,
        SUM(CASE WHEN e.status = '闲置中' THEN 1 ELSE 0 END) as idle_count,
        SUM(CASE WHEN e.status = '使用正常' THEN 1 ELSE 0 END) as using_count,
        SUM(CASE WHEN e.status = '故障维修' THEN 1 ELSE 0 END) as fault_maintenance_count, SUM(CASE WHEN e.status = '维修待件' THEN 1 ELSE 0 END) as waiting_parts_count, SUM(CASE WHEN e.status IN ('故障', '故障维修', '维修待件') THEN 1 ELSE 0 END) as maintenance_count,
        SUM(CASE WHEN e.status = '报废' THEN 1 ELSE 0 END) as scrapped_count
      FROM equipment_types t
      LEFT JOIN equipment e ON t.id = e.equipment_type_id
      WHERE t.is_active = 1
      GROUP BY t.id, t.type_name
      ORDER BY t.sort_order, t.type_name
    `);

    res.json({
      data: {
        equipment: equipmentStats[0],
        projects: projectStats[0],
        total_equipment_price: assetStats[0]?.total_equipment_price || 0,
        total_depreciation: assetStats[0]?.total_depreciation || 0,
        active_usage: activeUsage[0]?.count || 0,
        using_equipment_list: usingEquipment,
        equipment_status_stats: equipmentStatusStats,
        category_status_stats: categoryStatusStats
      }
    });
  } catch (error: any) {
    console.error('仪表盘数据错误:', error.message);
    res.status(500).json({ error: '获取仪表盘数据失败' });
  }
});

// 可视化大屏：一次性返回大屏所需的汇总 + 项目分布 + 趋势数据
router.get('/bigscreen', authenticate, async (req, res) => {
  try {
    // 1. 总览指标
    const projectOverview: any = await query(`
      SELECT
        COUNT(*) AS total,
        SUM(CASE WHEN status = 1 THEN 1 ELSE 0 END) AS ongoing,
        SUM(CASE WHEN status = 2 THEN 1 ELSE 0 END) AS completed,
        SUM(CASE WHEN status = 3 THEN 1 ELSE 0 END) AS paused,
        COALESCE(SUM(budget), 0) AS contract_total,
        COUNT(DISTINCT NULLIF(project_manager, '')) AS manager_count,
        (SELECT COUNT(*) FROM project_personnel pp WHERE pp.status = 'active') AS onsite_personnel
      FROM projects
      WHERE project_type = 'sub'
    `);

    const equipmentOverview: any = await query(`
      SELECT
        COUNT(*) AS total,
        SUM(CASE WHEN current_project_id IS NOT NULL THEN 1 ELSE 0 END) AS rented_count,
        SUM(CASE WHEN current_project_id IS NULL THEN 1 ELSE 0 END) AS to_rent_count,
        SUM(CASE WHEN status = '使用正常' THEN 1 ELSE 0 END) AS duty_count,
        SUM(CASE WHEN status = '闲置中' THEN 1 ELSE 0 END) AS idle_count,
        SUM(CASE WHEN status IN ('故障维修','故障') THEN 1 ELSE 0 END) AS fault_maintenance_count,
        SUM(CASE WHEN status = '维修待件' THEN 1 ELSE 0 END) AS repair_waiting_count,
        SUM(CASE WHEN status = '报废' THEN 1 ELSE 0 END) AS scrapped_count,
        SUM(CASE WHEN status = '闲置中' AND status_update_date IS NOT NULL
          AND DATEDIFF(CURDATE(), COALESCE(standby_start_date, status_update_date)) > 10 THEN 1 ELSE 0 END) AS alert_idle,
        SUM(CASE WHEN status IN ('故障维修','故障','维修待件') AND status_update_date IS NOT NULL
          AND DATEDIFF(CURDATE(), status_update_date) > 5 THEN 1 ELSE 0 END) AS alert_fault,
        SUM(CASE WHEN status = '使用正常' THEN 1 ELSE 0 END) AS using_count,
        SUM(CASE WHEN status IN ('故障维修','故障','维修待件') THEN 1 ELSE 0 END) AS maintenance_count,
        COALESCE(SUM(total_price), 0) AS total_value
      FROM equipment
    `);

    const financeOverview: any = await query(`
      SELECT
        (SELECT COALESCE(SUM(amount), 0) FROM income_records WHERE status = 'active') AS total_income,
        (SELECT COALESCE(SUM(amount), 0) FROM cost_records WHERE status = 'active') AS total_cost
    `);

    const personnelOverview: any = await query(`SELECT COUNT(*) AS total FROM personnel`);

    // 2. 子项目分布（含岛屿、坐标、设备数、人员数、收支）
    const projects: any = await query(`
      SELECT
        p.id, p.project_id, p.project_name, p.customer_name, p.project_address,
        p.region, p.lat, p.lng, p.status, p.budget, p.project_manager,
        p.start_date, p.end_date,
        pp.project_name AS parent_name,
        (SELECT COUNT(*) FROM project_equipment pe WHERE pe.project_id = p.id AND pe.status = 'active') AS equipment_count,
        (SELECT COUNT(*) FROM project_personnel pp2 WHERE pp2.project_id = p.id AND pp2.status = 'active') AS personnel_count,
        (SELECT COALESCE(SUM(i.amount), 0) FROM income_records i WHERE i.project_id = p.id AND i.status = 'active') AS income,
        (SELECT COALESCE(SUM(c.amount), 0) FROM cost_records c WHERE c.project_id = p.id AND c.status = 'active') AS cost
      FROM projects p
      LEFT JOIN projects pp ON p.parent_id = pp.id
      WHERE p.project_type = 'sub'
      ORDER BY p.id
    `);

    // 3. 岛屿分布汇总
    const regionStats: any = await query(`
      SELECT
        COALESCE(p.region, '未分配') AS region,
        COUNT(*) AS project_count,
        SUM(CASE WHEN p.status = 1 THEN 1 ELSE 0 END) AS ongoing_count
      FROM projects p
      WHERE p.project_type = 'sub'
      GROUP BY COALESCE(p.region, '未分配')
      ORDER BY project_count DESC
    `);

    // 4. 近 12 个月收支趋势
    const monthlyTrend: any = await query(`
      SELECT m.month,
        COALESCE(inc.income, 0) AS income,
        COALESCE(cst.cost, 0) AS cost
      FROM (
        SELECT DATE_FORMAT(CURDATE() - INTERVAL seq MONTH, '%Y-%m') AS month
        FROM (
          SELECT 0 AS seq UNION SELECT 1 UNION SELECT 2 UNION SELECT 3 UNION SELECT 4 UNION SELECT 5
          UNION SELECT 6 UNION SELECT 7 UNION SELECT 8 UNION SELECT 9 UNION SELECT 10 UNION SELECT 11
        ) t
      ) m
      LEFT JOIN (
        SELECT DATE_FORMAT(income_date, '%Y-%m') AS month, SUM(amount) AS income
        FROM income_records WHERE status = 'active' GROUP BY DATE_FORMAT(income_date, '%Y-%m')
      ) inc ON inc.month = m.month
      LEFT JOIN (
        SELECT DATE_FORMAT(cost_date, '%Y-%m') AS month, SUM(amount) AS cost
        FROM cost_records WHERE status = 'active' GROUP BY DATE_FORMAT(cost_date, '%Y-%m')
      ) cst ON cst.month = m.month
      ORDER BY m.month ASC
    `);

    // 5. 设备类型分布
    const categoryStats: any = await query(`
      SELECT COALESCE(t.type_name, '未分类') AS category, COUNT(e.id) AS total
      FROM equipment e
      LEFT JOIN equipment_types t ON e.equipment_type_id = t.id
      GROUP BY COALESCE(t.type_name, '未分类')
      ORDER BY total DESC
      LIMIT 8
    `);

    // 6. 收入总览：昨日按收入日期、当月/当年按归属月口径（与收入汇总一致）
    const incomeStats: any = await query(`
      SELECT
        COALESCE(SUM(CASE WHEN income_date = CURDATE() - INTERVAL 1 DAY THEN amount END), 0) AS yesterday,
        COALESCE(SUM(CASE WHEN COALESCE(belong_month, DATE_FORMAT(income_date, '%Y-%m')) = DATE_FORMAT(CURDATE(), '%Y-%m') THEN amount END), 0) AS month,
        COALESCE(SUM(CASE WHEN COALESCE(belong_month, DATE_FORMAT(income_date, '%Y-%m')) LIKE CONCAT(YEAR(CURDATE()), '-%') THEN amount END), 0) AS year,
        DATE_FORMAT(CURDATE() - INTERVAL 1 DAY, '%Y-%m-%d') AS yesterday_date,
        DATE_FORMAT(CURDATE(), '%Y-%m') AS cur_month,
        YEAR(CURDATE()) AS cur_year
      FROM income_records
      WHERE status = 'active'
    `);

    res.json({
      data: {
        overview: {
          projects: projectOverview[0] || {},
          equipment: equipmentOverview[0] || {},
          finance: financeOverview[0] || {},
          personnel: personnelOverview[0] || {}
        },
        projects,
        region_stats: regionStats,
        monthly_trend: monthlyTrend,
        category_stats: categoryStats,
        income_stats: incomeStats[0] || {}
      }
    });
  } catch (error: any) {
    console.error('可视化大屏数据错误:', error.message);
    res.status(500).json({ error: '获取可视化大屏数据失败' });
  }
});

// 可视化大屏：收入总览卡片点击下钻 → 昨日/当月/当年各项目收入明细
router.get('/bigscreen/income-detail', authenticate, async (req, res) => {
  try {
    const period = String(req.query.period || 'yesterday');
    const clauses: Record<string, string> = {
      yesterday: `i.income_date = CURDATE() - INTERVAL 1 DAY`,
      month: `COALESCE(i.belong_month, DATE_FORMAT(i.income_date, '%Y-%m')) = DATE_FORMAT(CURDATE(), '%Y-%m')`,
      year: `COALESCE(i.belong_month, DATE_FORMAT(i.income_date, '%Y-%m')) LIKE CONCAT(YEAR(CURDATE()), '-%')`
    };
    if (!clauses[period]) return res.status(400).json({ error: 'period 仅支持 yesterday/month/year' });
    const rows: any = await query(`
      SELECT i.project_id,
             COALESCE(p.project_id, '-') AS project_code,
             COALESCE(p.project_name, '未分配') AS project_name,
             COALESCE(p.region, '') AS region,
             COALESCE(p.project_type, '') AS project_type,
             COUNT(*) AS cnt,
             SUM(i.amount) AS amount
      FROM income_records i
      LEFT JOIN projects p ON p.id = i.project_id
      WHERE i.status = 'active' AND ${clauses[period]}
      GROUP BY i.project_id, p.project_id, p.project_name, p.region, p.project_type
      ORDER BY amount DESC
    `);
    // 周期内进行中项目（status=1 且开始日期不晚于周期末日）：无产值也列 0 行
    const endExpr = period === 'yesterday' ? `DATE_SUB(CURDATE(), INTERVAL 1 DAY)` : `CURDATE()`;
    const active: any = await query(`
      SELECT id, project_id, project_name, COALESCE(region, '') AS region, COALESCE(project_type, '') AS project_type
      FROM projects
      WHERE status = 1 AND (start_date IS NULL OR start_date <= ${endExpr})
    `);
    const have = new Set(rows.map((r: any) => Number(r.project_id)));
    const all = [...rows, ...active.filter((p: any) => !have.has(Number(p.id))).map((p: any) => ({
      project_id: p.id, project_code: p.project_id, project_name: p.project_name,
      region: p.region, project_type: p.project_type, cnt: 0, amount: 0
    }))];
    // 平台项目收入合并为单行「平台收入」（支出侧仍归「平台支出」项目，口径不变）
    const plat = all.filter((r: any) => r.project_type === 'platform');
    const list = all.filter((r: any) => r.project_type !== 'platform')
      .map((r: any) => ({ ...r, is_platform: 0 }));
    if (plat.length) {
      list.push({
        project_id: null,
        project_code: 'PLATFORM',
        project_name: '平台收入',
        region: '',
        cnt: plat.reduce((s: number, r: any) => s + Number(r.cnt || 0), 0),
        amount: plat.reduce((s: number, r: any) => s + Number(r.amount || 0), 0),
        is_platform: 1
      });
    }
    list.sort((a: any, b: any) => Number(b.amount) - Number(a.amount) || String(a.project_code).localeCompare(String(b.project_code)));
    const total = list.reduce((s: number, r: any) => s + Number(r.amount || 0), 0);
    res.json({ data: { period, total: Math.round(total * 100) / 100, rows: list } });
  } catch (error: any) {
    console.error('大屏收入明细错误:', error.message);
    res.status(500).json({ error: '获取大屏收入明细失败' });
  }
});

// 可视化大屏：产值明细「趋势」→ 单项目（或平台）指定月份逐日收入/支出/盈利，支持月份切换
router.get('/bigscreen/income-daily', authenticate, async (req, res) => {
  try {
    const month = String(req.query.month || '');
    if (!/^\d{4}-\d{2}$/.test(month)) return res.status(400).json({ error: 'month 格式应为 YYYY-MM' });
    const isPlatform = String(req.query.is_platform || '') === '1';
    const pid = Number(req.query.project_id || 0);
    if (!isPlatform && !pid) return res.status(400).json({ error: 'project_id 或 is_platform 必填' });

    const cur: any = await query(`
      SELECT DATE_FORMAT(CURDATE(), '%Y-%m') AS cur_month
    `);
    const curMonth: string = cur[0].cur_month;
    if (month > curMonth) return res.status(400).json({ error: '不能查询未来月份' });

    // 平台行按 platform 类型项目合并，与产值明细口径一致
    const join = `INNER JOIN projects p ON p.id = i.project_id${isPlatform ? ` AND p.project_type = 'platform'` : ''}`;
    const scope = isPlatform ? '' : 'AND i.project_id = ?';
    const scopeParams: any[] = isPlatform ? [] : [pid];

    let projectName = '平台收入';
    let projectCode = 'PLATFORM';
    let startDate: string | null = null;
    if (!isPlatform) {
      const proj: any = await query(`
        SELECT project_id, project_name, DATE_FORMAT(start_date, '%Y-%m-%d') AS start_date
        FROM projects WHERE id = ? LIMIT 1
      `, [pid]);
      if (!proj.length) return res.status(404).json({ error: '项目不存在' });
      projectName = proj[0].project_name;
      projectCode = proj[0].project_id;
      startDate = proj[0].start_date || null;
    }

    // 月份切换下限：项目开始月与该口径首笔产值月取较早者
    const first: any = await query(`
      SELECT DATE_FORMAT(MIN(i.income_date), '%Y-%m') AS first_month
      FROM income_records i ${join}
      WHERE i.status = 'active' ${scope}
    `, scopeParams);
    const firstMonth: string | null = first[0]?.first_month || null;
    const startMonth = startDate ? startDate.slice(0, 7) : null;
    const minMonth = [startMonth, firstMonth].filter(Boolean).sort()[0] || month;

    // 展示窗口：整月逐日（支出按支出日期归月，合计与项目月度收支当月口径一致），项目开始日落在该月则从开始日起
    const [y, m] = month.split('-').map(Number);
    const daysInMonth = new Date(y, m, 0).getDate();
    const startDay = startDate && startDate.slice(0, 7) === month ? Number(startDate.slice(8, 10)) : 1;
    const winStart = `${month}-${String(startDay).padStart(2, '0')}`;
    const winEnd = `${month}-${String(daysInMonth).padStart(2, '0')}`;

    // 逐日收入：归属月优先（与产值明细当月口径一致），日期取开单日期
    const rows: any = await query(`
      SELECT DATE_FORMAT(i.income_date, '%Y-%m-%d') AS d, COUNT(*) AS cnt, SUM(i.amount) AS amount
      FROM income_records i ${join}
      WHERE i.status = 'active' AND COALESCE(i.belong_month, DATE_FORMAT(i.income_date, '%Y-%m')) = ?
        AND DATE_FORMAT(i.income_date, '%Y-%m-%d') BETWEEN ? AND ?
        ${scope}
      GROUP BY d ORDER BY d
    `, [month, winStart, winEnd, ...scopeParams]);

    // 逐日支出：同项目/平台口径（支出无归属月字段，按支出日期归月）
    const costJoin = isPlatform ? `INNER JOIN projects p ON p.id = c.project_id AND p.project_type = 'platform'` : `INNER JOIN projects p ON p.id = c.project_id`;
    const costScope = isPlatform ? '' : 'AND c.project_id = ?';
    const costRows: any = await query(`
      SELECT DATE_FORMAT(c.cost_date, '%Y-%m-%d') AS d, SUM(c.amount) AS amount
      FROM cost_records c ${costJoin}
      WHERE c.status = 'active' AND DATE_FORMAT(c.cost_date, '%Y-%m-%d') BETWEEN ? AND ?
        ${costScope}
      GROUP BY d ORDER BY d
    `, [winStart, winEnd, ...scopeParams]);

    const dayMap = new Map<string, any>(rows.map((r: any) => [r.d, r]));
    const costMap = new Map<string, number>(costRows.map((r: any) => [r.d, Number(r.amount || 0)] as [string, number]));
    const round2 = (v: number) => Math.round(v * 100) / 100;
    const list: any[] = [];
    let total = 0, costTotal = 0, cnt = 0;
    for (let d = startDay; d <= daysInMonth; d++) {
      const key = `${month}-${String(d).padStart(2, '0')}`;
      const hit = dayMap.get(key);
      const amount = round2(Number(hit?.amount || 0));
      const cost = round2(costMap.get(key) || 0);
      const profit = round2(amount - cost);
      total = round2(total + amount);
      costTotal = round2(costTotal + cost);
      cnt += Number(hit?.cnt || 0);
      list.push({ date: key, cnt: Number(hit?.cnt || 0), amount, cost, profit });
    }
    res.json({
      data: {
        project_id: isPlatform ? null : pid, project_code: projectCode, project_name: projectName,
        is_platform: isPlatform ? 1 : 0, month,
        min_month: minMonth > month ? month : minMonth, max_month: curMonth,
        rows: list, total, cnt,
        cost_total: costTotal, profit_total: round2(total - costTotal)
      }
    });
  } catch (error: any) {
    console.error('大屏逐日收支错误:', error.message);
    res.status(500).json({ error: '获取逐日收支失败' });
  }
});

// 可视化大屏：产值明细「趋势」→ 单项目（或平台）按粒度聚合收入/支出/盈利
// granularity=month：本年度 1 月至当前月逐月；granularity=year：项目起始年至当前年逐年
router.get('/bigscreen/income-trend', authenticate, async (req, res) => {
  try {
    const granularity = String(req.query.granularity || 'month');
    if (granularity !== 'month' && granularity !== 'year') return res.status(400).json({ error: 'granularity 仅支持 month/year' });
    const isPlatform = String(req.query.is_platform || '') === '1';
    const pid = Number(req.query.project_id || 0);
    if (!isPlatform && !pid) return res.status(400).json({ error: 'project_id 或 is_platform 必填' });

    // 平台行按 platform 类型项目合并，与产值明细口径一致
    const join = `INNER JOIN projects p ON p.id = i.project_id${isPlatform ? ` AND p.project_type = 'platform'` : ''}`;
    const costJoin = `INNER JOIN projects p ON p.id = c.project_id${isPlatform ? ` AND p.project_type = 'platform'` : ''}`;
    const scope = isPlatform ? '' : 'AND i.project_id = ?';
    const costScope = isPlatform ? '' : 'AND c.project_id = ?';
    const scopeParams: any[] = isPlatform ? [] : [pid];

    let projectName = '平台收入';
    let projectCode = 'PLATFORM';
    let startDate: string | null = null;
    if (!isPlatform) {
      const proj: any = await query(`
        SELECT project_id, project_name, DATE_FORMAT(start_date, '%Y-%m-%d') AS start_date
        FROM projects WHERE id = ? LIMIT 1
      `, [pid]);
      if (!proj.length) return res.status(404).json({ error: '项目不存在' });
      projectName = proj[0].project_name;
      projectCode = proj[0].project_id;
      startDate = proj[0].start_date || null;
    }

    // 收入按归属月优先归期（与产值明细当月/当年口径一致）
    const monthExpr = `COALESCE(i.belong_month, DATE_FORMAT(i.income_date, '%Y-%m'))`;
    const cur: any = await query(`SELECT DATE_FORMAT(CURDATE(), '%Y-%m') AS cur_month, YEAR(CURDATE()) AS cur_year`);
    const curMonth: string = cur[0].cur_month;
    const curYear: string = String(cur[0].cur_year);

    // 首笔收入年 / 首笔支出年：按月算可切换年份范围，按年算起始年
    const firstIncome: any = await query(`
      SELECT MIN(LEFT(${monthExpr}, 4)) AS y FROM income_records i ${join}
      WHERE i.status = 'active' ${scope}
    `, scopeParams);
    const firstCost: any = await query(`
      SELECT MIN(DATE_FORMAT(c.cost_date, '%Y')) AS y FROM cost_records c ${costJoin}
      WHERE c.status = 'active' ${costScope}
    `, scopeParams);
    const firstCands = [firstIncome[0]?.y, firstCost[0]?.y, startDate ? startDate.slice(0, 4) : null]
      .filter(Boolean).map((v: any) => String(v)).sort();
    const minYear = firstCands.length ? firstCands[0] : curYear;

    let winStart: string;
    let winEnd: string;
    let trendYear: string | null = null;
    let minYearOut: string | null = null;
    let maxYearOut: string | null = null;
    const buckets: string[] = [];
    if (granularity === 'month') {
      // 按月：可按年份切换，默认当前年；当年逐月（项目开始月落在该年则从开始月起，当年截到当前月）
      trendYear = String(req.query.year || curYear);
      if (!/^\d{4}$/.test(trendYear)) return res.status(400).json({ error: 'year 格式应为 YYYY' });
      if (trendYear < minYear || trendYear > curYear) return res.status(400).json({ error: 'year 超出可查询年份范围' });
      minYearOut = minYear;
      maxYearOut = curYear;
      const yearStart = `${trendYear}-01`;
      const startMonth = startDate ? startDate.slice(0, 7) : null;
      winStart = startMonth && startMonth.slice(0, 4) === trendYear && startMonth > yearStart ? startMonth : yearStart;
      winEnd = trendYear === curYear ? curMonth : `${trendYear}-12`;
      let [yy, mm] = winStart.split('-').map(Number);
      while (true) {
        const key = `${yy}-${String(mm).padStart(2, '0')}`;
        if (key > winEnd) break;
        buckets.push(key);
        mm += 1;
        if (mm > 12) { mm = 1; yy += 1; }
      }
    } else {
      // 逐年：项目开始年 / 首笔收入年 / 首笔支出年 取最早，到当前年
      winStart = minYear > curYear ? curYear : minYear;
      winEnd = curYear;
      for (let yy = Number(winStart); yy <= Number(winEnd); yy++) buckets.push(String(yy));
    }

    const incRows: any = granularity === 'month'
      ? await query(`
          SELECT ${monthExpr} AS p, COUNT(*) AS cnt, SUM(i.amount) AS amount
          FROM income_records i ${join}
          WHERE i.status = 'active' AND ${monthExpr} BETWEEN ? AND ? ${scope}
          GROUP BY p ORDER BY p
        `, [winStart, winEnd, ...scopeParams])
      : await query(`
          SELECT LEFT(${monthExpr}, 4) AS p, COUNT(*) AS cnt, SUM(i.amount) AS amount
          FROM income_records i ${join}
          WHERE i.status = 'active' AND LEFT(${monthExpr}, 4) BETWEEN ? AND ? ${scope}
          GROUP BY p ORDER BY p
        `, [winStart, winEnd, ...scopeParams]);

    // 支出无归属月字段，按支出日期归期
    const costPeriod = granularity === 'month' ? `DATE_FORMAT(c.cost_date, '%Y-%m')` : `DATE_FORMAT(c.cost_date, '%Y')`;
    const costRows: any = await query(`
      SELECT ${costPeriod} AS p, SUM(c.amount) AS amount
      FROM cost_records c ${costJoin}
      WHERE c.status = 'active' AND ${costPeriod} BETWEEN ? AND ? ${costScope}
      GROUP BY p ORDER BY p
    `, [winStart, winEnd, ...scopeParams]);

    const incMap = new Map<string, any>(incRows.map((r: any) => [String(r.p), r]));
    const costMap = new Map<string, number>(costRows.map((r: any) => [String(r.p), Number(r.amount || 0)] as [string, number]));
    const round2 = (v: number) => Math.round(v * 100) / 100;
    let total = 0, costTotal = 0, cnt = 0;
    const list = buckets.map((b) => {
      const hit = incMap.get(b);
      const amount = round2(Number(hit?.amount || 0));
      const cost = round2(costMap.get(b) || 0);
      total = round2(total + amount);
      costTotal = round2(costTotal + cost);
      cnt += Number(hit?.cnt || 0);
      return { date: b, cnt: Number(hit?.cnt || 0), amount, cost, profit: round2(amount - cost) };
    });
    res.json({
      data: {
        project_id: isPlatform ? null : pid, project_code: projectCode, project_name: projectName,
        is_platform: isPlatform ? 1 : 0, granularity,
        year: trendYear, min_year: minYearOut, max_year: maxYearOut,
        start: winStart, end: winEnd, rows: list, total, cnt,
        cost_total: costTotal, profit_total: round2(total - costTotal)
      }
    });
  } catch (error: any) {
    console.error('大屏产值趋势错误:', error.message);
    res.status(500).json({ error: '获取产值趋势失败' });
  }
});

// 可视化大屏：项目月度收支盈利（开始月至今逐月，地图弹窗下钻）
router.get('/bigscreen/project-monthly', authenticate, async (req, res) => {
  try {
    const pid = Number(req.query.project_id || 0);
    if (!pid) return res.status(400).json({ error: 'project_id 必填' });
    const proj: any = await query(`
      SELECT id, project_id, project_name, DATE_FORMAT(start_date, '%Y-%m') AS start_month
      FROM projects WHERE id = ? LIMIT 1
    `, [pid]);
    if (!proj.length) return res.status(404).json({ error: '项目不存在' });
    const inc: any = await query(`
      SELECT COALESCE(belong_month, DATE_FORMAT(income_date, '%Y-%m')) AS ym, SUM(amount) AS amt
      FROM income_records WHERE status = 'active' AND project_id = ? GROUP BY ym
    `, [pid]);
    const cost: any = await query(`
      SELECT DATE_FORMAT(cost_date, '%Y-%m') AS ym, SUM(amount) AS amt
      FROM cost_records WHERE status = 'active' AND project_id = ? GROUP BY ym
    `, [pid]);
    const incMap = new Map<string, number>(inc.map((r: any) => [r.ym, Number(r.amt || 0)] as [string, number]));
    const costMap = new Map<string, number>(cost.filter((r: any) => r.ym).map((r: any) => [r.ym, Number(r.amt || 0)] as [string, number]));
    const cur: any = await query(`SELECT DATE_FORMAT(CURDATE(), '%Y-%m') AS ym`);
    const endMonth = cur[0].ym;
    // 起始月：项目开始日期 → 首笔收支记录月 → 当月（开始日期缺失的项目回退）
    const recordMonths = [...incMap.keys(), ...costMap.keys()].filter(Boolean).sort();
    let startMonth = proj[0].start_month || recordMonths[0] || endMonth;
    if (startMonth > endMonth) startMonth = endMonth;
    const rows: any[] = [];
    let [y, m] = startMonth.split('-').map(Number);
    const [ey, em] = endMonth.split('-').map(Number);
    while (y < ey || (y === ey && m <= em)) {
      const ym = `${y}-${String(m).padStart(2, '0')}`;
      const income = Math.round((incMap.get(ym) || 0) * 100) / 100;
      const cst = Math.round((costMap.get(ym) || 0) * 100) / 100;
      rows.push({ month: ym, income, cost: cst, profit: Math.round((income - cst) * 100) / 100 });
      m++; if (m > 12) { m = 1; y++; }
    }
    const totals = rows.reduce((s, r) => ({
      income: Math.round((s.income + r.income) * 100) / 100,
      cost: Math.round((s.cost + r.cost) * 100) / 100,
      profit: Math.round((s.profit + r.profit) * 100) / 100
    }), { income: 0, cost: 0, profit: 0 });
    res.json({ data: { project_id: proj[0].project_id, project_name: proj[0].project_name, start_month: startMonth, end_month: endMonth, rows, totals } });
  } catch (error: any) {
    console.error('大屏项目月度收支错误:', error.message);
    res.status(500).json({ error: '获取项目月度收支失败' });
  }
});

// 可视化大屏：资产条卡片点击下钻明细
// type: total | using | idle | maintenance | value | projects | personnel
router.get('/bigscreen/detail', authenticate, async (req, res) => {
  try {
    const type = String(req.query.type || 'total');
    let title = '';
    let columns: string[] = [];
    let rows: any = [];

    if (['total', 'using', 'idle', 'maintenance', 'rented', 'to_rent', 'duty', 'fault_repair', 'repair_waiting', 'scrapped'].includes(type)) {
      const statusMap: Record<string, string[]> = {
        using: ['使用正常'],
        duty: ['使用正常'],
        idle: ['闲置中'],
        maintenance: ['故障维修', '维修待件', '故障'],
        fault_repair: ['故障维修', '故障'],
        repair_waiting: ['维修待件'],
        scrapped: ['报废']
      };
      let where = '';
      let params: any[] = [];
      if (type === 'rented') {
        where = 'WHERE e.current_project_id IS NOT NULL';
      } else if (type === 'to_rent') {
        where = 'WHERE e.current_project_id IS NULL';
      } else if (type !== 'total') {
        where = `WHERE e.status IN (${statusMap[type].map(() => '?').join(',')})`;
        params = statusMap[type];
      }
      const titleMap: Record<string, string> = {
        total: '设备总数', rented: '在租设备', to_rent: '待租设备',
        using: '使用中', duty: '出勤设备', idle: '闲置设备',
        maintenance: '故障维修', fault_repair: '故障待修', repair_waiting: '维修待件',
        scrapped: '报废设备'
      };
      title = titleMap[type];
      columns = ['设备编号', '设备名称', '型号', '设备类型', '状态', '所属项目'];
      rows = await query(`
        SELECT e.equipment_id AS \`设备编号\`, e.equipment_name AS \`设备名称\`, e.model AS \`型号\`,
          COALESCE(t.type_name, '-') AS \`设备类型\`, e.status AS \`状态\`,
          COALESCE(p.project_name, '-') AS \`所属项目\`
        FROM equipment e
        LEFT JOIN equipment_types t ON e.equipment_type_id = t.id
        LEFT JOIN projects p ON e.current_project_id = p.id
        ${where}
        ORDER BY e.equipment_id ASC
      `, params);
    } else if (type === 'alert') {
      // 告警设备：闲置超 10 天 + 故障/维修待件超 5 天合并下钻，告警类型列区分口径
      title = '告警设备';
      columns = ['设备编号', '设备名称', '型号', '告警类型', '连续天数', '当前所在位置'];
      rows = await query(`
        SELECT e.equipment_id AS \`设备编号\`, e.equipment_name AS \`设备名称\`, COALESCE(e.model, '-') AS \`型号\`,
          '闲置告警' AS \`告警类型\`,
          DATEDIFF(CURDATE(), COALESCE(e.standby_start_date, e.status_update_date)) AS \`连续天数\`,
          COALESCE(NULLIF(e.location, ''), '-') AS \`当前所在位置\`
        FROM equipment e
        WHERE e.status = '闲置中' AND e.status_update_date IS NOT NULL
          AND DATEDIFF(CURDATE(), COALESCE(e.standby_start_date, e.status_update_date)) > 10
        UNION ALL
        SELECT e.equipment_id, e.equipment_name, COALESCE(e.model, '-'), '故障告警',
          DATEDIFF(CURDATE(), e.status_update_date), COALESCE(NULLIF(e.location, ''), '-')
        FROM equipment e
        WHERE e.status IN ('故障维修','故障','维修待件') AND e.status_update_date IS NOT NULL
          AND DATEDIFF(CURDATE(), e.status_update_date) > 5
        ORDER BY \`连续天数\` DESC, \`设备编号\` ASC
      `);
    } else if (type === 'value') {
      title = '设备总值';
      columns = ['设备编号', '设备名称', '型号', '设备类型', '状态', '购置日期', '原值 (Rp)', '月折旧 (Rp)'];
      rows = await query(`
        SELECT e.equipment_id AS \`设备编号\`, e.equipment_name AS \`设备名称\`, e.model AS \`型号\`,
          COALESCE(t.type_name, '-') AS \`设备类型\`, e.status AS \`状态\`,
          e.purchase_date AS \`购置日期\`,
          COALESCE(e.total_price, 0) AS \`原值 (Rp)\`,
          COALESCE(e.monthly_depreciation, 0) AS \`月折旧 (Rp)\`
        FROM equipment e
        LEFT JOIN equipment_types t ON e.equipment_type_id = t.id
        ORDER BY COALESCE(e.total_price, 0) DESC
      `);
    } else if (type === 'projects') {
      title = '项目总数';
      columns = ['项目编号', '项目名称', '所属岛屿', '项目地址', '状态', '设备数', '人员数'];
      rows = await query(`
        SELECT p.project_id AS \`项目编号\`, p.project_name AS \`项目名称\`, COALESCE(p.region, '-') AS \`所属岛屿\`,
          COALESCE(p.project_address, '-') AS \`项目地址\`,
          CASE p.status WHEN 1 THEN '进行中' WHEN 2 THEN '已完成' WHEN 3 THEN '已暂停' ELSE CAST(p.status AS CHAR) END AS \`状态\`,
          (SELECT COUNT(*) FROM project_equipment pe WHERE pe.project_id = p.id AND pe.status = 'active') AS \`设备数\`,
          (SELECT COUNT(*) FROM project_personnel pp WHERE pp.project_id = p.id AND pp.status = 'active') AS \`人员数\`
        FROM projects p
        WHERE p.project_type = 'sub'
        ORDER BY p.id
      `);
    } else if (type === 'personnel') {
      title = '人员总数';
      columns = ['工号', '姓名', '部门', '职位', '联系电话'];
      rows = await query(`
        SELECT COALESCE(employee_id, '-') AS \`工号\`, name AS \`姓名\`,
          COALESCE(department, '-') AS \`部门\`,
          COALESCE(position, '-') AS \`职位\`,
          COALESCE(phone, '-') AS \`联系电话\`
        FROM personnel
        ORDER BY id
      `);
    } else {
      return res.status(400).json({ error: '不支持的明细类型' });
    }

    res.json({ data: { type, title, columns, rows } });
  } catch (error: any) {
    console.error('大屏明细错误:', error.message);
    res.status(500).json({ error: '获取明细失败' });
  }
});

export default router;
