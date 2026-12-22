import { Router, Request } from 'express';
import { query } from '../config/database';
import { authenticate, authorize } from '../middleware/auth';
import { logOperation } from '../middleware/operationLogger';
import { v4 as uuidv4 } from 'uuid';
import { resolvePersonnelId, validateLeaveBalance, getLeaveBalance, LEAVE_TYPES } from './leave';

const router = Router();

// 解析当前登录用户（兼容管理员账号与人员账号）
// P1 安全修复：优先按 JWT 的 user_type 路由查询，避免 users.id 与 personnel.id 碰撞导致越权；
// 仅当 token 无 user_type（旧 token）时才回退到「先 users 后 personnel」的模糊查找。
async function resolveCurrentUser(userId: number, userType?: string) {
  if (userType === 'admin' || !userType) {
    const adminUser: any = await query('SELECT id, username, role, personnel_id FROM users WHERE id = ?', [userId]);
    if (adminUser.length > 0) {
      return {
        type: 'admin' as const,
        role: adminUser[0].role,
        name: adminUser[0].username,
        personnelId: adminUser[0].personnel_id
      };
    }
    if (userType === 'admin') return null;
  }
  const personnelUser: any = await query('SELECT id, name FROM personnel WHERE id = ? AND account_enabled = 1', [userId]);
  if (personnelUser.length > 0) {
    return {
      type: 'personnel' as const,
      role: 'personnel',
      name: personnelUser[0].name,
      personnelId: personnelUser[0].id
    };
  }
  return null;
}

// 判断「当前登录账号」与「单据申请人」是否同一主体（P1：ID+类型双重比对，避免 users.id 与 personnel.id 碰撞）
// 任一侧类型缺失（存量数据/旧 token）时退化为仅按 ID 比对（保守：宁可误判为本人拦截自批）
function isSameActorAsApplicant(request: any, userId: number, userType?: string): boolean {
  if (Number(request.applicant_id) !== Number(userId)) return false;
  if (request.applicant_type && userType) return String(request.applicant_type) === String(userType);
  return true;
}

// P1：「当前账号是申请人」的 SQL 条件（ID+类型双重匹配；类型 NULL 兼容存量数据/旧 token）
function applicantMatch(alias: string, userId: number, userType?: string): { sql: string; params: any[] } {
  const col = alias ? `${alias}.applicant_id` : 'applicant_id';
  const colType = alias ? `${alias}.applicant_type` : 'applicant_type';
  if (userType === 'admin' || userType === 'personnel') {
    return {
      sql: `${col} = ? AND (${colType} = ? OR ${colType} IS NULL)`,
      params: [userId, userType]
    };
  }
  return { sql: `${col} = ?`, params: [userId] };
}

// P1：解析单据申请人对应的 personnel_id（用于直接上级回退逻辑）；
// 存量数据无 applicant_type 时按 personnel 表查（与旧行为一致）
async function resolveApplicantPersonnelId(request: any): Promise<number | null> {
  const type = request.applicant_type;
  if (type === 'admin') {
    const u: any = await query('SELECT personnel_id FROM users WHERE id = ?', [request.applicant_id]);
    return u.length > 0 && u[0].personnel_id ? Number(u[0].personnel_id) : null;
  }
  if (type === 'personnel') return Number(request.applicant_id);
  // 无类型（存量）：直接当 personnel_id 用
  return Number(request.applicant_id) || null;
}

// 获取某流程某一级配置的审批人名单
async function getConfiguredApprovers(flowId: number, level: number) {
  const cfg: any = await query(
    `SELECT afa.approver_type, afa.approver_id, afa.approver_name,
            COALESCE(p.name, u.username) as resolved_name
     FROM approval_flow_approvers afa
     LEFT JOIN personnel p ON afa.approver_type = 'personnel' AND afa.approver_id = p.id
     LEFT JOIN users u ON afa.approver_type = 'admin' AND afa.approver_id = u.id
     WHERE afa.flow_id = ? AND afa.approval_level = ?
     ORDER BY afa.id`,
    [flowId, level]
  );
  return cfg;
}

// 判断用户是否为配置审批人（personnel 按 personnel_id 匹配，admin 按 users.id 匹配）
function isConfiguredApprover(cfg: any[], currentUser: { type: string; personnelId: number | null }, userId: number): boolean {
  return cfg.some((c: any) =>
    (c.approver_type === 'personnel' && currentUser.personnelId != null && String(c.approver_id) === String(currentUser.personnelId)) ||
    (c.approver_type === 'admin' && currentUser.type === 'admin' && String(c.approver_id) === String(userId))
  );
}

// 解析 form_data 为键值对对象（兼容数组/对象/字符串形式）
function parseFormData(raw: any): any {
  const formData: any = {};
  const data = typeof raw === 'string' ? JSON.parse(raw) : raw;
  if (Array.isArray(data)) {
    for (const item of data) formData[item.field] = item.value;
  } else {
    Object.assign(formData, data || {});
  }
  return formData;
}

// 跨月结算区间解析：归属月份=跨月 时必填结算起止日期，且须恰好跨越两个自然月
// 非跨月返回 null；校验不通过抛 Error（提交接口转 400）
function parseCrossMonthPeriod(formData: any): { start: string; end: string; months: Array<{ ym: string; days: number }> } | null {
  if (String(formData.invoice_month || '').trim() !== '跨月') return null;
  const start = String(formData.settle_start_date || '').slice(0, 10);
  const end = String(formData.settle_end_date || '').slice(0, 10);
  const re = /^\d{4}-\d{2}-\d{2}$/;
  if (!re.test(start) || !re.test(end)) throw new Error('跨月结算需填写结算起止日期');
  if (end < start) throw new Error('结算结束日期不能早于开始日期');
  const [sy, sm, sd] = start.split('-').map(Number);
  const [ey, em, ed] = end.split('-').map(Number);
  if ((ey * 12 + em) - (sy * 12 + sm) !== 1) throw new Error('跨月结算区间须恰好跨越两个自然月');
  // 含首尾天数：前月=月天数-开始日+1，后月=结束日（本地年月日拼算，避免 UTC 偏移）
  const days1 = new Date(sy, sm, 0).getDate() - sd + 1;
  return { start, end, months: [{ ym: start.slice(0, 7), days: days1 }, { ym: end.slice(0, 7), days: ed }] };
}

// 开票申请同步收入明细（幂等：已存在则更新金额与回款金额，否则创建），返回首条收入记录 id
// 跨月结算：按结算区间在两个月的天数比例拆成两条收入记录（金额/回款同比例，尾差归后月）
async function syncInvoiceIncome(request: any, formData: any, paymentAmount: number): Promise<number> {
  const syncMark = `审批同步:${request.request_no}`;
  const amount = Number(formData.amount) || 0;

  // 收入日期：优先用申请日期，否则取归属月份首日
  let incomeDate: string | null = null;
  if (formData.invoice_date && /^\d{4}-\d{2}-\d{2}$/.test(String(formData.invoice_date))) {
    incomeDate = formData.invoice_date;
  } else {
    const m = /^\s*(\d{1,2})月\s*$/.exec(String(formData.invoice_month || ''));
    if (m) {
      incomeDate = `${new Date().getFullYear()}-${String(Number(m[1])).padStart(2, '0')}-01`;
    }
  }
  if (!incomeDate) {
    incomeDate = new Date().toISOString().split('T')[0];
  }

  // 归属月份：取开票申请单「归属月份」的月份，年份随收入日期；缺失时取收入日期所在月
  const bmMatch = /^\s*(\d{1,2})月\s*$/.exec(String(formData.invoice_month || ''));
  const belongMonth = bmMatch
    ? `${incomeDate.slice(0, 4)}-${String(Number(bmMatch[1])).padStart(2, '0')}`
    : incomeDate.slice(0, 7);

  // 付款截止时间：来自开票申请单表单字段，仅接受 YYYY-MM-DD，缺失保持 NULL
  const dueRaw = String(formData.payment_due_date || '');
  const paymentDueDate = /^\d{4}-\d{2}-\d{2}$/.test(dueRaw) ? dueRaw : null;

  const baseParts = [
    `开票申请 ${request.request_no}`,
    formData.invoice_month ? `${formData.invoice_month}` : '',
    formData.buyer_name ? `客户：${formData.buyer_name}` : ''
  ].filter(Boolean);

  // 目标记录集合：单月 1 条；跨月 2 条（syncMark#1/#2，按天数比例拆分）
  const cross = parseCrossMonthPeriod(formData);
  type Target = { mark: string; amount: number; payment: number; incomeDate: string; belongMonth: string; parts: string[] };
  const targets: Target[] = [];
  if (cross) {
    const totalDays = cross.months[0].days + cross.months[1].days;
    const amt1 = Math.round((amount * cross.months[0].days) / totalDays * 100) / 100;
    const pay1 = Math.round((paymentAmount * cross.months[0].days) / totalDays * 100) / 100;
    const splits = [
      { amt: amt1, pay: pay1 },
      { amt: Math.round((amount - amt1) * 100) / 100, pay: Math.round((paymentAmount - pay1) * 100) / 100 }
    ];
    cross.months.forEach((m, i) => {
      targets.push({
        mark: `${syncMark}#${i + 1}`,
        amount: splits[i].amt,
        payment: splits[i].pay,
        incomeDate: `${m.ym}-01`,
        belongMonth: m.ym,
        parts: [...baseParts, `结算区间 ${cross.start}~${cross.end}`, `本记录 ${m.ym}：${m.days}/${totalDays} 天按天数比例拆分`]
      });
    });
  } else {
    targets.push({ mark: syncMark, amount, payment: paymentAmount, incomeDate, belongMonth, parts: baseParts });
  }

  // 幂等对账：清理本单不在目标集合的旧同步记录（单月↔跨月切换时不留孤儿），再逐条更新/插入
  const existingRows: any = await query('SELECT id, created_by FROM income_records WHERE created_by LIKE ?', [`${syncMark}%`]);
  const targetMarks = new Set(targets.map((t) => t.mark));
  for (const row of existingRows) {
    if (!targetMarks.has(row.created_by)) {
      await query('DELETE FROM income_records WHERE id = ?', [row.id]);
    }
  }

  let firstId = 0;
  for (const t of targets) {
    const existing = existingRows.find((r: any) => r.created_by === t.mark);
    if (existing) {
      await query(
        'UPDATE income_records SET amount = ?, payment_amount = ?, income_date = ?, belong_month = ?, payment_due_date = COALESCE(?, payment_due_date), description = ? WHERE id = ?',
        [t.amount, t.payment, t.incomeDate, t.belongMonth, paymentDueDate, t.parts.join('，'), existing.id]
      );
      if (!firstId) firstId = existing.id;
      console.log(`开票申请「更新数据」，已更新收入明细 id=${existing.id}（${request.request_no}，收入 Rp ${t.amount}，回款 Rp ${t.payment}）`);
    } else {
      const incomeId = `INC-${uuidv4().slice(0, 8).toUpperCase()}`;
      const result: any = await query(`
        INSERT INTO income_records (
          income_id, project_id, income_category, description,
          amount, payment_amount, income_date, belong_month, payment_due_date, status, created_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)
      `, [
        incomeId,
        formData.project_id || null,
        formData.income_category || '其他收入',
        t.parts.join('，'),
        t.amount,
        t.payment,
        t.incomeDate,
        t.belongMonth,
        paymentDueDate,
        t.mark
      ]);
      if (!firstId) firstId = result.insertId;
      console.log(`开票申请「更新数据」，已同步收入明细 ${incomeId}（${request.request_no}，收入 Rp ${t.amount}，回款 Rp ${t.payment}）`);
    }
  }
  return firstId;
}

