import { confirmMonthlyCosts, depreciationDetail, CostLine, ReviewInputError } from '../services/monthlyCostReviews';
import { Router } from 'express';
import { query } from '../config/database';
import { authenticate, AuthRequest } from '../middleware/auth';
import { logOperation } from '../middleware/operationLogger';

const router = Router();

// 当前操作人：管理账号按 users 表解析，人员账号按 personnel 表解析
// 普通指派使用 personnelId，月度支出确认使用 userId。
type Actor = {
  type: 'admin' | 'personnel';
  userId: number | null;
  personnelId: number | null;
  name: string;
};

async function resolveActor(req: AuthRequest): Promise<Actor | null> {
  const user = req.user;
  if (!user) return null;
  if (user.user_type === 'personnel') {
    const rows: any = await query('SELECT id, name FROM personnel WHERE id = ?', [user.personnel_id || user.id]);
    if (!rows.length) return null;
    return { type: 'personnel', userId: null, personnelId: Number(rows[0].id), name: rows[0].name };
  }
  const rows: any = await query('SELECT id, username, personnel_id FROM users WHERE id = ? AND status = 1', [user.id]);
  if (!rows.length) return null;
  return {
    type: 'admin',
    userId: Number(rows[0].id),
    personnelId: rows[0].personnel_id != null ? Number(rows[0].personnel_id) : null,
    name: rows[0].username
  };
}

// 月结按 users.id 指派，普通任务仍按 personnel.id 流转，两者的 ID 不混用。
const reviewJoin = 'LEFT JOIN monthly_cost_reviews r ON r.task_id = t.id';
const reviewerId = (actor: Actor) => actor.type === 'admin' && actor.name === 'admin' ? actor.userId : null;
const pendingCondition = "t.status = 'in_progress' AND (t.current_personnel_id = ? OR r.admin_user_id = ?)";

// 可见范围：所有账号（含管理账号）仅看与自己关联的任务——
// 自己发起、自己当前处理、或流转轨迹里出现过自己；其他人的任务互相不可见
function visibilityClause(actor: Actor): { sql: string; params: any[] } {
  const conds: string[] = [];
  const params: any[] = [];
  if (actor.userId != null) {
    conds.push('t.creator_user_id = ?', 'r.admin_user_id = ?');
    params.push(actor.userId, reviewerId(actor));
  }
  if (actor.personnelId != null) {
    conds.push('t.creator_personnel_id = ?', 't.current_personnel_id = ?');
    params.push(actor.personnelId, actor.personnelId);
    conds.push(`EXISTS (
      SELECT 1 FROM task_flow_steps s
      WHERE s.task_id = t.id AND (s.from_personnel_id = ? OR s.to_personnel_id = ?)
    )`);
    params.push(actor.personnelId, actor.personnelId);
  }
  if (!conds.length) return { sql: '1 = 0', params: [] };
  return { sql: `(${conds.join(' OR ')})`, params };
}

async function hasAccess(task: any, actor: Actor): Promise<boolean> {
  if (task.review_due_at) return task.admin_user_id === reviewerId(actor);
  if (actor.userId != null && Number(task.creator_user_id) === actor.userId) return true;
  const me = actor.personnelId;
  if (me == null) return false;
  if (Number(task.creator_personnel_id) === me || Number(task.current_personnel_id) === me) return true;
  const rows: any = await query(
    'SELECT 1 FROM task_flow_steps WHERE task_id = ? AND (from_personnel_id = ? OR to_personnel_id = ?) LIMIT 1',
    [task.id, me, me]
  );
  return rows.length > 0;
}

// MySQL DATE 按本地日期显示，避免转 UTC 后将截止日提前一天。
const fmtDate = (v: any) => {
  if (!v) return null;
  if (typeof v === 'string') return v.slice(0, 10);
  return [v.getFullYear(), String(v.getMonth() + 1).padStart(2, '0'), String(v.getDate()).padStart(2, '0')].join('-');
};

