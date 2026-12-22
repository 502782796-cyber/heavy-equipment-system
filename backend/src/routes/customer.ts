import { Router, Request } from 'express';
import { query } from '../config/database';
import { authenticate, authorize } from '../middleware/auth';
import { logOperation } from '../middleware/operationLogger';

const router = Router();

// 客户名称口径：子项目 projects.customer_name（去空格、排除空值）
const SUB_CUSTOMER_FROM = `
  FROM projects p
  WHERE p.project_type = 'sub'
    AND p.customer_name IS NOT NULL
    AND TRIM(p.customer_name) <> ''
`;

type CustomerStats = {
  customer_name: string;
  receivable: number;
  received: number;
  invoice_count: number;
  settled_count: number;
  overdue_amount: number;
  overdue_count: number;
  max_overdue_days: number;
};

type ProjectStats = {
  id: number;
  project_no: string;
  project_name: string;
  status: number;
  rental_mode: string | null;
  start_date: string | null;
  end_date: string | null;
  receivable: number;
  received: number;
  outstanding: number;
  invoice_count: number;
  overdue_amount: number;
  overdue_count: number;
  collection_rate: number;
};

const round2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;

const pad2 = (n: number) => String(n).padStart(2, '0');
function fmtDateTime(v: any): string | null {
  if (!v) return null;
  const d = v instanceof Date ? v : new Date(v);
  if (Number.isNaN(d.getTime())) return String(v);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
}

function parseBreakdown(raw: any) {
  if (raw == null) return null;
  if (typeof raw === 'string') {
    try { return JSON.parse(raw); } catch { return null; }
  }
  return raw;
}

// 评分 → 星级：90+ 五星，75+ 四星，60+ 三星，40+ 二星，其余一星
function scoreToStars(score: number | null): number | null {
  if (score == null) return null;
  if (score >= 90) return 5;
  if (score >= 75) return 4;
  if (score >= 60) return 3;
  if (score >= 40) return 2;
  return 1;
}

// 自动综合评分（0-100）：回款率 50 + 逾期金额控制 30 + 按时回款笔数 20
function calcAutoScore(s: CustomerStats) {
  const receivable = Number(s.receivable) || 0;
  if (receivable <= 0) {
    return { auto_score: null, auto_stars: null, breakdown: null };
  }
  const received = Number(s.received) || 0;
  const overdueAmount = Math.min(Number(s.overdue_amount) || 0, receivable);
  const invoiceCount = Number(s.invoice_count) || 0;
  const overdueCount = Number(s.overdue_count) || 0;

  const rate = Math.min(1, received / receivable);
  const rateScore = rate * 50;
  const overdueScore = (1 - overdueAmount / receivable) * 30;
  const onTimeScore = invoiceCount > 0 ? ((invoiceCount - overdueCount) / invoiceCount) * 20 : 20;
  const autoScore = Math.round((rateScore + overdueScore + onTimeScore) * 10) / 10;

  return {
    auto_score: autoScore,
    auto_stars: scoreToStars(autoScore),
    breakdown: {
      collection_rate: round2(rate * 100),
      rate_score: round2(rateScore),
      overdue_score: round2(overdueScore),
      on_time_score: round2(onTimeScore)
    }
  };
}

// 把子项目里的客户公司名称同步进档案（幂等），返回新增数量
async function syncCustomers(): Promise<number> {
  const rows: any = await query(
    `INSERT IGNORE INTO customers (customer_name)
     SELECT DISTINCT TRIM(p.customer_name) ${SUB_CUSTOMER_FROM}`
  );
  return Number(rows?.affectedRows) || 0;
}

/**
 * 重算客户自动评分并落库（月度定时任务 / 新客户首次补算共用）
 * 评分每月只更新一次，页面统一读缓存字段 auto_score / auto_stars / score_breakdown / score_updated_at
 */