// 生成申请单号（查重避免随机后缀碰撞导致 ER_DUP_ENTRY）
async function generateRequestNo(): Promise<string> {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  for (let i = 0; i < 50; i++) {
    const random = Math.floor(Math.random() * 9000 + 1000);
    const no = `SP${y}${m}${d}${random}`;
    const dup: any = await query('SELECT id FROM approval_requests WHERE request_no = ?', [no]);
    if (dup.length === 0) return no;
  }
  return `SP${y}${m}${d}${Date.now() % 1000000}`;
}

// ============================================
// 流程模板接口
// ============================================

// 获取所有启用的流程模板
router.get('/flows', authenticate, async (req, res) => {
  try {
    const flows: any = await query(
      'SELECT id, flow_code, flow_name, flow_type, icon, description, status, sort_order FROM approval_flows WHERE status = 1 ORDER BY sort_order, flow_name'
    );
    res.json({ data: flows });
  } catch (error) {
    console.error('获取流程模板错误:', error);
    res.status(500).json({ error: '获取流程模板失败' });
  }
});

// 获取流程模板详情（含表单字段和审批层级）
router.get('/flows/:id', authenticate, async (req, res) => {
  try {
    const flows: any = await query('SELECT * FROM approval_flows WHERE id = ?', [req.params.id]);
    if (flows.length === 0) {
      return res.status(404).json({ error: '流程不存在' });
    }
    const flow = flows[0];
    // 解析 JSON 字段
    if (typeof flow.form_schema === 'string') flow.form_schema = JSON.parse(flow.form_schema);
    if (typeof flow.approval_levels === 'string') flow.approval_levels = JSON.parse(flow.approval_levels);
    res.json({ data: flow });
  } catch (error) {
    console.error('获取流程详情错误:', error);
    res.status(500).json({ error: '获取流程详情失败' });
  }
});

// 根据类型获取流程模板
router.get('/flows/type/:flowType', authenticate, async (req, res) => {
  try {
    const flows: any = await query('SELECT * FROM approval_flows WHERE flow_type = ? AND status = 1', [req.params.flowType]);
    if (flows.length === 0) {
      return res.status(404).json({ error: '流程不存在' });
    }
    const flow = flows[0];
    if (typeof flow.form_schema === 'string') flow.form_schema = JSON.parse(flow.form_schema);
    if (typeof flow.approval_levels === 'string') flow.approval_levels = JSON.parse(flow.approval_levels);
    res.json({ data: flow });
  } catch (error) {
    console.error('获取流程错误:', error);
    res.status(500).json({ error: '获取流程失败' });
  }
});

// ============================================
// 审批申请单接口
// ============================================

// 获取申请单列表（支持筛选）
router.get('/requests', authenticate, async (req, res) => {
  try {
    const { flow_type, status, keyword, my_pending, my_approved } = req.query;
    const userId = (req as any).user?.id;
    let sql = `
      SELECT ar.*, af.flow_name, af.icon,
             DATE_FORMAT(ar.created_at, '%Y-%m-%d %H:%i') as created_at_formatted,
             DATE_FORMAT(ar.approved_at, '%Y-%m-%d %H:%i') as approved_at_formatted
      FROM approval_requests ar
      LEFT JOIN approval_flows af ON ar.flow_id = af.id
      WHERE 1=1
    `;
    const params: any[] = [];

    if (flow_type) {
      sql += ' AND ar.flow_type = ?';
      params.push(flow_type);
    }
    if (status) {
      sql += ' AND ar.status = ?';
      params.push(status);
    }
    if (keyword) {
      sql += ' AND (ar.request_no LIKE ? OR ar.applicant_name LIKE ? OR ar.title LIKE ?)';
      const kw = `%${keyword}%`;
      params.push(kw, kw, kw);
    }
    // 我发起的待审批
    if (my_pending === 'true' && userId) {
      const ut = (req as any).user?.user_type;
      const am = applicantMatch('', userId, ut);
      const recType = ut === 'admin' ? 'admin' : 'personnel';
      sql += ` AND ar.id IN (
        SELECT DISTINCT request_id FROM approval_records
          WHERE approver_id = ? AND action = 'approve'
            AND (approver_type = ? OR approver_type IS NULL)
        UNION ALL
        SELECT id FROM approval_requests WHERE ${am.sql} AND status = 'pending'
      )`;
      params.push(userId, recType, ...am.params);
    }

    sql += ' ORDER BY ar.created_at DESC';
    const requests: any = await query(sql, params);
    res.json({ data: requests });
  } catch (error) {
    console.error('获取申请单列表错误:', error);
    res.status(500).json({ error: '获取申请单列表失败' });
  }
});

// 获取我待审批的申请单
router.get('/requests/pending', authenticate, async (req, res) => {
  try {
    const userId = (req as any).user?.id;
    let userType = (req as any).user?.user_type;
    if (!userId) return res.status(401).json({ error: '未登录' });

    // 获取用户信息用于判断上级关系
    let user: any = null;
    let personnelId = null;

    // 如果没有 user_type 字段（旧 token），智能判断用户类型
    if (!userType) {
      // 先尝试在 users 表查找
      const adminUser: any = await query(
        'SELECT id, role, personnel_id FROM users WHERE id = ?',
        [userId]
      );
      if (adminUser.length > 0) {
        userType = 'admin';
        user = adminUser[0];
        personnelId = user.personnel_id;
      } else {
        // 再尝试在 personnel 表查找
        const personnelUser: any = await query(
          'SELECT id, name, department FROM personnel WHERE id = ? AND account_enabled = 1',
          [userId]
        );
        if (personnelUser.length > 0) {
          userType = 'personnel';
          user = { id: personnelUser[0].id, role: 'personnel' };
          personnelId = personnelUser[0].id;
        } else {
          return res.status(404).json({ error: '用户不存在' });
        }
      }
    } else if (userType === 'personnel') {
      // 人员账号登录
      const userInfo: any = await query(
        'SELECT id, name, department FROM personnel WHERE id = ? AND account_enabled = 1',
        [userId]
      );
      if (userInfo.length === 0) return res.status(404).json({ error: '用户不存在' });
      user = { id: userInfo[0].id, role: 'personnel' };
      personnelId = userInfo[0].id;
    } else {
      // 管理员账号登录
      const userInfo: any = await query(
        'SELECT id, role, personnel_id FROM users WHERE id = ?',
        [userId]
      );
      if (userInfo.length === 0) return res.status(404).json({ error: '用户不存在' });
      user = userInfo[0];
      personnelId = user.personnel_id;
    }

    // 找出所有以该用户为直接上级的人员ID（旧逻辑）
    let subordinateIds: any[] = [];
    if (personnelId) {
      const subResult: any = await query(
        'SELECT id FROM personnel WHERE supervisor_id = ? AND status = 1',
        [personnelId]
      );
      subordinateIds = subResult;
    }
    const subordinateApplicantIds = subordinateIds.map((s: any) => s.id);

    // 查询待审批申请：
    // 1. 新逻辑：从 approval_flow_approvers 表查询配置了当前用户作为审批人的申请
    // 2. 旧逻辑：直接上级审批（申请人的直接上级是当前用户）
    let baseWhere = ` ar.status = 'pending'
        AND (
          -- 新逻辑：当前用户在审批人配置表中（匹配 flow_id 和当前审批级别）
          EXISTS (
            SELECT 1 FROM approval_flow_approvers afa
            WHERE afa.flow_id = ar.flow_id
              AND afa.approval_level = ar.current_level
              AND afa.approver_id = ?
              AND afa.approver_type = 'personnel'
          )`;
    const baseParams: any[] = [personnelId ?? -1];

    // 旧逻辑：管理员可以看到所有（保留强制审批特权）
    if (user.role === 'admin') {
      baseWhere += ' OR 1=1';
    } else {
      // 旧逻辑：直接上级审批
      if (subordinateApplicantIds.length > 0) {
        baseWhere += ' OR ar.applicant_id IN (?)';
        baseParams.push(subordinateApplicantIds);
      }
    }

    // 排除自己提交的单据（申请人不能审批自己的单，不应出现在待我审批列表）；P1：ID+类型双重比对，避免碰撞账号误排除
    const excl = applicantMatch('ar', userId, userType);
    baseWhere += `)
      AND NOT (${excl.sql})`;
    baseParams.push(...excl.params);

    // 统计（全量口径，不受筛选影响）：待审批总数 / 今日新增 / 超3天未审
    const statRow: any = ((await query(
      `SELECT COUNT(*) AS total,
              SUM(DATE(ar.created_at) = CURDATE()) AS today,
              SUM(ar.created_at < DATE_SUB(NOW(), INTERVAL 3 DAY)) AS stale
       FROM approval_requests ar WHERE ${baseWhere}`,
      baseParams
    )) as any)[0];
    const stats = { total: Number(statRow.total) || 0, today: Number(statRow.today) || 0, stale: Number(statRow.stale) || 0 };

    // 筛选 + 服务端分页
    const { flow_type, keyword, page, page_size } = req.query;
    let whereSql = baseWhere;
    const whereParams: any[] = [...baseParams];
    if (flow_type) {
      whereSql += ' AND ar.flow_type = ?';
      whereParams.push(flow_type);
    }
    if (keyword) {
      whereSql += ' AND (ar.request_no LIKE ? OR ar.title LIKE ? OR ar.applicant_name LIKE ?)';
      const kw = `%${String(keyword).trim()}%`;
      whereParams.push(kw, kw, kw);
    }
    const total = Number(((await query(`SELECT COUNT(*) AS cnt FROM approval_requests ar WHERE ${whereSql}`, whereParams)) as any)[0].cnt);
    let sql = `
      SELECT DISTINCT ar.*, af.flow_name, af.icon,
             DATE_FORMAT(ar.created_at, '%Y-%m-%d %H:%i') as created_at_formatted,
             (SELECT GROUP_CONCAT(p.name SEPARATOR '、')
              FROM approval_flow_approvers afa
              LEFT JOIN personnel p ON afa.approver_id = p.id
              WHERE afa.flow_id = ar.flow_id
                AND afa.approval_level = ar.current_level
                AND afa.approver_type = 'personnel') as current_approver_name
      FROM approval_requests ar
      LEFT JOIN approval_flows af ON ar.flow_id = af.id
      WHERE ${whereSql}
      ORDER BY ar.created_at ASC`;
    const params: any[] = [...whereParams];
    const p = Math.max(1, parseInt(String(page)) || 1);
    const ps = Math.min(100, Math.max(1, parseInt(String(page_size)) || 15));
    if (page !== undefined) {
      sql += ' LIMIT ? OFFSET ?';
      params.push(ps, (p - 1) * ps);
    }
    const requests: any = await query(sql, params);
    res.json({ data: requests, total, page: p, page_size: ps, stats });
  } catch (error) {
    console.error('获取待审批列表错误:', error);
    res.status(500).json({ error: '获取待审批列表失败' });
  }
});

