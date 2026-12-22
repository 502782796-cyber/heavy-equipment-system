import { Router, Request } from 'express';
import { query } from '../config/database';
import pool from '../config/database';
import { authenticate, authorize } from '../middleware/auth';
import { logOperation } from '../middleware/operationLogger';

const router = Router();

// 附件列表序列化：与设备/合同/审批附件同口径，存 JSON 数组 [{filename,url,storageName,size,mimetype}]
function serializeAttachments(v: any): string | null {
  if (v == null) return null;
  const arr = Array.isArray(v) ? v.filter((f: any) => f && typeof f.url === 'string') : [];
  return JSON.stringify(arr);
}

// 子项目保存后把客户公司名称落进客户档案（不存在则新增，幂等）
async function ensureCustomer(customerName: any): Promise<void> {
  const name = customerName == null ? '' : String(customerName).trim();
  if (!name) return;
  try {
    await query('INSERT IGNORE INTO customers (customer_name) VALUES (?)', [name]);
  } catch (e: any) {
    // 客户档案写入失败不影响子项目保存
    console.error('同步客户档案失败:', e.message);
  }
}

// 获取项目列表（支持母项目/子项目筛选）
router.get('/', authenticate, async (req, res) => {
  try {
    const { project_type, parent_id, status } = req.query;
    let sql = `
      SELECT p.*, parent.project_name as parent_project_name, parent.project_type as parent_type
      FROM projects p
      LEFT JOIN projects parent ON p.parent_id = parent.id
      WHERE 1=1
    `;
    const params: any[] = [];

    if (project_type) {
      sql += ' AND p.project_type = ?';
      params.push(project_type);
    }
    if (parent_id) {
      sql += ' AND p.parent_id = ?';
      params.push(parent_id);
    }
    if (status !== undefined) {
      sql += ' AND p.status = ?';
      params.push(status);
    }

    sql += ' ORDER BY p.created_at DESC';

    const projects: any = await query(sql, params);
    res.json({ data: projects });
  } catch (error) {
    console.error('获取项目列表错误:', error);
    res.status(500).json({ error: '获取项目列表失败' });
  }
});

// 获取设备类型列表（用于筛选）- 必须在 /:id 之前
router.get('/equipment-types', authenticate, async (req, res) => {
  try {
    const types: any = await query(`
      SELECT id, type_name FROM equipment_types WHERE is_active = 1 ORDER BY sort_order ASC
    `);
    res.json({ data: types });
  } catch (error) {
    console.error('获取设备类型错误:', error);
    res.status(500).json({ error: '获取设备类型失败' });
  }
});

// 获取所有子项目列表（用于人员档案关联）
router.get('/sub-projects', authenticate, async (req, res) => {
  try {
    const sql = `
      SELECT id, project_id, project_name, parent_id, status
      FROM projects
      WHERE project_type = 'sub'
      ORDER BY project_name ASC
    `;
    const projects: any = await query(sql);
    res.json({ data: projects });
  } catch (error) {
    console.error('获取子项目列表错误:', error);
    res.status(500).json({ error: '获取子项目列表失败' });
  }
});

// 项目档案顶部统计卡片（全量口径，不受列表筛选影响；只统计母项目/子项目，不含平台内部项目）
// 已延期：超过结束日期仍在进行中；临近结束：距结束日期不足 1 个月的进行中项目
router.get('/stats', authenticate, async (req, res) => {
  try {
    const rows: any = await query(`
      SELECT
        COUNT(*) AS total,
        SUM(status = 1) AS ongoing,
        SUM(status = 2) AS finished,
        SUM(status = 1 AND end_date IS NOT NULL AND end_date < CURDATE()) AS overdue,
        SUM(status = 1 AND end_date IS NOT NULL AND end_date >= CURDATE() AND end_date <= DATE_ADD(CURDATE(), INTERVAL 1 MONTH)) AS ending_soon
      FROM projects
      WHERE project_type IN ('parent', 'sub')
    `);
    const r = rows[0] || {};
    res.json({ data: {
      total: Number(r.total) || 0,
      ongoing: Number(r.ongoing) || 0,
      finished: Number(r.finished) || 0,
      overdue: Number(r.overdue) || 0,
      ending_soon: Number(r.ending_soon) || 0
    } });
  } catch (error) {
    console.error('获取项目统计错误:', error);
    res.status(500).json({ error: '获取项目统计失败' });
  }
});

