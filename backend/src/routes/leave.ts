import { Router } from 'express';
import { query } from '../config/database';
import { authenticate } from '../middleware/auth';

const router = Router();

// 假期类型 → personnel 表额度字段映射（仅福利假限额；事假/病假不限天数，靠工资扣除比例约束）
export const LEAVE_QUOTA_FIELDS: Record<string, string> = {
  '福利假': 'welfare_leave_quota'
};

// 不限天数的假期类型（按审批时填写的工资扣除比例扣薪）
export const UNLIMITED_LEAVE_TYPES = ['事假', '病假'];

export const LEAVE_TYPES = ['福利假', ...UNLIMITED_LEAVE_TYPES];

// 解析当前登录用户对应的 personnel_id（人员账号=自身；管理员账号=关联的 personnel_id）
// 优先根据 JWT 的 user_type 判断，避免 users.id 与 personnel.id 碰撞
export async function resolvePersonnelId(userId: number, userType?: string): Promise<number | null> {
  if (userType === 'personnel') {
    const personnelUser: any = await query(
      'SELECT id FROM personnel WHERE id = ? AND account_enabled = 1', [userId]
    );
    return personnelUser.length > 0 ? Number(personnelUser[0].id) : null;
  }
  if (userType === 'admin') {
    const adminUser: any = await query('SELECT id, personnel_id FROM users WHERE id = ?', [userId]);
    if (adminUser.length === 0) return null;
    return adminUser[0].personnel_id ? Number(adminUser[0].personnel_id) : null;
  }
  // 未知类型：先查 users，再查 personnel（兼容旧 token）
  const adminUser: any = await query('SELECT id, personnel_id FROM users WHERE id = ?', [userId]);
  if (adminUser.length > 0) {
    return adminUser[0].personnel_id ? Number(adminUser[0].personnel_id) : null;
  }
  const personnelUser: any = await query(
    'SELECT id FROM personnel WHERE id = ? AND account_enabled = 1', [userId]
  );
  return personnelUser.length > 0 ? Number(personnelUser[0].id) : null;
}

// 查询某人各假期类型的 已用/总额度（已用 = pending 占用 + approved 生效；事假/病假 unlimited=true 不限天数）
export async function getLeaveBalance(personnelId: number) {
  const person: any = await query(
    `SELECT id, employee_id, name, welfare_leave_quota, welfare_leave_used_adjust
     FROM personnel WHERE id = ?`, [personnelId]
  );
  if (person.length === 0) return null;
  const p = person[0];

  const usedRows: any = await query(
    `SELECT leave_type, COALESCE(SUM(days), 0) AS used_days
     FROM leave_records
     WHERE personnel_id = ? AND status IN ('pending', 'approved')
     GROUP BY leave_type`, [personnelId]
  );
  const usedMap = new Map<string, number>(usedRows.map((r: any) => [r.leave_type, Number(r.used_days) || 0]));

  return LEAVE_TYPES.map(type => {
    const used = usedMap.get(type) || 0;
    if (UNLIMITED_LEAVE_TYPES.includes(type)) {
      return {
        leave_type: type,
        quota: null as number | null,
        used,
        balance: null as number | null,
        unlimited: true
      };
    }
    const quota = Number(p[LEAVE_QUOTA_FIELDS[type]]) || 0;
    // 有效已用 = 请假记录占用(pending+approved) + 管理员人工调整值
    const adjust = Number(p.welfare_leave_used_adjust) || 0;
    const effUsed = Math.round((used + adjust) * 10) / 10;
    return {
      leave_type: type,
      quota: quota as number | null,
      used: effUsed,
      records_used: used, // 纯请假记录占用（不含人工调整），供前端换算调整值
      balance: Math.round((quota - effUsed) * 10) / 10 as number | null,
      unlimited: false
    };
  });
}

// 校验请假额度是否足够，返回错误信息（null 表示通过）
// 福利假：严格限额，不足时拒绝并引导改请事假/病假；事假/病假：不限天数（扣工资）
export async function validateLeaveBalance(
  personnelId: number, leaveType: string, days: number
): Promise<string | null> {
  if (!LEAVE_TYPES.includes(leaveType)) {
    return `无效的假期类型「${leaveType}」，仅支持：${LEAVE_TYPES.join('、')}`;
  }
  if (!isFinite(days) || days <= 0) {
    return '请假天数必须大于 0';
  }
  const balances = await getLeaveBalance(personnelId);
  if (!balances) return '人员档案不存在';
  const item = balances.find(b => b.leave_type === leaveType);
  if (!item) return `无效的假期类型「${leaveType}」`;
  if (item.unlimited) return null; // 事假/病假不限天数
  const balance = item.balance ?? 0;
  if (days > balance + 1e-9) {
    return `${leaveType}天数不足：已用 ${item.used} / 共 ${item.quota} 天，剩余 ${balance} 天，本次申请 ${days} 天；超出部分请改请事假或病假（扣工资）`;
  }
  return null;
}