// 获取我发起的申请单（筛选/关键词/服务端分页 + 全量状态统计）
router.get('/requests/my', authenticate, async (req, res) => {
  try {
    const userId = (req as any).user?.id;
    const { flow_type, status, keyword, page, page_size } = req.query;
    const applicantType = (req as any).user?.user_type === 'admin' ? 'admin' : 'personnel';
    const baseWhere = ' ar.applicant_id = ? AND (ar.applicant_type = ? OR ar.applicant_type IS NULL)';
    const baseParams: any[] = [userId, applicantType];
    let whereSql = baseWhere;
    const whereParams: any[] = [...baseParams];

    if (flow_type) {
      whereSql += ' AND ar.flow_type = ?';
      whereParams.push(flow_type);
    }
    if (status) {
      whereSql += ' AND ar.status = ?';
      whereParams.push(status);
    }
    if (keyword) {
      whereSql += ' AND (ar.request_no LIKE ? OR ar.title LIKE ?)';
      const kw = `%${String(keyword).trim()}%`;
      whereParams.push(kw, kw);
    }

    // 状态统计（全量口径，不受筛选影响）
    const statRows: any = await query(
      `SELECT status, COUNT(*) AS cnt FROM approval_requests ar WHERE ${baseWhere} GROUP BY status`,
      baseParams
    );
    const stats: any = { total: 0, pending: 0, approved: 0, rejected: 0, withdrawn: 0 };
    for (const r of statRows) {
      const cnt = Number(r.cnt) || 0;
      stats.total += cnt;
      if (r.status in stats) stats[r.status] = cnt;
    }

    const total = Number(((await query(`SELECT COUNT(*) AS cnt FROM approval_requests ar WHERE ${whereSql}`, whereParams)) as any)[0].cnt);
    let sql = `
      SELECT ar.*, af.flow_name, af.icon,
             DATE_FORMAT(ar.created_at, '%Y-%m-%d %H:%i') as created_at_formatted,
             DATE_FORMAT(ar.approved_at, '%Y-%m-%d %H:%i') as approved_at_formatted,
             (SELECT GROUP_CONCAT(p.name SEPARATOR '、') 
              FROM approval_flow_approvers afa 
              LEFT JOIN personnel p ON afa.approver_id = p.id 
              WHERE afa.flow_id = ar.flow_id 
                AND afa.approval_level = ar.current_level 
                AND afa.approver_type = 'personnel') as current_approver_name
      FROM approval_requests ar
      LEFT JOIN approval_flows af ON ar.flow_id = af.id
      WHERE ${whereSql}
      ORDER BY ar.created_at DESC`;
    const params: any[] = [...whereParams];
    const p = Math.max(1, parseInt(String(page)) || 1);
    const ps = Math.min(100, Math.max(1, parseInt(String(page_size)) || 15));
    if (page !== undefined) {
      sql += ' LIMIT ? OFFSET ?';
      params.push(ps, (p - 1) * ps);
    }
    const requests: any = await query(sql, params);
    res.json({ data: requests, total, page: p, page_size: ps, stats });
  } catch (error) {
    console.error('获取我的申请错误:', error);
    res.status(500).json({ error: '获取我的申请失败' });
  }
});

// P1：「抄送给我」的 SQL 条件（ID+类型双重匹配；新写入的 cc JSON 均带 type 字段，存量库无 cc 数据无需兼容）
function ccMatchSql(col: string, userId: number, userType?: string): { sql: string; params: any[] } {
  const type = userType === 'admin' ? 'admin' : 'personnel';
  return {
    sql: `JSON_CONTAINS(${col}, JSON_OBJECT('id', ?, 'type', ?))`,
    params: [userId, type]
  };
}

// 获取抄送给我的申请列表（筛选/关键词/未读过滤/服务端分页 + 全量统计，逐行返回 is_read）
router.get('/requests/cc', authenticate, async (req, res) => {
  try {
    const userId = (req as any).user?.id;
    if (!userId) return res.status(401).json({ error: '未登录' });

    const { flow_type, status, keyword, unread, page, page_size } = req.query;
    const cc = ccMatchSql('ar.cc_users', userId, (req as any).user?.user_type);
    const ccRead = ccMatchSql('ar.cc_read_users', userId, (req as any).user?.user_type);
    const unreadSql = `(ar.cc_read_users IS NULL OR NOT ${ccRead.sql})`;
    const isReadSql = `CASE WHEN ar.cc_read_users IS NOT NULL AND ${ccRead.sql} THEN 1 ELSE 0 END`;

    // 统计（全量口径，不受筛选影响）：全部 / 未读 / 审批中 / 已通过
    const statRow: any = ((await query(
      `SELECT COUNT(*) AS total,
              SUM(CASE WHEN ${unreadSql} THEN 1 ELSE 0 END) AS unread,
              SUM(CASE WHEN ar.status = 'pending' THEN 1 ELSE 0 END) AS pending,
              SUM(CASE WHEN ar.status = 'approved' THEN 1 ELSE 0 END) AS approved
       FROM approval_requests ar WHERE ${cc.sql}`,
      [...ccRead.params, ...cc.params]
    )) as any)[0];
    const stats = {
      total: Number(statRow.total) || 0,
      unread: Number(statRow.unread) || 0,
      pending: Number(statRow.pending) || 0,
      approved: Number(statRow.approved) || 0
    };

    let whereSql = cc.sql;
    const whereParams: any[] = [...cc.params];
    if (flow_type) {
      whereSql += ' AND ar.flow_type = ?';
      whereParams.push(flow_type);
    }
    if (status) {
      whereSql += ' AND ar.status = ?';
      whereParams.push(status);
    }
    if (keyword) {
      whereSql += ' AND (ar.request_no LIKE ? OR ar.title LIKE ? OR ar.applicant_name LIKE ?)';
      const kw = `%${String(keyword).trim()}%`;
      whereParams.push(kw, kw, kw);
    }
    if (unread === 'true') {
      whereSql += ` AND ${unreadSql}`;
      whereParams.push(...ccRead.params);
    }

    const total = Number(((await query(`SELECT COUNT(*) AS cnt FROM approval_requests ar WHERE ${whereSql}`, whereParams)) as any)[0].cnt);
    let sql = `
      SELECT ar.*, af.flow_name, af.icon,
             DATE_FORMAT(ar.created_at, '%Y-%m-%d %H:%i') as created_at_formatted,
             DATE_FORMAT(ar.approved_at, '%Y-%m-%d %H:%i') as approved_at_formatted,
             ${isReadSql} AS is_read
      FROM approval_requests ar
      LEFT JOIN approval_flows af ON ar.flow_id = af.id
      WHERE ${whereSql}
      ORDER BY ar.created_at DESC`;
    const params: any[] = [...ccRead.params, ...whereParams];
    const p = Math.max(1, parseInt(String(page)) || 1);
    const ps = Math.min(100, Math.max(1, parseInt(String(page_size)) || 15));
    if (page !== undefined) {
      sql += ' LIMIT ? OFFSET ?';
      params.push(ps, (p - 1) * ps);
    }
    const requests: any = await query(sql, params);
    res.json({ data: requests, total, page: p, page_size: ps, stats });
  } catch (error) {
    console.error('获取抄送列表错误:', error);
    res.status(500).json({ error: '获取抄送列表失败' });
  }
});

// 获取申请单详情（含审批历史）
router.get('/requests/:id', authenticate, async (req, res) => {
  try {
    const requests: any = await query(`
      SELECT ar.*, af.flow_name, af.icon, af.form_schema, af.approval_levels,
             DATE_FORMAT(ar.created_at, '%Y-%m-%d %H:%i') as created_at_formatted
      FROM approval_requests ar
      LEFT JOIN approval_flows af ON ar.flow_id = af.id
      WHERE ar.id = ?
    `, [req.params.id]);
    if (requests.length === 0) {
      return res.status(404).json({ error: '申请单不存在' });
    }
    const request = requests[0];
    // 解析 JSON 字段
    if (typeof request.form_data === 'string') request.form_data = JSON.parse(request.form_data);
    if (typeof request.form_schema === 'string') request.form_schema = JSON.parse(request.form_schema);
    if (typeof request.approval_levels === 'string') request.approval_levels = JSON.parse(request.approval_levels);

    // 同步 form_data 的字段显示与最新 form_schema
    if (Array.isArray(request.form_data) && Array.isArray(request.form_schema)) {
      // 创建 form_data 的字段映射
      const formDataMap = new Map();
      for (const item of request.form_data) {
        formDataMap.set(item.field, item);
      }
      
      // 根据最新 form_schema 重建 form_data
      const newFormData: any[] = [];
      for (const schemaField of request.form_schema) {
        const existingData = formDataMap.get(schemaField.field);
        if (existingData) {
          // 保留原有值与附加属性（display_value/type 等），更新 label 与 schema 类型
          newFormData.push({
            ...existingData,
            field: schemaField.field,
            label: schemaField.label,
            type: schemaField.type
          });
        } else {
          // 新增字段，显示为 '-'
          newFormData.push({
            field: schemaField.field,
            label: schemaField.label,
            value: '-'
          });
        }
      }
      
      // 添加 form_schema 中已移除但 form_data 中存在的字段（保留历史数据）
      const schemaFields = new Set(request.form_schema.map((f: any) => f.field));
      for (const item of request.form_data) {
        if (!schemaFields.has(item.field)) {
          newFormData.push(item);
        }
      }
      
      request.form_data = newFormData;
    }

    // 项目字段解析：展示项目名称（保留原始 id 值，供重新发起回填使用）
    if (Array.isArray(request.form_data)) {
      const projFields = request.form_data.filter((f: any) =>
        f.field === 'project_id' && f.value != null && f.value !== '-' && f.value !== ''
      );
      if (projFields.length > 0) {
        try {
          const ids = projFields.map((f: any) => Number(f.value)).filter((v: number) => !isNaN(v));
          if (ids.length > 0) {
            const projects: any = await query('SELECT id, project_name FROM projects WHERE id IN (?)', [ids]);
            const nameMap = new Map(projects.map((p: any) => [String(p.id), p.project_name]));
            for (const f of projFields) {
              f.display_value = nameMap.get(String(f.value)) || f.value;
            }
          }
        } catch (e) { /* 忽略解析失败，回退显示原始值 */ }
      }
    }

    // 人员字段解析：展示姓名(工号)，实时查库覆盖历史单据缺失 display_value 或人员改名场景
    if (Array.isArray(request.form_data)) {
      const personnelFields = request.form_data.filter((f: any) =>
        (f.type === 'select_personnel' || f.field === 'personnel_id') &&
        f.value != null && f.value !== '-' && f.value !== '' && !isNaN(Number(f.value))
      );
      if (personnelFields.length > 0) {
        try {
          const ids = personnelFields.map((f: any) => Number(f.value));
          const ps: any = await query('SELECT id, name, employee_id FROM personnel WHERE id IN (?)', [ids]);
          const nameMap = new Map(ps.map((p: any) => [String(p.id), `${p.name} (${p.employee_id})`]));
          for (const f of personnelFields) {
            f.display_value = nameMap.get(String(f.value)) || f.display_value || f.value;
          }
        } catch (e) { /* 忽略解析失败，回退显示原始值 */ }
      }
    }

    // 获取审批历史（P1：按 approver_type 关联，避免 ID 碰撞串号）
    const records: any = await query(`
      SELECT ar2.*, u.role as approver_role
      FROM approval_records ar2
      LEFT JOIN users u ON ar2.approver_type = 'admin' AND ar2.approver_id = u.id
      WHERE ar2.request_id = ?
      ORDER BY ar2.created_at ASC
    `, [req.params.id]);

    // 开票申请：收入明细是否已提交（由最后审批人「更新数据」触发）
    let incomeSynced = false;
    if (request.flow_type === 'invoice_request') {
      const synced: any = await query('SELECT id FROM income_records WHERE created_by = ?', [`审批同步:${request.request_no}`]);
      incomeSynced = synced.length > 0;
    }

    // 请假申请：附带申请人假期余额（含本单占用），供审批人参考
    let applicantLeaveBalance: any[] = [];
    if (request.flow_type === 'leave') {
      try {
        const pid = await resolveApplicantPersonnelId(request);
        if (pid) applicantLeaveBalance = (await getLeaveBalance(pid)) || [];
      } catch (e) { /* 忽略 */ }
    }

    // 计算当前用户能否审批此单（用于前端按钮显隐）
    let canApprove = false;
    let approveHint = '';
    const cfgApprovers: any = request.status === 'pending'
      ? await getConfiguredApprovers(request.flow_id, request.current_level)
      : [];
    const currentApproverNames = cfgApprovers
      .map((c: any) => c.resolved_name || c.approver_name)
      .filter(Boolean);

    if (request.status === 'pending') {
      const curUserId = (req as any).user?.id;
      if (curUserId) {
        const currentUser = await resolveCurrentUser(curUserId, (req as any).user?.user_type);
        if (currentUser) {
          if (isSameActorAsApplicant(request, curUserId, (req as any).user?.user_type)) {
            approveHint = '您不能审批自己提交的申请';
          } else if (currentUser.type === 'admin' && currentUser.role === 'admin') {
            // admin 保留任意级别强制审批特权
            canApprove = true;
          } else if (cfgApprovers.length > 0) {
            canApprove = isConfiguredApprover(cfgApprovers, currentUser, curUserId);
            if (!canApprove) {
              approveHint = `当前第${request.current_level}级审批人：${currentApproverNames.join('、')}`;
            }
          } else {
            // 该级别未配置审批人：回退旧逻辑，仅申请人的直接上级可审批
            const applicantPid = await resolveApplicantPersonnelId(request);
            const applicantInfo: any = applicantPid
              ? await query('SELECT supervisor_id FROM personnel WHERE id = ?', [applicantPid])
              : [];
            const supervisorId = applicantInfo[0]?.supervisor_id;
            canApprove = !!supervisorId && String(supervisorId) === String(currentUser.personnelId ?? curUserId);
            if (!canApprove) {
              approveHint = `该流程第${request.current_level}级未配置审批人`;
            }
          }
        }
      }
    }

    res.json({
      data: request,
      records: records,
      can_approve: canApprove,
      approve_hint: approveHint,
      current_approvers: currentApproverNames,
      income_synced: incomeSynced,
      applicant_leave_balance: applicantLeaveBalance,
      is_final_level: Number(request.current_level) >= Number(request.total_levels)
    });
  } catch (error) {
    console.error('获取申请单详情错误:', error);
    res.status(500).json({ error: '获取申请单详情失败' });
  }
});