// 任务列表（支持关键字/状态/范围筛选 + 分页）
router.get('/', authenticate, async (req: AuthRequest, res) => {
  try {
    const actor = await resolveActor(req);
    if (!actor) return res.status(401).json({ error: '当前账号不可用' });
    const me = actor.personnelId;

    const page = Math.max(1, Number(req.query.page) || 1);
    const pageSize = Math.min(100, Math.max(1, Number(req.query.page_size) || 20));
    const keyword = String(req.query.keyword || '').trim();
    const status = String(req.query.status || '').trim();
    const scope = String(req.query.scope || '').trim();
    const sort = String(req.query.sort || '').trim();

    const vis = visibilityClause(actor);
    const where: string[] = [vis.sql];
    const params: any[] = [...vis.params];

    if (keyword) {
      where.push('(t.title LIKE ? OR t.task_no LIKE ? OR t.creator_name LIKE ? OR t.current_personnel_name LIKE ?)');
      const like = `%${keyword}%`;
      params.push(like, like, like, like);
    }
    if (status === 'in_progress' || status === 'finished') {
      where.push('t.status = ?');
      params.push(status);
    }
    if (scope === 'pending') {
      where.push(pendingCondition);
      params.push(me, reviewerId(actor));
    } else if (scope === 'created') {
      if (actor.type === 'personnel') {
        where.push('t.creator_personnel_id = ?');
        params.push(me);
      } else {
        where.push('t.creator_user_id = ?');
        params.push(actor.userId);
      }
    }
    const whereSql = where.join(' AND ');

    const totalRow: any = await query(`SELECT COUNT(*) AS n FROM task_flows t ${reviewJoin} WHERE ${whereSql}`, params);
    const orderBy = sort === 'priority'
      ? "(t.status = 'in_progress') DESC, t.priority DESC, t.updated_at DESC"
      : sort === 'due'
        ? "(t.status = 'in_progress') DESC, (t.due_date IS NULL) ASC, t.due_date ASC, t.updated_at DESC"
        : "(t.status = 'in_progress') DESC, t.updated_at DESC";
    const rows: any = await query(
      `SELECT t.id, t.task_no, t.title, t.description, t.attachments, t.priority, t.due_date, t.status,
              t.creator_name, t.creator_type, t.creator_personnel_id, t.creator_user_id,
              t.current_personnel_id, t.current_personnel_name, t.step_count,
              t.finished_at, t.finished_by, t.created_at, t.updated_at, r.due_at AS review_due_at
       FROM task_flows t ${reviewJoin}
       WHERE ${whereSql}
       ORDER BY ${orderBy}
       LIMIT ? OFFSET ?`,
      [...params, pageSize, (page - 1) * pageSize]
    );

    // 为卡片渲染「流转链路」：发起人 → 历次接收人（按节点顺序）
    const chainMap = new Map<number, any[]>();
    if (rows.length) {
      const ids = rows.map((r: any) => r.id);
      const steps: any = await query(
        `SELECT task_id, step_no, action, from_personnel_id, from_name, to_personnel_id, to_name
         FROM task_flow_steps WHERE task_id IN (?) ORDER BY task_id, step_no, id`,
        [ids]
      );
      for (const r of rows) {
        chainMap.set(r.id, [{ name: r.creator_name, personnel_id: r.creator_personnel_id, kind: 'creator' }]);
      }
      for (const s of steps) {
        const chain = chainMap.get(Number(s.task_id));
        if (chain && s.to_name) {
          chain.push({ name: s.to_name, personnel_id: s.to_personnel_id, kind: 'handler', action: s.action });
        }
      }
    }

    // 待我处理 / 我发起 数量（用于页签角标）
    const pendingSql = `SELECT COUNT(*) AS n FROM task_flows t ${reviewJoin} WHERE ${pendingCondition}`;
    const createdParams: any[] = [];
    let createdSql = '';
    if (actor.type === 'personnel') {
      createdSql = 'SELECT COUNT(*) AS n FROM task_flows t WHERE t.creator_personnel_id = ?';
      createdParams.push(me);
    } else {
      createdSql = 'SELECT COUNT(*) AS n FROM task_flows t WHERE t.creator_user_id = ?';
      createdParams.push(actor.userId);
    }
    const [pendingRow, createdRow, statusRows] = await Promise.all([
      query(pendingSql, [me, reviewerId(actor)]),
      query(createdSql, createdParams),
      query(`SELECT t.status, COUNT(*) AS n FROM task_flows t ${reviewJoin} WHERE ${vis.sql} GROUP BY t.status`, vis.params)
    ]);
    const statusCount: Record<string, number> = { in_progress: 0, finished: 0 };
    for (const s of statusRows as any[]) statusCount[s.status] = Number(s.n) || 0;

    res.json({
      data: rows.map((r: any) => ({
        ...r,
        due_date: fmtDate(r.due_date),
        chain: chainMap.get(r.id) || [],
        can_act: r.status === 'in_progress' && (r.review_due_at ? reviewerId(actor) != null : me != null && Number(r.current_personnel_id) === me)
      })),
      total: Number(totalRow[0]?.n) || 0,
      page,
      page_size: pageSize,
      pending_count: Number((pendingRow as any)[0]?.n) || 0,
      created_count: Number((createdRow as any)[0]?.n) || 0,
      in_progress_count: statusCount.in_progress,
      finished_count: statusCount.finished
    });
  } catch (error) {
    console.error('获取任务列表错误:', error);
    res.status(500).json({ error: '获取任务列表失败' });
  }
});

