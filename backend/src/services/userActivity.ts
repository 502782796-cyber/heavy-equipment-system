/**
 * 用户活跃记录（系统管理 → 用户数据）
 * - 登录时创建一条会话（user_sessions），会话标识 sid 写入 JWT
 * - 每次认证通过的请求只在内存里累加，每 30 秒批量回写「最后活跃时间 / 接口调用次数」，避免每个请求都写库
 * - 前端页面可见且用户近期有操作时每分钟发一次心跳，用于判定在线（心跳不计入接口调用次数）
 * - 本功能上线前签发的旧令牌没有 sid，按「类型:用户ID:签发时间」生成会话标识，首次活跃时补建会话
 */
import crypto from 'crypto';
import { Request } from 'express';
import { query, getConnection } from '../config/database';

/** 最近多少分钟内有活跃视为在线 */
export const ONLINE_WINDOW_MINUTES = 5;
/** 令牌有效期（与 auth.ts 签发的 24h 一致），超过后会话必然已失效 */
export const SESSION_MAX_HOURS = 24;
const FLUSH_INTERVAL_MS = 30 * 1000;

/** 在线判定 SQL 片段（表别名可选） */
export const ONLINE_SQL = (alias = '') => {
  const p = alias ? `${alias}.` : '';
  return `(${p}logout_at IS NULL AND ${p}last_active_at >= NOW() - INTERVAL ${ONLINE_WINDOW_MINUTES} MINUTE AND COALESCE(${p}expires_at, ${p}login_at + INTERVAL ${SESSION_MAX_HOURS} HOUR) > NOW())`;
};

type Pending = {
  userType: string;
  userId: number;
  username: string | null;
  expiresAt: Date;
  events: { at: number; count: number }[];
  ip: string | null;
  ua: string | null;
};

const pending = new Map<string, Pending>();
let tableReady = false;
let flushTimer: NodeJS.Timeout | null = null;
let flushChain: Promise<void> = Promise.resolve();

export function newSessionId(): string {
  return crypto.randomUUID();
}

export function clientIp(req: Request): string | null {
  // 只信任本机 nginx 转发的客户端地址，直连接口时不采信可伪造的请求头
  const peer = req.socket?.remoteAddress || '';
  const localProxy = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(peer);
  const real = localProxy ? String(req.headers['x-real-ip'] || '') : '';
  return (real || req.ip || peer).slice(0, 45) || null;
}

function sessionKeyOf(user: any): string | null {
  if (!Number.isSafeInteger(user?.id) || user.id <= 0 || !['admin', 'personnel'].includes(user.user_type)) return null;
  if (user.sid) return String(user.sid);
  if (user.iat) return `legacy:${user.user_type}:${user.id}:${user.iat}`;
  return null;
}

/** 服务启动时检查表是否存在；缺表时不记录活跃数据，也不影响登录与业务接口 */
export async function initUserActivity(): Promise<void> {
  try {
    const rows: any = await query(
      `SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME IN ('user_sessions', 'user_session_daily')`
    );
    tableReady = rows.length === 2;
  } catch {
    tableReady = false;
  }
  if (!tableReady) {
    console.error('[用户活跃] 缺少 user_sessions 表，不记录用户活跃数据，请执行 sql/migration_user_activity_2026-11-18.sql');
    return;
  }
  if (!flushTimer) {
    flushTimer = setInterval(() => {
      flushActivity().catch(e => console.error('[用户活跃] 回写失败:', e?.message || e));
    }, FLUSH_INTERVAL_MS);
    flushTimer.unref();
  }
}

/** 登录成功时创建会话 */
export async function startSession(sid: string, user: { user_type: string; id: number; username: string }, req: Request) {
  if (!tableReady) return;
  try {
    await query(
      `INSERT INTO user_sessions (session_key, user_type, user_id, username, login_at, last_active_at, expires_at, ip_address, user_agent)
       VALUES (?, ?, ?, ?, NOW(), NOW(), NOW() + INTERVAL 24 HOUR, ?, ?)`,
      [sid, user.user_type, user.id, user.username, clientIp(req), String(req.headers['user-agent'] || '').slice(0, 255) || null]
    );
  } catch (e: any) {
    console.error('[用户活跃] 创建会话失败:', e?.message || e);
  }
}