// 创建审批申请
router.post('/requests', authenticate, async (req, res) => {
  try {
    const { flow_id, flow_type, flow_name, form_data, title, remark } = req.body;
    const userId = (req as any).user?.id;

    if (!userId) return res.status(401).json({ error: '未登录' });
    if (!flow_id || !flow_type) {
      return res.status(400).json({ error: '缺少审批流程信息' });
    }

    // 开票申请：跨月结算须填结算起止日期且恰好跨越两个自然月（提交即校验，避免终审落账时才报错）
    if (flow_type === 'invoice_request') {
      try {
        parseCrossMonthPeriod(parseFormData(form_data));
      } catch (e: any) {
        return res.status(400).json({ error: e.message });
      }
    }

    // 批量报销：逐行校验（日期/类别/类型/金额/项目必填，人员可选但须存在）
    let batchExpenseItems: any[] | null = null;
    if (flow_type === 'batch_expense') {
      const fd = parseFormData(form_data);
      let items = fd.batch_items;
      if (typeof items === 'string') { try { items = JSON.parse(items); } catch { items = null; } }
      if (!Array.isArray(items) || items.length === 0) {
        return res.status(400).json({ error: '报销明细不能为空' });
      }
      if (items.length > 500) {
        return res.status(400).json({ error: '单次批量报销不能超过500条' });
      }
      const cleaned: any[] = [];
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        const date = String(it.expense_date || '').slice(0, 10);
        const category = String(it.expense_category || '').trim();
        const type = String(it.expense_type || '').trim();
        const amount = Number(it.amount);
        const projectId = it.project_id ? Number(it.project_id) : null;
        const personnelId = it.personnel_id ? Number(it.personnel_id) : null;
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return res.status(400).json({ error: `第${i + 1}行：请填写费用日期` });
        if (!category) return res.status(400).json({ error: `第${i + 1}行：请选择支出类别` });
        if (!type) return res.status(400).json({ error: `第${i + 1}行：请选择费用类型` });
        if (!isFinite(amount) || amount <= 0) return res.status(400).json({ error: `第${i + 1}行：报销金额必须大于0` });
        if (!projectId) return res.status(400).json({ error: `第${i + 1}行：请选择所属项目` });
        if (projectId) {
          const pr: any = await query('SELECT id FROM projects WHERE id = ?', [projectId]);
          if (!pr.length) return res.status(400).json({ error: `第${i + 1}行：所属项目不存在` });
        }
        if (personnelId) {
          const pr: any = await query('SELECT id FROM personnel WHERE id = ?', [personnelId]);
          if (!pr.length) return res.status(400).json({ error: `第${i + 1}行：报销人员不存在` });
        }
        cleaned.push({
          expense_date: date, expense_category: category, expense_type: type,
          amount: Math.round(amount * 100) / 100, project_id: projectId, personnel_id: personnelId,
          personnel_name: String(it.personnel_name || '').trim() || null,
          description: String(it.description || '').trim() || null
        });
      }
      batchExpenseItems = cleaned;
    }

    // 批量请假（仅管理员）：校验并解析明细
    let batchLeaveItems: any[] | null = null;
    if (flow_type === 'batch_leave') {
      const user = (req as any).user;
      if (user?.role !== 'admin') {
        return res.status(403).json({ error: '批量请假仅管理员可发起' });
      }
      const fd = parseFormData(form_data);
      let items = fd.batch_items;
      if (typeof items === 'string') { try { items = JSON.parse(items); } catch { items = null; } }
      if (!Array.isArray(items) || items.length === 0) {
        return res.status(400).json({ error: '请假明细不能为空' });
      }
      if (items.length > 500) {
        return res.status(400).json({ error: '单次批量请假不能超过500条' });
      }
      const welfareUsedInBatch = new Map<number, number>();
      const cleaned: any[] = [];
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        const pid = Number(it.personnel_id);
        const name = String(it.name || '').trim();
        const leaveType = String(it.leave_type || '').trim();
        const startDate = it.start_date ? String(it.start_date).slice(0, 10) : '';
        const endDate = it.end_date ? String(it.end_date).slice(0, 10) : '';
        const days = Number(it.days);
        const pctRaw = it.salary_deduct_percent;
        const pct = pctRaw === undefined || pctRaw === null || pctRaw === '' ? null : Number(pctRaw);
        if (!pid || !name) return res.status(400).json({ error: `第${i + 1}行：请选择人员` });
        if (!LEAVE_TYPES.includes(leaveType)) return res.status(400).json({ error: `第${i + 1}行（${name}）：无效的假期类型「${leaveType}」` });
        // 日期非必填：要么都填要么都不填；都填时开始不能晚于结束
        if ((startDate && !endDate) || (!startDate && endDate)) return res.status(400).json({ error: `第${i + 1}行（${name}）：开始/结束日期需同时填写或同时留空` });
        if (startDate && endDate && startDate > endDate) return res.status(400).json({ error: `第${i + 1}行（${name}）：请假日期无效` });
        if (!isFinite(days) || days <= 0) return res.status(400).json({ error: `第${i + 1}行（${name}）：请假天数必须大于0` });
        if (pct !== null && (!isFinite(pct) || pct < 0 || pct > 100)) return res.status(400).json({ error: `第${i + 1}行（${name}）：扣除比例必须在0-100之间` });
        const pRows: any = await query('SELECT id FROM personnel WHERE id = ?', [pid]);
        if (pRows.length === 0) return res.status(400).json({ error: `第${i + 1}行：人员不存在（id=${pid}）` });
        // 福利假：余额校验（同批次同人多条累加）
        let effPct: number | null = null;
        if (leaveType === '福利假') {
          effPct = 0; // 福利假不扣薪
          const balances = await getLeaveBalance(pid);
          const w = balances?.find(b => b.leave_type === '福利假');
          const usedInBatch = welfareUsedInBatch.get(pid) || 0;
          const balance = (w?.balance ?? 0) - usedInBatch;
          if (days > balance + 1e-9) {
            return res.status(400).json({ error: `${name} 福利假天数不足：已用 ${w?.used ?? 0} / 共 ${w?.quota ?? 0} 天，本批合计申请 ${usedInBatch + days} 天；超出部分请改用事假或病假（扣工资）` });
          }
          welfareUsedInBatch.set(pid, usedInBatch + days);
        } else {
          // 事假/病假：必须设置扣除比例（0=不扣）
          if (pct === null) return res.status(400).json({ error: `第${i + 1}行（${name}）：事假/病假必须设置工资扣除比例（0-100）` });
          effPct = Math.round(pct);
        }
        cleaned.push({ personnel_id: pid, name, leave_type: leaveType, start_date: startDate || null, end_date: endDate || null, days, salary_deduct_percent: effPct });
      }
      batchLeaveItems = cleaned;
    }

    // 请假申请：提交前校验假期余额（提交即占用额度）
    let leavePersonnelId: number | null = null;
    let leaveInfo: { leave_type: string; start_date: string; end_date: string; days: number } | null = null;
    if (flow_type === 'leave') {
      const fd = parseFormData(form_data);
      leavePersonnelId = await resolvePersonnelId(userId, (req as any).user?.user_type);
      if (!leavePersonnelId) {
        return res.status(400).json({ error: '当前账号未关联人员档案，无法提交请假申请' });
      }
      const leaveType = String(fd.leave_type || '').trim();
      const startDate = String(fd.start_date || '').slice(0, 10);
      const endDate = String(fd.end_date || '').slice(0, 10);
      const days = Number(fd.duration_days) || 0;
      if (!startDate || !endDate || startDate > endDate) {
        return res.status(400).json({ error: '请假开始/结束日期无效' });
      }
      const balanceError = await validateLeaveBalance(leavePersonnelId, leaveType, days);
      if (balanceError) {
        return res.status(400).json({ error: balanceError });
      }
      leaveInfo = { leave_type: leaveType, start_date: startDate, end_date: endDate, days };
    }

    // 获取申请人信息（P1：按 user_type 路由查询，避免 ID 碰撞把人员单据标成管理员）
    let applicantName = '';
    let applicantDept = '';
    const resolvedApplicant = await resolveCurrentUser(userId, (req as any).user?.user_type);
    if (!resolvedApplicant) return res.status(404).json({ error: '用户不存在' });
    if (resolvedApplicant.type === 'admin') {
      applicantName = resolvedApplicant.name;
      if (resolvedApplicant.personnelId) {
        const personnel: any = await query('SELECT department FROM personnel WHERE id = ?', [resolvedApplicant.personnelId]);
        if (personnel.length > 0) applicantDept = personnel[0].department;
      }
    } else {
      const personnelUser: any = await query('SELECT id, name, department FROM personnel WHERE id = ? AND account_enabled = 1', [userId]);
      if (personnelUser.length === 0) return res.status(404).json({ error: '用户不存在' });
      applicantName = personnelUser[0].name;
      applicantDept = personnelUser[0].department || '';
    }

    // 获取流程模板，确定审批层级数
    // 优先从 approval_flow_approvers 表读取配置的审批级数
    const approversConfig: any = await query(
      'SELECT MAX(approval_level) as max_level FROM approval_flow_approvers WHERE flow_id = ?',
      [flow_id]
    );
    let totalLevels = 1;
    if (approversConfig.length > 0 && approversConfig[0].max_level) {
      // 使用新配置的审批级数
      totalLevels = approversConfig[0].max_level;
    } else {
      // 回退到旧的 approval_levels 配置
      const flow: any = await query('SELECT approval_levels FROM approval_flows WHERE id = ?', [flow_id]);
      if (flow.length > 0) {
        let levels = flow[0].approval_levels;
        if (typeof levels === 'string') levels = JSON.parse(levels);
        totalLevels = Array.isArray(levels) ? levels.length : 1;
      }
    }

    const requestNo = await generateRequestNo();

    // 获取该流程配置的抄送人
    const ccConfig: any = await query(
      'SELECT cc_id, cc_name FROM approval_flow_cc WHERE flow_id = ?',
      [flow_id]
    );
    const ccUsers = ccConfig.map((c: any) => ({ id: c.cc_id, type: c.cc_type || 'personnel', name: c.cc_name }));

    // 创建审批申请（approver_only 字段由最后一级审批人更新，申请人提交时置空）
    let cleanedFormData = form_data;
    try {
      const flowDef: any = await query('SELECT form_schema FROM approval_flows WHERE id = ?', [flow_id]);
      if (flowDef.length > 0) {
        let schema = flowDef[0].form_schema;
        if (typeof schema === 'string') schema = JSON.parse(schema);
        if (Array.isArray(schema)) {
          const approverOnlyFields = schema
            .filter((f: any) => f.approver_only)
            .map((f: any) => f.field);
          if (approverOnlyFields.length > 0 && Array.isArray(form_data)) {
            cleanedFormData = form_data.map((item: any) =>
              approverOnlyFields.includes(item.field) ? { ...item, value: '' } : item
            );
          }
        }
      }
    } catch (e) { /* 解析失败时保留原始数据 */ }

    // 批量报销：校验后的明细回写 form_data，保证落账与校验同口径
    if (flow_type === 'batch_expense' && batchExpenseItems && Array.isArray(cleanedFormData)) {
      cleanedFormData = cleanedFormData.map((item: any) =>
        item.field === 'batch_items' ? { ...item, value: JSON.stringify(batchExpenseItems) } : item
      );
    }

    const result: any = await query(`
      INSERT INTO approval_requests (
        request_no, flow_id, flow_type, flow_name, applicant_id, applicant_type, applicant_name,
        applicant_dept, status, current_level, total_levels, form_data, title, remark, cc_users
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', 1, ?, ?, ?, ?, ?)
    `, [
      requestNo, flow_id, flow_type, flow_name, userId,
      resolvedApplicant.type === 'admin' ? 'admin' : 'personnel',
      applicantName, applicantDept, totalLevels,
      typeof cleanedFormData === 'string' ? cleanedFormData : JSON.stringify(cleanedFormData),
      title || null, remark || null,
      ccUsers.length > 0 ? JSON.stringify(ccUsers) : null
    ]);

    await logOperation(req as Request, {
      operation_type: 'create',
      table_name: 'approval_requests',
      record_id: result.insertId,
      new_data: { request_no: requestNo, flow_type, title }
    });

    // 请假申请：提交即写入请假记录占用额度（pending），驳回/撤回时恢复
    if (flow_type === 'leave' && leaveInfo && leavePersonnelId) {
      try {
        await query(
          `INSERT INTO leave_records (request_id, request_no, personnel_id, leave_type, start_date, end_date, days, status)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'pending')
           ON DUPLICATE KEY UPDATE leave_type = VALUES(leave_type), start_date = VALUES(start_date),
             end_date = VALUES(end_date), days = VALUES(days), status = 'pending'`,
          [result.insertId, requestNo, leavePersonnelId, leaveInfo.leave_type, leaveInfo.start_date, leaveInfo.end_date, leaveInfo.days]
        );
        console.log(`请假申请提交，已占用额度：${requestNo} ${leaveInfo.leave_type} ${leaveInfo.days}天`);
      } catch (leaveErr: any) {
        console.error('写入请假记录失败:', leaveErr.message);
      }
    }

    // 批量请假：提交即写入多条请假记录占用额度（pending，扣除比例已逐行设置）
    if (flow_type === 'batch_leave' && batchLeaveItems && batchLeaveItems.length > 0) {
      try {
        for (let i = 0; i < batchLeaveItems.length; i++) {
          const it = batchLeaveItems[i];
          await query(
            `INSERT INTO leave_records (request_id, batch_seq, request_no, personnel_id, leave_type, start_date, end_date, days, salary_deduct_percent, status)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending')
             ON DUPLICATE KEY UPDATE leave_type = VALUES(leave_type), start_date = VALUES(start_date),
               end_date = VALUES(end_date), days = VALUES(days), salary_deduct_percent = VALUES(salary_deduct_percent), status = 'pending'`,
            [result.insertId, i + 1, requestNo, it.personnel_id, it.leave_type, it.start_date, it.end_date, it.days, it.salary_deduct_percent]
          );
        }
        console.log(`批量请假提交，已占用额度：${requestNo} 共${batchLeaveItems.length}条`);
      } catch (leaveErr: any) {
        console.error('写入批量请假记录失败:', leaveErr.message);
      }
    }

    res.json({ message: '申请已提交', id: result.insertId, request_no: requestNo });
  } catch (error: any) {
    console.error('创建申请错误:', error);
    res.status(500).json({ error: '创建申请失败' });
  }
});