// 任务收件箱：增量拉取「指派/转派给我」的新流转节点（全局右下角新任务弹窗用）
// since 为上次已知的最大步骤 id；首次不传 since 只返回 max_step 用于初始化，不回刷历史任务
// 注意：必须注册在 /:id 之前，否则 inbox 会被当成任务 id
router.get('/inbox', authenticate, async (req: AuthRequest, res) => {
  try {
    const actor = await resolveActor(req);
    if (!actor) return res.status(401).json({ error: '当前账号不可用' });
    const me = actor.personnelId;
    const admin = reviewerId(actor);
    if (me == null && admin == null) return res.json({ data: [], max_step: 0 });

    const maxRow: any = await query(
      `SELECT COALESCE(MAX(s.id), 0) AS m FROM task_flow_steps s
       LEFT JOIN monthly_cost_reviews r ON r.task_id = s.task_id
       WHERE s.to_personnel_id = ? OR (r.admin_user_id = ? AND s.action = 'assign')`,
      [me, admin]
    );
    const maxStep = Number(maxRow[0]?.m) || 0;
    // since=0 是合法水位（从未收过任务的新账号），只有「未传 since」才视为首次初始化
    const hasSince = req.query.since !== undefined && req.query.since !== '';
    const since = Number(req.query.since);
    if (!hasSince || !Number.isFinite(since) || since < 0 || since >= maxStep) {
      return res.json({ data: [], max_step: maxStep });
    }

    // 只提醒「最新节点仍指向我且任务进行中」的接收：已被继续转走/结束的不弹；自己发起的不弹
    const rows: any = await query(
      `SELECT s.id AS step_id, s.action, s.from_name, s.remark, s.created_at,
              t.id AS task_id, t.task_no, t.title, t.priority, t.due_date
       FROM task_flow_steps s
       JOIN task_flows t ON t.id = s.task_id ${reviewJoin}
       WHERE (s.to_personnel_id = ? OR r.admin_user_id = ?) AND s.id > ?
         AND s.action IN ('assign', 'transfer')
         AND ${pendingCondition}
         AND s.id = (SELECT MAX(s2.id) FROM task_flow_steps s2 WHERE s2.task_id = t.id)
         AND (s.from_personnel_id IS NULL OR s.from_personnel_id <> ?)
       ORDER BY s.id ASC LIMIT 20`,
      [me, admin, since, me, admin, me]
    );
    res.json({
      data: rows.map((r: any) => ({ ...r, due_date: fmtDate(r.due_date) })),
      max_step: maxStep
    });
  } catch (error) {
    console.error('获取任务收件箱错误:', error);
    res.status(500).json({ error: '获取任务收件箱失败' });
  }
});

