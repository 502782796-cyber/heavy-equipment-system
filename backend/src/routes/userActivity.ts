import { Router, Response, NextFunction } from 'express';
import { query } from '../config/database';
import { authenticate, AuthRequest } from '../middleware/auth';
import { ONLINE_SQL, flushActivity } from '../services/userActivity';

const router = Router();

const MENU_PATH = '/user-activity';
const DAY_MS = 24 * 3600 * 1000;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

// 管理员账号（users 表）不受菜单权限限制；人员账号需在权限配置中授予本菜单
async function requireMenu(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    if (req.user?.user_type === 'admin') {
      const accounts: any = await query('SELECT id FROM users WHERE id = ? AND status = 1', [req.user.id]);
      if (accounts.length) return next();
      return res.status(403).json({ error: '权限不足' });
    }
    if (req.user?.user_type !== 'personnel') return res.status(403).json({ error: '权限不足' });
    const rows: any = await query('SELECT menu_permissions FROM personnel WHERE id = ? AND account_enabled = 1', [
      req.user.personnel_id || req.user.id,
    ]);
    let perms: any = [];
    try { perms = JSON.parse(rows[0]?.menu_permissions || '[]'); } catch { perms = []; }
    if (Array.isArray(perms) && perms.includes(MENU_PATH)) return next();
  } catch (e) {
    console.error('校验菜单权限失败:', e);
  }
  return res.status(403).json({ error: '权限不足' });
}

const pad2 = (n: number) => String(n).padStart(2, '0');
const ymd = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;

/** 统计区间：start_date ~ end_date（含当天），缺省为近 7 天 */
function parseRange(q: any): { start: string; end: string; rs: Date; re: Date } | null {
  const today = new Date();
  const end = q.end_date ? String(q.end_date) : ymd(today);
  const start = q.start_date ? String(q.start_date) : ymd(new Date(today.getTime() - 6 * DAY_MS));
  if (!DATE_RE.test(start) || !DATE_RE.test(end) || start > end) return null;
  const rs = new Date(`${start}T00:00:00`);
  const re = new Date(`${end}T00:00:00`);
  if (!Number.isFinite(rs.getTime()) || !Number.isFinite(re.getTime()) || ymd(rs) !== start || ymd(re) !== end
      || re.getTime() - rs.getTime() > 365 * DAY_MS) return null;
  re.setDate(re.getDate() + 1);
  return { start, end, rs, re };
}

const userKey = (type: string, id: number) => `${type}:${id}`;

