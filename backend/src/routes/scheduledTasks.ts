import { Router, Request } from 'express';
import { query } from '../config/database';
import { authenticate, authorize, AuthRequest } from '../middleware/auth';
import { logOperation } from '../middleware/operationLogger';
import { parseCron, prevRun, nextRun, nextRuns } from '../utils/cron';
import { TASK_MAP } from '../services/scheduledTasks';
import { runTask, reloadTasks, getSchedulerStatus, isTaskRunning, TaskBusyError } from '../services/scheduler';

const router = Router();

// 应触发时间过去该时长仍无执行记录，判定为「未按时执行」
const MISSED_GRACE_MS = 10 * 60 * 1000;
// 手动执行最多同步等待该时长，超时则转为后台继续执行
const MANUAL_WAIT_MS = 20 * 1000;

const toTime = (v: any) => (v ? new Date(v).getTime() : 0);

/**
 * 运行状况：
 *   disabled 已停用 / running 执行中 / missed 未按时执行 / failed 最近一次失败 / normal 正常 / pending 等待首次执行
 */
function computeHealth(task: any, now: Date) {
  let next_run_at: Date | null = null;
  let expected_run_at: Date | null = null;
  let cron_error: string | null = null;
  try {
    const p = parseCron(task.cron_expr);
    next_run_at = nextRun(p, now);
    expected_run_at = prevRun(p, now);
  } catch (e: any) {
    cron_error = e.message;
  }

  let health = 'normal';
  if (!task.enabled) health = 'disabled';
  else if (cron_error) health = 'failed';
  else if (task.running) health = 'running';
  else if (
    expected_run_at
    && expected_run_at.getTime() >= toTime(task.schedule_since)
    && now.getTime() - expected_run_at.getTime() > MISSED_GRACE_MS
    && toTime(task.last_run_at) < expected_run_at.getTime()
  ) health = 'missed';
  else if (task.last_status === 'failed') health = 'failed';
  else if (!task.last_run_at) health = 'pending';

  return {
    next_run_at: task.enabled ? next_run_at : null,
    expected_run_at: health === 'missed' ? expected_run_at : null,
    cron_error,
    health,
  };
}

// 任务列表（含运行状况与近 7 天执行统计）
router.get('/', authenticate, async (req, res) => {
  try {
    const rows: any = await query('SELECT * FROM scheduled_tasks ORDER BY id');
    const stats: any = await query(`
      SELECT task_key,
             SUM(status = 'success') AS success_count,
             SUM(status = 'failed') AS failed_count,
             SUM(status = 'skipped') AS skipped_count,
             ROUND(AVG(CASE WHEN status = 'success' THEN duration_ms END)) AS avg_duration_ms
      FROM scheduled_task_logs
      WHERE start_time >= DATE_SUB(NOW(), INTERVAL 7 DAY)
      GROUP BY task_key
    `);
    const statMap = new Map<string, any>(stats.map((s: any) => [s.task_key, s]));
    const now = new Date();

    const data = rows
      .filter((r: any) => TASK_MAP.has(r.task_key))
      .map((r: any) => {
        const s = statMap.get(r.task_key);
        const task = { ...r, enabled: !!r.enabled, running: isTaskRunning(r.task_key) };
        return {
          ...task,
          ...computeHealth(task, now),
          stats_7d: {
            success: Number(s?.success_count || 0),
            failed: Number(s?.failed_count || 0),
            skipped: Number(s?.skipped_count || 0),
            avg_duration_ms: s?.avg_duration_ms != null ? Number(s.avg_duration_ms) : null,
          },
        };
      });

    res.json({ data, scheduler: getSchedulerStatus(), server_time: now });
  } catch (error: any) {
    console.error('获取定时任务列表错误:', error.message);
    res.status(500).json({ error: '获取定时任务列表失败' });
  }
});

// 校验 cron 表达式并预览后续执行时间
router.get('/cron-preview', authenticate, async (req, res) => {
  const expr = String(req.query.expr || '');
  try {
    const p = parseCron(expr);
    res.json({ valid: true, next_runs: nextRuns(p, 5) });
  } catch (e: any) {
    res.json({ valid: false, error: e.message, next_runs: [] });
  }
});