// 任务详情：主表 + 完整流转轨迹 + 流程人员（流程上的人都能查看进展）
router.get('/:id', authenticate, async (req: AuthRequest, res) => {
  try {
    const actor = await resolveActor(req);
    if (!actor) return res.status(401).json({ error: '当前账号不可用' });

    const rows: any = await query(
      `SELECT t.*, r.admin_user_id, r.due_at AS review_due_at FROM task_flows t ${reviewJoin} WHERE t.id = ?`, [req.params.id]
    );
    if (!rows.length) return res.status(404).json({ error: '任务不存在' });
    const task = rows[0];
    if (!(await hasAccess(task, actor))) return res.status(403).json({ error: '无权查看该任务' });

    const steps: any = await query(
      'SELECT * FROM task_flow_steps WHERE task_id = ? ORDER BY step_no ASC, id ASC',
      [task.id]
    );
    const participants: any = await query(
      `SELECT personnel_id, name, MIN(seq) AS first_seq FROM (
         SELECT from_personnel_id AS personnel_id, from_name AS name, id AS seq FROM task_flow_steps
           WHERE task_id = ? AND from_personnel_id IS NOT NULL
         UNION ALL
         SELECT to_personnel_id AS personnel_id, to_name AS name, id AS seq FROM task_flow_steps
           WHERE task_id = ? AND to_personnel_id IS NOT NULL
       ) x GROUP BY personnel_id, name ORDER BY first_seq ASC`,
      [task.id, task.id]
    );

    let review;
    if (task.review_due_at) {
      const reviewRows: any = await query('SELECT snapshot, cost_type, period_month FROM monthly_cost_reviews WHERE task_id = ?', [task.id]);
      const { snapshot, cost_type, period_month } = reviewRows[0];
      const lines = cost_type === 'depreciation'
        ? snapshot.lines.map((line: CostLine) => depreciationDetail(line, period_month))
        : snapshot.lines;
      review = { cost_type, year_month: period_month, lines, total: snapshot.total };
      participants.push({ personnel_id: null, name: 'admin' });
    }
    const isCurrent = !review && actor.personnelId != null && Number(task.current_personnel_id) === actor.personnelId;
    res.json({
      data: {
        ...task,
        review,
        due_date: fmtDate(task.due_date),
        steps,
        participants,
        permissions: {
          can_confirm_cost: !!review && task.status === 'in_progress',
          can_transfer: isCurrent && task.status === 'in_progress',
          can_finish: isCurrent && task.status === 'in_progress'
        }
      }
    });
  } catch (error) {
    console.error('获取任务详情错误:', error);
    res.status(500).json({ error: '获取任务详情失败' });
  }
});

router.post('/:id/confirm-cost', authenticate, async (req: AuthRequest, res) => {
  try {
    const actor = await resolveActor(req);
    const admin = actor && reviewerId(actor);
    if (!admin) return res.status(403).json({ error: '仅指定的 admin 账号可确认' });
    const result = await confirmMonthlyCosts(Number(req.params.id), admin, req.body?.edits);
    if (result === 'expired') return res.status(409).json({ error: '已到自动确认时间，修改未提交' });
    if (result === 'forbidden') return res.status(403).json({ error: '无权确认此任务' });
    if (result !== 'posted') return res.status(409).json({ error: '该任务已处理，请刷新查看' });
    res.json({ message: '确认成功，已写入支出明细' });
  } catch (error: any) {
    if (error instanceof ReviewInputError) return res.status(400).json({ error: error.message });
    console.error('月度支出确认失败', error.code);
    res.status(500).json({ error: '入账失败，请刷新任务后重试' });
  }
});

