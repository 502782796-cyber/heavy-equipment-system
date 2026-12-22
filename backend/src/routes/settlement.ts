import { Router, Request } from 'express';
import { query } from '../config/database';
import pool from '../config/database';
import { authenticate, AuthRequest } from '../middleware/auth';
import { logOperation } from '../middleware/operationLogger';

const router = Router();

// 解析当前用户可访问的子项目 ID 列表
// 返回 null 表示不受限（管理员账号）；返回数组表示仅限这些项目（人员账号）
async function getAccessibleProjectIds(user: any): Promise<number[] | null> {
  if (user?.user_type !== 'personnel') return null;

  const personnelId = Number(user.personnel_id ?? user.id);
  if (!personnelId) return [];

  // 两种归属关系：project_personnel 关联表（在岗）或 personnel.project_id 直属字段
  const rows: any = await query(`
    SELECT DISTINCT p.id
    FROM projects p
    LEFT JOIN project_personnel pp
      ON pp.project_id = p.id AND pp.personnel_id = ? AND pp.status = 'active'
    LEFT JOIN personnel pe
      ON pe.id = ? AND pe.project_id = p.id
    WHERE p.project_type = 'sub' AND p.status = 1
      AND (pp.id IS NOT NULL OR pe.id IS NOT NULL)
  `, [personnelId, personnelId]);

  return rows.map((r: any) => Number(r.id));
}

// 校验当前用户是否有权访问指定项目
async function hasProjectAccess(user: any, projectId: any): Promise<boolean> {
  const ids = await getAccessibleProjectIds(user);
  if (ids === null) return true;
  return ids.includes(Number(projectId));
}

// 计入工时/工作量的状态（字典「使用正常」；旧数据 normal 兼容），其余状态视为未工作
const WORKING_STATUS = `IN ('使用正常', 'normal')`;

const round2 = (v: number) => Math.round(v * 100) / 100;

// 按项目计价规则计算金额（与月度汇总同口径）：
// 计时—未超起步工时按比例折算，超出后起步价 + 超时单价；按吨/方—单价 × 总量
type Pricing = { baseHours: number; basePrice: number; overtimeRate: number; unitPrice: number };

function calcSettleAmount(rentalMode: string, hours: number, qty: number, pricing: Pricing): number {
  if (rentalMode === 'time') {
    if (hours <= 0) return 0;
    if (hours <= pricing.baseHours) return round2((pricing.basePrice / pricing.baseHours) * hours);
    return round2(pricing.basePrice + (hours - pricing.baseHours) * pricing.overtimeRate);
  }
  return round2(qty * pricing.unitPrice);
}

// 解析结算区间（YYYY-MM-DD），校验合法性与最大跨度
function parsePeriod(
  startRaw: any,
  endRaw: any
): { start: string; end: string; days: number } | { error: string } {
  const start = String(startRaw || '');
  const end = String(endRaw || '');
  const re = /^\d{4}-\d{2}-\d{2}$/;
  if (!re.test(start) || !re.test(end)) return { error: '日期格式应为 YYYY-MM-DD' };

  const toDate = (s: string) => {
    const [y, m, d] = s.split('-').map(Number);
    const dt = new Date(y, m - 1, d);
    if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) return null;
    return dt;
  };
  const s = toDate(start);
  const e = toDate(end);
  if (!s || !e) return { error: '日期无效' };
  if (s > e) return { error: '开始日期不能晚于结束日期' };

  const days = Math.round((e.getTime() - s.getTime()) / 86400000) + 1;
  if (days > 366) return { error: '结算区间最长 366 天' };
  if (end > todayStr()) return { error: '结束日期不能晚于今天' };
  return { start, end, days };
}

// ---------- 结算区间工具（未结算起点 / 结算单归档） ----------
const pad2 = (n: number) => String(n).padStart(2, '0');
const fmtDate = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const todayStr = () => fmtDate(new Date());

function addDays(s: string, n: number): string {
  const [y, m, d] = s.split('-').map(Number);
  return fmtDate(new Date(y, m - 1, d + n));
}

function diffDays(a: string, b: string): number {
  const [y1, m1, d1] = a.split('-').map(Number);
  const [y2, m2, d2] = b.split('-').map(Number);
  return Math.round((new Date(y2, m2 - 1, d2).getTime() - new Date(y1, m1 - 1, d1).getTime()) / 86400000);
}

type ProjectRow = {
  id: number;
  project_name: string;
  rental_mode: string;
  base_hours: any;
  base_price: any;
  overtime_rate: any;
  unit_price: any;
};