/** 认证通过的请求：记录活跃（countRequest=false 用于心跳/退出，不计入接口调用次数） */
export function recordActivity(user: any, req: Request, countRequest = true) {
  if (!tableReady) return;
  const key = sessionKeyOf(user);
  if (!key) return;
  let entry = pending.get(key);
  if (!entry) {
    entry = {
      userType: user.user_type,
      userId: Number(user.id),
      username: user.username || null,
      expiresAt: new Date((user.exp || Math.floor(Date.now() / 1000) + 24 * 3600) * 1000),
      events: [],
      ip: clientIp(req),
      ua: String(req.headers['user-agent'] || '').slice(0, 255) || null,
    };
    pending.set(key, entry);
  }
  entry.events.push({ at: Math.floor(Date.now() / 1000) * 1000, count: countRequest ? 1 : 0 });
}

const dateKey = (at: number) => {
  const d = new Date(at);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

async function flushOne(key: string, e: Pending) {
  const conn = await getConnection();
  try {
    await conn.beginTransaction();
    const firstAt = new Date(Math.min(...e.events.map(v => v.at)));
    // 旧令牌从首次观测开始记录，不回填未观测到的历史登录次数和时长
    await conn.query(
      `INSERT IGNORE INTO user_sessions
       (session_key, user_type, user_id, username, login_at, last_active_at, expires_at, is_login, ip_address, user_agent)
       VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
      [key, e.userType, e.userId, e.username, firstAt, firstAt, e.expiresAt, e.ip, e.ua]
    );
    const [rows]: any = await conn.query('SELECT last_active_at, logout_at FROM user_sessions WHERE session_key = ? FOR UPDATE', [key]);
    if (rows[0].logout_at) { await conn.commit(); return; }
    let last = new Date(rows[0].last_active_at).getTime();
    const daily = new Map<string, { seconds: number; requests: number }>();
    const getDay = (at: number) => {
      const day = dateKey(at);
      if (!daily.has(day)) daily.set(day, { seconds: 0, requests: 0 });
      return daily.get(day)!;
    };
    let requests = 0;
    let seconds = 0;
    for (const event of e.events.sort((a, b) => a.at - b.at)) {
      if (event.at >= e.expiresAt.getTime()) continue;
      getDay(event.at).requests += event.count;
      requests += event.count;
      // 两次观测相隔超过5分钟时不把离线空档算入在线时长
      if (event.at > last && event.at - last <= ONLINE_WINDOW_MINUTES * 60000) {
        let from = last;
        while (from < event.at) {
          const midnight = new Date(from);
          midnight.setHours(24, 0, 0, 0);
          const to = Math.min(event.at, midnight.getTime());
          const n = Math.floor((to - from) / 1000);
          getDay(from).seconds += n;
          seconds += n;
          from = to;
        }
      }
      last = Math.max(last, event.at);
    }
    for (const [day, value] of daily) {
      await conn.query(
        `INSERT INTO user_session_daily (session_key, activity_date, duration_sec, request_count) VALUES (?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE duration_sec = duration_sec + VALUES(duration_sec), request_count = request_count + VALUES(request_count)`,
        [key, day, value.seconds, value.requests]
      );
    }
    await conn.query(
      `UPDATE user_sessions SET last_active_at = ?, duration_sec = duration_sec + ?, request_count = request_count + ? WHERE session_key = ?`,
      [new Date(last), seconds, requests, key]
    );
    await conn.commit();
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
}

/** 把内存中累计的活跃数据批量写库（先摘出快照再写，写库期间新到的请求进入下一批） */
export function flushActivity(onlyKey?: string): Promise<void> {
  // 串行处理快照，避免退出请求与定时批次同时写入导致重复计数
  const run = flushChain.then(() => flushPending(onlyKey));
  flushChain = run.catch(() => {});
  return run;
}

async function flushPending(onlyKey?: string) {
  if (!tableReady || pending.size === 0) return;
  const batch: [string, Pending][] = [];
  if (onlyKey) {
    const e = pending.get(onlyKey);
    if (!e) return;
    pending.delete(onlyKey);
    batch.push([onlyKey, e]);
  } else {
    batch.push(...pending.entries());
    pending.clear();
  }
  for (const [key, e] of batch) {
    try {
      await flushOne(key, e);
    } catch (err: any) {
      console.error('[用户活跃] 回写会话失败:', err?.message || err);
      const newer = pending.get(key);
      e.events.push(...(newer?.events || []));
      pending.set(key, e);
    }
  }
}

/** 主动退出：结束当前会话 */
export async function endSession(user: any) {
  if (!tableReady) return;
  const key = sessionKeyOf(user);
  if (!key) return;
  await flushActivity(key);
  await query(
    'UPDATE user_sessions SET logout_at = NOW() WHERE session_key = ? AND logout_at IS NULL',
    [key]
  );
}