// 发起任务：直接指派给某个人
router.post('/', authenticate, async (req: AuthRequest, res) => {
  try {
    const actor = await resolveActor(req);
    if (!actor) return res.status(401).json({ error: '当前账号不可用' });

    const title = String(req.body.title || '').trim();
    const description = req.body.description != null ? String(req.body.description).trim() : null;
    const priority = [1, 2, 3].includes(Number(req.body.priority)) ? Number(req.body.priority) : 2;
    const dueDate = req.body.due_date ? String(req.body.due_date).slice(0, 10) : null;
    const assigneeId = Number(req.body.assignee_id);
    const remark = req.body.remark != null ? String(req.body.remark).trim() : null;
    // 附件口径同设备/合同/项目：仅保留上传接口返回的元数据字段，JSON 数组落库
    const rawAttachments = Array.isArray(req.body.attachments) ? req.body.attachments : [];
    const attachments = rawAttachments.slice(0, 30)
      .map((f: any) => ({
        filename: String(f?.filename || '').slice(0, 255),
        url: String(f?.url || '').slice(0, 500),
        storageName: String(f?.storageName || '').slice(0, 255),
        size: Number(f?.size) || 0,
        mimetype: String(f?.mimetype || '').slice(0, 100)
      }))
      .filter((f: any) => f.url && f.storageName);

    if (!title) return res.status(400).json({ error: '请填写任务标题' });
    if (!assigneeId) return res.status(400).json({ error: '请选择指派人员' });

    const assignees: any = await query('SELECT id, name, status, account_enabled FROM personnel WHERE id = ?', [assigneeId]);
    if (!assignees.length) return res.status(400).json({ error: '指派人员不存在' });
    if (Number(assignees[0].status) !== 1) return res.status(400).json({ error: '只能指派给在职人员' });
    if (Number(assignees[0].account_enabled) !== 1) return res.status(400).json({ error: '只能指派给已开通账号的人员' });
    const assignee = assignees[0];

    const result: any = await query(
      `INSERT INTO task_flows
        (title, description, attachments, priority, due_date, status, creator_type, creator_user_id, creator_personnel_id,
         creator_name, current_personnel_id, current_personnel_name, step_count)
       VALUES (?, ?, ?, ?, ?, 'in_progress', ?, ?, ?, ?, ?, ?, 1)`,
      [
        title, description, attachments.length ? JSON.stringify(attachments) : null, priority, dueDate, actor.type, actor.userId, actor.personnelId,
        actor.name, assignee.id, assignee.name
      ]
    );
    const taskId = Number(result.insertId);
    const now = new Date();
    const ymd = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
    const taskNo = `TF${ymd}-${String(taskId).padStart(4, '0')}`;
    await query('UPDATE task_flows SET task_no = ? WHERE id = ?', [taskNo, taskId]);

    await query(
      `INSERT INTO task_flow_steps (task_id, step_no, action, from_personnel_id, from_name, to_personnel_id, to_name, remark)
       VALUES (?, 1, 'assign', ?, ?, ?, ?, ?)`,
      [taskId, actor.personnelId, actor.name, assignee.id, assignee.name, remark]
    );

    await logOperation(req, {
      operation_type: 'create',
      table_name: 'task_flows',
      record_id: taskId,
      new_data: { task_no: taskNo, title, assignee_id: assignee.id, assignee_name: assignee.name, attachments: attachments.length }
    });

    res.json({ message: '任务创建成功', id: taskId, task_no: taskNo });
  } catch (error) {
    console.error('创建任务错误:', error);
    res.status(500).json({ error: '创建任务失败' });
  }
});

