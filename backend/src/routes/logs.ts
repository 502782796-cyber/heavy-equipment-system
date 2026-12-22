import { Router } from 'express';
import { query } from '../config/database';
import { authenticate } from '../middleware/auth';

const router = Router();

// 获取操作日志列表
router.get('/', authenticate, async (req, res) => {
  try {
    const { 
      page = 1, 
      page_size = 20, 
      operation_type, 
      table_name, 
      username,
      start_date,
      end_date 
    } = req.query;

    let sql = `
      SELECT * FROM operation_logs
      WHERE 1=1
    `;
    const params: any[] = [];

    if (operation_type) {
      sql += ' AND operation_type = ?';
      params.push(operation_type);
    }
    if (table_name) {
      sql += ' AND table_name = ?';
      params.push(table_name);
    }
    if (username) {
      sql += ' AND username LIKE ?';
      params.push(`%${username}%`);
    }
    if (start_date) {
      sql += ' AND created_at >= ?';
      params.push(start_date);
    }
    if (end_date) {
      sql += ' AND created_at <= ?';
      params.push(end_date);
    }

    sql += ' ORDER BY created_at DESC';
    sql += ' LIMIT ? OFFSET ?';

    const pageNum = parseInt(page as string) || 1;
    const pageSizeNum = parseInt(page_size as string) || 20;
    const offset = (pageNum - 1) * pageSizeNum;

    params.push(pageSizeNum, offset);

    const logs: any = await query(sql, params);

    // 获取总数
    const countSql = `
      SELECT COUNT(*) as total FROM operation_logs
      WHERE 1=1
      ${operation_type ? 'AND operation_type = ?' : ''}
      ${table_name ? 'AND table_name = ?' : ''}
      ${username ? 'AND username LIKE ?' : ''}
      ${start_date ? 'AND created_at >= ?' : ''}
      ${end_date ? 'AND created_at <= ?' : ''}
    `;
    const countParams: any[] = [];
    if (operation_type) countParams.push(operation_type);
    if (table_name) countParams.push(table_name);
    if (username) countParams.push(`%${username}%`);
    if (start_date) countParams.push(start_date);
    if (end_date) countParams.push(end_date);

    const countResult: any = await query(countSql, countParams);
    const total = countResult[0]?.total || 0;

    res.json({ 
      data: logs,
      total,
      page: pageNum,
      page_size: pageSizeNum
    });
  } catch (error) {
    console.error('获取操作日志错误:', error);
    res.status(500).json({ error: '获取操作日志失败' });
  }
});

// 获取操作日志详情
router.get('/:id', authenticate, async (req, res) => {
  try {
    const log: any = await query('SELECT * FROM operation_logs WHERE id = ?', [req.params.id]);
    
    if (log.length === 0) {
      return res.status(404).json({ error: '日志不存在' });
    }

    res.json({ data: log[0] });
  } catch (error) {
    console.error('获取日志详情错误:', error);
    res.status(500).json({ error: '获取日志详情失败' });
  }
});

// 获取操作统计
router.get('/stats/summary', authenticate, async (req, res) => {
  try {
    const stats: any = await query(`
      SELECT 
        operation_type,
        COUNT(*) as count
      FROM operation_logs
      GROUP BY operation_type
    `);

    const todayStats: any = await query(`
      SELECT 
        operation_type,
        COUNT(*) as count
      FROM operation_logs
      WHERE DATE(created_at) = CURDATE()
      GROUP BY operation_type
    `);

    res.json({
      data: {
        total_stats: stats,
        today_stats: todayStats
      }
    });
  } catch (error) {
    console.error('获取统计错误:', error);
    res.status(500).json({ error: '获取统计失败' });
  }
});

export default router;