async function loadProjectPricing(projectId: any): Promise<ProjectRow | null> {
  const rows: any = await query(
    'SELECT id, project_name, rental_mode, base_hours, base_price, overtime_rate, unit_price FROM projects WHERE id = ?',
    [projectId]
  );
  return rows.length ? (rows[0] as ProjectRow) : null;
}

// 区间聚合：行按设备，金额按区间总工时/总工作量一次性套用项目计价公式（起步价不按月重置）
async function aggregateRange(
  projectId: any,
  period: { start: string; end: string; days: number },
  project: ProjectRow
) {
  const rentalMode = project.rental_mode || 'time';
  const pricing: Pricing = {
    baseHours: parseFloat(project.base_hours) || 200,
    basePrice: parseFloat(project.base_price) || 0,
    overtimeRate: parseFloat(project.overtime_rate) || 0,
    unitPrice: parseFloat(project.unit_price) || 0
  };

  const summary: any = await query(`
    SELECT ps.equipment_id,
           e.equipment_id AS equipment_code,
           e.model,
           t.type_name AS equipment_type_name,
           e.tonnage AS specification,
           MAX(ps.rental_mode) AS rental_mode,
           SUM(CASE WHEN ps.equipment_status ${WORKING_STATUS} THEN COALESCE(ps.work_hours, 0) ELSE 0 END) AS total_hours,
           SUM(CASE WHEN ps.equipment_status ${WORKING_STATUS} THEN COALESCE(ps.work_quantity, 0) ELSE 0 END) AS total_quantity,
           COUNT(*) AS days_count,
           SUM(CASE WHEN ps.equipment_status NOT ${WORKING_STATUS} THEN 1 ELSE 0 END) AS maintenance_days
    FROM project_settlement ps
    INNER JOIN equipment e ON ps.equipment_id = e.id
    LEFT JOIN equipment_types t ON e.equipment_type_id = t.id
    WHERE ps.project_id = ? AND ps.settlement_date BETWEEN ? AND ?
    GROUP BY ps.equipment_id, e.equipment_id, e.model, t.type_name, e.tonnage
    ORDER BY e.equipment_id ASC
  `, [projectId, period.start, period.end]);

  const rows: any[] = (summary as any[]).map((s: any) => {
    const hours = round2(Number(s.total_hours) || 0);
    const qty = round2(Number(s.total_quantity) || 0);
    return {
      equipment_id: s.equipment_id,
      equipment_code: s.equipment_code,
      model: s.model,
      equipment_type_name: s.equipment_type_name,
      specification: s.specification,
      rental_mode: s.rental_mode,
      total_hours: hours,
      total_quantity: qty,
      days_count: Number(s.days_count) || 0,
      maintenance_days: Number(s.maintenance_days) || 0,
      total_amount: calcSettleAmount(rentalMode, hours, qty, pricing)
    };
  });

  // 逐月分解只给用量，不给金额：整段一次计价，按月拆金额会造成起步价重复
  const monthly: any = await query(`
    SELECT DATE_FORMAT(settlement_date, '%Y-%m') AS month,
           SUM(CASE WHEN equipment_status ${WORKING_STATUS} THEN COALESCE(work_hours, 0) ELSE 0 END) AS hours,
           SUM(CASE WHEN equipment_status ${WORKING_STATUS} THEN COALESCE(work_quantity, 0) ELSE 0 END) AS qty,
           COUNT(DISTINCT settlement_date) AS days,
           SUM(CASE WHEN equipment_status NOT ${WORKING_STATUS} THEN 1 ELSE 0 END) AS maintenance_days
    FROM project_settlement
    WHERE project_id = ? AND settlement_date BETWEEN ? AND ?
    GROUP BY month
    ORDER BY month ASC
  `, [projectId, period.start, period.end]);

  return {
    rows,
    monthly: (monthly as any[]).map((r: any) => ({
      month: r.month,
      total_hours: round2(Number(r.hours) || 0),
      total_quantity: round2(Number(r.qty) || 0),
      days: Number(r.days) || 0,
      maintenance_days: Number(r.maintenance_days) || 0
    })),
    rental_mode: rentalMode,
    grand_total: round2(rows.reduce((sum: number, r: any) => sum + r.total_amount, 0)),
    total_hours: round2(rows.reduce((sum: number, r: any) => sum + r.total_hours, 0)),
    total_quantity: round2(rows.reduce((sum: number, r: any) => sum + r.total_quantity, 0))
  };
}

