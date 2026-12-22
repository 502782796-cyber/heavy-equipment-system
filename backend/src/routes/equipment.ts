import { Router, Request } from 'express';
import { query } from '../config/database';
import { authenticate, authorize } from '../middleware/auth';
import { logOperation } from '../middleware/operationLogger';
import { calculateDepreciationValue } from '../utils/depreciation';

const router = Router();

// 附件列表序列化：与审批附件同口径，存 JSON 数组 [{filename,url,storageName,size,mimetype}]
function serializeAttachments(v: any): string | null {
  if (v == null) return null;
  const arr = Array.isArray(v) ? v.filter((f: any) => f && typeof f.url === 'string') : [];
  return JSON.stringify(arr);
}

// 批量更新设备折旧价
router.post('/depreciation-update', authenticate, authorize('admin', 'equipment_admin'), async (req, res) => {
  try {
    const allEquipment: any = await query(`
      SELECT id, equipment_id, equipment_type_id, purchase_date, total_price 
      FROM equipment 
      WHERE purchase_date IS NOT NULL AND total_price IS NOT NULL
    `);

    let updated = 0;
    for (const eq of allEquipment) {
      const newValue = calculateDepreciationValue(
        Number(eq.total_price),
        eq.purchase_date,
        eq.equipment_type_id
      );
      if (newValue !== null) {
        await query('UPDATE equipment SET current_depreciation_value = ? WHERE id = ?', [newValue, eq.id]);
        updated++;
      }
    }

    res.json({ message: '折旧价更新完成', updated_count: updated });
  } catch (error: any) {
    console.error('更新折旧价错误:', error.message);
    res.status(500).json({ error: '更新折旧价失败' });
  }
});

// 获取设备类型列表（必须在 /:id 之前定义）
router.get('/types', authenticate, async (req, res) => {
  try {
    const types: any = await query(`
      SELECT id, type_name, description, sort_order
      FROM equipment_types
      WHERE is_active = 1
      ORDER BY sort_order, type_name
    `);
    res.json({ data: types });
  } catch (error) {
    console.error('获取设备类型列表错误:', error);
    res.status(500).json({ error: '获取设备类型列表失败' });
  }
});

// 获取设备统计（必须在 /:id 之前定义）
router.get('/stats/:type', authenticate, async (req, res) => {
  try {
    const { type } = req.params;
    let sql = '';
    
    switch (type) {
      case 'status':
        sql = `SELECT status, COUNT(*) as count FROM equipment GROUP BY status`;
        break;
      case 'brand':
        sql = `SELECT brand, COUNT(*) as count FROM equipment WHERE brand IS NOT NULL AND brand != '' GROUP BY brand ORDER BY count DESC`;
        break;
      case 'location':
        sql = `SELECT location, COUNT(*) as count FROM equipment WHERE location IS NOT NULL AND location != '' GROUP BY location ORDER BY count DESC LIMIT 20`;
        break;
      case 'type':
        sql = `SELECT t.type_name, COUNT(e.id) as count FROM equipment_types t LEFT JOIN equipment e ON t.id = e.equipment_type_id GROUP BY t.id, t.type_name ORDER BY count DESC`;
        break;
      default:
        return res.status(400).json({ error: '无效的统计类型' });
    }
    
    const stats: any = await query(sql);
    res.json({ data: stats });
  } catch (error) {
    console.error('获取统计数据错误:', error);
    res.status(500).json({ error: '获取统计失败' });
  }
});