// 转派：仅当前处理人可把任务继续指定给其他人
router.post('/:id/transfer', authenticate, async (req: AuthRequest, res) => {
  try {
    const actor = await resolveActor(req);
    if (!actor) return res.status(401).json({ error: '当前账号不可用' });
    if (actor.personnelId == null) return res.status(403).json({ error: '仅当前处理人可以转派任务' });

    const rows: any = await query('SELECT * FROM task_flows WHERE id = ?', [req.params.id]);
    if (!rows.length) return res.status(404).json({ error: '任务不存在' });
    const task = rows[0];
    if (task.creator_type === 'system') return res.status(403).json({ error: '月度结算请使用确认入账' });
    if (task.status !== 'in_progress') return res.status(400).json({ error: '该任务已结束' });
    if (Number(task.current_personnel_id) !== actor.personnelId) {
      return res.status(403).json({ error: '仅当前处理人可以转派任务' });
    }

    const toId = Number(req.body.to_personnel_id);
    const remark = req.body.remark != null ? String(req.body.remark).trim() : null;
    if (!toId) return res.status(400).json({ error: '请选择转派人员' });
    if (toId === actor.personnelId) return res.status(400).json({ error: '不能转派给自己' });

    const targets: any = await query('SELECT id, name, status, account_enabled FROM personnel WHERE id = ?', [toId]);
    if (!targets.length) return res.status(400).json({ error: '转派人员不存在' });
    if (Number(targets[0].status) !== 1) return res.status(400).json({ error: '只能转派给在职人员' });
    if (Number(targets[0].account_enabled) !== 1) return res.status(400).json({ error: '只能转派给已开通账号的人员' });
    const target = targets[0];

    const stepNo = Number(task.step_count) + 1;
    await query(
      `UPDATE task_flows SET current_personnel_id = ?, current_personnel_name = ?, step_count = ? WHERE id = ?`,
      [target.id, target.name, stepNo, task.id]
    );
    await query(
      `INSERT INTO task_flow_steps (task_id, step_no, action, from_personnel_id, from_name, to_personnel_id, to_name, remark)
       VALUES (?, ?, 'transfer', ?, ?, ?, ?, ?)`,
      [task.id, stepNo, actor.personnelId, actor.name, target.id, target.name, remark]
    );

    await logOperation(req, {
      operation_type: 'update',
      table_name: 'task_flows',
      record_id: task.id,
      old_data: { current_personnel_id: task.current_personnel_id, current_personnel_name: task.current_personnel_name },
      new_data: { current_personnel_id: target.id, current_personnel_name: target.name, action: 'transfer' }
    });

    res.json({ message: '转派成功', current_personnel_name: target.name });
  } catch (error) {
    console.error('转派任务错误:', error);
    res.status(500).json({ error: '转派任务失败' });
  }
});

// 结束任务：仅当前处理人可结束
router.post('/:id/finish', authenticate, async (req: AuthRequest, res) => {
  try {
    const actor = await resolveActor(req);
    if (!actor) return res.status(401).json({ error: '当前账号不可用' });
    if (actor.personnelId == null) return res.status(403).json({ error: '仅当前处理人可以结束任务' });

    const rows: any = await query('SELECT * FROM task_flows WHERE id = ?', [req.params.id]);
    if (!rows.length) return res.status(404).json({ error: '任务不存在' });
    const task = rows[0];
    if (task.creator_type === 'system') return res.status(403).json({ error: '月度结算请使用确认入账' });
    if (task.status !== 'in_progress') return res.status(400).json({ error: '该任务已结束' });
    if (Number(task.current_personnel_id) !== actor.personnelId) {
      return res.status(403).json({ error: '仅当前处理人可以结束任务' });
    }

    const remark = req.body.remark != null ? String(req.body.remark).trim() : null;
    const stepNo = Number(task.step_count) + 1;
    await query(
      `UPDATE task_flows SET status = 'finished', finished_at = NOW(), finished_by = ?, step_count = ? WHERE id = ?`,
      [actor.name, stepNo, task.id]
    );
    await query(
      `INSERT INTO task_flow_steps (task_id, step_no, action, from_personnel_id, from_name, remark)
       VALUES (?, ?, 'finish', ?, ?, ?)`,
      [task.id, stepNo, actor.personnelId, actor.name, remark]
    );

    await logOperation(req, {
      operation_type: 'update',
      table_name: 'task_flows',
      record_id: task.id,
      old_data: { status: task.status },
      new_data: { status: 'finished', finished_by: actor.name, action: 'finish' }
    });

    res.json({ message: '任务已结束' });
  } catch (error) {
    console.error('结束任务错误:', error);
    res.status(500).json({ error: '结束任务失败' });
  }
});

export default router;
