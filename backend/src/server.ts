import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import path from 'path';

// 以项目根目录绝对路径加载 .env，避免启动时 cwd 不同导致环境变量缺失
dotenv.config({ path: path.resolve(__dirname, '../.env') });

if (!process.env.JWT_SECRET) throw new Error('JWT_SECRET is required');

import { initDatabase } from './config/database';
import { operationLogger } from './middleware/operationLogger';
import authRoutes from './routes/auth';
import equipmentRoutes from './routes/equipment';
import projectRoutes from './routes/project';
import personnelRoutes from './routes/personnel';
import usageRoutes from './routes/usage';
import settlementRoutes from './routes/settlement';
import costRoutes from './routes/cost';
import incomeRoutes from './routes/income';
import contractRoutes from './routes/contract';
import reportRoutes from './routes/report';
import logsRoutes from './routes/logs';
import approvalRoutes from './routes/approval';
import uploadRoutes from './routes/upload';
import equipmentCalendarRoutes from './routes/equipmentCalendar';
import repaymentRoutes from './routes/repayment';
import personnelCalendarRoutes from './routes/personnelCalendar';
import leaveRoutes from './routes/leave';
import scheduledTaskRoutes from './routes/scheduledTasks';
import dictRoutes from './routes/dicts';
import inventoryRoutes from './routes/inventory';
import userActivityRoutes from './routes/userActivity';
import customerRoutes from './routes/customer';
import taskFlowRoutes from './routes/tasks';
import { startScheduler } from './services/scheduler';
import { initUserActivity } from './services/userActivity';

const app = express();
const PORT = parseInt(process.env.PORT || '3000', 10);

// Middleware
app.use(cors());
app.use(express.json({ limit: '5mb' }));
app.use(express.urlencoded({ extended: true }));
// 操作日志中间件（在所有路由之前）
app.use(operationLogger);

// 静态文件上传目录
app.use('/uploads', express.static(path.join(__dirname, '../uploads')));

// API Routes
app.use('/api/auth', authRoutes);
app.use('/api/equipment', equipmentRoutes);
app.use('/api/project', projectRoutes);
app.use('/api/personnel', personnelRoutes);
app.use('/api/usage', usageRoutes);
app.use('/api/settlement', settlementRoutes);
app.use('/api/cost', costRoutes);
app.use('/api/income', incomeRoutes);
app.use('/api/contract', contractRoutes);
app.use('/api/report', reportRoutes);
app.use('/api/logs', logsRoutes);
app.use('/api/approval', approvalRoutes);
app.use('/api/upload', uploadRoutes);
app.use('/api/equipment-calendar', equipmentCalendarRoutes);
app.use('/api/repayment', repaymentRoutes);
app.use('/api/personnel-calendar', personnelCalendarRoutes);
app.use('/api/leave', leaveRoutes);
app.use('/api/scheduled-tasks', scheduledTaskRoutes);
app.use('/api/dicts', dictRoutes);
app.use('/api/inventory', inventoryRoutes);
app.use('/api/user-activity', userActivityRoutes);
app.use('/api/customer', customerRoutes);
app.use('/api/task-flows', taskFlowRoutes);

// Health check
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// Error handling
app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
  // 请求体 JSON 解析失败属于客户端错误，返回 400 而不是 500
  if (err instanceof SyntaxError && 'body' in err) {
    return res.status(400).json({ error: '请求体不是合法的 JSON' });
  }
  console.error(err.stack);
  res.status(500).json({ error: '服务器内部错误', message: err.message });
});

// 启动服务器
async function start() {
  try {
    await initDatabase();
    console.log('数据库连接成功');
    await initUserActivity();
    
    app.listen(PORT, process.env.APP_HOST || '0.0.0.0', () => {
      console.log(`服务器启动在端口 ${PORT}`);
      console.log(`API 地址：http://localhost:${PORT}/api`);
    });

    // 定时任务调度（SCHEDULER_DISABLED=1 时只登记任务不自动触发，用于临时/多实例部署避免重复执行）
    startScheduler(process.env.SCHEDULER_DISABLED !== '1')
      .catch(e => console.error('[定时任务] 调度器启动失败:', e?.message || e));
  } catch (error) {
    console.error('启动失败:', error);
    process.exit(1);
  }
}

start();
