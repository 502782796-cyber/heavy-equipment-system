import { Router } from 'express';
import { query } from '../config/database';
import { authenticate, authorize } from '../middleware/auth';
import { v4 as uuidv4 } from 'uuid';
import { cleanParams, cleanObject } from '../utils/cleanParams';
import { validateAmount } from '../utils/amount';

const router = Router();

// 获取费用记录列表
router.get('/', authenticate, async (req, res) => {
  try {
    const { 
      cost_id, project_id, expense_category, expense_type, payment_status, status,
      start_date, end_date 
    } = req.query;
    // 支出编号模糊查询关键词：去除首尾空格，避免粘贴带空格导致查不到
    const costKw = typeof cost_id === 'string' ? cost_id.trim() : '';
    
    let sql = `
      SELECT cr.*, p.project_name, e.equipment_name, per.name as personnel_name
      FROM cost_records cr
      LEFT JOIN projects p ON cr.project_id = p.id
      LEFT JOIN equipment e ON cr.equipment_id = e.id
      LEFT JOIN personnel per ON cr.personnel_id = per.id
      WHERE 1=1
    `;
    const params: any[] = [];

    // 状态过滤：只有明确传递 active 或 inactive 时才过滤
    if (status === 'active' || status === 'inactive') {
      sql += ' AND cr.status = ?';
      params.push(status);
    }
    
    // 费用编号模糊查询
    if (costKw) {
      sql += ' AND cr.cost_id LIKE ?';
      params.push(`%${costKw}%`);
    }

    if (project_id) {
      sql += ' AND cr.project_id = ?';
      params.push(project_id);
    }
    if (expense_category) {
      sql += ' AND cr.expense_category = ?';
      params.push(expense_category);
    }
    if (expense_type) {
      sql += ' AND cr.expense_type = ?';
      params.push(expense_type);
    }
    if (payment_status) {
      sql += ' AND cr.payment_status = ?';
      params.push(payment_status);
    }
    if (start_date) {
      sql += ' AND cr.cost_date >= ?';
      params.push(start_date);
    }
    if (end_date) {
      sql += ' AND cr.cost_date <= ?';
      params.push(end_date);
    }

    sql += ' ORDER BY cr.created_at DESC';
    
    // 获取总数
    let countSql = `SELECT COUNT(*) as total FROM cost_records cr WHERE 1=1`;
    let countParams: any[] = [];
    
    if (status === 'active' || status === 'inactive') { countSql += ' AND cr.status = ?'; countParams.push(status); }
    if (costKw) { countSql += ' AND cr.cost_id LIKE ?'; countParams.push(`%${costKw}%`); }
    if (project_id) { countSql += ' AND cr.project_id = ?'; countParams.push(project_id); }
    if (expense_category) { countSql += ' AND cr.expense_category = ?'; countParams.push(expense_category); }
    if (expense_type) { countSql += ' AND cr.expense_type = ?'; countParams.push(expense_type); }
    if (payment_status) { countSql += ' AND cr.payment_status = ?'; countParams.push(payment_status); }
    
    const countRes: any = await query(countSql, countParams);
    const total = countRes[0]?.total || 0;

    // 分页
    const page = parseInt(req.query.page as string) || 1;
    const pageSize = parseInt(req.query.page_size as string) || 10;
    const offset = (page - 1) * pageSize;
    
    sql += ' LIMIT ? OFFSET ?';
    params.push(parseInt(pageSize as any), parseInt(offset as any));
    
    const records: any = await query(sql, params);
    
    res.json({ 
      data: records, 
      total, 
      page, 
      page_size: pageSize 
    });
  } catch (error: any) {
    console.error('获取费用记录错误:', error.message);
    res.status(500).json({ error: '获取费用记录失败' });
  }
});

// 获取单条费用记录详情
router.get('/:id', authenticate, async (req, res) => {
  try {
    const { id } = req.params;
    const records: any = await query(`
      SELECT cr.*, p.project_name, e.equipment_name, per.name as personnel_name
      FROM cost_records cr
      LEFT JOIN projects p ON cr.project_id = p.id
      LEFT JOIN equipment e ON cr.equipment_id = e.id
      LEFT JOIN personnel per ON cr.personnel_id = per.id
      WHERE cr.id = ?
    `, [id]);
    
    if (records.length === 0) {
      return res.status(404).json({ error: '记录不存在' });
    }
    
    res.json({ data: records[0] });
  } catch (error: any) {
    console.error('获取费用详情错误:', error.message);
    res.status(500).json({ error: '获取费用详情失败' });
  }
});

