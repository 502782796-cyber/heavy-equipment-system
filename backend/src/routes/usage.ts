import { Router } from 'express';
import { query } from '../config/database';
import { authenticate } from '../middleware/auth';
import { v4 as uuidv4 } from 'uuid';
import { cleanParams, cleanObject } from '../utils/cleanParams';

const router = Router();

// 设备签到
router.post('/checkin', authenticate, async (req, res) => {
  try {
    const cleaned = cleanObject(req.body);

    const usage_id = `USAGE-${uuidv4().slice(0, 8).toUpperCase()}`;

    // 确保必填字段有默认值
    const projectId = cleaned.project_id || null;
    const equipmentId = cleaned.equipment_id || null;
    const primaryOperatorId = cleaned.primary_operator_id || null;
    const secondaryOperatorId = cleaned.secondary_operator_id || null;
    const startLocation = cleaned.start_location || null;
    const checkinPhoto = cleaned.checkin_photo || null;
    const notes = cleaned.notes || null;

    const safeParams = cleanParams([
      usage_id,
      equipmentId,
      projectId,
      primaryOperatorId,
      secondaryOperatorId,
      startLocation,
      checkinPhoto,
      notes
    ]);

    console.log('签到请求参数:', { projectId, equipmentId, primaryOperatorId, secondaryOperatorId });

    const result: any = await query(`
      INSERT INTO equipment_usage (
        usage_id, equipment_id, project_id, primary_operator_id,
        secondary_operator_id, checkin_time, start_location,
        usage_status, checkin_photo, notes
      ) VALUES (?, ?, ?, ?, ?, NOW(), ?, 'using', ?, ?)
    `, safeParams);

    // 更新设备状态为使用中，同时更新操作员信息
    if (equipmentId) {
      await query(`
        UPDATE equipment SET 
          status = 2, 
          current_project_id = ?,
          primary_operator_id = ?,
          secondary_operator_id = ?
        WHERE id = ?
      `, cleanParams([projectId, primaryOperatorId, secondaryOperatorId, equipmentId]));
    }

    res.json({ 
      message: '签到成功',
      usage_id,
      id: result.insertId
    });
  } catch (error: any) {
    console.error('签到错误:', error);
    res.status(500).json({ error: '签到失败' });
  }
});

// 设备签退
router.post('/checkout', authenticate, async (req, res) => {
  try {
    const cleaned = cleanObject(req.body);

    if (!cleaned.usage_id) {
      return res.status(400).json({ error: '缺少使用记录编号' });
    }

    // 只有在场记录可以签退，避免重复签退把已完成记录反复覆盖
    const existing: any = await query('SELECT usage_status FROM equipment_usage WHERE usage_id = ?', [cleaned.usage_id]);
    if (!existing.length) {
      return res.status(404).json({ error: '使用记录不存在' });
    }
    if (existing[0].usage_status === 'completed') {
      return res.status(400).json({ error: '该记录已签退，请勿重复操作' });
    }

    const safeParams = cleanParams([
      cleaned.end_location || null,
      cleaned.fuel_consumption || null,
      cleaned.notes || null,
      cleaned.checkout_photo || null,
      cleaned.usage_id || null
    ]);

    // 计算使用时长
    const result: any = await query(`
      UPDATE equipment_usage SET
        checkout_time = NOW(),
        end_location = ?,
        fuel_consumption = ?,
        notes = CONCAT(IFNULL(notes, ''), ' | ', ?),
        checkout_photo = ?,
        usage_status = 'completed',
        actual_hours = TIMESTAMPDIFF(MINUTE, checkin_time, NOW()) / 60
      WHERE usage_id = ?
    `, safeParams);

    // 获取使用记录以更新设备状态
    const usage: any = await query('SELECT equipment_id FROM equipment_usage WHERE usage_id = ?', [cleaned.usage_id]);
    if (usage.length > 0) {
      // 更新设备状态为空闲，移除项目关联但不移除操作员
      await query('UPDATE equipment SET status = 1, current_project_id = NULL WHERE id = ?', [usage[0].equipment_id]);
    }

    res.json({ message: '签退成功' });
  } catch (error: any) {
    console.error('签退错误:', error);
    res.status(500).json({ error: '签退失败' });
  }
});

// 获取使用记录列表
router.get('/', authenticate, async (req, res) => {
  try {
    const { equipment_id, project_id, usage_status, start_date, end_date } = req.query;
    let sql = `
      SELECT eu.*, e.equipment_name, p.project_name,
             op1.name as primary_operator, op2.name as secondary_operator
      FROM equipment_usage eu
      LEFT JOIN equipment e ON eu.equipment_id = e.id
      LEFT JOIN projects p ON eu.project_id = p.id
      LEFT JOIN personnel op1 ON eu.primary_operator_id = op1.id
      LEFT JOIN personnel op2 ON eu.secondary_operator_id = op2.id
      WHERE 1=1
    `;
    const params: any[] = [];

    if (equipment_id) {
      sql += ' AND eu.equipment_id = ?';
      params.push(equipment_id);
    }
    if (project_id) {
      sql += ' AND eu.project_id = ?';
      params.push(project_id);
    }
    if (usage_status) {
      sql += ' AND eu.usage_status = ?';
      params.push(usage_status);
    }
    if (start_date) {
      sql += ' AND eu.checkin_time >= ?';
      params.push(start_date);
    }
    if (end_date) {
      sql += ' AND eu.checkin_time <= ?';
      params.push(end_date);
    }

    sql += ' ORDER BY eu.checkin_time DESC';
    const records: any = await query(sql, params);
    res.json({ data: records });
  } catch (error) {
    res.status(500).json({ error: '获取使用记录失败' });
  }
});

// 获取当前使用中的设备
router.get('/active', authenticate, async (req, res) => {
  try {
    const records: any = await query(`
      SELECT eu.*, e.equipment_name, p.project_name,
             op1.name as primary_operator
      FROM equipment_usage eu
      LEFT JOIN equipment e ON eu.equipment_id = e.id
      LEFT JOIN projects p ON eu.project_id = p.id
      LEFT JOIN personnel op1 ON eu.primary_operator_id = op1.id
      WHERE eu.usage_status = 'using'
      ORDER BY eu.checkin_time DESC
    `);
    res.json({ data: records });
  } catch (error) {
    res.status(500).json({ error: '获取活跃设备失败' });
  }
});

export default router;