// 获取子项目列表（只返回子项目，带租赁模式；人员账号仅返回其所属项目）
router.get('/projects', authenticate, async (req, res) => {
  try {
    const accessibleIds = await getAccessibleProjectIds((req as AuthRequest).user);

    // 人员账号且无任何所属项目
    if (accessibleIds !== null && accessibleIds.length === 0) {
      return res.json({ data: [] });
    }

    let sql = `
      SELECT p.id, p.project_id, p.project_name, p.rental_mode
      FROM projects p
      WHERE p.project_type = 'sub' AND p.status = 1
    `;
    const params: any[] = [];

    if (accessibleIds !== null) {
      sql += ` AND p.id IN (${accessibleIds.map(() => '?').join(',')})`;
      params.push(...accessibleIds);
    }

    sql += ' ORDER BY p.created_at DESC';

    const projects: any = await query(sql, params);
    res.json({ data: projects });
  } catch (error) {
    console.error('获取项目列表错误:', error);
    res.status(500).json({ error: '获取项目列表失败' });
  }
});

// 获取指定项目在指定日期的设备列表（含已填报数据）
router.get('/equipment', authenticate, async (req, res) => {
  try {
    const { project_id, date } = req.query;
    if (!project_id || !date) {
      return res.status(400).json({ error: '请选择项目和日期' });
    }

    if (!await hasProjectAccess((req as AuthRequest).user, project_id)) {
      return res.status(403).json({ error: '无权访问该项目' });
    }

    // 获取项目在用的设备
    const equipmentList: any = await query(`
      SELECT 
        e.id,
        e.equipment_id as equipment_code,
        e.model,
        t.type_name as equipment_type_name,
        e.tonnage as specification,
        e.status as equipment_status,
        pe.checkin_time
      FROM project_equipment pe
      INNER JOIN equipment e ON pe.equipment_id = e.id
      LEFT JOIN equipment_types t ON e.equipment_type_id = t.id
      WHERE pe.project_id = ? AND pe.status = 'active'
      ORDER BY e.equipment_id ASC
    `, [project_id]);

    // 获取该日期的结算记录
    const settlementMap: any = await query(`
      SELECT equipment_id, work_hours, work_quantity, equipment_status, remarks, submitted
      FROM project_settlement
      WHERE project_id = ? AND settlement_date = ?
    `, [project_id, date]);

    const settlementDict: Record<number, any> = {};
    settlementMap.forEach((s: any) => {
      settlementDict[s.equipment_id] = s;
    });

    // 合并数据
    const result = equipmentList.map((eq: any) => {
      // 优先取已填报的结算状态，没有则取设备实际状态
      let status = settlementDict[eq.id]?.equipment_status ?? eq.equipment_status;
      // 兼容旧数据：normal/旧格式 → 新格式
      if (status === 'normal') status = '使用正常';
      if (status === 'maintenance') status = '故障维修';
      return {
        equipment_id: eq.id,
        equipment_code: eq.equipment_code,
        model: eq.model,
        equipment_type_name: eq.equipment_type_name,
        specification: eq.specification,
        equipment_status: eq.equipment_status,
        work_hours: settlementDict[eq.id]?.work_hours ?? null,
        work_quantity: settlementDict[eq.id]?.work_quantity ?? null,
        settlement_status: status,
        remarks: settlementDict[eq.id]?.remarks ?? '',
        submitted: settlementDict[eq.id]?.submitted ?? 0
      };
    });

    res.json({ data: result });
  } catch (error) {
    console.error('获取设备列表错误:', error);
    res.status(500).json({ error: '获取设备列表失败' });
  }
});

// 获取项目租赁模式
router.get('/project-mode', authenticate, async (req, res) => {
  try {
    const { project_id } = req.query;
    if (!project_id) {
      return res.status(400).json({ error: '请选择项目' });
    }
    if (!await hasProjectAccess((req as AuthRequest).user, project_id)) {
      return res.status(403).json({ error: '无权访问该项目' });
    }
    const project: any = await query(
      `SELECT id, project_name, rental_mode, base_hours, base_price, overtime_rate, unit_price,
              DATE_FORMAT(start_date, '%Y-%m-%d') AS start_date
       FROM projects WHERE id = ?`,
      [project_id]
    );
    if (project.length === 0) {
      return res.status(404).json({ error: '项目不存在' });
    }
    res.json({ data: project[0] });
  } catch (error) {
    console.error('获取项目租赁模式错误:', error);
    res.status(500).json({ error: '获取项目信息失败' });
  }
});