// 创建费用记录
router.post('/', authenticate, authorize('admin', 'finance'), async (req, res) => {
  try {
    const cleaned = cleanObject(req.body);

    // P5：金额校验（非负、数值、范围），非法值直接 400，不再透传到 DB 产生 500
    const amt = validateAmount(cleaned.amount, '金额');
    if (!amt.ok) return res.status(400).json({ error: amt.error });

    const cost_id = cleaned.cost_id || `COST-${uuidv4().slice(0, 8).toUpperCase()}`;

    const safeParams = cleanParams([
      cost_id,
      cleaned.project_id || null,
      cleaned.equipment_id || null,
      cleaned.personnel_id || null,
      cleaned.expense_category || null,
      cleaned.expense_type || null,
      cleaned.cost_type || cleaned.expense_type || '',
      amt.value ?? 0,
      cleaned.payment_description || null,
      cleaned.payment_date || null,
      cleaned.cost_date || new Date().toISOString().split('T')[0],
      cleaned.payment_status || 'pending',
      cleaned.status || 'active',
      cleaned.invoice_number || null,
      cleaned.notes || null,
      cleaned.description || null,
      (req as any).user?.username || 'admin'
    ]);

    const result: any = await query(`
      INSERT INTO cost_records (
        cost_id, project_id, equipment_id, personnel_id, expense_category,
        expense_type, cost_type, amount, payment_description, payment_date,
        cost_date, payment_status, status, invoice_number, notes, description, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, safeParams);

    res.json({ message: '费用记录创建成功', cost_id, id: result.insertId });
  } catch (error: any) {
    console.error('创建费用记录错误:', error);
    res.status(500).json({ error: '创建费用记录失败' });
  }
});

// 更新费用记录
router.put('/:id', authenticate, authorize('admin', 'finance'), async (req, res) => {
  try {
    const { id } = req.params;
    const {
      cost_id, project_id, equipment_id, personnel_id,
      expense_category, expense_type, amount,
      payment_description, payment_date, cost_date,
      payment_status, status, invoice_number, notes, description
    } = req.body;

    // P5：金额校验
    const amt = validateAmount(amount, '金额');
    if (!amt.ok) return res.status(400).json({ error: amt.error });

    await query(`
      UPDATE cost_records SET
        cost_id = COALESCE(?, cost_id),
        project_id = COALESCE(?, project_id),
        equipment_id = COALESCE(?, equipment_id),
        personnel_id = COALESCE(?, personnel_id),
        expense_category = COALESCE(?, expense_category),
        expense_type = COALESCE(?, expense_type),
        amount = COALESCE(?, amount),
        payment_description = COALESCE(?, payment_description),
        payment_date = COALESCE(?, payment_date),
        cost_date = COALESCE(?, cost_date),
        payment_status = COALESCE(?, payment_status),
        status = COALESCE(?, status),
        invoice_number = COALESCE(?, invoice_number),
        notes = COALESCE(?, notes),
        description = COALESCE(?, description)
      WHERE id = ?
    `, [
      cost_id, project_id, equipment_id, personnel_id,
      expense_category, expense_type, amt.value,
      payment_description, payment_date, cost_date,
      payment_status, status, invoice_number, notes, description, id
    ]);

    res.json({ message: '费用记录更新成功' });
  } catch (error: any) {
    console.error('更新费用记录错误:', error);
    res.status(500).json({ error: '更新费用记录失败' });
  }
});

// 删除费用记录（软删除 - 设置为 inactive）
router.delete('/:id', authenticate, authorize('admin'), async (req, res) => {
  try {
    await query('UPDATE cost_records SET status = ? WHERE id = ?', ['inactive', req.params.id]);
    res.json({ message: '费用记录已失效' });
  } catch (error) {
    res.status(500).json({ error: '操作失败' });
  }
});

// 获取费用统计（只统计有效数据）
router.get('/stats/summary', authenticate, async (req, res) => {
  try {
    const { start_date, end_date } = req.query;
    let sql = `
      SELECT 
        expense_category,
        COUNT(*) as count,
        SUM(amount) as total_amount,
        SUM(CASE WHEN payment_status = 'paid' THEN amount ELSE 0 END) as paid_amount,
        SUM(CASE WHEN payment_status = 'pending' THEN amount ELSE 0 END) as pending_amount
      FROM cost_records
      WHERE status = 'active'
    `;
    const params: any[] = [];

    if (start_date) {
      sql += ' AND cost_date >= ?';
      params.push(start_date);
    }
    if (end_date) {
      sql += ' AND cost_date <= ?';
      params.push(end_date);
    }

    sql += ' GROUP BY expense_category';
    const stats: any = await query(sql, params);
    res.json({ data: stats });
  } catch (error) {
    res.status(500).json({ error: '获取费用统计失败' });
  }
});

// 获取项目费用汇总（只统计有效数据）
router.get('/stats/by-project', authenticate, async (req, res) => {
  try {
    const stats: any = await query(`
      SELECT p.project_name, p.project_id,
             COUNT(cr.id) as cost_count,
             SUM(cr.amount) as total_amount
      FROM projects p
      LEFT JOIN cost_records cr ON p.id = cr.project_id AND cr.status = 'active'
      GROUP BY p.id, p.project_name, p.project_id
      ORDER BY total_amount DESC
    `);
    res.json({ data: stats });
  } catch (error) {
    res.status(500).json({ error: '获取项目费用汇总失败' });
  }
});

export default router;