// 审批操作（同意/驳回）
router.post('/requests/:id/approve', authenticate, async (req, res) => {
  try {
    const { id } = req.params;
    const { action, comment } = req.body; // action: approve | reject
    const userId = (req as any).user?.id;
    if (!userId) return res.status(401).json({ error: '未登录' });

    // 获取用户信息（兼容管理员账号和人员账号）
    const currentUser = await resolveCurrentUser(userId, (req as any).user?.user_type);
    if (!currentUser) return res.status(404).json({ error: '用户不存在' });
    const approverName = currentUser.name;

    // 获取申请单
    const requests: any = await query('SELECT * FROM approval_requests WHERE id = ?', [id]);
    if (requests.length === 0) return res.status(404).json({ error: '申请单不存在' });
    const request = requests[0];

    if (request.status !== 'pending') {
      return res.status(400).json({ error: `申请单状态为${request.status}，无法审批` });
    }

    // 申请人不能审批自己提交的单子
    if (isSameActorAsApplicant(request, userId, (req as any).user?.user_type)) {
      return res.status(403).json({ error: '申请人不能审批自己的申请单' });
    }

    // 审批权限校验
    let forcedByAdmin = false;
    if (currentUser.type === 'admin' && currentUser.role === 'admin') {
      // admin 账号保留任意级别强制审批特权
      forcedByAdmin = true;
    } else {
      const cfgApprovers: any = await getConfiguredApprovers(request.flow_id, request.current_level);
      if (cfgApprovers.length > 0) {
        // 已配置审批人：仅配置内的审批人可操作
        if (!isConfiguredApprover(cfgApprovers, currentUser, userId)) {
          const names = cfgApprovers.map((c: any) => c.resolved_name || c.approver_name).filter(Boolean);
          return res.status(403).json({
            error: `您不是第${request.current_level}级审批人（当前级别审批人：${names.join('、')}），无权审批`
          });
        }
      } else {
        // 该级别未配置审批人：回退旧逻辑，仅申请人的直接上级可审批
        const applicantPid = await resolveApplicantPersonnelId(request);
        const applicantInfo: any = applicantPid
          ? await query('SELECT supervisor_id FROM personnel WHERE id = ?', [applicantPid])
          : [];
        const supervisorId = applicantInfo[0]?.supervisor_id;
        if (!supervisorId || String(supervisorId) !== String(currentUser.personnelId ?? userId)) {
          return res.status(403).json({
            error: `该流程第${request.current_level}级未配置审批人，且您不是申请人的直接上级，无权审批`
          });
        }
      }
    }

    // 开票申请：最后一级审批提交前，回款金额必须与开票金额一致（回款金额由「更新数据」按钮记录）
    if (action === 'approve' && request.flow_type === 'invoice_request' && Number(request.current_level) >= Number(request.total_levels)) {
      const fd = parseFormData(request.form_data);
      const invoiceAmount = Number(fd.amount) || 0;
      const paymentAmount = Number(fd.payment_amount) || 0;
      if (Math.abs(invoiceAmount - paymentAmount) > 0.005) {
        return res.status(400).json({
          error: `回款金额（Rp ${paymentAmount.toFixed(2)}）与开票金额（Rp ${invoiceAmount.toFixed(2)}）不一致，请先点击「更新数据」提交收入明细并核对回款金额后再提交审批`
        });
      }
    }

    // 请假申请：最后一级审批人必须填写工资扣除比例（0-100）
    const { salary_deduct_percent } = req.body;
    let leaveDeductPercent: number | null = null;
    if (action === 'approve' && request.flow_type === 'leave' && Number(request.current_level) >= Number(request.total_levels)) {
      leaveDeductPercent = Number(salary_deduct_percent);
      if (salary_deduct_percent === undefined || salary_deduct_percent === null || salary_deduct_percent === '' || !isFinite(leaveDeductPercent) || leaveDeductPercent < 0 || leaveDeductPercent > 100) {
        return res.status(400).json({
          error: '最后一级审批必须填写工资扣除比例（0-100，0=不扣除，100=全额扣除请假期间工资）'
        });
      }
      leaveDeductPercent = Math.round(leaveDeductPercent);
      // 将扣除比例写入 form_data，便于详情展示
      let rawFd = typeof request.form_data === 'string' ? JSON.parse(request.form_data) : request.form_data;
      let formArr: any[] = Array.isArray(rawFd) ? rawFd : Object.entries(rawFd || {}).map(([field, value]) => ({ field, label: field, value }));
      const pctField = formArr.find((f: any) => f.field === 'salary_deduct_percent');
      if (pctField) {
        pctField.value = leaveDeductPercent;
        pctField.label = pctField.label || '工资扣除比例(%)';
      } else {
        formArr.push({ field: 'salary_deduct_percent', label: '工资扣除比例(%)', value: leaveDeductPercent });
      }
      await query('UPDATE approval_requests SET form_data = ? WHERE id = ?', [JSON.stringify(formArr), id]);
      request.form_data = formArr;
    }

    // 记录审批操作（admin 非本级配置审批人时标记为强制审批，便于审计）
    let approvalRole: string | null = null;
    if (forcedByAdmin) {
      const cfgApprovers: any = await getConfiguredApprovers(request.flow_id, request.current_level);
      if (!isConfiguredApprover(cfgApprovers, currentUser, userId)) {
        approvalRole = '管理员强制审批';
      }
    }
    await query(`
      INSERT INTO approval_records (request_id, request_no, approver_id, approver_type, approver_name, approval_level, approval_role, action, comment)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, [
      id, request.request_no, userId,
      currentUser.type === 'admin' ? 'admin' : 'personnel',
      approverName,
      request.current_level, approvalRole, action, comment || ''
    ]);

    if (action === 'reject') {
      // 驳回
      await query(`
        UPDATE approval_requests SET status = 'rejected', rejected_at = NOW() WHERE id = ?
      `, [id]);

      // 请假申请（含批量）：驳回后恢复已占用的假期额度
      if (request.flow_type === 'leave' || request.flow_type === 'batch_leave') {
        try {
          await query(
            `UPDATE leave_records SET status = 'rejected' WHERE request_id = ? AND status IN ('pending', 'approved')`,
            [id]
          );
          console.log(`${request.flow_type === 'batch_leave' ? '批量' : ''}请假申请驳回，已恢复假期额度：${request.request_no}`);
        } catch (leaveErr: any) {
          console.error('恢复假期额度失败:', leaveErr.message);
        }
      }

      await logOperation(req as Request, {
        operation_type: 'update',
        table_name: 'approval_requests',
        record_id: parseInt(id),
        new_data: { status: 'rejected', action: '驳回' }
      });

      res.json({ message: '已驳回' });
    } else if (action === 'approve') {
      // 同意，判断是否到最终级别
      if (request.current_level >= request.total_levels) {
        // 最终审批通过
        await query(`
          UPDATE approval_requests SET status = 'approved', approved_at = NOW() WHERE id = ?
        `, [id]);

        // 如果是设备付款申请，自动更新设备已还总额
        if (request.flow_type === 'payment') {
          try {
            let rawFormData = typeof request.form_data === 'string'
              ? JSON.parse(request.form_data)
              : request.form_data;

            // 转换为键值对
            const formData: any = {};
            if (Array.isArray(rawFormData)) {
              for (const item of rawFormData) {
                formData[item.field] = item.value;
              }
            } else {
              Object.assign(formData, rawFormData);
            }

            // 解析设备还款明细
            let equipmentPayments: any[] = [];
            if (formData.equipment_payments) {
              try {
                equipmentPayments = typeof formData.equipment_payments === 'string'
                  ? JSON.parse(formData.equipment_payments)
                  : formData.equipment_payments;
              } catch (e) { /* ignore */ }
            }

            if (equipmentPayments.length > 0) {
              for (const eq of equipmentPayments) {
                if (eq.id && eq.amount > 0) {
                  await query(
                    'UPDATE equipment SET total_paid = COALESCE(total_paid, 0) + ? WHERE id = ?',
                    [eq.amount, eq.id]
                  );
                }
              }
              console.log(`设备付款审批通过，已更新 ${equipmentPayments.length} 台设备的已还总额`);
            }
          } catch (payError: any) {
            console.error('更新设备已还总额失败:', payError.message);
          }
        }

        // 如果是请假申请，最终审批通过时生效请假记录（记录工资扣除比例）
        if (request.flow_type === 'leave') {
          try {
            await query(
              `UPDATE leave_records SET status = 'approved', salary_deduct_percent = ?
               WHERE request_id = ? AND status IN ('pending', 'approved')`,
              [leaveDeductPercent, id]
            );
            console.log(`请假申请审批通过：${request.request_no}，工资扣除比例 ${leaveDeductPercent}%`);
          } catch (leaveErr: any) {
            console.error('更新请假记录失败:', leaveErr.message);
          }
        }

        // 批量请假：最终审批通过，全部明细生效（扣除比例已在提交时逐行写入；福利假=0不扣薪，事假/病假=录入比例）
        if (request.flow_type === 'batch_leave') {
          try {
            await query(
              `UPDATE leave_records SET status = 'approved'
               WHERE request_id = ? AND status IN ('pending', 'approved')`,
              [id]
            );
            const cnt: any = await query('SELECT COUNT(*) c FROM leave_records WHERE request_id = ?', [id]);
            console.log(`批量请假审批通过：${request.request_no}，${cnt[0]?.c ?? 0} 条明细生效（福利假已扣减，事假/病假按录入比例扣薪）`);
          } catch (leaveErr: any) {
            console.error('批量请假生效失败:', leaveErr.message);
          }
        }

        // 如果是开票申请，最终审批通过时同步收入明细（幂等：正常情况下已由「更新数据」按钮提交，此处为兑底更新）
        if (request.flow_type === 'invoice_request') {
          try {
            const formData = parseFormData(request.form_data);
            await syncInvoiceIncome(request, formData, Number(formData.payment_amount) || 0);
          } catch (syncError: any) {
            console.error('同步收入明细失败:', syncError.message);
          }
        }

        // 如果是设备采购申请，自动创建设备记录
        if (request.flow_type === 'equipment_purchase') {
          try {
            let rawFormData = typeof request.form_data === 'string'
              ? JSON.parse(request.form_data)
              : request.form_data;

            // 转换为键值对: [{field, label, value}] → {field: value}
            const formData: any = {};
            if (Array.isArray(rawFormData)) {
              for (const item of rawFormData) {
                formData[item.field] = item.value;
              }
            } else {
              Object.assign(formData, rawFormData);
            }

            // 获取设备类型名称
            let equipment_name = '挖机';
            if (formData.equipment_type_id) {
              const types: any = await query('SELECT type_name FROM equipment_types WHERE id = ?', [formData.equipment_type_id]);
              if (types.length > 0) {
                equipment_name = types[0].type_name;
              }
            }

            // 生产年份归一化：日期控件可能传 YYYY-MM-DD，设备档案中只存 YYYY
            let productionYear: string | null = formData.production_year || null;
            if (productionYear && /^\d{4}-\d{2}-\d{2}/.test(String(productionYear))) {
              productionYear = String(productionYear).slice(0, 4);
            }

            // 是否结清：存在首付/分期信息视为贷款采购（未结清），否则视为全款结清
            const isPaidOff = (formData.down_payment || formData.monthly_payment || formData.repayment_method) ? 0 : 1;

            const archiveValues = [
              formData.equipment_id || null,
              equipment_name,
              formData.equipment_type_id || null,
              formData.model || null,
              formData.brand || null,
              formData.vin_number || null,
              formData.engine_number || null,
              formData.chassis_number || formData.chasis_number || null,
              formData.tonnage || null,
              Number(formData.quantity) || 1,
              productionYear,
              formData.purchase_date || null,
              formData.total_price ?? null,
              formData.down_payment ?? null,
              formData.repayment_method || null,
              formData.monthly_payment ?? null,
              formData.purchase_contract_no || null,
              formData.location || null,
              formData.customer || null,
              formData.remarks || null,
              isPaidOff,
              formData.status || '闲置中',
              equipment_name
            ];

            // 创建设备记录（归档到设备档案）
            // 同一设备编码重复归档（如驳回后重新提交并再次通过）时，更新已有档案
            const existing: any = formData.equipment_id
              ? await query('SELECT id FROM equipment WHERE equipment_id = ?', [formData.equipment_id])
              : [];

            if (existing.length > 0) {
              await query(`
                UPDATE equipment SET
                  equipment_name = ?, equipment_type_id = ?, model = ?, brand = ?,
                  vin_number = ?, engine_number = ?, chassis_number = ?, tonnage = ?,
                  quantity = ?, production_year = ?, purchase_date = ?, total_price = ?,
                  down_payment = ?, repayment_method = ?, monthly_payment = ?,
                  purchase_contract_no = ?, location = ?, customer = ?, remarks = ?,
                  is_paid_off = ?, category = ?
                WHERE id = ?
              `, [
                archiveValues[1], archiveValues[2], archiveValues[3], archiveValues[4],
                archiveValues[5], archiveValues[6], archiveValues[7], archiveValues[8],
                archiveValues[9], archiveValues[10], archiveValues[11], archiveValues[12],
                archiveValues[13], archiveValues[14], archiveValues[15],
                archiveValues[16], archiveValues[17], archiveValues[18], archiveValues[19],
                archiveValues[20], archiveValues[22],
                existing[0].id
              ]);
              console.log(`设备采购审批通过，已更新设备档案: ${formData.equipment_id}`);
            } else {
              await query(`
                INSERT INTO equipment (
                  equipment_id, equipment_name, equipment_type_id, model, brand,
                  vin_number, engine_number, chassis_number, tonnage, quantity,
                  production_year, purchase_date, total_price, down_payment,
                  repayment_method, monthly_payment,
                  purchase_contract_no, location, customer, remarks, is_paid_off,
                  status, category
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
              `, archiveValues);
              console.log(`设备采购审批通过，已自动归档到设备档案: ${formData.equipment_id}`);
            }
          } catch (eqError: any) {
            console.error('自动创建设备记录失败:', eqError.message);
          }
        }

        // 如果是费用报销申请，审批完成后自动归档到支出明细（cost_records）
        if (request.flow_type === 'expense_reimburse') {
          try {
            // 防重复：同一单据只归档一次（created_by 记录来源单号）
            const syncMark = `审批同步:${request.request_no}`;
            const dup: any = await query('SELECT id FROM cost_records WHERE created_by = ?', [syncMark]);
            if (dup.length === 0) {
              let rawFormData = typeof request.form_data === 'string'
                ? JSON.parse(request.form_data)
                : request.form_data;

              const formData: any = {};
              if (Array.isArray(rawFormData)) {
                for (const item of rawFormData) {
                  formData[item.field] = item.value;
                }
              } else {
                Object.assign(formData, rawFormData);
              }

              const expenseCategory = formData.expense_category || '其他支出';
              const baseType = formData.expense_type || formData.expense_category || '其他费用';
              const amount = Number(formData.amount) || 0;
              const costDate = /^\d{4}-\d{2}-\d{2}/.test(String(formData.expense_date || ''))
                ? String(formData.expense_date).slice(0, 10)
                : new Date().toISOString().split('T')[0];
              // 人员关联：优先表单选择的报销人员，回退申请人本人的人员档案（年度费用汇总依赖此关联）
              const linkedPersonnelId = Number(formData.personnel_id) || await resolveApplicantPersonnelId(request);

              // 差旅事由多行：逐行归档为差旅交通费（字典已撤销机票/酒店住宿），住宿起止/行程写入 description 供人员年度费用口径识别；兼容历史单选 travel_kind 单据
              let travelItems: any[] = [];
              if (formData.travel_items) {
                try {
                  const arr = typeof formData.travel_items === 'string' ? JSON.parse(formData.travel_items) : formData.travel_items;
                  travelItems = Array.isArray(arr) ? arr : [];
                } catch { travelItems = []; }
              }
              const entries: Array<{ type: string; amount: number; note: string }> = [];
              if (baseType === '差旅交通费' && travelItems.length > 0) {
                for (const it of travelItems) {
                  if (it.kind === '住宿') {
                    entries.push({ type: baseType, amount: Number(it.amount) || 0, note: `住宿起止：${it.start_date || '-'} 至 ${it.end_date || '-'}` });
                  } else if (it.kind === '机票') {
                    entries.push({ type: baseType, amount: Number(it.amount) || 0, note: `行程：${it.departure || '-'} → ${it.arrival || '-'}` });
                  }
                }
              } else {
                const expenseType = baseType;
                let travelNote = '';
                if (baseType === '差旅交通费' && formData.travel_kind) {
                  if (formData.travel_kind === '住宿') {
                    travelNote = `住宿起止：${formData.hotel_start_date || '-'} 至 ${formData.hotel_end_date || '-'}`;
                  } else if (formData.travel_kind === '机票') {
                    travelNote = `行程：${formData.departure_place || '-'} → ${formData.arrival_place || '-'}`;
                  }
                }
                entries.push({ type: expenseType, amount, note: travelNote });
              }
              // 防重复同步已在上方按 syncMark 检查，整单只归档一次，多行共用同一来源标记
              for (const e of entries) {
                const costDescription = [formData.description, e.note].filter(Boolean).join(' | ') || null;
                const costId = `COST-${uuidv4().slice(0, 8).toUpperCase()}`;
                await query(`
                  INSERT INTO cost_records (
                    cost_id, project_id, personnel_id, expense_category, expense_type, cost_type,
                    amount, payment_description, payment_date, cost_date,
                    payment_status, status, notes, description, created_by
                  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'paid', 'active', ?, ?, ?)
                `, [
                  costId,
                  formData.project_id || null,
                  linkedPersonnelId || null,
                  expenseCategory,
                  e.type,
                  e.type,
                  e.amount,
                  costDescription,
                  costDate,
                  costDate,
                  `审批单号 ${request.request_no}${formData.currency ? ` | 币种：${formData.currency}` : ''}`,
                  costDescription,
                  syncMark
                ]);
                console.log(`费用报销审批通过，已自动归档到支出明细 ${costId}（${request.request_no}，${e.type} Rp ${e.amount}）`);
              }
            }
          } catch (costError: any) {
            console.error('归档支出明细失败:', costError.message);
          }
        }

        // 批量报销：终审通过逐行归档支出明细（一行一条，created_by 带 #行号 防重）
        if (request.flow_type === 'batch_expense') {
          try {
            const syncMark = `审批同步:${request.request_no}`;
            const dup: any = await query('SELECT id FROM cost_records WHERE created_by LIKE ?', [`${syncMark}%`]);
            if (dup.length === 0) {
              const formData = parseFormData(request.form_data);
              let items = formData.batch_items;
              if (typeof items === 'string') { try { items = JSON.parse(items); } catch { items = []; } }
              const rows = Array.isArray(items) ? items : [];
              const fallbackPersonnelId = await resolveApplicantPersonnelId(request);
              for (let i = 0; i < rows.length; i++) {
                const it = rows[i];
                const amount = Number(it.amount) || 0;
                if (amount <= 0) continue;
                const costDate = /^\d{4}-\d{2}-\d{2}/.test(String(it.expense_date || ''))
                  ? String(it.expense_date).slice(0, 10)
                  : new Date().toISOString().split('T')[0];
                const expenseType = String(it.expense_type || it.expense_category || '其他费用');
                const desc = String(it.description || '').trim() || null;
                const costId = `COST-${uuidv4().slice(0, 8).toUpperCase()}`;
                await query(`
                  INSERT INTO cost_records (
                    cost_id, project_id, personnel_id, expense_category, expense_type, cost_type,
                    amount, payment_description, payment_date, cost_date,
                    payment_status, status, notes, description, created_by
                  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'paid', 'active', ?, ?, ?)
                `, [
                  costId,
                  it.project_id || null,
                  Number(it.personnel_id) || fallbackPersonnelId || null,
                  it.expense_category || '其他支出',
                  expenseType,
                  expenseType,
                  amount,
                  desc,
                  costDate,
                  costDate,
                  `审批单号 ${request.request_no} | 批量第${i + 1}行`,
                  desc,
                  `${syncMark}#${i + 1}`
                ]);
              }
              console.log(`批量报销审批通过，已逐行归档到支出明细 ${rows.length} 条（${request.request_no}）`);
            }
          } catch (costError: any) {
            console.error('批量报销归档支出明细失败:', costError.message);
          }
        }

        await logOperation(req as Request, {
          operation_type: 'update',
          table_name: 'approval_requests',
          record_id: parseInt(id),
          new_data: { status: 'approved', action: '通过' }
        });

        res.json({ message: '审批通过' });
      } else {
        // 进入下一级
        await query(`
          UPDATE approval_requests SET current_level = current_level + 1 WHERE id = ?
        `, [id]);
        res.json({ message: '已同意，进入下一级审批' });
      }
    } else {
      res.status(400).json({ error: '无效的操作类型' });
    }
  } catch (error: any) {
    console.error('审批操作错误:', error);
    res.status(500).json({ error: '审批操作失败' });
  }
});

