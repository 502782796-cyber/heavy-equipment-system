import { Router } from 'express';
import { query } from '../config/database';
import { authenticate, authorize } from '../middleware/auth';
import { v4 as uuidv4 } from 'uuid';
import { cleanParams, cleanObject } from '../utils/cleanParams';
import { validateAmount } from '../utils/amount';

const router = Router();

// DATE 列经 JSON 序列化会带 UTC 时区偏移（东八区午夜→前一日 16:00Z），
// 统一转成纯 YYYY-MM-DD 字符串，避免客户端跨时区解析造成日期偏移
function toDateStr(v: any): string | null {
  if (!v) return null;
  if (typeof v === 'string') return v.slice(0, 10);
  const d = new Date(v);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

// 回款状态筛选条件：与前端 getCollectionStatus 同口径
// 已回款＝全额回款；未设置＝未回款且无截止时间；正常＝截止期内；逾期＝超期≤3个月；严重逾期＝超期>3个月
function collectionStatusCond(kind: any): string | null {
  const paid = '(ir.amount > 0 AND COALESCE(ir.payment_amount, 0) >= ir.amount)';
  switch (kind) {
    case 'paid': return paid;
    case 'unset': return `(NOT ${paid} AND ir.payment_due_date IS NULL)`;
    case 'normal': return `NOT ${paid} AND ir.payment_due_date >= CURDATE()`;
    case 'overdue': return `NOT ${paid} AND ir.payment_due_date < CURDATE() AND ir.payment_due_date >= DATE_SUB(CURDATE(), INTERVAL 3 MONTH)`;
    case 'severe': return `NOT ${paid} AND ir.payment_due_date < DATE_SUB(CURDATE(), INTERVAL 3 MONTH)`;
    default: return null;
  }
}

// 获取收入记录列表
router.get('/', authenticate, async (req, res) => {
  try {
    const { income_id, project_id, income_category, status, collection_status, start_date, end_date } = req.query;

    let sql = `
      SELECT ir.*, p.project_name
      FROM income_records ir
      LEFT JOIN projects p ON ir.project_id = p.id
      WHERE ir.status <> 'deleted'
    `;
    const params: any[] = [];

    // 状态过滤
    if (status === 'active' || status === 'inactive') {
      sql += ' AND ir.status = ?';
      params.push(status);
    }

    // 回款状态过滤
    const collectionCond = collectionStatusCond(collection_status);
    if (collectionCond) {
      sql += ` AND ${collectionCond}`;
    }

    // 收入编号模糊查询
    if (income_id) {
      sql += ' AND ir.income_id LIKE ?';
      params.push(`%${income_id}%`);
    }

    if (project_id) {
      sql += ' AND ir.project_id = ?';
      params.push(project_id);
    }

    if (income_category) {
      sql += ' AND ir.income_category = ?';
      params.push(income_category);
    }

    if (start_date) {
      sql += ' AND ir.income_date >= ?';
      params.push(start_date);
    }
    if (end_date) {
      sql += ' AND ir.income_date <= ?';
      params.push(end_date);
    }

    sql += ' ORDER BY ir.created_at DESC';

    // 获取总数
    let countSql = `SELECT COUNT(*) as total FROM income_records ir WHERE ir.status <> 'deleted'`;
    let countParams: any[] = [];

    if (status === 'active' || status === 'inactive') { countSql += ' AND ir.status = ?'; countParams.push(status); }
    if (collectionCond) { countSql += ` AND ${collectionCond}`; }
    if (income_id) { countSql += ' AND ir.income_id LIKE ?'; countParams.push(`%${income_id}%`); }
    if (project_id) { countSql += ' AND ir.project_id = ?'; countParams.push(project_id); }
    if (income_category) { countSql += ' AND ir.income_category = ?'; countParams.push(income_category); }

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
      data: records.map((r: any) => ({ ...r, payment_due_date: toDateStr(r.payment_due_date) })),
      total,
      page,
      page_size: pageSize
    });
  } catch (error: any) {
    console.error('获取收入记录错误:', error.message);
    res.status(500).json({ error: '获取收入记录失败' });
  }
});