// 当日产值：单日按设备套用项目计价公式（与月度/区间同口径），仅统计已提交记录金额
router.get('/day-summary', authenticate, async (req, res) => {
  try {
    const { project_id, date } = req.query;
    if (!project_id || !/^\d{4}-\d{2}-\d{2}$/.test(String(date || ''))) {
      return res.status(400).json({ error: '请选择项目和日期' });
    }
    if (String(date) > todayStr()) {
      return res.status(400).json({ error: '不能查询未来日期的产值' });
    }
    if (!await hasProjectAccess((req as AuthRequest).user, project_id)) {
      return res.status(403).json({ error: '无权访问该项目' });
    }
    const project = await loadProjectPricing(project_id);
    if (!project) {
      return res.status(404).json({ error: '项目不存在' });
    }
    const rentalMode = project.rental_mode || 'time';
    const pricing: Pricing = {
      baseHours: parseFloat(project.base_hours) || 200,
      basePrice: parseFloat(project.base_price) || 0,
      overtimeRate: parseFloat(project.overtime_rate) || 0,
      unitPrice: parseFloat(project.unit_price) || 0
    };

    const rows: any = await query(`
      SELECT ps.equipment_id, e.equipment_id AS equipment_code, e.model, ps.equipment_status,
             ps.work_hours, ps.work_quantity, ps.submitted
      FROM project_settlement ps
      INNER JOIN equipment e ON ps.equipment_id = e.id
      WHERE ps.project_id = ? AND ps.settlement_date = ?
      ORDER BY e.equipment_id ASC
    `, [project_id, date]);

    const data = (rows as any[]).map((r: any) => {
      const working = r.equipment_status === '使用正常' || r.equipment_status === 'normal';
      const hours = working ? Number(r.work_hours) || 0 : 0;
      const qty = working ? Number(r.work_quantity) || 0 : 0;
      return {
        equipment_id: r.equipment_id,
        equipment_code: r.equipment_code,
        model: r.model,
        equipment_status: r.equipment_status,
        work_hours: r.work_hours === null ? null : Number(r.work_hours),
        work_quantity: r.work_quantity === null ? null : Number(r.work_quantity),
        submitted: Number(r.submitted) || 0,
        amount: calcSettleAmount(rentalMode, hours, qty, pricing)
      };
    });

    res.json({
      data,
      grand_total: round2(data.filter((r: any) => r.submitted === 1).reduce((s: number, r: any) => s + r.amount, 0)),
      rental_mode: rentalMode,
      date
    });
  } catch (error) {
    console.error('获取当日产值错误:', error);
    res.status(500).json({ error: '获取当日产值失败' });
  }
});

// 批量提交结算数据
router.post('/submit', authenticate, async (req: Request, res) => {
  try {
    const { project_id, date, records } = req.body;

    if (!project_id || !date || !Array.isArray(records) || records.length === 0) {
      return res.status(400).json({ error: '参数不完整' });
    }
    if (String(date) > todayStr()) {
      return res.status(400).json({ error: '不能填报未来日期的工作情况' });
    }

    if (!await hasProjectAccess((req as AuthRequest).user, project_id)) {
      return res.status(403).json({ error: '无权提交该项目的结算数据' });
    }

    // 获取项目租赁模式
    const project: any = await query(
      'SELECT project_name, rental_mode FROM projects WHERE id = ?',
      [project_id]
    );
    if (project.length === 0) {
      return res.status(404).json({ error: '项目不存在' });
    }

    const rentalMode = project[0].rental_mode || 'time';

    // 校验：使用正常状态的必须填写工时/工作量
    for (const r of records) {
      if (r.settlement_status === '使用正常') {
        if (rentalMode === 'time' && (!r.work_hours || r.work_hours <= 0)) {
          return res.status(400).json({ error: `设备 ${r.equipment_code} 请填写工作小时数（或设为维修状态）` });
        }
        if (rentalMode === 'time' && Number(r.work_hours) > 24) {
          return res.status(400).json({ error: `设备 ${r.equipment_code} 每天工作小时数不能超过24小时` });
        }
        if ((rentalMode === 'ton' || rentalMode === 'square') && (!r.work_quantity || r.work_quantity <= 0)) {
          return res.status(400).json({ error: `设备 ${r.equipment_code} 请填写工作量（或设为维修状态）` });
        }
      }
    }

    // 状态取值以「系统管理 → 字典管理」的设备状态为准，此处不再限制具体状态

    // 事务：批量 upsert + 同步设备状态
    const connection = await pool.getConnection();
    await connection.beginTransaction();

    try {
      for (const r of records) {
        await connection.query(`
          INSERT INTO project_settlement 
            (project_id, equipment_id, settlement_date, rental_mode, work_hours, work_quantity, equipment_status, remarks, submitted)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)
          ON DUPLICATE KEY UPDATE
            rental_mode = VALUES(rental_mode),
            work_hours = VALUES(work_hours),
            work_quantity = VALUES(work_quantity),
            equipment_status = VALUES(equipment_status),
            remarks = VALUES(remarks),
            submitted = 1,
            updated_at = CURRENT_TIMESTAMP
        `, [
          project_id,
          r.equipment_id,
          date,
          rentalMode,
          r.work_hours || null,
          r.work_quantity || null,
          r.settlement_status || 'normal',
          r.remarks || ''
        ]);

        // 同步回设备档案的状态
        const newStatus = r.settlement_status;
        if (newStatus) {
          await connection.query(
            'UPDATE equipment SET status = ?, status_update_date = ? WHERE id = ?',
            [newStatus, date, r.equipment_id]
          );
        }
      }

      await connection.commit();
    } catch (err) {
      await connection.rollback();
      throw err;
    } finally {
      connection.release();
    }

    // 记录操作日志
    await logOperation(req, {
      operation_type: 'create',
      table_name: 'project_settlement',
      record_id: project_id,
      new_data: { project_id, date, records_count: records.length }
    });

    res.json({ message: `成功提交 ${records.length} 条结算记录` });
  } catch (error: any) {
    console.error('提交结算错误:', error.message);
    res.status(500).json({ error: '提交失败' });
  }
});