// 开票申请：最后一级审批人「更新数据」——记录回款金额并提交/更新收入明细
router.post('/requests/:id/sync-income', authenticate, async (req, res) => {
  try {
    const { id } = req.params;
    const { payment_amount } = req.body;
    const userId = (req as any).user?.id;
    if (!userId) return res.status(401).json({ error: '未登录' });

    const currentUser = await resolveCurrentUser(userId, (req as any).user?.user_type);
    if (!currentUser) return res.status(404).json({ error: '用户不存在' });

    const requests: any = await query('SELECT * FROM approval_requests WHERE id = ?', [id]);
    if (requests.length === 0) return res.status(404).json({ error: '申请单不存在' });
    const request = requests[0];

    if (request.flow_type !== 'invoice_request') {
      return res.status(400).json({ error: '仅开票申请单支持更新数据' });
    }
    if (request.status !== 'pending') {
      return res.status(400).json({ error: `申请单状态为${request.status}，无法更新数据` });
    }
    if (Number(request.current_level) < Number(request.total_levels)) {
      return res.status(403).json({ error: `仅第${request.total_levels}级（最后一级）审批人可更新数据，当前审批进行到第${request.current_level}级` });
    }
    if (isSameActorAsApplicant(request, userId, (req as any).user?.user_type)) {
      return res.status(403).json({ error: '申请人不能更新自己申请单的数据' });
    }

    // 权限校验：与审批一致（admin 强制特权 / 配置审批人 / 未配置时直接上级兑底）
    const isFinalAdmin = currentUser.type === 'admin' && currentUser.role === 'admin';
    if (!isFinalAdmin) {
      const cfgApprovers: any = await getConfiguredApprovers(request.flow_id, request.current_level);
      if (cfgApprovers.length > 0) {
        if (!isConfiguredApprover(cfgApprovers, currentUser, userId)) {
          const names = cfgApprovers.map((c: any) => c.resolved_name || c.approver_name).filter(Boolean);
          return res.status(403).json({ error: `您不是第${request.current_level}级审批人（当前级别审批人：${names.join('、')}），无权更新数据` });
        }
      } else {
        const applicantPid = await resolveApplicantPersonnelId(request);
        const applicantInfo: any = applicantPid
          ? await query('SELECT supervisor_id FROM personnel WHERE id = ?', [applicantPid])
          : [];
        const supervisorId = applicantInfo[0]?.supervisor_id;
        if (!supervisorId || String(supervisorId) !== String(currentUser.personnelId ?? userId)) {
          return res.status(403).json({ error: `该流程第${request.current_level}级未配置审批人，且您不是申请人的直接上级，无权更新数据` });
        }
      }
    }

    const paymentAmount = Number(payment_amount);
    if (!isFinite(paymentAmount) || paymentAmount < 0) {
      return res.status(400).json({ error: '回款金额无效' });
    }

    // 更新申请单 form_data 中的回款金额
    let rawFormData = typeof request.form_data === 'string' ? JSON.parse(request.form_data) : request.form_data;
    let formArr: any[] = Array.isArray(rawFormData) ? rawFormData : Object.entries(rawFormData || {}).map(([field, value]) => ({ field, label: field, value }));
    const paymentField = formArr.find((f: any) => f.field === 'payment_amount');
    if (paymentField) {
      paymentField.value = paymentAmount;
      paymentField.label = paymentField.label || '回款金额';
    } else {
      // 插入到开票金额（amount）之后，便于详情展示
      const amountIdx = formArr.findIndex((f: any) => f.field === 'amount');
      formArr.splice(amountIdx + 1, 0, { field: 'payment_amount', label: '回款金额', value: paymentAmount });
    }
    await query('UPDATE approval_requests SET form_data = ? WHERE id = ?', [JSON.stringify(formArr), id]);

    // 同步收入明细（幂等：已存在则更新）
    const formData = parseFormData(formArr);
    const incomeRowId = await syncInvoiceIncome(request, formData, paymentAmount);

    // 记录操作历史
    await query(`
      INSERT INTO approval_records (request_id, request_no, approver_id, approver_type, approver_name, approval_level, approval_role, action, comment)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'sync', ?)
    `, [
      id, request.request_no, userId,
      currentUser.type === 'admin' ? 'admin' : 'personnel',
      currentUser.name, request.current_level, null,
      `更新数据：回款金额 Rp ${paymentAmount.toFixed(2)}，已提交收入明细`
    ]);

    await logOperation(req as Request, {
      operation_type: 'update',
      table_name: 'approval_requests',
      record_id: parseInt(id),
      new_data: { action: '更新数据', payment_amount: paymentAmount, income_record_id: incomeRowId }
    });

    const invoiceAmount = Number(formData.amount) || 0;
    res.json({
      message: Math.abs(invoiceAmount - paymentAmount) <= 0.005
        ? '数据已更新并提交收入明细，回款金额与开票金额一致，可以提交审批'
        : `数据已更新并提交收入明细（回款金额 Rp ${paymentAmount.toFixed(2)} / 开票金额 Rp ${invoiceAmount.toFixed(2)}，金额不一致时无法提交审批）`,
      income_record_id: incomeRowId,
      amount_matched: Math.abs(invoiceAmount - paymentAmount) <= 0.005
    });
  } catch (error: any) {
    console.error('开票申请更新数据错误:', error);
    res.status(500).json({ error: '更新数据失败' });
  }
});

