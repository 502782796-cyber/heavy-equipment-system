import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { query } from '../config/database';
import { authenticate, AuthRequest } from '../middleware/auth';
import { rateLimited } from '../middleware/rateLimit';
import { newSessionId, startSession, endSession } from '../services/userActivity';

const router = Router();

// 获取当前登录用户信息（含最新菜单权限）
router.get('/me', authenticate, async (req: AuthRequest, res) => {
  try {
    const user = req.user!;
    if (user.user_type === 'personnel') {
      const rows: any = await query(
        'SELECT id, employee_id, name, email, account_enabled, password_changed, menu_permissions FROM personnel WHERE id = ?',
        [user.personnel_id || user.id]
      );
      if (rows.length === 0 || rows[0].account_enabled !== 1) {
        return res.status(403).json({ error: '账号已被关闭' });
      }
      const p = rows[0];
      let menuPermissions: string[] = [];
      try {
        const parsed = JSON.parse(p.menu_permissions || '[]');
        if (Array.isArray(parsed)) menuPermissions = parsed.filter((x: any) => typeof x === 'string');
      } catch {
        menuPermissions = [];
      }
      return res.json({
        data: {
          id: p.id,
          username: p.email,
          role: 'personnel',
          user_type: 'personnel',
          personnel_id: p.id,
          name: p.name,
          password_changed: p.password_changed === 1,
          menu_permissions: menuPermissions
        }
      });
    }
    // 管理员：不受菜单权限限制
    return res.json({
      data: {
        id: user.id,
        username: user.username,
        role: user.role,
        user_type: 'admin',
        personnel_id: user.personnel_id,
        password_changed: true,
        menu_permissions: null
      }
    });
  } catch (error) {
    console.error('获取当前用户信息失败:', error);
    res.status(500).json({ error: '获取用户信息失败' });
  }
});

// 登录（支持用户名或邮箱登录）
router.post('/login', async (req, res) => {
  try {
    const { username, password } = req.body;

    if (!username || !password) {
      return res.status(400).json({ error: '用户名和密码不能为空' });
    }

    // 先尝试从 users 表查找（管理员账号）
    let users: any = await query('SELECT * FROM users WHERE username = ? AND status = 1', [username]);
    let isPersonnelLogin = false;
    let personnelInfo: any = null;

    // 如果 users 表没找到，尝试从 personnel 表查找（邮箱登录）
    if (users.length === 0) {
      users = await query(
        'SELECT id, employee_id, name, email, password_hash, password_changed, account_enabled, department, position, menu_permissions FROM personnel WHERE email = ? AND account_enabled = 1',
        [username]
      );
      if (users.length > 0) {
        isPersonnelLogin = true;
        personnelInfo = users[0];
      } else {
        return res.status(401).json({ error: '用户名或密码错误' });
      }
    }

    const user = users[0];
    const validPassword = await bcrypt.compare(password, user.password_hash);

    if (!validPassword) {
      return res.status(401).json({ error: '用户名或密码错误' });
    }

    // 用户数据：每次登录一个会话，sid 随令牌下发
    const sid = newSessionId();

    if (isPersonnelLogin) {
      // 人员账号登录：解析菜单权限
      let menuPermissions: string[] = [];
      try {
        const parsed = JSON.parse(user.menu_permissions || '[]');
        if (Array.isArray(parsed)) menuPermissions = parsed.filter((p: any) => typeof p === 'string');
      } catch {
        menuPermissions = [];
      }

      const token = jwt.sign(
        { 
          id: user.id, 
          username: user.email, 
          role: 'personnel',
          user_type: 'personnel',
          personnel_id: user.id,
          name: user.name,
          menu_permissions: menuPermissions,
          sid
        },
        process.env.JWT_SECRET!,
        { expiresIn: '24h' }
      );
      await startSession(sid, { user_type: 'personnel', id: user.id, username: user.email }, req);

      res.json({
        token,
        user: {
          id: user.id,
          username: user.email,
          role: 'personnel',
          personnel_id: user.id,
          name: user.name,
          password_changed: user.password_changed === 1,
          menu_permissions: menuPermissions
        }
      });
    } else {
      // 管理员登录
      await query('UPDATE users SET last_login = NOW() WHERE id = ?', [user.id]);

      const token = jwt.sign(
        { id: user.id, username: user.username, role: user.role, user_type: 'admin', sid },
        process.env.JWT_SECRET!,
        { expiresIn: '24h' }
      );
      await startSession(sid, { user_type: 'admin', id: user.id, username: user.username }, req);

      res.json({
        token,
        user: {
          id: user.id,
          username: user.username,
          role: user.role,
          personnel_id: user.personnel_id,
          password_changed: true,
          // 管理员不受菜单权限限制（null 表示全部可见）
          menu_permissions: null
        }
      });
    }
  } catch (error) {
    console.error('登录错误:', error);
    res.status(500).json({ error: '登录失败' });
  }
});

// 页面心跳：页面打开且用户近期有操作时由前端定时调用，用于判定在线（活跃记录在 authenticate 中完成）
router.post('/heartbeat', authenticate, (req, res) => {
  res.json({ ok: true });
});

// 退出登录：结束当前会话（令牌本身由前端清除）
router.post('/logout', authenticate, async (req: AuthRequest, res) => {
  try {
    await endSession(req.user);
  } catch (error) {
    console.error('结束会话失败:', error);
  }
  res.json({ message: '已退出登录' });
});

// 修改密码（P4 修复：加认证 + 限流；仅限 users 表账号（管理员），人员账号请走 /personnel/:id/password）
router.post('/change-password', authenticate, async (req: AuthRequest, res) => {
  try {
    const { userId, oldPassword, newPassword } = req.body;

    // 人员账号 token 不能操作 users 表改密接口（P1 关联：ID 碰撞时 personnel#N 会命中 users#N）
    if (req.user?.user_type === 'personnel') {
      return res.status(403).json({ error: '无权修改其他用户的密码' });
    }

    // 目标用户缺省为当前登录的管理员账号
    const targetId = Number(userId || req.user?.id);
    if (!targetId) {
      return res.status(400).json({ error: '缺少用户ID' });
    }
    // 归属校验：改他人密码仅限 admin 角色
    const isSelf = Number(req.user?.id) === targetId;
    if (!isSelf && req.user?.role !== 'admin') {
      return res.status(403).json({ error: '无权修改其他用户的密码' });
    }

    // 新密码格式校验
    if (!newPassword || String(newPassword).length < 6) {
      return res.status(400).json({ error: '新密码至少为6位' });
    }

    // 限流：防离线爆破（按 IP+目标用户）
    if (rateLimited(`pwd-users|${req.ip}|${targetId}`, 10, 15 * 60 * 1000)) {
      return res.status(429).json({ error: '尝试次数过多，请稍后再试' });
    }

    const users: any = await query('SELECT * FROM users WHERE id = ?', [targetId]);
    if (users.length === 0) {
      return res.status(404).json({ error: '用户不存在' });
    }

    // 旧密码校验：本人修改必验；admin 重置他人可免
    if (isSelf) {
      const validPassword = await bcrypt.compare(oldPassword, users[0].password_hash);
      if (!validPassword) {
        return res.status(401).json({ error: '原密码错误' });
      }
    }

    const hashedPassword = await bcrypt.hash(newPassword, 10);
    await query('UPDATE users SET password_hash = ? WHERE id = ?', [hashedPassword, targetId]);

    res.json({ message: '密码修改成功' });
  } catch (error) {
    console.error('修改密码错误:', error);
    res.status(500).json({ error: '修改密码失败' });
  }
});

export default router;
