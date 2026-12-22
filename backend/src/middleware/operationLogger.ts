import { Request, Response, NextFunction } from 'express';
import { query } from '../config/database';

export interface LogOperation {
  operation_type: 'create' | 'delete' | 'update';
  table_name: string;
  record_id?: number;
  old_data?: any;
  new_data?: any;
}

// 记录操作日志的函数
export async function logOperation(
  req: Request,
  operation: LogOperation
): Promise<void> {
  try {
    const userId = (req as any).user?.id || 0;
    const username = (req as any).user?.username || 'unknown';
    // P1：记录账号类型，避免 users.id 与 personnel.id 碰撞时日志串号
    const userType = (req as any).user?.user_type === 'admin' ? 'admin' : ((req as any).user?.user_type === 'personnel' ? 'personnel' : null);
    const ipAddress = req.ip || req.socket.remoteAddress || null;
    const userAgent = req.get('user-agent') || null;

    await query(`
      INSERT INTO operation_logs (
        user_id, user_type, username, operation_type, table_name, record_id,
        old_data, new_data, ip_address, user_agent
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, [
      userId,
      userType,
      username,
      operation.operation_type,
      operation.table_name,
      operation.record_id || null,
      operation.old_data ? JSON.stringify(operation.old_data) : null,
      operation.new_data ? JSON.stringify(operation.new_data) : null,
      ipAddress,
      userAgent
    ]);

    console.log(`[操作日志] ${username} ${operation.operation_type} ${operation.table_name} (ID: ${operation.record_id})`);
  } catch (error) {
    console.error('记录操作日志失败:', error);
    // 日志记录失败不影响主操作
  }
}

// 中间件：为 response 添加 logOperation 方法
export function operationLogger(req: Request, res: Response, next: NextFunction) {
  (res as any).logOperation = async (operation: LogOperation) => {
    await logOperation(req, operation);
  };
  next();
}

declare global {
  namespace Express {
    interface Response {
      logOperation?: (operation: LogOperation) => Promise<void>;
    }
  }
}