// 每个账号的在线状态、登录/活跃情况与使用频次
router.get('/users', authenticate, requireMenu, async (req: AuthRequest, res) => {
  try {
    const range = parseRange(req.query);
    if (!range) return res.status(400).json({ error: '日期范围不正确' });
    const { rs, re } = range;

    await flushActivity();
    // 登录次数只统计真实登录事件，旧令牌的补建会话不作为一次新登录
    const logins: any = await query(
      `SELECT user_type, user_id, COUNT(*) AS login_count FROM user_sessions
       WHERE is_login = 1 AND login_at >= ? AND login_at < ? GROUP BY user_type, user_id`, [rs, re]
    );
    // 时长、请求次数和活跃天数按每日事实汇总，避免跨天会话污染日期筛选
    const activity: any = await query(
      `SELECT s.user_type, s.user_id, SUM(d.duration_sec) AS duration_sec, SUM(d.request_count) AS request_count,
              COUNT(DISTINCT d.activity_date) AS active_days, COUNT(DISTINCT s.session_key) AS session_count
       FROM user_session_daily d JOIN user_sessions s ON s.session_key = d.session_key
       WHERE d.activity_date >= ? AND d.activity_date <= ? GROUP BY s.user_type, s.user_id`,
      [range.start, range.end]
    );
    // 全部历史：最近登录 / 最近活跃 / 当前在线
    const latest: any = await query(
      `SELECT user_type, user_id, MAX(CASE WHEN is_login = 1 THEN login_at END) AS last_login_at, MAX(last_active_at) AS last_active_at,
              SUM(${ONLINE_SQL()}) AS online_sessions
       FROM user_sessions GROUP BY user_type, user_id`
    );
    const onlineRows: any = await query(
      `SELECT user_type, user_id, ip_address FROM user_sessions WHERE ${ONLINE_SQL()} ORDER BY last_active_at DESC`
    );
    const ops: any = await query(
      `SELECT user_type, user_id, COUNT(*) AS cnt FROM operation_logs
       WHERE created_at >= ? AND created_at < ? AND user_type IS NOT NULL
       GROUP BY user_type, user_id`,
      [rs, re]
    );

    const agg = new Map<string, any>(activity.map((r: any) => [userKey(r.user_type, r.user_id), r]));
    for (const login of logins) {
      const k = userKey(login.user_type, login.user_id);
      const a = agg.get(k) || {};
      a.login_count = Number(login.login_count);
      agg.set(k, a);
    }
    const latestMap = new Map<string, any>(latest.map((r: any) => [userKey(r.user_type, r.user_id), r]));
    const ipMap = new Map<string, string>();
    for (const r of onlineRows) {
      const k = userKey(r.user_type, r.user_id);
      if (!ipMap.has(k) && r.ip_address) ipMap.set(k, r.ip_address);
    }
    const opsMap = new Map<string, number>(ops.map((r: any) => [userKey(r.user_type, r.user_id), Number(r.cnt) || 0]));

    // 账号清单：启用中的管理员账号与人员账号；已停用但区间内有活跃的账号也列出
    const admins: any = await query('SELECT id, username, role, status, last_login FROM users');
    const people: any = await query(
      `SELECT id, name, email, department, position, account_enabled FROM personnel
       WHERE account_enabled = 1 OR id IN (SELECT user_id FROM user_sessions WHERE user_type = 'personnel')`
    );
    const rows: any[] = [];
    const pushRow = (base: any) => {
      const k = userKey(base.user_type, base.user_id);
      const a = agg.get(k);
      const l = latestMap.get(k);
      const enabled = !!base.account_enabled;
      if (!enabled && !a && !opsMap.get(k)) return;
      const online = enabled && Number(l?.online_sessions) > 0;
      rows.push({
        ...base,
        account_enabled: enabled,
        online,
        online_sessions: enabled ? Number(l?.online_sessions) || 0 : 0,
        online_ip: ipMap.get(k) || null,
        last_login_at: l?.last_login_at || base.fallback_last_login || null,
        last_active_at: l?.last_active_at || null,
        login_count: a?.login_count || 0,
        active_days: Number(a?.active_days) || 0,
        duration_sec: Number(a?.duration_sec) || 0,
        avg_session_sec: a && a.session_count ? Math.round(Number(a.duration_sec) / Number(a.session_count)) : 0,
        request_count: Number(a?.request_count) || 0,
        operation_count: opsMap.get(k) || 0,
      });
    };
    for (const u of admins) {
      pushRow({
        user_type: 'admin', user_id: u.id, account: u.username, name: u.username, role: u.role,
        department: null, position: null, account_enabled: u.status === 1, fallback_last_login: u.last_login,
      });
    }
    for (const p of people) {
      pushRow({
        user_type: 'personnel', user_id: p.id, account: p.email, name: p.name, role: 'personnel',
        department: p.department, position: p.position, account_enabled: p.account_enabled === 1,
      });
    }
    for (const r of rows) delete r.fallback_last_login;

    // 在线优先，其次按最近活跃
    rows.sort((x, y) =>
      Number(y.online) - Number(x.online)
      || (new Date(y.last_active_at || 0).getTime() - new Date(x.last_active_at || 0).getTime())
    );

    const active = rows.filter(r => r.active_days > 0 || r.login_count > 0 || r.operation_count > 0);
    const totalDuration = rows.reduce((s, r) => s + r.duration_sec, 0);
    const totalSessions = Array.from(agg.values()).reduce((s, a) => s + (Number(a.session_count) || 0), 0);
    res.json({
      data: rows,
      summary: {
        online_users: rows.filter(r => r.online).length,
        total_accounts: rows.filter(r => r.account_enabled).length,
        active_users: active.length,
        login_count: rows.reduce((s, r) => s + r.login_count, 0),
        total_duration_sec: totalDuration,
        avg_session_sec: totalSessions ? Math.round(totalDuration / totalSessions) : 0,
        request_count: rows.reduce((s, r) => s + r.request_count, 0),
        operation_count: rows.reduce((s, r) => s + r.operation_count, 0),
      },
      range: { start_date: range.start, end_date: range.end },
    });
  } catch (error) {
    console.error('获取用户数据失败:', error);
    res.status(500).json({ error: '获取用户数据失败' });
  }
});

// 某个账号的登录会话记录
router.get('/sessions', authenticate, requireMenu, async (req: AuthRequest, res) => {
  try {
    const { user_type, user_id } = req.query;
    const page = Math.max(1, parseInt(String(req.query.page || '1'), 10) || 1);
    const pageSize = Math.min(100, Math.max(1, parseInt(String(req.query.page_size || '10'), 10) || 10));
    const range = parseRange(req.query);
    if (!range) return res.status(400).json({ error: '日期范围不正确' });

    if (!['admin', 'personnel'].includes(String(user_type)) || !Number.isSafeInteger(Number(user_id)) || Number(user_id) <= 0) {
      return res.status(400).json({ error: '用户参数不正确' });
    }
    await flushActivity();
    const from = `FROM user_sessions s LEFT JOIN
      (SELECT session_key, SUM(duration_sec) AS duration_sec, SUM(request_count) AS request_count
       FROM user_session_daily WHERE activity_date >= ? AND activity_date <= ? GROUP BY session_key) d
      ON d.session_key = s.session_key`;
    const where = `WHERE s.user_type = ? AND s.user_id = ?
      AND ((s.is_login = 1 AND s.login_at >= ? AND s.login_at < ?) OR d.session_key IS NOT NULL)`;
    const params = [range.start, range.end, String(user_type), Number(user_id), range.rs, range.re];
    const countRows: any = await query(`SELECT COUNT(*) AS total ${from} ${where}`, params);
    const rows: any = await query(
      `SELECT s.id, s.user_type, s.user_id, s.username, s.login_at, s.last_active_at, s.logout_at, s.is_login,
              s.ip_address, s.user_agent, COALESCE(d.request_count, 0) AS request_count,
              COALESCE(d.duration_sec, 0) AS duration_sec, ${ONLINE_SQL('s')} AS online
       ${from} ${where} ORDER BY s.login_at DESC, s.id DESC LIMIT ? OFFSET ?`,
      [...params, pageSize, (page - 1) * pageSize]
    );
    res.json({
      data: rows.map((r: any) => ({
        ...r,
        online: Number(r.online) === 1,
        status: Number(r.online) === 1 ? 'online' : (r.logout_at ? 'logout' : 'timeout'),
      })),
      total: Number(countRows[0]?.total) || 0,
    });
  } catch (error) {
    console.error('获取登录记录失败:', error);
    res.status(500).json({ error: '获取登录记录失败' });
  }
});

export default router;