// 我的假期余额（人员账号=本人；管理员账号=关联人员档案）
router.get('/my-balance', authenticate, async (req, res) => {
  try {
    const user = (req as any).user;
    const personnelId = await resolvePersonnelId(user?.id, user?.user_type);
    if (!personnelId) {
      return res.json({ data: { personnel_id: null, balances: [], hint: '当前账号未关联人员档案' } });
    }
    const balances = await getLeaveBalance(personnelId);
    // 附带明细记录，便于前端展示
    const records: any = await query(
      `SELECT request_no, leave_type, start_date, end_date, days, salary_deduct_percent, status,
              DATE_FORMAT(created_at, '%Y-%m-%d %H:%i') AS created_at_formatted
       FROM leave_records
       WHERE personnel_id = ? AND status IN ('pending', 'approved')
       ORDER BY start_date DESC LIMIT 50`, [personnelId]
    );
    res.json({ data: { personnel_id: personnelId, balances, records } });
  } catch (error: any) {
    console.error('获取假期余额错误:', error);
    res.status(500).json({ error: '获取假期余额失败' });
  }
});

// 请假记录列表：管理员看全部，人员账号只看自己
router.get('/records', authenticate, async (req, res) => {
  try {
    const user = (req as any).user;
    const isAdmin = user?.user_type === 'admin' && user?.role === 'admin';
    let sql = `
      SELECT lr.*, p.name AS personnel_name, p.employee_id
      FROM leave_records lr
      LEFT JOIN personnel p ON p.id = lr.personnel_id
    `;
    const params: any[] = [];
    if (!isAdmin) {
      const personnelId = await resolvePersonnelId(user?.id, user?.user_type);
      if (!personnelId) return res.json({ data: [] });
      sql += ' WHERE lr.personnel_id = ?';
      params.push(personnelId);
    }
    sql += ' ORDER BY lr.created_at DESC LIMIT 500';
    const records: any = await query(sql, params);
    res.json({ data: records });
  } catch (error: any) {
    console.error('获取请假记录错误:', error);
    res.status(500).json({ error: '获取请假记录失败' });
  }
});

// 管理员调整假期额度（快捷入口；仅福利假限额，事假/病假不限天数）
router.put('/quota/:personnelId', authenticate, async (req, res) => {
  try {
    const user = (req as any).user;
    if (user?.role !== 'admin') {
      return res.status(403).json({ error: '仅管理员可调整假期额度' });
    }
    const { personnelId } = req.params;
    const { welfare_leave_quota, welfare_leave_used_adjust } = req.body;
    const exists: any = await query('SELECT id FROM personnel WHERE id = ?', [personnelId]);
    if (exists.length === 0) return res.status(404).json({ error: '人员不存在' });
    await query(
      `UPDATE personnel SET
         welfare_leave_quota = COALESCE(?, welfare_leave_quota),
         welfare_leave_used_adjust = COALESCE(?, welfare_leave_used_adjust)
       WHERE id = ?`,
      [welfare_leave_quota ?? null, welfare_leave_used_adjust ?? null, personnelId]
    );
    const balances = await getLeaveBalance(Number(personnelId));
    res.json({ message: '假期额度已更新', data: { balances } });
  } catch (error: any) {
    console.error('调整假期额度错误:', error);
    res.status(500).json({ error: '调整假期额度失败' });
  }
});

// 管理员批量查询多人假期余额（批量请假录入用；注意：必须先于 /balance/:personnelId 定义）
router.get('/balance/batch', authenticate, async (req, res) => {
  try {
    const user = (req as any).user;
    if (user?.role !== 'admin') {
      return res.status(403).json({ error: '仅管理员可查询他人假期余额' });
    }
    const ids = String(req.query.ids || '').split(',').map(s => Number(s.trim())).filter(n => Number.isInteger(n) && n > 0).slice(0, 500);
    const result: any[] = [];
    for (const pid of ids) {
      const balances = await getLeaveBalance(pid);
      if (!balances) continue;
      const w = balances.find(b => b.leave_type === '福利假');
      result.push({ personnel_id: pid, welfare: w || null });
    }
    res.json({ data: result });
  } catch (error: any) {
    console.error('批量查询假期余额错误:', error);
    res.status(500).json({ error: '批量查询假期余额失败' });
  }
});

// 管理员查询指定人员的假期余额（用于人员档案详情展示福利假剩余天数）
router.get('/balance/:personnelId', authenticate, async (req, res) => {
  try {
    const user = (req as any).user;
    if (user?.role !== 'admin') {
      return res.status(403).json({ error: '仅管理员可查询他人假期余额' });
    }
    const balances = await getLeaveBalance(Number(req.params.personnelId));
    if (!balances) return res.status(404).json({ error: '人员档案不存在' });
    res.json({ data: { personnel_id: Number(req.params.personnelId), balances } });
  } catch (error: any) {
    console.error('查询人员假期余额错误:', error);
    res.status(500).json({ error: '查询假期余额失败' });
  }
});

export default router;
