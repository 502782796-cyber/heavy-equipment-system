import { Router } from 'express';
import { travelCodes } from '../services/expenseReimbursements';
import { query } from '../config/database';
import { authenticate, authorize } from '../middleware/auth';
import { logOperation } from '../middleware/operationLogger';
import { rateLimited } from '../middleware/rateLimit';
import { Request } from 'express';

const router = Router();

// 金额类文本入参→数值：空串/非法值落 null，避免 MySQL 严格模式报错
function numOrNull(v: any): number | null {
  if (v === '' || v == null) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

// 附件列表序列化：与设备/合同/项目附件同口径，存 JSON 数组 [{filename,url,storageName,size,mimetype}]
function serializeAttachments(v: any): string | null {
  if (v == null) return null;
  let arr: any = v;
  if (typeof arr === 'string') {
    try { arr = JSON.parse(arr); } catch { arr = []; }
  }
  arr = Array.isArray(arr) ? arr.filter((f: any) => f && typeof f.url === 'string') : [];
  return JSON.stringify(arr);
}

// 日期列统一输出 YYYY-MM-DD 字符串：mysql2 默认把 DATE 转成 JS Date，
// JSON 序列化按 UTC 输出会导致东八区日期偏移一天（前端 slice(0,10) 取到前一天）
function fmtDateCols(row: any) {
  for (const k of ['birth_date', 'hire_date', 'resignation_date']) {
    const v = row[k];
    if (v instanceof Date) {
      row[k] = `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, '0')}-${String(v.getDate()).padStart(2, '0')}`;
    } else if (v != null) {
      row[k] = String(v).slice(0, 10);
    }
  }
  return row;
}

// 费用状态判定表达式：正常<80%、预警80%-100%、超限>100%；未设阈值按 0 计算（产生费用即超限）
const COST_STATUS_EXPR = `CASE
      WHEN COALESCE(yc.year_cost, 0) > COALESCE(p.annual_cost_threshold, 0) THEN 'over'
      WHEN COALESCE(p.annual_cost_threshold, 0) > 0 AND COALESCE(yc.year_cost, 0) >= COALESCE(p.annual_cost_threshold, 0) * 0.8 THEN 'warning'
      ELSE 'normal'
    END`;

// 新报销按每条支出的事由统计。只有历史差旅记录才按系统追加的文本标记识别。
const YEAR_COST_TYPE_EXPR = `CASE
  WHEN expense_type <> '差旅交通费' OR expense_type IS NULL THEN expense_type
  WHEN cost_type = '${travelCodes.住宿}' THEN '酒店住宿'
  WHEN cost_type = '${travelCodes.机票}' THEN '机票'
  WHEN cost_type = '${travelCodes.其他}' THEN NULL
  WHEN description LIKE '%| 住宿起止：%' OR description LIKE '住宿起止：%' THEN '酒店住宿'
  WHEN description LIKE '%| 行程：%' OR description LIKE '行程：%' THEN '机票'
  ELSE NULL END`;
const YEAR_COST_TYPE_COND = `(${YEAR_COST_TYPE_EXPR}) IN ('机票', '酒店住宿', '劳保费')`;

// 获取人员档案列表
router.get('/', authenticate, async (req, res) => {
  try {
    const { department, region, status, nationality, keyword, account_status, cost_status, position } = req.query;
    let sql = `
      SELECT p.*, s.name as supervisor_name, pr.project_name as project_name,
        COALESCE(yc.year_cost, 0) AS annual_cost_used,
        ${COST_STATUS_EXPR} AS cost_status
      FROM personnel p
      LEFT JOIN personnel s ON p.supervisor_id = s.id
      LEFT JOIN projects pr ON p.project_id = pr.id
      LEFT JOIN (
        SELECT personnel_id, SUM(amount) AS year_cost
        FROM cost_records
        WHERE status = 'active' AND ${YEAR_COST_TYPE_COND}
          AND YEAR(cost_date) = YEAR(CURDATE())
        GROUP BY personnel_id
      ) yc ON yc.personnel_id = p.id
      WHERE 1=1
    `;
    const params: any[] = [];

    if (department) {
      sql += ' AND p.department = ?';
      params.push(department);
    }
    if (position) {
      sql += ' AND p.position = ?';
      params.push(position);
    }
    if (region) {
      sql += ' AND p.region = ?';
      params.push(region);
    }
    if (status !== undefined && status !== '') {
      sql += ' AND p.status = ?';
      params.push(status);
    }
    if (nationality) {
      sql += ' AND p.nationality = ?';
      params.push(nationality);
    }
    if (keyword) {
      sql += ' AND (p.name LIKE ? OR p.employee_id LIKE ? OR p.phone LIKE ? OR p.id_card LIKE ? OR p.remarks LIKE ?)';
      const kw = `%${keyword}%`;
      params.push(kw, kw, kw, kw, kw);
    }
    if (account_status !== undefined && account_status !== '') {
      sql += ' AND p.account_enabled = ?';
      params.push(account_status);
    }
    if (cost_status) {
      sql += ` AND (${COST_STATUS_EXPR}) = ?`;
      params.push(cost_status);
    }

    // 排序：已开通账号的排在前面，其余按工号（序号）从小到大
    sql += ` ORDER BY p.account_enabled DESC,
      CASE WHEN p.employee_id REGEXP '^[0-9]+$' THEN CAST(p.employee_id AS UNSIGNED) ELSE 999999 END ASC,
      p.employee_id ASC`;
    const personnel: any = await query(sql, params);
    res.json({ data: personnel.map(fmtDateCols) });
  } catch (error) {
    console.error('获取人员列表错误:', error);
    res.status(500).json({ error: '获取人员列表失败' });
  }
});

// 获取在职人员列表（用于下拉选择，如直接上级选择、批量请假人员选择）
// 注意：必须注册在 /:id 之前，否则会被参数路由吃掉返回404
// account_enabled=1：仅返回已开通账号的人员（任务指派/转派等需对方能登录处理的场景）
router.get('/active', authenticate, async (req, res) => {
  try {
    const onlyAccount = String(req.query.account_enabled || '') === '1';
    const personnel: any = await query(
      `SELECT id, employee_id, name, department, position FROM personnel WHERE status = 1${onlyAccount ? ' AND account_enabled = 1' : ''} ORDER BY name`
    );
    res.json({ data: personnel });
  } catch (error) {
    console.error('获取在职人员错误:', error);
    res.status(500).json({ error: '获取在职人员失败' });
  }
});

// 获取人员档案详情
router.get('/:id', authenticate, async (req, res) => {
  try {
    const sql = `
      SELECT p.*, s.name as supervisor_name, pr.project_name as project_name
      FROM personnel p
      LEFT JOIN personnel s ON p.supervisor_id = s.id
      LEFT JOIN projects pr ON p.project_id = pr.id
      WHERE p.id = ?
    `;
    const personnel: any = await query(sql, [req.params.id]);
    if (personnel.length === 0) {
      return res.status(404).json({ error: '人员不存在' });
    }
    res.json({ data: fmtDateCols(personnel[0]) });
  } catch (error) {
    console.error('获取人员详情错误:', error);
    res.status(500).json({ error: '获取人员详情失败' });
  }
});

// 创建人员档案
router.post('/', authenticate, authorize('admin'), async (req, res) => {
  try {
    const {
      employee_id, name, gender, birth_date, phone, email, id_card, hire_date,
      department, position, position_sequence, supervisor_id, rank_level, region, project_id, nationality,
      basic_salary, salary_standard, meal_allowance, social_insurance,
      housing_fund, other_benefits,
      welfare_leave_quota, welfare_leave_used_adjust,
      bank_card, bank_name, wa_wechat, annual_cost_threshold, resignation_date, remarks, attachments
    } = req.body;

    // 数据库这几列为 NOT NULL 且无默认值，缺省时直接 400，避免透传成 500
    const missing: string[] = [];
    if (!employee_id) missing.push('工号');
    if (!name) missing.push('姓名');
    if (!position) missing.push('岗位');
    if (missing.length > 0) {
      return res.status(400).json({ error: `缺少必填项：${missing.join('、')}` });
    }

    const result: any = await query(`
      INSERT INTO personnel (
        employee_id, name, gender, birth_date, phone, email, id_card, hire_date,
        department, position, position_sequence, supervisor_id, rank_level, region, project_id, nationality,
        basic_salary, salary_standard, meal_allowance, social_insurance,
        housing_fund, other_benefits,
        welfare_leave_quota, welfare_leave_used_adjust,
        bank_card, bank_name, wa_wechat, annual_cost_threshold, resignation_date, remarks, attachments, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
    `, [
      employee_id, name, gender || null, birth_date || null, phone || null,
      email || null, id_card || null, hire_date || null,
      department || null, position || null, position_sequence || null, supervisor_id || null,
      rank_level || null, region || null, project_id || null, nationality || '中国',
      basic_salary || null, salary_standard || null, meal_allowance || null,
      social_insurance || null, housing_fund || null, other_benefits || null,
      Number(welfare_leave_quota) || 0, Number(welfare_leave_used_adjust) || 0,
      bank_card || null, bank_name || null, wa_wechat || null, numOrNull(annual_cost_threshold), resignation_date || null,
      remarks || null, serializeAttachments(attachments)
    ]);

    await logOperation(req as Request, {
      operation_type: 'create',
      table_name: 'personnel',
      record_id: result.insertId,
      new_data: { employee_id, name, department, position, position_sequence }
    });

    res.json({ message: '人员档案创建成功', id: result.insertId });
  } catch (error: any) {
    console.error('创建人员错误:', error);
    if (error.code === 'ER_DUP_ENTRY') {
      return res.status(400).json({ error: '员工工号已存在' });
    }
    res.status(500).json({ error: '创建人员失败' });
  }
});

// 更新人员档案
router.put('/:id', authenticate, authorize('admin'), async (req, res) => {
  try {
    const { id } = req.params;
    console.log('🔍 更新人员请求体:', JSON.stringify(req.body, null, 2));
    const {
      name, gender, birth_date, phone, email, id_card, hire_date,
      department, position, position_sequence, supervisor_id, rank_level, region, project_id, nationality,
      basic_salary, salary_standard, meal_allowance, social_insurance,
      housing_fund, other_benefits,
      welfare_leave_quota, welfare_leave_used_adjust,
      bank_card, bank_name, wa_wechat, annual_cost_threshold, status, resignation_date, remarks, attachments
    } = req.body;

    // 获取旧数据用于日志
    const oldData: any = await query('SELECT * FROM personnel WHERE id = ?', [id]);

    await query(`
      UPDATE personnel SET
        name = ?, gender = ?, birth_date = ?, phone = ?, email = ?, id_card = ?, hire_date = ?,
        department = ?, position = ?, position_sequence = ?, supervisor_id = ?, rank_level = ?, region = ?, project_id = ?, nationality = ?,
        basic_salary = ?, salary_standard = ?, meal_allowance = ?, social_insurance = ?,
        housing_fund = ?, other_benefits = ?,
        welfare_leave_quota = ?, welfare_leave_used_adjust = ?,
        bank_card = ?, bank_name = ?, wa_wechat = ?, annual_cost_threshold = ?, status = ?, resignation_date = ?,
        remarks = ?, attachments = ?
      WHERE id = ?
    `, [
      name, gender || null, birth_date || null, phone || null, email || null,
      id_card || null, hire_date || null,
      department || null, position || null, position_sequence || null, supervisor_id || null,
      rank_level || null, region || null, project_id || null, nationality || '中国',
      basic_salary || null, salary_standard || null, meal_allowance || null,
      social_insurance || null, housing_fund || null, other_benefits || null,
      Number(welfare_leave_quota) || 0, Number(welfare_leave_used_adjust) || 0,
      bank_card || null, bank_name || null, wa_wechat || null, numOrNull(annual_cost_threshold),
      status !== undefined ? status : 1, resignation_date || null,
      remarks || null, serializeAttachments(attachments), id
    ]);

    // 同步 project_personnel 表：确保项目人员关联表与 personnel.project_id 一致
    const oldProjectId = oldData.length > 0 ? oldData[0].project_id : null;
    const newProjectId = project_id || null;

    if (String(oldProjectId) !== String(newProjectId)) {
      // 如果旧项目存在，将旧关联设为 inactive
      if (oldProjectId) {
        await query(
          "UPDATE project_personnel SET status = 'inactive' WHERE personnel_id = ? AND project_id = ? AND status = 'active'",
          [id, oldProjectId]
        );
      }
      // 如果新项目存在，确保关联表中有 active 记录
      if (newProjectId) {
        await query(
          `INSERT INTO project_personnel (project_id, personnel_id, status) VALUES (?, ?, 'active')
           ON DUPLICATE KEY UPDATE status = 'active', assigned_at = CURRENT_TIMESTAMP`,
          [newProjectId, id]
        );
      }
    }

    await logOperation(req as Request, {
      operation_type: 'update',
      table_name: 'personnel',
      record_id: parseInt(id),
      old_data: oldData.length > 0 ? oldData[0] : null,
      new_data: { name, department, position, position_sequence, status }
    });

    res.json({ message: '人员档案更新成功' });
  } catch (error: any) {
    console.error('更新人员错误:', error);
    res.status(500).json({ error: '更新人员失败' });
  }
});

// 年度费用汇总：机票次数/金额 + 酒店住宿 + 劳保费，实时取自费用报销归档的支出明细（cost_records，差旅按事由归类）
router.get('/:id/cost-summary', authenticate, async (req, res) => {
  try {
    const { id } = req.params;
    const year = Number(req.query.year) || new Date().getFullYear();
    const rows: any = await query(`
      SELECT id, cost_id, ${YEAR_COST_TYPE_EXPR} AS expense_type, amount, DATE_FORMAT(cost_date, '%Y-%m-%d') AS cost_date,
             description, notes, created_by
      FROM cost_records
      WHERE personnel_id = ? AND status = 'active'
        AND ${YEAR_COST_TYPE_COND}
        AND YEAR(cost_date) = ?
      ORDER BY cost_date DESC, id DESC
    `, [id, year]);
    const sum = (type: string) => rows.filter((r: any) => r.expense_type === type).reduce((s: number, r: any) => s + Number(r.amount || 0), 0);
    const flightRows = rows.filter((r: any) => r.expense_type === '机票');
    const p: any = await query('SELECT annual_cost_threshold FROM personnel WHERE id = ?', [id]);
    res.json({
      data: {
        year,
        flight_count: flightRows.length,
        flight_amount: sum('机票'),
        hotel_amount: sum('酒店住宿'),
        labor_amount: sum('劳保费'),
        total_used: sum('机票') + sum('酒店住宿') + sum('劳保费'),
        threshold: p.length > 0 ? Number(p[0].annual_cost_threshold || 0) : 0,
        records: rows
      }
    });
  } catch (error: any) {
    console.error('获取年度费用汇总错误:', error);
    res.status(500).json({ error: '获取年度费用汇总失败' });
  }
});

// 删除人员（软删除）
router.delete('/:id', authenticate, authorize('admin'), async (req, res) => {
  try {
    const oldData: any = await query('SELECT * FROM personnel WHERE id = ?', [req.params.id]);
    await query('UPDATE personnel SET status = 0, resignation_date = CURDATE() WHERE id = ?', [req.params.id]);

    await logOperation(req as Request, {
      operation_type: 'delete',
      table_name: 'personnel',
      record_id: parseInt(req.params.id),
      old_data: oldData.length > 0 ? oldData[0] : null
    });

    res.json({ message: '人员已设为离职' });
  } catch (error) {
    console.error('操作失败:', error);
    res.status(500).json({ error: '操作失败' });
  }
});

// 开通/关闭账号
router.put('/:id/account', authenticate, authorize('admin'), async (req, res) => {
  try {
    const { id } = req.params;
    const { enabled } = req.body;
    
    // 获取人员信息
    const personnel: any = await query('SELECT * FROM personnel WHERE id = ?', [id]);
    if (personnel.length === 0) {
      return res.status(404).json({ error: '人员不存在' });
    }
    
    const person = personnel[0];
    
    if (enabled) {
      // 开通账号
      if (!person.email) {
        return res.status(400).json({ error: '该人员没有邮箱，无法开通账号' });
      }
      
      // 检查邮箱是否已被使用
      const existing: any = await query(
        'SELECT id, employee_id FROM personnel WHERE email = ? AND id != ?',
        [person.email, id]
      );
      if (existing.length > 0) {
        return res.status(400).json({ error: '该邮箱已被其他账号使用' });
      }
      
      // 设置初始密码 123456
      const bcrypt = require('bcryptjs');
      const passwordHash = await bcrypt.hash('123456', 10);
      
      await query(
        'UPDATE personnel SET account_enabled = 1, password_hash = ?, password_changed = 0 WHERE id = ?',
        [passwordHash, id]
      );
      
      await logOperation(req as Request, {
        operation_type: 'update',
        table_name: 'personnel',
        record_id: parseInt(id),
        new_data: { account_enabled: 1, action: '开通账号' }
      });
      
      res.json({ message: '账号已开通，初始密码为123456' });
    } else {
      // 关闭账号
      await query(
        'UPDATE personnel SET account_enabled = 0, password_hash = NULL, password_changed = 0 WHERE id = ?',
        [id]
      );
      
      await logOperation(req as Request, {
        operation_type: 'update',
        table_name: 'personnel',
        record_id: parseInt(id),
        new_data: { account_enabled: 0, action: '关闭账号' }
      });
      
      res.json({ message: '账号已关闭' });
    }
  } catch (error: any) {
    console.error('账号操作失败:', error);
    res.status(500).json({ error: '操作失败' });
  }
});

// 获取人员菜单权限
router.get('/:id/menu-permissions', authenticate, authorize('admin'), async (req, res) => {
  try {
    const rows: any = await query('SELECT id, menu_permissions FROM personnel WHERE id = ?', [req.params.id]);
    if (rows.length === 0) {
      return res.status(404).json({ error: '人员不存在' });
    }
    let permissions: string[] = [];
    try {
      const parsed = JSON.parse(rows[0].menu_permissions || '[]');
      if (Array.isArray(parsed)) permissions = parsed.filter((p: any) => typeof p === 'string');
    } catch {
      permissions = [];
    }
    res.json({ data: { menu_permissions: permissions } });
  } catch (error) {
    console.error('获取菜单权限失败:', error);
    res.status(500).json({ error: '获取菜单权限失败' });
  }
});

// 保存人员菜单权限
router.put('/:id/menu-permissions', authenticate, authorize('admin'), async (req, res) => {
  try {
    const { id } = req.params;
    const { menu_permissions } = req.body;

    const rows: any = await query('SELECT id, name FROM personnel WHERE id = ?', [id]);
    if (rows.length === 0) {
      return res.status(404).json({ error: '人员不存在' });
    }

    // 校验：必须是字符串数组
    if (!Array.isArray(menu_permissions) || menu_permissions.some((p: any) => typeof p !== 'string')) {
      return res.status(400).json({ error: '权限格式错误，必须为菜单路径数组' });
    }

    // 去重后存储
    const uniquePerms = Array.from(new Set(menu_permissions));
    await query('UPDATE personnel SET menu_permissions = ? WHERE id = ?', [JSON.stringify(uniquePerms), id]);

    await logOperation(req as Request, {
      operation_type: 'update',
      table_name: 'personnel',
      record_id: parseInt(id),
      new_data: { menu_permissions: uniquePerms, action: '配置菜单权限' }
    });

    res.json({ message: '权限配置已保存', data: { menu_permissions: uniquePerms } });
  } catch (error: any) {
    console.error('保存菜单权限失败:', error);
    res.status(500).json({ error: '保存菜单权限失败' });
  }
});

// 修改密码（P3 修复：仅允许本人或管理员操作，堵住任意登录用户改任意人员密码）
router.put('/:id/password', authenticate, async (req, res) => {
  try {
    const { id } = req.params;
    const { oldPassword, newPassword } = req.body;

    // 归属校验：人员账号只能改自己的；管理员账号可改任意人员（重置场景）
    const actor = (req as any).user;
    const isAdmin = actor?.user_type === 'admin' || (!actor?.user_type && actor?.role === 'admin');
    const isSelf = actor?.user_type === 'personnel' && String(actor?.personnel_id ?? actor?.id) === String(id);
    if (!isAdmin && !isSelf) {
      return res.status(403).json({ error: '无权修改其他人员的密码' });
    }

    // 验证新密码格式
    if (!newPassword || newPassword.length !== 6) {
      return res.status(400).json({ error: '密码必须为6位' });
    }
    
    // 获取人员信息
    const personnel: any = await query('SELECT * FROM personnel WHERE id = ?', [id]);
    if (personnel.length === 0) {
      return res.status(404).json({ error: '人员不存在' });
    }
    
    const person = personnel[0];
    
    if (!person.account_enabled || !person.password_hash) {
      return res.status(400).json({ error: '该人员未开通账号' });
    }
    
    const bcrypt = require('bcryptjs');

    // 限流：防暴力尝试（P3/P4 配套）
    if (rateLimited(`pwd|${req.ip}|${id}`, 10, 15 * 60 * 1000)) {
      return res.status(429).json({ error: '尝试次数过多，请稍后再试' });
    }

    // 验证旧密码（本人修改必须验旧密码；管理员重置可免旧密码）
    const validOldPassword = isAdmin && !oldPassword
      ? true
      : await bcrypt.compare(oldPassword || '123456', person.password_hash);
    if (!validOldPassword) {
      return res.status(400).json({ error: '原密码错误' });
    }
    
    // 更新密码
    const newPasswordHash = await bcrypt.hash(newPassword, 10);
    await query(
      'UPDATE personnel SET password_hash = ?, password_changed = 1 WHERE id = ?',
      [newPasswordHash, id]
    );
    
    await logOperation(req as Request, {
      operation_type: 'update',
      table_name: 'personnel',
      record_id: parseInt(id),
      new_data: { action: '修改密码' }
    });
    
    res.json({ message: '密码修改成功' });
  } catch (error: any) {
    console.error('修改密码失败:', error);
    res.status(500).json({ error: '修改密码失败' });
  }
});

export default router;