export async function recalcCustomerScores(options: { onlyUnscored?: boolean } = {}) {
  const { onlyUnscored = false } = options;
  const customers: any = await query(
    `SELECT id, customer_name FROM customers${onlyUnscored ? ' WHERE score_updated_at IS NULL' : ''}`
  );
  if (!customers.length) return { updated: 0, scored: 0, updatedAt: fmtDateTime(new Date()) };

  const statsMap = await loadCustomerStats();
  let scored = 0;
  for (const c of customers) {
    const name = String(c.customer_name).trim();
    const score = calcAutoScore(statsMap.get(name) || EMPTY_STATS(name));
    if (score.auto_score != null) scored += 1;
    await query(
      'UPDATE customers SET auto_score = ?, auto_stars = ?, score_breakdown = ?, score_updated_at = NOW() WHERE id = ?',
      [score.auto_score, score.auto_stars, score.breakdown ? JSON.stringify(score.breakdown) : null, c.id]
    );
  }
  return { updated: customers.length, scored, updatedAt: fmtDateTime(new Date()) };
}

// 按客户名聚合收入回款（已回款＝payment_amount ≥ amount；逾期＝未付足且已过付款截止日）
async function loadCustomerStats(): Promise<Map<string, CustomerStats>> {
  const rows: any = await query(`
    SELECT TRIM(p.customer_name) AS customer_name,
      COALESCE(SUM(ir.amount), 0) AS receivable,
      COALESCE(SUM(ir.payment_amount), 0) AS received,
      COUNT(ir.id) AS invoice_count,
      SUM(CASE WHEN ir.amount > 0 AND COALESCE(ir.payment_amount, 0) >= ir.amount THEN 1 ELSE 0 END) AS settled_count,
      SUM(CASE WHEN ir.amount > 0 AND COALESCE(ir.payment_amount, 0) < ir.amount
                AND ir.payment_due_date IS NOT NULL AND ir.payment_due_date < CURDATE()
               THEN ir.amount - COALESCE(ir.payment_amount, 0) ELSE 0 END) AS overdue_amount,
      SUM(CASE WHEN ir.amount > 0 AND COALESCE(ir.payment_amount, 0) < ir.amount
                AND ir.payment_due_date IS NOT NULL AND ir.payment_due_date < CURDATE()
               THEN 1 ELSE 0 END) AS overdue_count,
      COALESCE(MAX(CASE WHEN ir.amount > 0 AND COALESCE(ir.payment_amount, 0) < ir.amount
                AND ir.payment_due_date IS NOT NULL AND ir.payment_due_date < CURDATE()
               THEN DATEDIFF(CURDATE(), ir.payment_due_date) ELSE 0 END), 0) AS max_overdue_days
    FROM income_records ir
    JOIN projects p ON ir.project_id = p.id
    WHERE ir.status <> 'deleted'
      AND p.project_type = 'sub'
      AND p.customer_name IS NOT NULL
      AND TRIM(p.customer_name) <> ''
    GROUP BY TRIM(p.customer_name)
  `);

  const map = new Map<string, CustomerStats>();
  for (const r of rows || []) {
    map.set(String(r.customer_name), {
      customer_name: String(r.customer_name),
      receivable: Number(r.receivable) || 0,
      received: Number(r.received) || 0,
      invoice_count: Number(r.invoice_count) || 0,
      settled_count: Number(r.settled_count) || 0,
      overdue_amount: Number(r.overdue_amount) || 0,
      overdue_count: Number(r.overdue_count) || 0,
      max_overdue_days: Number(r.max_overdue_days) || 0
    });
  }
  return map;
}

const EMPTY_STATS = (name: string): CustomerStats => ({
  customer_name: name,
  receivable: 0,
  received: 0,
  invoice_count: 0,
  settled_count: 0,
  overdue_amount: 0,
  overdue_count: 0,
  max_overdue_days: 0
});

