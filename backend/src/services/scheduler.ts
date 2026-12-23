/**
 * 进程内定时任务调度器
 * - 每分钟整点对齐检查一次，命中 cron 的已启用任务即触发（同一任务同一分钟只触发一次）
 * - 同一任务上一次未结束时，本次定时触发记为「跳过」，手动执行则提示稍后再试
 * - 每次执行写入 scheduled_task_logs，并回写 scheduled_tasks 的最近执行状态，供页面监测
 */
import { checkDueMonthlyCosts } from './monthlyCostReviews';
import { query } from '../config/database';
import { parseCron, cronMatches, ParsedCron } from '../utils/cron';
import { TASK_DEFINITIONS, TASK_MAP } from './scheduledTasks';

interface CachedTask {
  task_key: string;
  cron_expr: string;
  enabled: boolean;
  parsed: ParsedCron | null;
}

export type TriggerType = 'schedule' | 'manual';

export interface RunResult {
  log_id: number;
  status: 'success' | 'failed' | 'skipped';
  message: string;
  duration_ms: number;
}

export class TaskBusyError extends Error {}

const MINUTE = 60000;
const MAX_MESSAGE_LEN = 1000;
const MAX_ERROR_LEN = 8000;

const cache = new Map<string, CachedTask>();
const running = new Set<string>();
let timer: NodeJS.Timeout | null = null;
let lastCheckedMinute = 0;
let startedAt: Date | null = null;
let lastTickAt: Date | null = null;

const truncate = (s: string | null | undefined, n: number) => (s && s.length > n ? s.slice(0, n) : s ?? null);

/** 重新从数据库加载任务配置（修改周期/启停后调用） */
export async function reloadTasks(): Promise<void> {
  const rows: any = await query('SELECT task_key, cron_expr, enabled FROM scheduled_tasks');
  cache.clear();
  for (const r of rows) {
    if (!TASK_MAP.has(r.task_key)) continue; // 代码中已下线的任务不再调度
    let parsed: ParsedCron | null = null;
    try {
      parsed = parseCron(r.cron_expr);
    } catch (e: any) {
      console.error(`[定时任务] ${r.task_key} cron 表达式无效（${r.cron_expr}）：${e.message}`);
    }
    cache.set(r.task_key, { task_key: r.task_key, cron_expr: r.cron_expr, enabled: !!r.enabled, parsed });
  }
}

export function isTaskRunning(key: string): boolean {
  return running.has(key);
}

export function getSchedulerStatus() {
  return {
    started_at: startedAt,
    last_tick_at: lastTickAt,
    // 超过 2 分钟没有心跳视为调度器异常（正常每分钟一次）
    alive: !!lastTickAt && Date.now() - lastTickAt.getTime() < 2 * MINUTE + 5000,
    running_tasks: Array.from(running),
  };
}

/** 执行一次任务并记录执行结果 */
export async function runTask(key: string, trigger: TriggerType, operator?: string, scheduledAt?: Date, params?: Record<string, any>): Promise<RunResult> {
  const def = TASK_MAP.get(key);
  if (!def) throw new Error(`任务不存在：${key}`);

  if (running.has(key)) {
    if (trigger === 'manual') throw new TaskBusyError('该任务正在执行中，请稍后再试');
    const now = new Date();
    const message = '上一次执行尚未结束，本次跳过';
    const ins: any = await query(
      `INSERT INTO scheduled_task_logs (task_key, trigger_type, triggered_by, status, scheduled_at, start_time, end_time, duration_ms, message)
       VALUES (?, ?, ?, 'skipped', ?, ?, ?, 0, ?)`,
      [key, trigger, operator || 'system', scheduledAt || null, now, now, message]
    );
    return { log_id: ins.insertId, status: 'skipped', message, duration_ms: 0 };
  }

  running.add(key);
  try {
    const start = new Date();
    const ins: any = await query(
      `INSERT INTO scheduled_task_logs (task_key, trigger_type, triggered_by, status, scheduled_at, start_time)
       VALUES (?, ?, ?, 'running', ?, ?)`,
      [key, trigger, operator || 'system', scheduledAt || null, start]
    );
    const logId = ins.insertId;
    await query(`UPDATE scheduled_tasks SET last_run_at = ?, last_status = 'running' WHERE task_key = ?`, [start, key]);

    let status: 'success' | 'failed' = 'success';
    let message = '';
    let error: string | null = null;
    try {
      message = (await def.run(params)) || '执行完成';
    } catch (e: any) {
      status = 'failed';
      message = e?.message || String(e);
      error = e?.stack || message;
    }

    const end = new Date();
    const duration = end.getTime() - start.getTime();
    await query(
      'UPDATE scheduled_task_logs SET status = ?, end_time = ?, duration_ms = ?, message = ?, error = ? WHERE id = ?',
      [status, end, duration, truncate(message, MAX_MESSAGE_LEN), truncate(error, MAX_ERROR_LEN), logId]
    );
    await query(
      'UPDATE scheduled_tasks SET last_finish_at = ?, last_status = ?, last_duration_ms = ?, last_message = ? WHERE task_key = ?',
      [end, status, duration, truncate(message, MAX_MESSAGE_LEN), key]
    );
    console.log(`[定时任务] ${def.name}（${trigger === 'manual' ? '手动' : '定时'}）${status === 'success' ? '成功' : '失败'}，耗时 ${duration}ms：${message}`);
    return { log_id: logId, status, message, duration_ms: duration };
  } finally {
    running.delete(key);
  }
}