// 获取设备列表（支持新字段筛选）
router.get('/', authenticate, async (req, res) => {
  try {
    const { status, equipment_type_id, brand, equipment_id, project_id } = req.query;
    let sql = `
      SELECT e.id, e.equipment_id, e.equipment_type_id, t.type_name as equipment_type_name,
             e.model, e.brand, e.vin_number, e.engine_number, e.chassis_number,
             e.tonnage, e.production_year, e.purchase_date, e.usage_start_date, e.status_update_date,
             '' as location, e.status, e.total_price, e.is_paid_off, 
             e.purchase_contract_no, e.down_payment, e.repayment_method,
             e.monthly_payment, e.installment_periods, e.total_paid,
             e.belonging_area, e.last_project_id, e.current_project_id,
             e.remarks, e.attachments, e.created_at, e.updated_at,
             e.current_depreciation_value,
             e.current_depreciation_project_id,
             p.project_name as current_project_name,
             dp.project_name as current_depreciation_project_name,
             op1.name as primary_operator_name, op2.name as secondary_operator_name
      FROM equipment e
      LEFT JOIN equipment_types t ON e.equipment_type_id = t.id
      LEFT JOIN projects p ON e.current_project_id = p.id
      LEFT JOIN projects dp ON e.current_depreciation_project_id = dp.id
      LEFT JOIN personnel op1 ON e.primary_operator_id = op1.id
      LEFT JOIN personnel op2 ON e.secondary_operator_id = op2.id
      WHERE 1=1
    `;
    const params: any[] = [];

    if (equipment_id) {
      sql += ' AND e.equipment_id LIKE ?';
      params.push(`%${equipment_id}%`);
    }
    if (status) {
      sql += ' AND e.status = ?';
      params.push(status);
    }
    if (equipment_type_id) {
      sql += ' AND e.equipment_type_id = ?';
      params.push(equipment_type_id);
    }
    if (brand) {
      sql += ' AND e.brand = ?';
      params.push(brand);
    }
    if (project_id) {
      sql += ' AND e.current_project_id = ?';
      params.push(project_id);
    }

    sql += ' ORDER BY e.created_at DESC';

    const equipment: any = await query(sql, params);
    // 实时计算每个设备的折旧价
    for (const eq of equipment) {
      eq.current_depreciation_value = calculateDepreciationValue(
        Number(eq.total_price),
        eq.purchase_date,
        eq.equipment_type_id
      );
      // 同时更新数据库中的值
      if (eq.current_depreciation_value !== null) {
        await query('UPDATE equipment SET current_depreciation_value = ? WHERE id = ?', [eq.current_depreciation_value, eq.id]);
      }
    }
    res.json({ data: equipment });
  } catch (error) {
    console.error('获取设备列表错误:', error);
    res.status(500).json({ error: '获取设备列表失败' });
  }
});

// 获取设备详情
router.get('/:id', authenticate, async (req, res) => {
  try {
    const equipment: any = await query(`
      SELECT e.*, t.type_name as equipment_type_name,
             p.project_name as current_project_name,
             dp.project_name as current_depreciation_project_name,
             op1.name as primary_operator_name, op2.name as secondary_operator_name
      FROM equipment e
      LEFT JOIN equipment_types t ON e.equipment_type_id = t.id
      LEFT JOIN projects p ON e.current_project_id = p.id
      LEFT JOIN projects dp ON e.current_depreciation_project_id = dp.id
      LEFT JOIN personnel op1 ON e.primary_operator_id = op1.id
      LEFT JOIN personnel op2 ON e.secondary_operator_id = op2.id
      WHERE e.id = ?
    `, [req.params.id]);

    if (equipment.length === 0) {
      return res.status(404).json({ error: '设备不存在' });
    }

    // 实时计算折旧价
    const eq = equipment[0];
    eq.current_depreciation_value = calculateDepreciationValue(
      Number(eq.total_price),
      eq.purchase_date,
      eq.equipment_type_id
    );

    res.json({ data: equipment[0] });
  } catch (error) {
    console.error('获取设备详情错误:', error);
    res.status(500).json({ error: '获取设备详情失败' });
  }
});