// 获取已填报日期列表（用于日历标记）
router.get('/submitted-dates', authenticate, async (req, res) => {
  try {
    const { project_id } = req.query;
    if (!project_id) {
      return res.status(400).json({ error: '请选择项目' });
    }

    if (!await hasProjectAccess((req as AuthRequest).user, project_id)) {
      return res.status(403).json({ error: '无权访问该项目' });
    }

    const dates: any = await query(`
      SELECT DISTINCT settlement_date
      FROM project_settlement
      WHERE project_id = ? AND submitted = 1 AND settlement_date <= CURDATE()
      ORDER BY settlement_date DESC
    `, [project_id]);

    res.json({ data: dates.map((d: any) => d.settlement_date) });
  } catch (error) {
    console.error('获取已填报日期错误:', error);
    res.status(500).json({ error: '获取已填报日期失败' });
  }
});

// 获取月度汇总统计
router.get('/monthly-summary', authenticate, async (req, res) => {
  try {
    const { project_id, year, month } = req.query;
    if (!project_id || !year || !month) {
      return res.status(400).json({ error: '请选择项目和月份' });
    }

    if (!await hasProjectAccess((req as AuthRequest).user, project_id)) {
      return res.status(403).json({ error: '无权访问该项目' });
    }

    // 获取项目租赁模式 + 计价信息
    const project: any = await query(
      'SELECT rental_mode, base_hours, base_price, overtime_rate, unit_price FROM projects WHERE id = ?',
      [project_id]
    );
    if (project.length === 0) {
      return res.status(404).json({ error: '项目不存在' });
    }
    const rentalMode = project[0].rental_mode || 'time';
    const baseHours = parseFloat(project[0].base_hours) || 200;
    const basePrice = parseFloat(project[0].base_price) || 0;
    const overtimeRate = parseFloat(project[0].overtime_rate) || 0;
    const unitPrice = parseFloat(project[0].unit_price) || 0;

    // 按月汇总每个设备的总量
    const summary: any = await query(`
      SELECT
        ps.equipment_id,
        e.equipment_id as equipment_code,
        e.model,
        t.type_name as equipment_type_name,
        e.tonnage as specification,
        MAX(ps.rental_mode) as rental_mode,
        SUM(CASE WHEN ps.equipment_status ${WORKING_STATUS} THEN ps.work_hours ELSE 0 END) as total_hours,
        SUM(CASE WHEN ps.equipment_status ${WORKING_STATUS} THEN ps.work_quantity ELSE 0 END) as total_quantity,
        COUNT(*) as days_count,
        SUM(CASE WHEN ps.equipment_status NOT ${WORKING_STATUS} THEN 1 ELSE 0 END) as maintenance_days
      FROM project_settlement ps
      INNER JOIN equipment e ON ps.equipment_id = e.id
      LEFT JOIN equipment_types t ON e.equipment_type_id = t.id
      WHERE ps.project_id = ?
        AND YEAR(ps.settlement_date) = ?
        AND MONTH(ps.settlement_date) = ?
        AND ps.settlement_date <= CURDATE()
      GROUP BY ps.equipment_id, e.equipment_id, e.model, t.type_name, e.tonnage
      ORDER BY e.equipment_id ASC
    `, [project_id, year, month]);

    // 按项目计价规则计算每台设备的金额
    const result = summary.map((s: any) => {
      let totalAmount = 0;

      if (rentalMode === 'time') {
        const totalHours = s.total_hours ? Number(s.total_hours) : 0;
        if (totalHours <= baseHours && totalHours > 0) {
          // 未达起步总时间：(起步总价 / 起步总时间) × 使用时间
          totalAmount = Math.round((basePrice / baseHours) * totalHours * 100) / 100;
        } else if (totalHours > baseHours) {
          // 超过起步总时间：起步价 + (总时长 - 起步时长) × 加班单价
          totalAmount = basePrice + (totalHours - baseHours) * overtimeRate;
        } else {
          totalAmount = 0;
        }
      } else {
        // 按吨/方计价：单价 × 总量
        const totalQty = s.total_quantity ? Number(s.total_quantity) : 0;
        totalAmount = totalQty * unitPrice;
      }

      return {
        equipment_id: s.equipment_id,
        equipment_code: s.equipment_code,
        model: s.model,
        equipment_type_name: s.equipment_type_name,
        specification: s.specification,
        rental_mode: s.rental_mode,
        total_hours: s.total_hours ? Number(s.total_hours) : 0,
        total_quantity: s.total_quantity ? Number(s.total_quantity) : 0,
        days_count: s.days_count,
        maintenance_days: s.maintenance_days,
        total_amount: totalAmount
      };
    });

    const grandTotal = result.reduce((sum: number, item: any) => sum + item.total_amount, 0);

    res.json({ data: result, grand_total: grandTotal, rental_mode: rentalMode });
  } catch (error) {
    console.error('获取月度汇总错误:', error);
    res.status(500).json({ error: '获取月度汇总失败' });
  }
});