function checkMinute(minuteTs: number) {
  const at = new Date(minuteTs);
  for (const t of cache.values()) {
    if (!t.enabled || !t.parsed || !cronMatches(t.parsed, at)) continue;
    runTask(t.task_key, 'schedule', 'system', at).catch(e => {
      console.error(`[定时任务] ${t.task_key} 执行记录写入失败：`, e?.message || e);
    });
  }
}

function tick() {
  void checkDueMonthlyCosts();
  lastTickAt = new Date();
  const cur = Math.floor(Date.now() / MINUTE) * MINUTE;
  // 事件循环被阻塞跨过整分时补查错过的分钟（最多回补 5 分钟）
  let m = Math.max(lastCheckedMinute + MINUTE, cur - 4 * MINUTE);
  for (; m <= cur; m += MINUTE) checkMinute(m);
  lastCheckedMinute = cur;
}

function scheduleNextTick() {
  // 对齐到下一个整分后 1 秒，避免累计漂移
  const delay = MINUTE - (Date.now() % MINUTE) + 1000;
  timer = setTimeout(() => {
    try {
      tick();
    } catch (e: any) {
      console.error('[定时任务] 调度检查异常：', e?.message || e);
    }
    scheduleNextTick();
  }, delay);
}

/** 服务启动时调用：登记任务清单、清理中断的执行记录并开始调度（dispatch=false 时只登记不自动触发） */
export async function startScheduler(dispatch = true): Promise<void> {
  const tables: any = await query(
    `SELECT TABLE_NAME FROM information_schema.TABLES
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME IN ('scheduled_tasks', 'scheduled_task_logs')`
  );
  if (tables.length < 2) {
    console.error('[定时任务] 缺少 scheduled_tasks / scheduled_task_logs 表，调度器未启动，请执行 sql/migration_scheduled_tasks_2026-11-05.sql');
    return;
  }

  // 登记代码中的任务：新任务按默认周期启用；已有任务只同步名称/说明/默认周期，保留页面上设置的周期与启停
  for (const def of TASK_DEFINITIONS) {
    await query(
      `INSERT INTO scheduled_tasks (task_key, task_name, description, cron_expr, default_cron, enabled, schedule_since)
       VALUES (?, ?, ?, ?, ?, 1, NOW())
       ON DUPLICATE KEY UPDATE task_name = VALUES(task_name), description = VALUES(description), default_cron = VALUES(default_cron)`,
      [def.key, def.name, def.description, def.defaultCron, def.defaultCron]
    );
  }

  await reloadTasks();
  if (!dispatch) {
    console.log('[定时任务] SCHEDULER_DISABLED=1，仅登记任务，不自动触发');
    return;
  }

  // 上次进程退出时仍在执行的记录标记为中断
  await query(
    `UPDATE scheduled_task_logs SET status = 'failed', end_time = NOW(), message = '服务重启，执行被中断'
     WHERE status = 'running'`
  );
  await query(`UPDATE scheduled_tasks SET last_status = 'failed', last_message = '服务重启，执行被中断' WHERE last_status = 'running'`);

  if (timer) clearTimeout(timer);
  startedAt = new Date();
  lastTickAt = startedAt;
  lastCheckedMinute = Math.floor(Date.now() / MINUTE) * MINUTE; // 启动当分钟不补触发
  void checkDueMonthlyCosts(); // 重启补处理已经到期的待办
  scheduleNextTick();
  console.log(`[定时任务] 调度器已启动，共 ${cache.size} 个任务，已启用 ${Array.from(cache.values()).filter(t => t.enabled).length} 个`);
}