// 执行记录
router.get('/logs', authenticate, async (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page as string) || 1);
    const pageSize = Math.min(200, Math.max(1, parseInt(req.query.page_size as string) || 20));
    const { task_key, status, trigger_type, start_date, end_date } = req.query;

    let where = ' WHERE 1=1';
    const params: any[] = [];
    if (task_key) { where += ' AND l.task_key = ?'; params.push(task_key); }
    if (status) { where += ' AND l.status = ?'; params.push(status); }
    if (trigger_type) { where += ' AND l.trigger_type = ?'; params.push(trigger_type); }
    if (start_date) { where += ' AND l.start_time >= ?'; params.push(`${start_date} 00:00:00`); }
    if (end_date) { where += ' AND l.start_time <= ?'; params.push(`${end_date} 23:59:59`); }

    const countRows: any = await query(`SELECT COUNT(*) AS total FROM scheduled_task_logs l${where}`, params);
    const rows: any = await query(
      `SELECT l.*, t.task_name
       FROM scheduled_task_logs l
       LEFT JOIN scheduled_tasks t ON t.task_key = l.task_key
       ${where}
       ORDER BY l.id DESC
       LIMIT ? OFFSET ?`,
      [...params, pageSize, (page - 1) * pageSize]
    );
    res.json({ data: rows, total: countRows[0].total, page, page_size: pageSize });
  } catch (error: any) {
    console.error('获取定时任务执行记录错误:', error.message);
    res.status(500).json({ error: '获取执行记录失败' });
  }
});

// 修改执行周期 / 启停（管理员）
router.put('/:key', authenticate, authorize('admin'), async (req: AuthRequest, res) => {
  try {
    const { key } = req.params;
    const rows: any = await query('SELECT * FROM scheduled_tasks WHERE task_key = ?', [key]);
    if (!rows.length || !TASK_MAP.has(key)) return res.status(404).json({ error: '任务不存在' });
    const old = rows[0];

    const cronExpr = req.body.cron_expr !== undefined ? String(req.body.cron_expr).trim().replace(/\s+/g, ' ') : old.cron_expr;
    const enabled = req.body.enabled !== undefined ? (req.body.enabled ? 1 : 0) : old.enabled;
    try {
      parseCron(cronExpr);
    } catch (e: any) {
      return res.status(400).json({ error: `执行周期格式不正确：${e.message}` });
    }

    // 周期变更或由停用改为启用时，从现在起重新计算漏执行
    const resetSince = cronExpr !== old.cron_expr || (enabled && !old.enabled);
    await query(
      `UPDATE scheduled_tasks SET cron_expr = ?, enabled = ?, updated_by = ?${resetSince ? ', schedule_since = NOW()' : ''} WHERE task_key = ?`,
      [cronExpr, enabled, req.user?.username || null, key]
    );
    await reloadTasks();

    await logOperation(req as Request, {
      operation_type: 'update',
      table_name: 'scheduled_tasks',
      record_id: old.id,
      old_data: { task: old.task_name, cron_expr: old.cron_expr, enabled: !!old.enabled },
      new_data: { task: old.task_name, cron_expr: cronExpr, enabled: !!enabled },
    });
    res.json({ message: '已保存', data: { task_key: key, cron_expr: cronExpr, enabled: !!enabled } });
  } catch (error: any) {
    console.error('修改定时任务错误:', error.message);
    res.status(500).json({ error: '修改定时任务失败' });
  }
});

// 立即执行一次（管理员）
router.post('/:key/run', authenticate, authorize('admin'), async (req: AuthRequest, res) => {
  const { key } = req.params;
  const def = TASK_MAP.get(key);
  if (!def) return res.status(404).json({ error: '任务不存在' });
  if (isTaskRunning(key)) return res.status(409).json({ error: '该任务正在执行中，请稍后再试' });

  const job = runTask(key, 'manual', req.user?.username, undefined, req.body);
  job.catch(e => console.error(`[定时任务] ${key} 手动执行异常：`, e?.message || e));
  const timeout = new Promise<null>(resolve => setTimeout(() => resolve(null), MANUAL_WAIT_MS));

  try {
    const result = await Promise.race([job, timeout]);
    await logOperation(req as Request, {
      operation_type: 'update',
      table_name: 'scheduled_tasks',
      new_data: { action: '手动执行定时任务', task: def.name, status: result?.status || 'running' },
    });
    if (!result) return res.json({ status: 'running', message: '任务执行时间较长，已转入后台继续执行，请稍后查看执行记录' });
    res.json(result);
  } catch (e: any) {
    if (e instanceof TaskBusyError) return res.status(409).json({ error: e.message });
    console.error('手动执行定时任务错误:', e?.message);
    res.status(500).json({ error: '执行失败' });
  }
});

export default router;