// 当月每日填报状态（日历标记 + 填报进度）
router.get('/month-status', authenticate, async (req, res) => {
  try {
    const { project_id, year, month } = req.query;
    const y = Number(year);
    const m = Number(month);
    if (!project_id || !/^\d{4}$/.test(String(year)) || !(m >= 1 && m <= 12)) {
      return res.status(400).json({ error: '请选择项目和月份' });
    }

    if (!await hasProjectAccess((req as AuthRequest).user, project_id)) {
      return res.status(403).json({ error: '无权访问该项目' });
    }

    const pad = (n: number) => String(n).padStart(2, '0');
    const daysInMonth = new Date(y, m, 0).getDate();
    const firstDay = `${y}-${pad(m)}-01`;
    const lastDay = `${y}-${pad(m)}-${pad(daysInMonth)}`;

    const rows: any = await query(`
      SELECT DATE_FORMAT(settlement_date, '%Y-%m-%d') AS d,
             COUNT(*) AS records,
             SUM(CASE WHEN submitted = 1 THEN 1 ELSE 0 END) AS submitted,
             SUM(CASE WHEN equipment_status ${WORKING_STATUS} THEN COALESCE(work_hours, 0) ELSE 0 END) AS hours,
             SUM(CASE WHEN equipment_status ${WORKING_STATUS} THEN COALESCE(work_quantity, 0) ELSE 0 END) AS qty
      FROM project_settlement
      WHERE project_id = ? AND settlement_date BETWEEN ? AND ? AND settlement_date <= CURDATE()
      GROUP BY d
      ORDER BY d ASC
    `, [project_id, firstDay, lastDay]);

    res.json({
      data: rows.map((r: any) => ({
        date: r.d,
        records: Number(r.records) || 0,
        submitted: Number(r.submitted) || 0,
        work_hours: round2(Number(r.hours) || 0),
        work_quantity: round2(Number(r.qty) || 0)
      })),
      month: `${y}-${pad(m)}`,
      days: daysInMonth
    });
  } catch (error) {
    console.error('获取当月填报状态错误:', error);
    res.status(500).json({ error: '获取当月填报状态失败' });
  }
});

// 结算区间汇总（支持跨月）：行按设备，金额按区间总量一次性套用项目计价公式，
// 起步工时/起步价只在整段计算一次，避免按月重复计入
router.get('/range-summary', authenticate, async (req, res) => {
  try {
    const { project_id, start_date, end_date } = req.query;
    if (!project_id) {
      return res.status(400).json({ error: '请选择项目' });
    }
    const period = parsePeriod(start_date, end_date);
    if ('error' in period) {
      return res.status(400).json({ error: period.error });
    }

    if (!await hasProjectAccess((req as AuthRequest).user, project_id)) {
      return res.status(403).json({ error: '无权访问该项目' });
    }

    const project = await loadProjectPricing(project_id);
    if (!project) {
      return res.status(404).json({ error: '项目不存在' });
    }

    const agg = await aggregateRange(project_id, period, project);

    res.json({
      data: agg.rows,
      monthly: agg.monthly,
      period: { start_date: period.start, end_date: period.end, days: period.days },
      project,
      rental_mode: agg.rental_mode,
      grand_total: agg.grand_total,
      total_hours: agg.total_hours,
      total_quantity: agg.total_quantity
    });
  } catch (error) {
    console.error('获取区间汇总错误:', error);
    res.status(500).json({ error: '获取区间汇总失败' });
  }
});