// 获取空闲设备列表（可添加到项目）- 支持搜索
router.get('/available/equipment', authenticate, async (req, res) => {
  try {
    const { project_id, equipment_code, equipment_type_id } = req.query;
    
    let sql = `
      SELECT 
        e.id, e.equipment_id, e.equipment_name, e.model, e.brand,
        e.tonnage, e.status, e.equipment_type_id,
        t.type_name as equipment_type_name
      FROM equipment e
      LEFT JOIN equipment_types t ON e.equipment_type_id = t.id
      WHERE e.status = '闲置中'
    `;
    const params: any[] = [];

    // 按设备编码搜索（模糊匹配）
    if (equipment_code) {
      sql += ' AND (e.equipment_id LIKE ? OR e.equipment_name LIKE ?)';
      const keyword = `%${equipment_code}%`;
      params.push(keyword, keyword);
    }

    // 按设备类型筛选
    if (equipment_type_id) {
      sql += ' AND e.equipment_type_id = ?';
      params.push(Number(equipment_type_id));
    }

    // 如果指定了项目 ID，排除已经在该项目中的设备
    if (project_id) {
      sql += ` AND e.id NOT IN (
        SELECT equipment_id FROM project_equipment 
        WHERE project_id = ? AND status = 'active'
      )`;
      params.push(Number(project_id));
    }

    sql += ' ORDER BY e.equipment_id ASC';

    const equipment: any = await query(sql, params);
    res.json({ data: equipment });
  } catch (error) {
    console.error('获取空闲设备错误:', error);
    res.status(500).json({ error: '获取空闲设备失败' });
  }
});

// 获取项目详情
router.get('/:id', authenticate, async (req, res) => {
  try {
    const project: any = await query(`
      SELECT p.*, parent.project_name as parent_project_name
      FROM projects p
      LEFT JOIN projects parent ON p.parent_id = parent.id
      WHERE p.id = ?
    `, [req.params.id]);

    if (project.length === 0) {
      return res.status(404).json({ error: '项目不存在' });
    }

    res.json({ data: project[0] });
  } catch (error) {
    console.error('获取项目详情错误:', error);
    res.status(500).json({ error: '获取项目详情失败' });
  }
});

// 创建母项目
router.post('/parent', authenticate, authorize('admin', 'project_admin'), async (req: Request, res) => {
  try {
    const { project_id, project_name, customer_name, project_address, project_manager, start_date, end_date } = req.body;

    if (!project_id || !project_name) {
      return res.status(400).json({ error: '项目编号和项目名称不能为空' });
    }

    const result: any = await query(`
      INSERT INTO projects (
        project_id, project_name, customer_name, project_address, project_manager,
        start_date, end_date, project_type, status
      ) VALUES (?, ?, NULL, ?, ?, ?, ?, 'parent', 1)
    `, [project_id, project_name, project_address, project_manager, start_date, end_date]);

    // 记录操作日志
    await logOperation(req, {
      operation_type: 'create',
      table_name: 'projects',
      record_id: result.insertId,
      new_data: { project_id, project_name, project_type: 'parent' }
    });

    res.json({ message: '母项目创建成功', id: result.insertId });
  } catch (error: any) {
    console.error('创建母项目错误:', error.message);
    if (error.code === 'ER_DUP_ENTRY') {
      return res.status(400).json({ error: '项目编号已存在' });
    }
    res.status(500).json({ error: '创建母项目失败' });
  }
});