// 获取单条收入记录详情
router.get('/:id', authenticate, async (req, res) => {
  try {
    const { id } = req.params;
    const records: any = await query(`
      SELECT ir.*, p.project_name
      FROM income_records ir
      LEFT JOIN projects p ON ir.project_id = p.id
      WHERE ir.id = ? AND ir.status <> 'deleted'
    `, [id]);

    if (records.length === 0) {
      return res.status(404).json({ error: '记录不存在' });
    }

    res.json({ data: { ...records[0], payment_due_date: toDateStr(records[0].payment_due_date) } });
  } catch (error: any) {
    console.error('获取收入详情错误:', error.message);
    res.status(500).json({ error: '获取收入详情失败' });
  }
});

// 创建收入记录
router.post('/', authenticate, authorize('admin', 'finance'), async (req, res) => {
  try {
    const cleaned = cleanObject(req.body);

    // P5：金额校验（非负、数值、范围），非法值直接 400，不再透传到 DB 产生 500
    const amt = validateAmount(cleaned.amount, '金额');
    if (!amt.ok) return res.status(400).json({ error: amt.error });
    const payAmt = validateAmount(cleaned.payment_amount, '回款金额');
    if (!payAmt.ok) return res.status(400).json({ error: payAmt.error });

    // 付款截止时间：可选，仅接受 YYYY-MM-DD
    const dueRaw = cleaned.payment_due_date ? String(cleaned.payment_due_date) : '';
    if (dueRaw && !/^\d{4}-\d{2}-\d{2}$/.test(dueRaw)) {
      return res.status(400).json({ error: '付款截止时间格式无效' });
    }

    // 开单日期：缺省取当天
    const incomeDateVal = cleaned.income_date || new Date().toISOString().split('T')[0];

    // 归属月份：可选，仅接受 YYYY-MM；缺省取开单日期所在月
    let belongMonth = cleaned.belong_month ? String(cleaned.belong_month) : '';
    if (belongMonth && !/^\d{4}-(0[1-9]|1[0-2])$/.test(belongMonth)) {
      return res.status(400).json({ error: '归属月份格式无效' });
    }
    if (!belongMonth) belongMonth = String(incomeDateVal).slice(0, 7);

    const income_id = cleaned.income_id || `INC-${uuidv4().slice(0, 8).toUpperCase()}`;

    const safeParams = cleanParams([
      income_id,
      cleaned.project_id || null,
      cleaned.income_category || '',
      cleaned.description || null,
      amt.value ?? 0,
      payAmt.value ?? 0,
      incomeDateVal,
      belongMonth || null,
      dueRaw || null,
      cleaned.status || 'active',
      (req as any).user?.username || 'admin'
    ]);

    const result: any = await query(`
      INSERT INTO income_records (
        income_id, project_id, income_category, description,
        amount, payment_amount, income_date, belong_month, payment_due_date, status, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, safeParams);

    res.json({ message: '收入记录创建成功', income_id, id: result.insertId });
  } catch (error: any) {
    console.error('创建收入记录错误:', error);
    res.status(500).json({ error: '创建收入记录失败' });
  }
});

// 更新收入记录
router.put('/:id', authenticate, authorize('admin', 'finance'), async (req, res) => {
  try {
    const { id } = req.params;
    const { income_id, project_id, income_category, description, amount, payment_amount, income_date, belong_month, payment_due_date, status } = req.body;

    // P5：金额校验
    const amt = validateAmount(amount, '金额');
    if (!amt.ok) return res.status(400).json({ error: amt.error });
    const payAmt = validateAmount(payment_amount, '回款金额');
    if (!payAmt.ok) return res.status(400).json({ error: payAmt.error });

    // 付款截止时间：未传保持原值；传空串清除；仅接受 YYYY-MM-DD
    const dueVal = payment_due_date === undefined ? null : String(payment_due_date || '');
    if (dueVal && !/^\d{4}-\d{2}-\d{2}$/.test(dueVal)) {
      return res.status(400).json({ error: '付款截止时间格式无效' });
    }

    // 归属月份：未传/空串保持原值；仅接受 YYYY-MM
    const bmVal = belong_month === undefined ? null : String(belong_month || '');
    if (bmVal && !/^\d{4}-(0[1-9]|1[0-2])$/.test(bmVal)) {
      return res.status(400).json({ error: '归属月份格式无效' });
    }

    const result: any = await query(`
      UPDATE income_records SET
        income_id = COALESCE(?, income_id),
        project_id = COALESCE(?, project_id),
        income_category = COALESCE(?, income_category),
        description = COALESCE(?, description),
        amount = COALESCE(?, amount),
        payment_amount = COALESCE(?, payment_amount),
        income_date = COALESCE(?, income_date),
        belong_month = COALESCE(?, belong_month),
        payment_due_date = CASE WHEN ? IS NULL THEN payment_due_date ELSE NULLIF(?, '') END,
        status = COALESCE(?, status)
      WHERE id = ? AND status <> 'deleted'
    `, [
      income_id, project_id, income_category, description, amt.value, payAmt.value, income_date, bmVal || null, dueVal, dueVal, status, id
    ]);

    if (!result.affectedRows) {
      return res.status(404).json({ error: '记录不存在或已删除' });
    }

    res.json({ message: '收入记录更新成功' });
  } catch (error: any) {
    console.error('更新收入记录错误:', error);
    res.status(500).json({ error: '更新收入记录失败' });
  }
});

// 删除收入记录（软删除：标记 deleted 仅隐藏，列表/详情/报表不再返回，DB 行保留不物理删除）
router.delete('/:id', authenticate, authorize('admin', 'finance'), async (req, res) => {
  try {
    const result: any = await query(
      'UPDATE income_records SET status = ? WHERE id = ? AND status <> ?',
      ['deleted', req.params.id, 'deleted']
    );
    if (!result.affectedRows) {
      return res.status(404).json({ error: '记录不存在或已删除' });
    }
    res.json({ message: '收入记录已删除（仅隐藏）' });
  } catch (error) {
    res.status(500).json({ error: '操作失败' });
  }
});

// 获取收入统计（只统计有效数据）
router.get('/stats/summary', authenticate, async (req, res) => {
  try {
    const { start_date, end_date } = req.query;
    let sql = `
      SELECT
        income_category,
        COUNT(*) as count,
        SUM(amount) as total_amount
      FROM income_records
      WHERE status = 'active'
    `;
    const params: any[] = [];

    if (start_date) {
      sql += ' AND income_date >= ?';
      params.push(start_date);
    }
    if (end_date) {
      sql += ' AND income_date <= ?';
      params.push(end_date);
    }

    sql += ' GROUP BY income_category';
    const stats: any = await query(sql, params);
    res.json({ data: stats });
  } catch (error) {
    res.status(500).json({ error: '获取收入统计失败' });
  }
});

// 获取项目收入汇总（只统计有效数据）
router.get('/stats/by-project', authenticate, async (req, res) => {
  try {
    const stats: any = await query(`
      SELECT p.project_name, p.project_id,
             COUNT(ir.id) as income_count,
             SUM(ir.amount) as total_amount
      FROM projects p
      LEFT JOIN income_records ir ON p.id = ir.project_id AND ir.status = 'active'
      GROUP BY p.id, p.project_name, p.project_id
      ORDER BY total_amount DESC
    `);
    res.json({ data: stats });
  } catch (error) {
    res.status(500).json({ error: '获取项目收入汇总失败' });
  }
});

export default router;