function buildRow(customer: any, stats: CustomerStats, projectCount: number, activeCount: number) {
  const receivable = round2(stats.receivable);
  const received = round2(stats.received);
  const outstanding = round2(Math.max(0, receivable - received));
  const collectionRate = receivable > 0 ? round2((received / receivable) * 100) : 0;
  // 评分取月度定时任务落库的缓存值（人工评分优先）
  const autoScore = customer.auto_score != null ? Number(customer.auto_score) : null;
  const autoStars = customer.auto_stars != null ? Number(customer.auto_stars) : null;
  const manualRating = customer.manual_rating != null ? Number(customer.manual_rating) : null;
  const finalStars = manualRating ?? autoStars;
  return {
    id: customer.id,
    customer_name: customer.customer_name,
    short_name: customer.short_name,
    contact_person: customer.contact_person,
    contact_phone: customer.contact_phone,
    email: customer.email,
    address: customer.address,
    status: Number(customer.status),
    manual_rating: manualRating,
    rating_note: customer.rating_note,
    remark: customer.remark,
    project_count: projectCount,
    active_project_count: activeCount,
    receivable,
    received,
    outstanding,
    overdue_amount: round2(stats.overdue_amount),
    overdue_count: stats.overdue_count,
    invoice_count: stats.invoice_count,
    settled_count: stats.settled_count,
    collection_rate: collectionRate,
    max_overdue_days: stats.max_overdue_days,
    auto_score: autoScore,
    auto_stars: autoStars,
    score_breakdown: parseBreakdown(customer.score_breakdown),
    score_updated_at: fmtDateTime(customer.score_updated_at),
    final_stars: finalStars,
    rating_source: manualRating != null ? 'manual' : (autoStars != null ? 'auto' : 'none')
  };
}