// 日期归一化：前端可能传 'YYYY-MM-DD' 或带时区的 ISO 串（el-date-picker 序列化结果），
// MySQL DATE 列在严格模式下拒收 ISO 串；按服务器本地时区取日期部分，避免直接 slice 造成跨天偏移
const normDate = (v: any): string | null => {
  if (v === null || v === undefined || v === '') return null
  const s = String(v)
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s
  const d = new Date(s)
  if (isNaN(d.getTime())) return null
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${mm}-${dd}`
}

// 创建子项目
router.post('/sub', authenticate, authorize('admin', 'project_admin'), async (req: Request, res) => {
  try {
    const { 
      parent_id, project_id, project_name, customer_name, project_address, project_manager,
      start_date, end_date, budget, contract_no, rental_mode,
      base_hours, base_price, overtime_rate, unit_price, region, lat, lng
    } = req.body;

    if (!parent_id || !project_id || !project_name) {
      return res.status(400).json({ error: '母项目、项目编号和项目名称不能为空' });
    }

    const result: any = await query(`
      INSERT INTO projects (
        parent_id, project_id, project_name, customer_name, project_address, project_manager,
        start_date, end_date, budget, contract_no, rental_mode,
        base_hours, base_price, overtime_rate, unit_price, project_type, status, region, lat, lng
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'sub', 1, ?, ?, ?)
    `, [
      parent_id, project_id, project_name, customer_name || null, project_address, project_manager,
      normDate(start_date), normDate(end_date), budget, contract_no, rental_mode,
      base_hours || 200, base_price, overtime_rate, unit_price,
      region || null, lat ?? null, lng ?? null
    ]);

    // 客户档案同步：输入的新客户公司名称保存后即新增到客户档案
    await ensureCustomer(customer_name);

    // 记录操作日志
    await logOperation(req, {
      operation_type: 'create',
      table_name: 'projects',
      record_id: result.insertId,
      new_data: { project_id, project_name, parent_id, project_type: 'sub' }
    });

    res.json({ message: '子项目创建成功', id: result.insertId });
  } catch (error: any) {
    console.error('创建子项目错误:', error.message);
    if (error.code === 'ER_DUP_ENTRY') {
      return res.status(400).json({ error: '项目编号已存在' });
    }
    res.status(500).json({ error: '创建子项目失败' });
  }
});

// 更新项目
router.put('/:id', authenticate, authorize('admin', 'project_admin'), async (req: Request, res) => {
  try {
    const { id } = req.params;
    const {
      project_name, customer_name, project_address, project_manager,
      start_date, end_date, budget, contract_no, rental_mode,
      base_hours, base_price, overtime_rate, unit_price, status, region, lat, lng
    } = req.body;

    // 获取旧数据
    const oldData: any = await query('SELECT * FROM projects WHERE id = ?', [id]);

    // region/lat/lng 未传时保留原值（兼容旧表单）
    const old = oldData.length > 0 ? oldData[0] : {};
    const finalRegion = region !== undefined ? (region || null) : (old.region ?? null);
    const finalLat = lat !== undefined ? (lat ?? null) : (old.lat ?? null);
    const finalLng = lng !== undefined ? (lng ?? null) : (old.lng ?? null);

    // 附件：显式传入时序列化覆盖（含传 null 清空），未传保留原值（口径同设备/合同）
    const attachmentsValue = Object.prototype.hasOwnProperty.call(req.body, 'attachments')
      ? serializeAttachments(req.body.attachments)
      : (old.attachments ?? null);

    await query(`
      UPDATE projects SET
        project_name = ?, customer_name = ?, project_address = ?, project_manager = ?,
        start_date = ?, end_date = ?, budget = ?, contract_no = ?, rental_mode = ?,
        base_hours = ?, base_price = ?, overtime_rate = ?, unit_price = ?, status = ?,
        region = ?, lat = ?, lng = ?, attachments = ?
      WHERE id = ?
    `, [
      project_name, customer_name, project_address, project_manager,
      normDate(start_date), normDate(end_date), budget, contract_no, rental_mode,
      base_hours, base_price, overtime_rate, unit_price, status,
      finalRegion, finalLat, finalLng, attachmentsValue, id
    ]);

    // 子项目客户名变更时同步客户档案（母项目不参与客户档案）
    if ((old.project_type || 'sub') === 'sub') {
      await ensureCustomer(customer_name);
    }

    // 记录操作日志
    await logOperation(req, {
      operation_type: 'update',
      table_name: 'projects',
      record_id: parseInt(id),
      old_data: oldData.length > 0 ? oldData[0] : null,
      new_data: { project_name, status }
    });

    res.json({ message: '项目更新成功' });
  } catch (error) {
    console.error('更新项目错误:', error);
    res.status(500).json({ error: '更新项目失败' });
  }
});

// 删除项目
router.delete('/:id', authenticate, authorize('admin'), async (req: Request, res) => {
  try {
    // 获取项目信息
    const project: any = await query('SELECT * FROM projects WHERE id = ?', [req.params.id]);
    
    await query('DELETE FROM projects WHERE id = ?', [req.params.id]);
    
    // 记录操作日志
    await logOperation(req, {
      operation_type: 'delete',
      table_name: 'projects',
      record_id: parseInt(req.params.id),
      old_data: project.length > 0 ? project[0] : null
    });
    
    res.json({ message: '项目删除成功' });
  } catch (error: any) {
    console.error('删除项目错误:', error.message);
    res.status(500).json({ error: '删除项目失败' });
  }
});

// 获取子项目的设备列表
router.get('/:id/equipment', authenticate, async (req, res) => {
  try {
    const equipment: any = await query(`
      SELECT 
        pe.id as pe_id,
        pe.project_id,
        pe.equipment_id,
        pe.checkin_time,
        pe.checkout_time,
        pe.status as pe_status,
        pe.actual_hours,
        pe.remarks,
        e.equipment_id as equipment_code,
        e.equipment_name,
        e.model,
        e.brand,
        e.tonnage,
        e.status as equipment_status,
        t.type_name as equipment_type_name
      FROM project_equipment pe
      INNER JOIN equipment e ON pe.equipment_id = e.id
      LEFT JOIN equipment_types t ON e.equipment_type_id = t.id
      WHERE pe.project_id = ? AND pe.status = 'active'
      ORDER BY pe.checkin_time DESC
    `, [req.params.id]);

    res.json({ data: equipment });
  } catch (error) {
    console.error('获取项目设备错误:', error);
    res.status(500).json({ error: '获取项目设备失败' });
  }
});

// 添加设备到子项目
router.post('/:id/equipment', authenticate, authorize('admin', 'project_admin'), async (req: Request, res) => {
  try {
    const { id } = req.params;
    const { equipment_id } = req.body;

    // 验证项目是否存在且为子项目
    const project: any = await query('SELECT project_type, project_name FROM projects WHERE id = ?', [id]);
    if (project.length === 0) {
      return res.status(404).json({ error: '项目不存在' });
    }
    if (project[0].project_type !== 'sub') {
      return res.status(400).json({ error: '只能向子项目添加设备' });
    }

    // 验证设备状态
    const equipment: any = await query('SELECT status, equipment_id FROM equipment WHERE id = ?', [equipment_id]);
    if (equipment.length === 0) {
      return res.status(404).json({ error: '设备不存在' });
    }
    if (equipment[0].status !== '闲置中') {
      return res.status(400).json({ error: '设备不是空闲状态' });
    }

    // 添加到项目设备关联表
    await query(`
      INSERT INTO project_equipment (project_id, equipment_id, status)
      VALUES (?, ?, 'active')
    `, [id, equipment_id]);

    // 更新设备状态为使用正常，更新所属项目
    await query(`
      UPDATE equipment SET 
        status = '使用正常',
        location = ?,
        current_project_id = ?,
        belonging_area = ?
      WHERE id = ?
    `, [project[0].project_name, id, project[0].project_name, equipment_id]);

    // 记录操作日志
    await logOperation(req, {
      operation_type: 'create',
      table_name: 'project_equipment',
      record_id: equipment_id,
      new_data: { project_id: id, equipment_id }
    });

    res.json({ message: '设备添加成功' });
  } catch (error: any) {
    console.error('添加设备错误:', error.message);
    res.status(500).json({ error: '添加设备失败' });
  }
});

// 从子项目删除设备（签退）
router.delete('/:projectId/equipment/:equipmentId', authenticate, authorize('admin', 'project_admin'), async (req: Request, res) => {
  try {
    const { projectId, equipmentId } = req.params;

    // 获取设备当前信息（签退前保存 current_project_id 到 last_project_id）
    const equipInfo: any = await query('SELECT current_project_id, last_project_id FROM equipment WHERE id = ?', [equipmentId]);
    const oldProjectId = equipInfo.length > 0 ? equipInfo[0].current_project_id : null;
    
    // 签退后的所属区域：优先使用当前项目（即本次签退的项目），其次上次所属项目
    let newBelongingArea = '-';
    if (oldProjectId) {
      const currProj: any = await query('SELECT project_name FROM projects WHERE id = ?', [oldProjectId]);
      if (currProj.length > 0) {
        newBelongingArea = currProj[0].project_name;
      }
    } else {
      const oldLastProjectId = equipInfo.length > 0 ? equipInfo[0].last_project_id : null;
      if (oldLastProjectId) {
        const lastProj: any = await query('SELECT project_name FROM projects WHERE id = ?', [oldLastProjectId]);
        if (lastProj.length > 0) {
          newBelongingArea = lastProj[0].project_name;
        }
      }
    }

    // 更新项目设备关联表
    await query(`
      UPDATE project_equipment SET 
        status = 'checked_out',
        checkout_time = NOW()
      WHERE project_id = ? AND equipment_id = ? AND status = 'active'
    `, [projectId, equipmentId]);

    // 更新设备状态为闲置，清空所属项目，保存旧项目为 last_project_id，更新所属区域
    await query(`
      UPDATE equipment SET 
        status = '闲置中',
        location = '',
        current_project_id = NULL,
        last_project_id = COALESCE(?, last_project_id),
        belonging_area = ?
      WHERE id = ?
    `, [oldProjectId, newBelongingArea, equipmentId]);

    // 记录操作日志
    await logOperation(req, {
      operation_type: 'delete',
      table_name: 'project_equipment',
      record_id: parseInt(equipmentId),
      old_data: { project_id: parseInt(projectId), equipment_id: parseInt(equipmentId) }
    });

    res.json({ message: '设备签退成功' });
  } catch (error: any) {
    console.error('删除设备错误:', error.message);
    res.status(500).json({ error: '删除设备失败' });
  }
});

// 获取空闲设备列表（可添加到项目）- 支持搜索
router.get('/available/equipment', authenticate, async (req, res) => {
  try {
    const { project_id, equipment_code, equipment_type_id } = req.query;
    
    let sql = `
      SELECT 
        e.id, e.equipment_id, e.equipment_name, e.model, e.brand,
        e.tonnage, e.status, e.equipment_type_id,
        t.type_name as equipment_type_name
      FROM equipment e
      LEFT JOIN equipment_types t ON e.equipment_type_id = t.id
      WHERE e.status = '闲置中'
    `;
    const params: any[] = [];

    // 按设备编码搜索（模糊匹配）
    if (equipment_code) {
      sql += ' AND (e.equipment_id LIKE ? OR e.equipment_name LIKE ?)';
      const keyword = `%${equipment_code}%`;
      params.push(keyword, keyword);
    }

    // 按设备类型筛选
    if (equipment_type_id) {
      sql += ' AND e.equipment_type_id = ?';
      params.push(Number(equipment_type_id));
    }

    // 如果指定了项目 ID，排除已经在该项目中的设备
    if (project_id) {
      sql += ` AND e.id NOT IN (
        SELECT equipment_id FROM project_equipment 
        WHERE project_id = ? AND status = 'active'
      )`;
      params.push(Number(project_id));
    }

    sql += ' ORDER BY e.equipment_id ASC';

    const equipment: any = await query(sql, params);
    res.json({ data: equipment });
  } catch (error) {
    console.error('获取空闲设备错误:', error);
    res.status(500).json({ error: '获取空闲设备失败' });
  }
});

// 批量添加设备到子项目
router.post('/:id/equipment/batch', authenticate, authorize('admin', 'project_admin'), async (req: Request, res) => {
  try {
    const { id } = req.params;
    const { equipment_ids } = req.body;

    if (!Array.isArray(equipment_ids) || equipment_ids.length === 0) {
      return res.status(400).json({ error: '请选择要添加的设备' });
    }

    // 验证项目是否存在且为子项目
    const project: any = await query('SELECT project_type, project_name FROM projects WHERE id = ?', [id]);
    if (project.length === 0) {
      return res.status(404).json({ error: '项目不存在' });
    }
    if (project[0].project_type !== 'sub') {
      return res.status(400).json({ error: '只能向子项目添加设备' });
    }

    // 验证所有设备存在且为闲置状态
    const placeholders = equipment_ids.map(() => '?').join(',');
    const equipmentList: any = await query(
      `SELECT id, equipment_id, equipment_name, status FROM equipment WHERE id IN (${placeholders})`,
      equipment_ids
    );

    if (equipmentList.length !== equipment_ids.length) {
      return res.status(400).json({ error: '部分设备不存在' });
    }

    const notIdle = equipmentList.filter((e: any) => e.status !== '闲置中');
    if (notIdle.length > 0) {
      const names = notIdle.map((e: any) => `${e.equipment_id}(${e.equipment_name})`).join('、');
      return res.status(400).json({ error: `以下设备不是空闲状态，无法添加：${names}` });
    }

    // 使用事务确保一致性
    const connection = await pool.getConnection();
    await connection.beginTransaction();

    try {
      // 1. 批量写入 project_equipment
      const insertValues = equipment_ids.map((eid: number) => `(${id}, ${eid}, 'active')`).join(',');
      await connection.query(`
        INSERT INTO project_equipment (project_id, equipment_id, status) VALUES ${insertValues}
      `);

      // 2. 批量更新设备状态为使用正常，更新所属项目
      await connection.query(`
        UPDATE equipment SET 
          status = '使用正常',
          location = ?,
          current_project_id = ?,
          belonging_area = ?
        WHERE id IN (${placeholders})
      `, [project[0].project_name, id, project[0].project_name, ...equipment_ids]);

      await connection.commit();
    } catch (err) {
      await connection.rollback();
      throw err;
    } finally {
      connection.release();
    }

    // 记录操作日志
    await logOperation(req, {
      operation_type: 'create',
      table_name: 'project_equipment',
      record_id: equipment_ids[0],
      new_data: { project_id: id, equipment_ids, count: equipment_ids.length }
    });

    res.json({ message: `成功添加 ${equipment_ids.length} 台设备` });
  } catch (error: any) {
    console.error('批量添加设备错误:', error.message);
    res.status(500).json({ error: '批量添加设备失败' });
  }
});

// ========== 项目人员管理 ==========

// 获取项目已分配人员列表
router.get('/:id/personnel', authenticate, async (req, res) => {
  try {
    const { id } = req.params;
    const sql = `
      SELECT
        COALESCE(pp.id, CONCAT('direct_', p.id)) as pp_id,
        COALESCE(pp.assigned_at, p.created_at) as assigned_at,
        'active' as status,
        p.id, p.employee_id, p.name, p.gender, p.department, p.position, p.phone, p.region
      FROM personnel p
      LEFT JOIN project_personnel pp ON pp.personnel_id = p.id AND pp.project_id = ? AND pp.status = 'active'
      WHERE (p.project_id = ? OR pp.id IS NOT NULL)
        AND p.status = 1
      GROUP BY p.id
      ORDER BY COALESCE(pp.assigned_at, p.created_at) DESC
    `;
    const rows: any = await query(sql, [id, id]);
    res.json({ data: rows });
  } catch (error) {
    console.error('获取项目人员错误:', error);
    res.status(500).json({ error: '获取项目人员失败' });
  }
});

// 获取可用人员（不在该项目中的在职人员）
router.get('/available/personnel', authenticate, async (req, res) => {
  try {
    const { project_id, keyword } = req.query;

    let sql = `
      SELECT id, employee_id, name, gender, department, position, phone, region, nationality
      FROM personnel
      WHERE status = 1
    `;
    const params: any[] = [];

    if (keyword) {
      sql += ' AND (name LIKE ? OR employee_id LIKE ?)';
      const kw = `%${keyword}%`;
      params.push(kw, kw);
    }

    if (project_id) {
      sql += ` AND id NOT IN (
        SELECT personnel_id FROM project_personnel
        WHERE project_id = ? AND status = 'active'
      )`;
      params.push(Number(project_id));
    }

    sql += ' ORDER BY name ASC';
    const rows: any = await query(sql, params);
    res.json({ data: rows });
  } catch (error) {
    console.error('获取可用人员错误:', error);
    res.status(500).json({ error: '获取可用人员失败' });
  }
});

// 批量添加人员到项目
router.post('/:id/personnel/batch', authenticate, async (req, res) => {
  try {
    const { id } = req.params;
    const { personnel_ids } = req.body;

    if (!Array.isArray(personnel_ids) || personnel_ids.length === 0) {
      return res.status(400).json({ error: '请选择要添加的人员' });
    }

    // 验证人员存在
    const placeholders = personnel_ids.map(() => '?').join(',');
    const rows: any = await query(
      `SELECT id, name FROM personnel WHERE id IN (${placeholders})`,
      personnel_ids
    );

    if (rows.length !== personnel_ids.length) {
      return res.status(400).json({ error: '部分人员不存在' });
    }

    // 批量插入到 project_personnel
    const insertValues = personnel_ids.map((pid: number) => `(${id}, ${pid}, 'active')`).join(',');
    await query(
      `INSERT IGNORE INTO project_personnel (project_id, personnel_id, status) VALUES ${insertValues}`
    );

    // 同步更新人员的 project_id 和 region
    const updatePlaceholders = personnel_ids.map(() => '?').join(',');
    await query(
      `UPDATE personnel SET project_id = ?, region = '项目' WHERE id IN (${updatePlaceholders})`,
      [Number(id), ...personnel_ids]
    );

    await logOperation(req, {
      operation_type: 'create',
      table_name: 'project_personnel',
      record_id: personnel_ids[0],
      new_data: { project_id: id, personnel_ids, count: personnel_ids.length }
    });

    res.json({ message: `成功添加 ${personnel_ids.length} 名人员` });
  } catch (error: any) {
    console.error('批量添加人员错误:', error.message);
    res.status(500).json({ error: '批量添加人员失败' });
  }
});

// 从项目撤出人员
router.delete('/:id/personnel/:personnelId', authenticate, async (req, res) => {
  try {
    const { id, personnelId } = req.params;
    await query(
      "UPDATE project_personnel SET status = 'inactive' WHERE project_id = ? AND personnel_id = ? AND status = 'active'",
      [id, personnelId]
    );
    // 同步清空人员的 project_id
    const personRow: any = await query('SELECT project_id FROM personnel WHERE id = ?', [personnelId]);
    if (personRow.length > 0 && String(personRow[0].project_id) === String(id)) {
      await query('UPDATE personnel SET project_id = NULL WHERE id = ?', [personnelId]);
    }
    await logOperation(req, {
      operation_type: 'delete',
      table_name: 'project_personnel',
      record_id: parseInt(personnelId),
      old_data: { project_id: id }
    });
    res.json({ message: '人员撤出成功' });
  } catch (error: any) {
    console.error('撤出人员错误:', error.message);
    res.status(500).json({ error: '撤出人员失败' });
  }
});

export default router;