// 撤回申请（仅申请人可操作，且状态为pending）
router.post('/requests/:id/withdraw', authenticate, async (req, res) => {
  try {
    const { id } = req.params;
    const userId = (req as any).user?.id;
    const userType = (req as any).user?.user_type;

    // P1：先取单据再做「ID+类型」双重比对，避免碰撞账号撤回他人单据
    const requests: any = await query('SELECT * FROM approval_requests WHERE id = ?', [id]);
    if (requests.length === 0) return res.status(404).json({ error: '申请单不存在或无权撤回' });
    const request = requests[0];
    if (!isSameActorAsApplicant(request, userId, userType)) {
      return res.status(404).json({ error: '申请单不存在或无权撤回' });
    }

    if (request.status !== 'pending') {
      return res.status(400).json({ error: `申请单状态为${request.status}，无法撤回` });
    }

    await query('UPDATE approval_requests SET status = ? WHERE id = ?', ['withdrawn', id]);

    // 请假申请（含批量）：撤回后恢复已占用的假期额度
    if (request.flow_type === 'leave' || request.flow_type === 'batch_leave') {
      try {
        await query(
          `UPDATE leave_records SET status = 'withdrawn' WHERE request_id = ? AND status IN ('pending', 'approved')`,
          [id]
        );
        console.log(`请假申请撤回，已恢复假期额度：${request.request_no}`);
      } catch (leaveErr: any) {
        console.error('恢复假期额度失败:', leaveErr.message);
      }
    }

    res.json({ message: '已撤回' });
  } catch (error: any) {
    console.error('撤回申请错误:', error);
    res.status(500).json({ error: '撤回失败' });
  }
});

// ============================================
// 审批设置接口（仅管理员）
// ============================================

// 获取可设置为审批人的人员列表（已开通账号的人员）
router.get('/settings/available-approvers', authenticate, authorize('admin'), async (req, res) => {
  try {
    // 从 personnel 表获取已开通账号的人员
    const personnel: any = await query(
      `SELECT id, employee_id, name, department, position, email
       FROM personnel
       WHERE account_enabled = 1 AND status = 1
       ORDER BY department, name`
    );
    // 从 users 表获取管理员用户（也作为可选项）
    const adminUsers: any = await query(
      `SELECT id, username, role
       FROM users
       WHERE status = 1
       ORDER BY username`
    );
    res.json({ data: { personnel, adminUsers } });
  } catch (error) {
    console.error('获取可用审批人列表错误:', error);
    res.status(500).json({ error: '获取可用审批人列表失败' });
  }
});

// 获取指定流程的审批人配置
router.get('/settings/approvers/:flowId', authenticate, async (req, res) => {
  try {
    const { flowId } = req.params;
    const approvers: any = await query(
      `SELECT * FROM approval_flow_approvers WHERE flow_id = ? ORDER BY approval_level, id`,
      [flowId]
    );
    res.json({ data: approvers });
  } catch (error) {
    console.error('获取审批人配置错误:', error);
    res.status(500).json({ error: '获取审批人配置失败' });
  }
});