// 结算区间逐日明细（页面区间明细 + 结算报告明细页）
router.get('/daily-detail', authenticate, async (req, res) => {
  try {
    const { project_id, start_date, end_date } = req.query;
    if (!project_id) {
      return res.status(400).json({ error: '请选择项目' });
    }
    const period = parsePeriod(start_date, end_date);
    if ('error' in period) {
      return res.status(400).json({ error: period.error });
    }

    if (!await hasProjectAccess((req as AuthRequest).user, project_id)) {
      return res.status(403).json({ error: '无权访问该项目' });
    }

    const rows: any = await query(`
      SELECT DATE_FORMAT(s.settlement_date, '%Y-%m-%d') AS d,
             e.equipment_id AS equipment_code,
             e.model,
             s.equipment_status,
             s.work_hours,
             s.work_quantity,
             s.remarks,
             s.submitted
      FROM project_settlement s
      INNER JOIN equipment e ON s.equipment_id = e.id
      WHERE s.project_id = ? AND s.settlement_date BETWEEN ? AND ?
      ORDER BY s.settlement_date ASC, e.equipment_id ASC
    `, [project_id, period.start, period.end]);

    res.json({
      data: rows.map((r: any) => ({
        date: r.d,
        equipment_code: r.equipment_code,
        model: r.model,
        equipment_status: r.equipment_status,
        work_hours: r.work_hours === null ? null : Number(r.work_hours),
        work_quantity: r.work_quantity === null ? null : Number(r.work_quantity),
        remarks: r.remarks || '',
        submitted: Number(r.submitted) || 0
      })),
      period: { start_date: period.start, end_date: period.end, days: period.days }
    });
  } catch (error) {
    console.error('获取逐日明细错误:', error);
    res.status(500).json({ error: '获取逐日明细失败' });
  }
});

// 未结算区间：起点 = 上一张结算单截止日的次日（从未结算过则取项目最早填报日），截止到今天
router.get('/pending-period', authenticate, async (req, res) => {
  try {
    const { project_id } = req.query;
    if (!project_id) {
      return res.status(400).json({ error: '请选择项目' });
    }

    if (!await hasProjectAccess((req as AuthRequest).user, project_id)) {
      return res.status(403).json({ error: '无权访问该项目' });
    }

    const project = await loadProjectPricing(project_id);
    if (!project) {
      return res.status(404).json({ error: '项目不存在' });
    }

    // 已归档结算单的截止日（取最大值）
    const lastRows: any = await query(`
      SELECT DATE_FORMAT(MAX(period_end), '%Y-%m-%d') AS last_end, COUNT(*) AS reports
      FROM settlement_reports WHERE project_id = ?
    `, [project_id]);
    const lastSettledEnd: string | null = lastRows[0]?.last_end || null;
    const reportCount = Number(lastRows[0]?.reports) || 0;

    // 项目最早填报日（从未结算过时的起点）
    const firstRows: any = await query(`
      SELECT DATE_FORMAT(MIN(settlement_date), '%Y-%m-%d') AS first_date
      FROM project_settlement WHERE project_id = ?
    `, [project_id]);
    const firstRecordDate: string | null = firstRows[0]?.first_date || null;

    const end = todayStr();
    let startDate: string | null = null;
    if (lastSettledEnd) startDate = addDays(lastSettledEnd, 1);
    else if (firstRecordDate) startDate = firstRecordDate;

    // 未结算天数（含首尾）；起点晚于今天说明已结算完
    let unsettledDays = 0;
    let hasData = false;
    const settledUp = !!(lastSettledEnd && (!startDate || startDate > end));
    if (startDate && startDate <= end) {
      unsettledDays = diffDays(startDate, end) + 1;
      const cnt: any = await query(`
        SELECT COUNT(*) AS c FROM project_settlement
        WHERE project_id = ? AND settlement_date BETWEEN ? AND ?
      `, [project_id, startDate, end]);
      hasData = Number(cnt[0]?.c) > 0;
    }

    res.json({
      data: {
        start_date: startDate,
        end_date: end,
        unsettled_days: unsettledDays,
        last_settled_end: lastSettledEnd,
        first_record_date: firstRecordDate,
        report_count: reportCount,
        has_data: hasData,
        settled_up: settledUp
      },
      project: { id: project.id, project_name: project.project_name, rental_mode: project.rental_mode }
    });
  } catch (error) {
    console.error('获取未结算区间错误:', error);
    res.status(500).json({ error: '获取未结算区间失败' });
  }
});