// 客户列表（进入页面时自动同步一次子项目客户名）
router.get('/', authenticate, async (req, res) => {
  try {
    const synced = await syncCustomers();
    // 新客户（或首次上线）自动补算一次评分，之后由月度定时任务更新
    await recalcCustomerScores({ onlyUnscored: true });

    const { keyword, status, stars, sort, order, page, page_size } = req.query;
    const customers: any = await query('SELECT * FROM customers ORDER BY id ASC');
    const statsMap = await loadCustomerStats();

    // 项目数按客户一次聚合，避免逐行查询
    const projectRows: any = await query(`
      SELECT TRIM(p.customer_name) AS customer_name,
        COUNT(*) AS project_count,
        SUM(CASE WHEN p.status = 1 THEN 1 ELSE 0 END) AS active_count
      ${SUB_CUSTOMER_FROM}
      GROUP BY TRIM(p.customer_name)
    `);
    const projectMap = new Map<string, { count: number; active: number }>();
    for (const r of projectRows || []) {
      projectMap.set(String(r.customer_name), {
        count: Number(r.project_count) || 0,
        active: Number(r.active_count) || 0
      });
    }

    let rows = (customers || []).map((c: any) => {
      const name = String(c.customer_name).trim();
      const pc = projectMap.get(name) || { count: 0, active: 0 };
      return buildRow(c, statsMap.get(name) || EMPTY_STATS(name), pc.count, pc.active);
    });

    // 汇总取同步后的全量客户口径（不受筛选影响）
    const summaryBase = rows.reduce(
      (acc: any, r: any) => {
        acc.total_receivable += r.receivable;
        acc.total_received += r.received;
        acc.total_outstanding += r.outstanding;
        acc.total_overdue += r.overdue_amount;
        if (r.invoice_count > 0) acc.scored_count += 1;
        return acc;
      },
      { total_receivable: 0, total_received: 0, total_outstanding: 0, total_overdue: 0, scored_count: 0 }
    );
    const summary = {
      customer_count: rows.length,
      total_receivable: round2(summaryBase.total_receivable),
      total_received: round2(summaryBase.total_received),
      total_outstanding: round2(summaryBase.total_outstanding),
      total_overdue: round2(summaryBase.total_overdue),
      avg_collection_rate:
        summaryBase.total_receivable > 0
          ? round2((summaryBase.total_received / summaryBase.total_receivable) * 100)
          : 0,
      scored_count: summaryBase.scored_count
    };

    // 筛选
    const kw = String(keyword || '').trim().toLowerCase();
    if (kw) {
      rows = rows.filter(
        (r: any) =>
          String(r.customer_name).toLowerCase().includes(kw) ||
          String(r.short_name || '').toLowerCase().includes(kw) ||
          String(r.contact_person || '').toLowerCase().includes(kw)
      );
    }
    if (status === '0' || status === '1') {
      rows = rows.filter((r: any) => String(r.status) === String(status));
    }
    if (stars && String(stars) !== 'all') {
      if (String(stars) === 'none') {
        rows = rows.filter((r: any) => r.final_stars == null)
      } else {
        rows = rows.filter((r: any) => String(r.final_stars ?? '') === String(stars))
      }
    }

    // 排序：默认最终星级/自动分从高到低，未评分沉底
    const sortKey = String(sort || 'score');
    const direction = String(order || 'desc') === 'asc' ? 1 : -1;
    const nullLast = (v: any) => (v == null || v === '' ? -1 : Number(v));
    rows.sort((a: any, b: any) => {
      if (sortKey === 'name') {
        return a.customer_name.localeCompare(b.customer_name, 'zh-CN') * (direction === 1 ? 1 : -1);
      }
      if (sortKey === 'receivable') {
        return (nullLast(a.receivable) - nullLast(b.receivable)) * direction;
      }
      if (sortKey === 'overdue') {
        return (nullLast(a.overdue_amount) - nullLast(b.overdue_amount)) * direction;
      }
      const sa = a.auto_score == null ? -1 : a.auto_score;
      const sb = b.auto_score == null ? -1 : b.auto_score;
      if (sa !== sb) return (sa - sb) * direction;
      return (nullLast(a.receivable) - nullLast(b.receivable)) * direction;
    });

    const total = rows.length;
    const pageNo = Math.max(1, parseInt(String(page || '1'), 10) || 1);
    const size = Math.min(200, Math.max(1, parseInt(String(page_size || '20'), 10) || 20));
    const start = (pageNo - 1) * size;

    res.json({
      data: rows.slice(start, start + size),
      total,
      page: pageNo,
      page_size: size,
      summary,
      synced
    });
  } catch (error) {
    console.error('获取客户列表错误:', error);
    res.status(500).json({ error: '获取客户列表失败' });
  }
});

// 手动同步子项目客户名（固定路径必须在 /:id 之前）
router.post('/sync', authenticate, authorize('admin', 'project_admin'), async (req: Request, res) => {
  try {
    const added = await syncCustomers();
    if (added > 0) await recalcCustomerScores({ onlyUnscored: true });
    res.json({ message: added > 0 ? `已同步 ${added} 个新客户` : '客户名单已是最新', added });
  } catch (error) {
    console.error('同步客户错误:', error);
    res.status(500).json({ error: '同步客户失败' });
  }
});

// 客户名称候选：供子项目「客户公司名称」下拉模糊匹配（固定路径必须在 /:id 之前）
router.get('/names', authenticate, async (req, res) => {
  try {
    const keyword = String(req.query.keyword || '').trim();
    const rows: any = await query(
      `SELECT customer_name, short_name FROM customers
       ${keyword ? 'WHERE customer_name LIKE ?' : ''}
       ORDER BY customer_name LIMIT 500`,
      keyword ? [`%${keyword}%`] : []
    );
    res.json({ data: rows });
  } catch (error) {
    console.error('获取客户名称失败:', error);
    res.status(500).json({ error: '获取客户名称失败' });
  }
});