// 保存/更新指定流程的审批人配置（整体替换）
router.put('/settings/approvers/:flowId', authenticate, authorize('admin'), async (req: any, res) => {
  try {
    const { flowId } = req.params;
    const { approvers } = req.body; // [{ approval_level, approver_type, approver_id, approver_name }]

    // 验证流程存在
    const flows: any = await query('SELECT id FROM approval_flows WHERE id = ?', [flowId]);
    if (flows.length === 0) {
      return res.status(404).json({ error: '流程不存在' });
    }

    // 删除旧配置
    await query('DELETE FROM approval_flow_approvers WHERE flow_id = ?', [flowId]);

    // 插入新配置
    if (Array.isArray(approvers) && approvers.length > 0) {
      for (const item of approvers) {
        await query(
          `INSERT INTO approval_flow_approvers (flow_id, approval_level, approver_type, approver_id, approver_name)
           VALUES (?, ?, ?, ?, ?)`,
          [flowId, item.approval_level, item.approver_type || 'personnel', item.approver_id, item.approver_name || '']
        );
      }
    }

    await logOperation(req as Request, {
      operation_type: 'update',
      table_name: 'approval_flow_approvers',
      record_id: parseInt(flowId),
      new_data: { flow_id: flowId, approvers_count: approvers?.length || 0 }
    });

    res.json({ message: '审批人配置已保存' });
  } catch (error: any) {
    console.error('保存审批人配置错误:', error);
    res.status(500).json({ error: '保存审批人配置失败' });
  }
});

// 获取所有流程的审批人配置（用于审批设置页面）
router.get('/settings/all-approvers', authenticate, authorize('admin'), async (req, res) => {
  try {
    const flows: any = await query(
      'SELECT id, flow_code, flow_name, flow_type, icon, description FROM approval_flows WHERE status = 1 ORDER BY sort_order, flow_name'
    );
    const approvers: any = await query(
      'SELECT * FROM approval_flow_approvers ORDER BY flow_id, approval_level, id'
    );

    // 按 flow_id 分组
    const result: any = {};
    for (const flow of flows) {
      result[flow.id] = {
        ...flow,
        approvers: approvers.filter((a: any) => a.flow_id === flow.id)
      };
    }
    res.json({ data: result });
  } catch (error) {
    console.error('获取所有审批人配置错误:', error);
    res.status(500).json({ error: '获取审批人配置失败' });
  }
});

// ============================================
// 抄送相关接口
// ============================================

// 获取指定流程的抄送人配置
router.get('/settings/cc/:flowId', authenticate, async (req, res) => {
  try {
    const { flowId } = req.params;
    const ccList: any = await query(
      'SELECT * FROM approval_flow_cc WHERE flow_id = ? ORDER BY id',
      [flowId]
    );
    res.json({ data: ccList });
  } catch (error) {
    console.error('获取抄送人配置错误:', error);
    res.status(500).json({ error: '获取抄送人配置失败' });
  }
});

// 保存/更新指定流程的抄送人配置（整体替换）
router.put('/settings/cc/:flowId', authenticate, authorize('admin'), async (req: any, res) => {
  try {
    const { flowId } = req.params;
    const { cc_users } = req.body; // [{ cc_type, cc_id, cc_name }]

    // 验证流程存在
    const flows: any = await query('SELECT id FROM approval_flows WHERE id = ?', [flowId]);
    if (flows.length === 0) {
      return res.status(404).json({ error: '流程不存在' });
    }

    // 删除旧配置
    await query('DELETE FROM approval_flow_cc WHERE flow_id = ?', [flowId]);

    // 插入新配置
    if (Array.isArray(cc_users) && cc_users.length > 0) {
      for (const item of cc_users) {
        await query(
          `INSERT INTO approval_flow_cc (flow_id, cc_type, cc_id, cc_name)
           VALUES (?, ?, ?, ?)`,
          [flowId, item.cc_type || 'personnel', item.cc_id, item.cc_name || '']
        );
      }
    }

    await logOperation(req as Request, {
      operation_type: 'update',
      table_name: 'approval_flow_cc',
      record_id: parseInt(flowId),
      new_data: { flow_id: flowId, cc_count: cc_users?.length || 0 }
    });

    res.json({ message: '抄送人配置已保存' });
  } catch (error: any) {
    console.error('保存抄送人配置错误:', error);
    res.status(500).json({ error: '保存抄送人配置失败' });
  }
});

// 获取所有流程的抄送人配置（用于审批设置页面）
router.get('/settings/all-cc', authenticate, authorize('admin'), async (req, res) => {
  try {
    const flows: any = await query(
      'SELECT id, flow_code, flow_name, flow_type, icon, description FROM approval_flows WHERE status = 1 ORDER BY sort_order, flow_name'
    );
    const ccList: any = await query(
      'SELECT * FROM approval_flow_cc ORDER BY flow_id, id'
    );

    // 按 flow_id 分组
    const result: any = {};
    for (const flow of flows) {
      result[flow.id] = {
        ...flow,
        cc_users: ccList.filter((c: any) => c.flow_id === flow.id)
      };
    }
    res.json({ data: result });
  } catch (error) {
    console.error('获取所有抄送人配置错误:', error);
    res.status(500).json({ error: '获取所有抄送人配置失败' });
  }
});

// 获取审批统计
router.get('/stats', authenticate, async (req, res) => {
  try {
    const userId = (req as any).user?.id;
    const myMatch = applicantMatch('', userId, (req as any).user?.user_type);
    const results: any = await Promise.all([
      query(`SELECT status, COUNT(*) as count FROM approval_requests GROUP BY status`),
      query(`SELECT status, COUNT(*) as count FROM approval_requests WHERE ${myMatch.sql} GROUP BY status`, myMatch.params)
    ]);
    const totalStats = results[0];
    const myStats = results[1];

    const pendingResult: any = await query(`SELECT COUNT(*) as count FROM approval_requests WHERE status = 'pending'`);
    const pendingCount = pendingResult[0]?.count || 0;

    res.json({
      data: {
        total: totalStats,
        my: myStats,
        pending_total: pendingCount
      }
    });
  } catch (error) {
    console.error('获取审批统计错误:', error);
    res.status(500).json({ error: '获取审批统计失败' });
  }
});

// ============================================
// 待办/未读统计接口
// ============================================

// 获取待我审批的数量
router.get('/stats/pending-count', authenticate, async (req, res) => {
  try {
    const userId = (req as any).user?.id;
    if (!userId) return res.status(401).json({ error: '未登录' });

    // 获取用户信息
    let userType = (req as any).user?.user_type;
    let user: any = null;
    let personnelId = null;

    if (!userType) {
      const adminUser: any = await query('SELECT id, role, personnel_id FROM users WHERE id = ?', [userId]);
      if (adminUser.length > 0) {
        userType = 'admin';
        user = adminUser[0];
        personnelId = user.personnel_id;
      } else {
        const personnelUser: any = await query('SELECT id, name, department FROM personnel WHERE id = ? AND account_enabled = 1', [userId]);
        if (personnelUser.length > 0) {
          userType = 'personnel';
          user = { id: personnelUser[0].id, role: 'personnel' };
          personnelId = personnelUser[0].id;
        } else {
          return res.json({ data: { count: 0 } });
        }
      }
    } else if (userType === 'personnel') {
      const userInfo: any = await query('SELECT id, name, department FROM personnel WHERE id = ? AND account_enabled = 1', [userId]);
      if (userInfo.length === 0) return res.json({ data: { count: 0 } });
      user = { id: userInfo[0].id, role: 'personnel' };
      personnelId = userInfo[0].id;
    } else {
      const userInfo: any = await query('SELECT id, role, personnel_id FROM users WHERE id = ?', [userId]);
      if (userInfo.length === 0) return res.json({ data: { count: 0 } });
      user = userInfo[0];
      personnelId = user.personnel_id;
    }

    // 找出直接上级是当前用户的人员
    let subordinateIds: any[] = [];
    if (personnelId) {
      const subResult: any = await query('SELECT id FROM personnel WHERE supervisor_id = ? AND status = 1', [personnelId]);
      subordinateIds = subResult;
    }
    const subordinateApplicantIds = subordinateIds.map((s: any) => s.id);

    // 查询待审批数量
    let sql = `
      SELECT COUNT(DISTINCT ar.id) as count
      FROM approval_requests ar
      WHERE ar.status = 'pending'
        AND (
          EXISTS (
            SELECT 1 FROM approval_flow_approvers afa
            WHERE afa.flow_id = ar.flow_id
              AND afa.approval_level = ar.current_level
              AND afa.approver_id = ?
              AND afa.approver_type = 'personnel'
          )
    `;
    const params: any[] = [personnelId ?? -1];

    if (user.role === 'admin') {
      sql += ' OR 1=1';
    } else if (subordinateApplicantIds.length > 0) {
      sql += ' OR ar.applicant_id IN (?)';
      params.push(subordinateApplicantIds);
    }

    // 排除自己提交的单据（P1：ID+类型双重比对）
    const excl = applicantMatch('ar', userId, userType);
    sql += `) AND NOT (${excl.sql})`;
    params.push(...excl.params);
    const result: any = await query(sql, params);
    const count = result[0]?.count || 0;

    res.json({ data: { count } });
  } catch (error) {
    console.error('获取待审批数量错误:', error);
    res.status(500).json({ error: '获取待审批数量失败' });
  }
});

// 获取抄送未读数量
router.get('/stats/cc-unread-count', authenticate, async (req, res) => {
  try {
    const userId = (req as any).user?.id;
    if (!userId) return res.status(401).json({ error: '未登录' });

    // 查询抄送给我且我未读的数量（P1：ID+类型双重匹配，避免碰撞串号）
    const ccIn = ccMatchSql('cc_users', userId, (req as any).user?.user_type);
    const ccRead = ccMatchSql('cc_read_users', userId, (req as any).user?.user_type);
    const sql = `
      SELECT COUNT(*) as count
      FROM approval_requests
      WHERE ${ccIn.sql}
        AND (
          cc_read_users IS NULL
          OR NOT ${ccRead.sql}
        )
    `;
    const result: any = await query(sql, [...ccIn.params, ...ccRead.params]);
    const count = result[0]?.count || 0;

    res.json({ data: { count } });
  } catch (error) {
    console.error('获取抄送未读数量错误:', error);
    res.status(500).json({ error: '获取抄送未读数量失败' });
  }
});

// 标记抄送为已读
router.post('/requests/:id/cc-read', authenticate, async (req, res) => {
  try {
    const { id } = req.params;
    const userId = (req as any).user?.id;
    if (!userId) return res.status(401).json({ error: '未登录' });
    const userType = (req as any).user?.user_type === 'admin' ? 'admin' : 'personnel';

    // 获取当前抄送已读列表
    const requests: any = await query('SELECT cc_read_users FROM approval_requests WHERE id = ?', [id]);
    if (requests.length === 0) return res.status(404).json({ error: '申请单不存在' });

    let ccReadUsers: any[] = [];
    if (requests[0].cc_read_users) {
      ccReadUsers = typeof requests[0].cc_read_users === 'string'
        ? JSON.parse(requests[0].cc_read_users)
        : requests[0].cc_read_users;
    }

    // 检查是否已标记（ID+类型双重比对）
    const alreadyRead = ccReadUsers.some((u: any) => Number(u.id) === Number(userId) && (u.type || 'personnel') === userType);
    if (alreadyRead) {
      return res.json({ message: '已标记' });
    }

    // 获取用户姓名（P1：按 user_type 路由查询，避免碰撞取错名字）
    const me = await resolveCurrentUser(userId, (req as any).user?.user_type);
    const userName = me?.name || '';

    // 添加已读记录
    ccReadUsers.push({
      id: userId,
      type: userType,
      name: userName,
      read_at: new Date().toISOString()
    });

    await query('UPDATE approval_requests SET cc_read_users = ? WHERE id = ?', [
      JSON.stringify(ccReadUsers),
      id
    ]);

    res.json({ message: '已标记为已读' });
  } catch (error) {
    console.error('标记抄送已读错误:', error);
    res.status(500).json({ error: '标记失败' });
  }
});

export default router;