// 创建设备（支持新字段）
router.post('/', authenticate, authorize('admin', 'equipment_admin'), async (req, res) => {
  try {
    const {
      equipment_id, equipment_type_id, model, brand, vin_number,
      engine_number, chassis_number, tonnage, production_year,
      purchase_date, usage_start_date,
      status, remarks, total_price, is_paid_off,
      purchase_contract_no, down_payment, repayment_method,
      monthly_payment, installment_periods, total_paid,
      current_project_id,
      current_depreciation_value,
      current_depreciation_project_id,
      attachments
    } = req.body;

    // 根据设备类型 ID 获取设备名称
    let equipment_name = '挖机'; // 默认值
    if (equipment_type_id) {
      const types: any = await query('SELECT type_name FROM equipment_types WHERE id = ?', [equipment_type_id]);
      if (types.length > 0) {
        equipment_name = types[0].type_name;
      }
    }

    // 默认全部结清
    const paidOff = is_paid_off !== undefined ? is_paid_off : 1;

    // 计算所属区域
    let belongingArea = '-';
    if (current_project_id) {
      const projects: any = await query('SELECT project_name FROM projects WHERE id = ?', [current_project_id]);
      if (projects.length > 0) {
        belongingArea = projects[0].project_name;
      }
    }

    const safeParams = [
      equipment_id,
      equipment_name,
      equipment_type_id || null,
      model || null,
      brand || null,
      vin_number || null,
      engine_number || null,
      chassis_number || null,
      tonnage || null,
      production_year || null,
      purchase_date || null,
      usage_start_date || null,
      status || '闲置中',
      remarks || null,
      belongingArea,
      current_project_id || null,
      total_price || null,
      paidOff,
      purchase_contract_no || null,
      down_payment || null,
      repayment_method || null,
      monthly_payment || null,
      installment_periods || null,
      total_paid || 0,
      current_depreciation_value || null,
      current_depreciation_project_id || null,
      serializeAttachments(attachments)
    ];

    const result: any = await query(`
      INSERT INTO equipment (
        equipment_id, equipment_name, equipment_type_id, model, brand, vin_number,
        engine_number, chassis_number, tonnage, production_year, purchase_date,
        usage_start_date, status, remarks, belonging_area, current_project_id, total_price, is_paid_off,
        purchase_contract_no, down_payment, repayment_method,
        monthly_payment, installment_periods, total_paid, current_depreciation_value, current_depreciation_project_id,
        attachments
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, safeParams);

    // 记录操作日志
    await logOperation(req as Request, {
      operation_type: 'create',
      table_name: 'equipment',
      record_id: result.insertId,
      new_data: { equipment_id, equipment_type_id, model, brand }
    });

    res.json({ 
      message: '设备创建成功',
      id: result.insertId 
    });
  } catch (error: any) {
    console.error('创建设备错误:', error.message);
    if (error.code === 'ER_DUP_ENTRY') {
      return res.status(400).json({ error: '设备编号已存在' });
    }
    res.status(500).json({ error: '创建设备失败' });
  }
});

// 获取设备详情
router.get('/detail/:id', authenticate, async (req, res) => {
  try {
    const equipment: any = await query(`
      SELECT e.*, t.type_name as equipment_type_name,
             p.project_name as current_project_name,
             dp.project_name as current_depreciation_project_name,
             op1.name as primary_operator_name, op2.name as secondary_operator_name
      FROM equipment e
      LEFT JOIN equipment_types t ON e.equipment_type_id = t.id
      LEFT JOIN projects p ON e.current_project_id = p.id
      LEFT JOIN projects dp ON e.current_depreciation_project_id = dp.id
      LEFT JOIN personnel op1 ON e.primary_operator_id = op1.id
      LEFT JOIN personnel op2 ON e.secondary_operator_id = op2.id
      WHERE e.id = ?
    `, [req.params.id]);

    if (equipment.length === 0) {
      return res.status(404).json({ error: '设备不存在' });
    }

    // 实时计算折旧价
    const eq = equipment[0];
    eq.current_depreciation_value = calculateDepreciationValue(
      Number(eq.total_price),
      eq.purchase_date,
      eq.equipment_type_id
    );

    res.json({ data: equipment[0] });
  } catch (error) {
    console.error('获取设备详情错误:', error);
    res.status(500).json({ error: '获取设备详情失败' });
  }
});

// 更新设备（支持新字段）
router.put('/:id', authenticate, authorize('admin', 'equipment_admin'), async (req, res) => {
  try {
    const { id } = req.params;
    const body = req.body || {};
    const {
      equipment_type_id, model, brand, vin_number,
      engine_number, chassis_number, tonnage, production_year,
      purchase_date, usage_start_date,
      status, remarks, total_price, is_paid_off,
      purchase_contract_no, down_payment, repayment_method,
      monthly_payment, installment_periods, total_paid,
      current_project_id,
      current_depreciation_value,
      current_depreciation_project_id
    } = body;

    // 获取当前设备状态（P2 修复基准：未提交的字段一律保留原值，绝不清空/回退默认值）
    const currentEquipment: any = await query('SELECT * FROM equipment WHERE id = ?', [id]);
    if (currentEquipment.length === 0) {
      return res.status(404).json({ error: '设备不存在' });
    }
    const oldData = currentEquipment[0];

    // P2：部分更新合并——只有请求体里显式携带的 key 才更新，其余保持原值
    const has = (k: string) => Object.prototype.hasOwnProperty.call(body, k);
    const merge = (k: string, fallback: any = null) => (has(k) ? (body[k] ?? fallback) : (oldData?.[k] ?? fallback));

    // 附件：显式传入时序列化覆盖（含传 null 清空），未传保留原值
    const attachmentsValue = has('attachments') ? serializeAttachments(body.attachments) : (oldData?.attachments ?? null);

    // 设备名称：仅在显式传入 equipment_type_id 时才重新解析，否则保留原名（不再重置为「挖机」）
    let equipment_name = oldData?.equipment_name ?? '挖机';
    let resolvedTypeId = merge('equipment_type_id', null);
    if (has('equipment_type_id') && equipment_type_id) {
      const types: any = await query('SELECT type_name FROM equipment_types WHERE id = ?', [equipment_type_id]);
      if (types.length > 0) {
        equipment_name = types[0].type_name;
      }
    }

    // 处理结清状态：未传时保留原值（不再默认改回 1）
    const paidOff = has('is_paid_off') ? (is_paid_off ?? oldData?.is_paid_off ?? 1) : (oldData?.is_paid_off ?? 1);

    // 状态更新日期：只要提供了新状态，就更新为今天
    const nowDate = has('status') && status ? new Date().toISOString().split('T')[0] : null;

    // 计算所属区域和 last_project_id
    let belongingArea = oldData?.belonging_area || '-';
    let newLastProjectId = oldData?.last_project_id || null;

    // current_project_id 在请求体中明确传入了（包括传 null 的情况）
    if (has('current_project_id')) {
      if (current_project_id) {
        // 设置了当前项目 → 所属区域 = 当前项目名
        const projects: any = await query('SELECT project_name FROM projects WHERE id = ?', [current_project_id]);
        if (projects.length > 0) {
          belongingArea = projects[0].project_name;
        }
        // 如果项目变更了，记录旧项目为 last_project_id
        if (oldData && oldData.current_project_id && oldData.current_project_id !== current_project_id) {
          newLastProjectId = oldData.current_project_id;
        }
      } else {
        // 明确设置为 NULL（清空项目）→ 所属区域 = 上次所属项目名
        if (newLastProjectId) {
          const projects: any = await query('SELECT project_name FROM projects WHERE id = ?', [newLastProjectId]);
          if (projects.length > 0) {
            belongingArea = projects[0].project_name;
          }
        } else {
          belongingArea = '-';
        }
      }
    }

    const updateParams = [
      equipment_name,
      resolvedTypeId,
      merge('model'), merge('brand'), merge('vin_number'),
      merge('engine_number'), merge('chassis_number'), merge('tonnage'), merge('production_year'),
      merge('purchase_date'), merge('usage_start_date'),
      merge('status', oldData?.status ?? null), merge('remarks'), belongingArea, newLastProjectId,
      merge('total_price'), paidOff,
      merge('purchase_contract_no'), merge('down_payment'), merge('repayment_method'),
      merge('monthly_payment'), merge('installment_periods'),
      has('total_paid') ? (total_paid ?? 0) : (oldData?.total_paid ?? 0),
      merge('current_depreciation_value'),
      merge('current_depreciation_project_id'),
      attachmentsValue,
      id
    ];
    
    // 如果传入了状态，加入状态更新日期
    if (nowDate !== null) {
      updateParams.splice(11, 0, nowDate);
      
      await query(`
        UPDATE equipment SET
          equipment_name = ?, equipment_type_id = ?, model = ?, brand = ?, vin_number = ?,
          engine_number = ?, chassis_number = ?, tonnage = ?, production_year = ?,
          purchase_date = ?, usage_start_date = ?, status_update_date = ?,
          status = ?, remarks = ?, belonging_area = ?, last_project_id = ?, total_price = ?, is_paid_off = ?,
          purchase_contract_no = ?, down_payment = ?, repayment_method = ?,
          monthly_payment = ?, installment_periods = ?, total_paid = ?, current_depreciation_value = ?, current_depreciation_project_id = ?,
          attachments = ?,
          current_project_id = ?
        WHERE id = ?
      `, [...updateParams.slice(0, -1), has('current_project_id') ? (current_project_id || null) : (oldData?.current_project_id || null), id]);
    } else {
      await query(`
        UPDATE equipment SET
          equipment_name = ?, equipment_type_id = ?, model = ?, brand = ?, vin_number = ?,
          engine_number = ?, chassis_number = ?, tonnage = ?, production_year = ?,
          purchase_date = ?, usage_start_date = ?,
          status = ?, remarks = ?, belonging_area = ?, last_project_id = ?, total_price = ?, is_paid_off = ?,
          purchase_contract_no = ?, down_payment = ?, repayment_method = ?,
          monthly_payment = ?, installment_periods = ?, total_paid = ?, current_depreciation_value = ?, current_depreciation_project_id = ?,
          attachments = ?,
          current_project_id = ?
        WHERE id = ?
      `, [...updateParams.slice(0, -1), has('current_project_id') ? (current_project_id || null) : (oldData?.current_project_id || null), id]);
    }

    // 同步 project_equipment 表
    if (has('current_project_id')) {
      const newProjectId = current_project_id || null;
      const oldProjectId = oldData?.current_project_id || null;
      if (newProjectId !== oldProjectId) {
        // 如果有旧项目，更新 project_equipment 中的 project_id
        if (oldProjectId) {
          await query(`
            UPDATE project_equipment SET project_id = ?, checkin_time = NOW()
            WHERE equipment_id = ? AND project_id = ?
          `, [newProjectId, parseInt(id), oldProjectId]);
        }
        // 如果没有旧项目记录，检查是否需要新增到 project_equipment
        if (!oldProjectId && newProjectId) {
          const existing: any = await query(
            'SELECT id FROM project_equipment WHERE equipment_id = ? AND project_id = ?',
            [parseInt(id), newProjectId]
          );
          if (existing.length === 0) {
            await query(`
              INSERT INTO project_equipment (project_id, equipment_id, status, checkin_time)
              VALUES (?, ?, 'active', NOW())
            `, [newProjectId, parseInt(id)]);
          }
        }
      }
    }

    // 记录操作日志
    await logOperation(req as Request, {
      operation_type: 'update',
      table_name: 'equipment',
      record_id: parseInt(id),
      old_data: oldData,
      new_data: { equipment_type_id, model, brand, status, total_price, is_paid_off, current_project_id, belonging_area: belongingArea }
    });

    res.json({ message: '设备更新成功' });
  } catch (error) {
    console.error('更新设备错误:', error);
    res.status(500).json({ error: '更新设备失败' });
  }
});

// 删除设备
router.delete('/:id', authenticate, authorize('admin'), async (req, res) => {
  try {
    // 获取要删除的设备信息（用于日志）
    const oldEquipment: any = await query('SELECT * FROM equipment WHERE id = ?', [req.params.id]);
    
    await query('DELETE FROM equipment WHERE id = ?', [req.params.id]);
    
    // 记录操作日志
    await logOperation(req as Request, {
      operation_type: 'delete',
      table_name: 'equipment',
      record_id: parseInt(req.params.id),
      old_data: oldEquipment.length > 0 ? oldEquipment[0] : null
    });
    
    res.json({ message: '设备删除成功' });
  } catch (error) {
    console.error('删除设备错误:', error);
    res.status(500).json({ error: '删除设备失败' });
  }
});

export default router;
