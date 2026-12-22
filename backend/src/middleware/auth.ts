import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { recordActivity } from '../services/userActivity';

export interface AuthRequest extends Request {
  user?: {
    id: number;
    username: string;
    role: string;
    user_type?: string;
    personnel_id?: number;
    sid?: string;
  };
}

export const authenticate = async (req: AuthRequest, res: Response, next: NextFunction) => {
  let token: string | undefined;
  try {
    token = req.headers.authorization?.replace('Bearer ', '');
    
    if (!token) {
      return res.status(401).json({ error: '未提供认证令牌' });
    }

    const decoded = jwt.verify(token, process.env.JWT_SECRET!) as any;
    req.user = decoded;
    // 心跳、退出、身份同步及统计页轮询不计入业务接口次数；拒绝的请求不产生有效活跃
    const url = (req.originalUrl || '').split('?')[0];
    const countRequest = !['/api/auth/heartbeat', '/api/auth/logout', '/api/auth/me'].includes(url)
      && !url.startsWith('/api/user-activity/');
    if (url === '/api/auth/logout') {
      recordActivity(decoded, req, false);
    } else {
      res.once('finish', () => {
        if (res.statusCode < 400) recordActivity(decoded, req, countRequest);
      });
    }
    next();
  } catch (error: any) {
    return res.status(401).json({ error: '认证失败', message: '无效的令牌' });
  }
};

export const authorize = (...roles: string[]) => {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    if (!req.user) {
      return res.status(401).json({ error: '未认证' });
    }

    if (!roles.includes(req.user.role)) {
      return res.status(403).json({ error: '权限不足' });
    }

    next();
  };
};