// 归档结算单：金额由服务端按区间总用量重算，写入后未结算起点自动推进到 period_end 次日
router.post('/reports', authenticate, async (req, res) => {
  try {
    const { project_id, period_start, period_end, ppn_rate, pph_rate, customer, file_name } = req.body || {};
    if (!project_id) {
      return res.status(400).json({ error: '请选择项目' });
    }
    const period = parsePeriod(period_start, period_end);
    if ('error' in period) {
      return res.status(400).json({ error: period.error });
    }

    if (!await hasProjectAccess((req as AuthRequest).user, project_id)) {
      return res.status(403).json({ error: '无权访问该项目' });
    }

    const project = await loadProjectPricing(project_id);
    if (!project) {
      return res.status(404).json({ error: '项目不存在' });
    }

    const agg = await aggregateRange(project_id, period, project);
    if (!agg.rows.length) {
      return res.status(400).json({ error: '该区间没有结算数据' });
    }

    const ppnRate = Math.max(0, Number(ppn_rate) || 0);
    const pphRate = Math.max(0, Number(pph_rate) || 0);
    const subtotal = agg.grand_total;
    const totalAmount = round2(subtotal + (subtotal * ppnRate) / 100 - (subtotal * pphRate) / 100);
    const userId = (req as AuthRequest).user?.id ?? null;

    await query(`
      INSERT INTO settlement_reports
        (project_id, period_start, period_end, days, total_hours, total_quantity, subtotal, ppn_rate, pph_rate, total_amount, customer, file_name, created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE
        days = VALUES(days),
        total_hours = VALUES(total_hours),
        total_quantity = VALUES(total_quantity),
        subtotal = VALUES(subtotal),
        ppn_rate = VALUES(ppn_rate),
        pph_rate = VALUES(pph_rate),
        total_amount = VALUES(total_amount),
        customer = VALUES(customer),
        file_name = VALUES(file_name)
    `, [
      project_id, period.start, period.end, period.days,
      agg.total_hours, agg.total_quantity, subtotal, ppnRate, pphRate, totalAmount,
      customer || null, file_name || null, userId
    ]);

    const saved: any = await query(`
      SELECT id, DATE_FORMAT(period_start, '%Y-%m-%d') AS period_start,
             DATE_FORMAT(period_end, '%Y-%m-%d') AS period_end, days,
             total_hours, total_quantity, subtotal, ppn_rate, pph_rate, total_amount,
             customer, file_name, DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at
      FROM settlement_reports
      WHERE project_id = ? AND period_start = ? AND period_end = ?
    `, [project_id, period.start, period.end]);

    await logOperation(req, {
      operation_type: 'create',
      table_name: 'settlement_reports',
      record_id: saved[0]?.id ?? 0,
      new_data: {
        project_id,
        period_start: period.start,
        period_end: period.end,
        total_amount: totalAmount
      }
    });

    res.json({ data: saved[0] || null, message: '结算单已归档' });
  } catch (error: any) {
    console.error('归档结算单错误:', error.message);
    res.status(500).json({ error: '归档结算单失败' });
  }
});

// 历史结算单（最近 N 张）
router.get('/reports', authenticate, async (req, res) => {
  try {
    const { project_id, limit } = req.query;
    if (!project_id) {
      return res.status(400).json({ error: '请选择项目' });
    }

    if (!await hasProjectAccess((req as AuthRequest).user, project_id)) {
      return res.status(403).json({ error: '无权访问该项目' });
    }

    const n = Math.min(Math.max(Number(limit) || 10, 1), 50);
    const rows: any = await query(`
      SELECT id, DATE_FORMAT(period_start, '%Y-%m-%d') AS period_start,
             DATE_FORMAT(period_end, '%Y-%m-%d') AS period_end, days,
             total_hours, total_quantity, subtotal, ppn_rate, pph_rate, total_amount,
             customer, file_name, DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at
      FROM settlement_reports
      WHERE project_id = ?
      ORDER BY period_end DESC, id DESC
      LIMIT ?
    `, [project_id, n]);

    res.json({ data: rows });
  } catch (error) {
    console.error('获取历史结算单错误:', error);
    res.status(500).json({ error: '获取历史结算单失败' });
  }
});

export default router;