// 客户详情：档案 + 名下子项目回款聚合
router.get('/:id', authenticate, async (req, res) => {
  try {
    const rows: any = await query('SELECT * FROM customers WHERE id = ?', [req.params.id]);
    if (!rows.length) return res.status(404).json({ error: '客户不存在' });
    const customer = rows[0];
    const name = String(customer.customer_name).trim();

    const statsMap = await loadCustomerStats();
    const stat = statsMap.get(name) || EMPTY_STATS(name);

    const projects: any = await query(`
      SELECT p.id, p.project_id AS project_no, p.project_name, p.status, p.rental_mode,
        DATE_FORMAT(p.start_date, '%Y-%m-%d') AS start_date,
        DATE_FORMAT(p.end_date, '%Y-%m-%d') AS end_date,
        COALESCE(SUM(ir.amount), 0) AS receivable,
        COALESCE(SUM(ir.payment_amount), 0) AS received,
        COUNT(ir.id) AS invoice_count,
        SUM(CASE WHEN ir.amount > 0 AND COALESCE(ir.payment_amount, 0) >= ir.amount THEN 1 ELSE 0 END) AS settled_count,
        SUM(CASE WHEN ir.amount > 0 AND COALESCE(ir.payment_amount, 0) < ir.amount
                  AND ir.payment_due_date IS NOT NULL AND ir.payment_due_date < CURDATE()
                 THEN ir.amount - COALESCE(ir.payment_amount, 0) ELSE 0 END) AS overdue_amount,
        SUM(CASE WHEN ir.amount > 0 AND COALESCE(ir.payment_amount, 0) < ir.amount
                  AND ir.payment_due_date IS NOT NULL AND ir.payment_due_date < CURDATE()
                 THEN 1 ELSE 0 END) AS overdue_count
      FROM projects p
      LEFT JOIN income_records ir ON ir.project_id = p.id AND ir.status <> 'deleted'
      WHERE p.project_type = 'sub' AND TRIM(p.customer_name) = ?
      GROUP BY p.id
      ORDER BY p.status ASC, p.id DESC
    `, [name]);

    const projectList: ProjectStats[] = (projects || []).map((p: any) => {
      const receivable = round2(Number(p.receivable) || 0);
      const received = round2(Number(p.received) || 0);
      return {
        id: Number(p.id),
        project_no: p.project_no,
        project_name: p.project_name,
        status: Number(p.status),
        rental_mode: p.rental_mode,
        start_date: p.start_date,
        end_date: p.end_date,
        receivable,
        received,
        outstanding: round2(Math.max(0, receivable - received)),
        invoice_count: Number(p.invoice_count) || 0,
        overdue_amount: round2(Number(p.overdue_amount) || 0),
        overdue_count: Number(p.overdue_count) || 0,
        collection_rate: receivable > 0 ? round2((received / receivable) * 100) : 0
      };
    });

    const activeCount = projectList.filter((p) => p.status === 1).length;
    res.json({
      data: {
        ...buildRow(customer, stat, projectList.length, activeCount),
        projects: projectList
      }
    });
  } catch (error) {
    console.error('获取客户详情错误:', error);
    res.status(500).json({ error: '获取客户详情失败' });
  }
});

// 客户收入流水（分页）
router.get('/:id/incomes', authenticate, async (req, res) => {
  try {
    const rows: any = await query('SELECT customer_name FROM customers WHERE id = ?', [req.params.id]);
    if (!rows.length) return res.status(404).json({ error: '客户不存在' });
    const name = String(rows[0].customer_name).trim();

    const pageNo = Math.max(1, parseInt(String(req.query.page || '1'), 10) || 1);
    const size = Math.min(100, Math.max(1, parseInt(String(req.query.page_size || '20'), 10) || 20));
    const offset = (pageNo - 1) * size;

    const countRows: any = await query(`
      SELECT COUNT(*) AS total
      FROM income_records ir
      JOIN projects p ON ir.project_id = p.id
      WHERE ir.status <> 'deleted' AND p.project_type = 'sub' AND TRIM(p.customer_name) = ?
    `, [name]);

    const data: any = await query(`
      SELECT ir.id, ir.income_id, ir.income_category, ir.description,
        ir.amount, ir.payment_amount, ir.belong_month,
        DATE_FORMAT(ir.income_date, '%Y-%m-%d') AS income_date,
        DATE_FORMAT(ir.payment_due_date, '%Y-%m-%d') AS payment_due_date,
        p.project_name,
        CASE
          WHEN ir.amount > 0 AND COALESCE(ir.payment_amount, 0) >= ir.amount THEN 'paid'
          WHEN ir.payment_due_date IS NULL THEN 'unset'
          WHEN ir.payment_due_date >= CURDATE() THEN 'normal'
          WHEN ir.payment_due_date >= DATE_SUB(CURDATE(), INTERVAL 3 MONTH) THEN 'overdue'
          ELSE 'severe'
        END AS collection_status
      FROM income_records ir
      JOIN projects p ON ir.project_id = p.id
      WHERE ir.status <> 'deleted' AND p.project_type = 'sub' AND TRIM(p.customer_name) = ?
      ORDER BY ir.income_date DESC, ir.id DESC
      LIMIT ? OFFSET ?
    `, [name, size, offset]);

    res.json({
      data: data || [],
      total: Number(countRows?.[0]?.total) || 0,
      page: pageNo,
      page_size: size
    });
  } catch (error) {
    console.error('获取客户收入流水错误:', error);
    res.status(500).json({ error: '获取客户收入流水失败' });
  }
});

// 更新客户档案（人工字段与人工评分）
router.put('/:id', authenticate, authorize('admin', 'project_admin'), async (req: Request, res) => {
  try {
    const { id } = req.params;
    const oldRows: any = await query('SELECT * FROM customers WHERE id = ?', [id]);
    if (!oldRows.length) return res.status(404).json({ error: '客户不存在' });
    const old = oldRows[0];

    const {
      short_name, contact_person, contact_phone, email, address,
      manual_rating, rating_note, status, remark
    } = req.body;

    // 人工评分：允许清空（null），否则限定 1-5 的整数
    let ratingValue: number | null;
    if (manual_rating === undefined) {
      ratingValue = old.manual_rating != null ? Number(old.manual_rating) : null;
    } else if (manual_rating === null || manual_rating === '') {
      ratingValue = null;
    } else {
      const n = Number(manual_rating);
      if (!Number.isFinite(n) || n < 1 || n > 5) {
        return res.status(400).json({ error: '人工评分必须是 1-5 的整数' });
      }
      ratingValue = Math.round(n);
    }

    const nextStatus = status === undefined ? Number(old.status) : (Number(status) === 0 ? 0 : 1);

    await query(`
      UPDATE customers SET
        short_name = ?, contact_person = ?, contact_phone = ?, email = ?, address = ?,
        manual_rating = ?, rating_note = ?, status = ?, remark = ?
      WHERE id = ?
    `, [
      short_name ?? old.short_name,
      contact_person ?? old.contact_person,
      contact_phone ?? old.contact_phone,
      email ?? old.email,
      address ?? old.address,
      ratingValue,
      rating_note ?? old.rating_note,
      nextStatus,
      remark ?? old.remark,
      id
    ]);

    await logOperation(req, {
      operation_type: 'update',
      table_name: 'customers',
      record_id: parseInt(String(id), 10),
      old_data: old,
      new_data: {
        short_name, contact_person, contact_phone, email, address,
        manual_rating: ratingValue, rating_note, status: nextStatus, remark
      }
    });

    res.json({ message: '客户档案已更新', data: { id: Number(id), manual_rating: ratingValue, status: nextStatus } });
  } catch (error) {
    console.error('更新客户档案错误:', error);
    res.status(500).json({ error: '更新客户档案失败' });
  }
});

export default router;
