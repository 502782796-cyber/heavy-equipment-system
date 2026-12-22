/**
 * 字典管理（系统管理）
 * - 集中维护设备状态、设备类型、岗位、所属部门、支出类别、费用类型、收入类别
 * - 设备类型数据保存在 equipment_types 表（被 equipment.equipment_type_id 引用），此处统一入口读写
 * - is_locked=1 的字典项存储值被业务逻辑依赖（如设备状态的折旧/统计判断），只允许改显示名、排序和启停
 * - 删除前检查业务引用，已被使用的项提示改为停用，避免历史数据无法展示
 */
import { Router, Request } from 'express';
import { query } from '../config/database';
import { authenticate, authorize } from '../middleware/auth';
import { logOperation } from '../middleware/operationLogger';

const router = Router();

// 设备类型的条目单独存放
const EQUIPMENT_TYPE = 'equipment_type';

// 各类型存储值对应的业务表，用于删除/改值前的引用检查
const REFERENCES: Record<string, { table: string; column: string; name: string }> = {
  equipment_status: { table: 'equipment', column: 'status', name: '设备' },
  position: { table: 'personnel', column: 'position', name: '人员' },
  department: { table: 'personnel', column: 'department', name: '人员' },
  expense_category: { table: 'cost_records', column: 'expense_category', name: '支出记录' },
  expense_type: { table: 'cost_records', column: 'expense_type', name: '支出记录' },
  income_category: { table: 'income_records', column: 'income_category', name: '收入记录' },
};

const normalize = (v: any) => (v === undefined || v === null ? '' : String(v).trim());
const toInt = (v: any, def = 0) => {
  const n = parseInt(v, 10);
  return Number.isFinite(n) ? n : def;
};

async function getType(typeCode: string): Promise<any | null> {
  const rows: any = await query('SELECT * FROM dict_types WHERE type_code = ?', [typeCode]);
  return rows[0] || null;
}

/** 设备类型条目（equipment_types 表）统一转成字典项结构 */
async function listEquipmentTypes(onlyEnabled = false): Promise<any[]> {
  const rows: any = await query(
    `SELECT id, type_name, type_name_en, type_name_id, description, sort_order, is_active
     FROM equipment_types
     ${onlyEnabled ? 'WHERE is_active = 1' : ''}
     ORDER BY sort_order, id`
  );
  return rows.map((r: any) => ({
    id: r.id,
    item_value: String(r.id),
    item_label: r.type_name,
    item_label_en: r.type_name_en,
    item_label_id: r.type_name_id,
    sort_order: r.sort_order,
    enabled: !!r.is_active,
    is_locked: 0,
    remark: r.description,
  }));
}

async function listItems(typeCode: string, onlyEnabled = false): Promise<any[]> {
  if (typeCode === EQUIPMENT_TYPE) return listEquipmentTypes(onlyEnabled);
  const rows: any = await query(
    `SELECT id, item_value, item_label, item_label_en, item_label_id, sort_order, enabled, is_locked, remark, parent_value
     FROM dict_items
     WHERE type_code = ?${onlyEnabled ? ' AND enabled = 1' : ''}
     ORDER BY sort_order, id`,
    [typeCode]
  );
  return rows;
}

/** 费用类型必须归属支出类别：校验 parent_value 必选且存在 */
async function checkParentValue(type: string, parentValue: string | null): Promise<string | null> {
  if (type !== 'expense_type') return null;
  if (!parentValue) return '请选择支出类别';
  const rows: any = await query('SELECT id FROM dict_items WHERE type_code = ? AND item_value = ?', ['expense_category', parentValue]);
  if (!rows.length) return `支出类别「${parentValue}」不存在`;
  return null;
}

/** 统计某存储值在业务表中的使用数量 */
async function countReferences(typeCode: string, value: string): Promise<{ count: number; name: string }> {
  const ref = REFERENCES[typeCode];
  if (!ref) return { count: 0, name: '' };
  const rows: any = await query(
    `SELECT COUNT(*) AS c FROM ${ref.table} WHERE ${ref.column} = ?`,
    [value]
  );
  return { count: Number(rows[0]?.c || 0), name: ref.name };
}

// 类型列表（含条目数量）
router.get('/types', authenticate, async (req, res) => {
  try {
    const types: any = await query('SELECT * FROM dict_types ORDER BY sort_order, id');
    const counts: any = await query(
      'SELECT type_code, COUNT(*) AS c FROM dict_items GROUP BY type_code'
    );
    const countMap = new Map<string, number>(counts.map((c: any) => [c.type_code, Number(c.c)]));
    const eqTypes: any = await query('SELECT COUNT(*) AS c FROM equipment_types');
    countMap.set(EQUIPMENT_TYPE, Number(eqTypes[0]?.c || 0));

    res.json({
      data: types.map((t: any) => ({
        ...t,
        is_system: !!t.is_system,
        item_count: countMap.get(t.type_code) || 0,
      })),
    });
  } catch (error: any) {
    console.error('获取字典类型错误:', error.message);
    res.status(500).json({ error: '获取字典类型失败' });
  }
});

// 全部启用项：页面下拉一次取全量
router.get('/options', authenticate, async (req, res) => {
  try {
    const types: any = await query('SELECT type_code FROM dict_types ORDER BY sort_order, id');
    const result: Record<string, any[]> = {};
    for (const t of types) {
      const items = await listItems(t.type_code, true);
      result[t.type_code] = items.map((i: any) => ({
        value: t.type_code === EQUIPMENT_TYPE ? Number(i.item_value) : i.item_value,
        label: i.item_label,
        label_en: i.item_label_en || null,
        label_id: i.item_label_id || null,
        parent_value: i.parent_value || null,
      }));
    }
    res.json({ data: result });
  } catch (error: any) {
    console.error('获取字典选项错误:', error.message);
    res.status(500).json({ error: '获取字典选项失败' });
  }
});

// 某类型的全部条目（含停用，管理页面使用）
router.get('/:type/items', authenticate, async (req, res) => {
  try {
    const { type } = req.params;
    if (!(await getType(type))) return res.status(404).json({ error: '字典类型不存在' });
    res.json({ data: await listItems(type) });
  } catch (error: any) {
    console.error('获取字典项错误:', error.message);
    res.status(500).json({ error: '获取字典项失败' });
  }
});

// 新增字典项
router.post('/:type/items', authenticate, authorize('admin'), async (req: Request, res) => {
  try {
    const { type } = req.params;
    const dictType = await getType(type);
    if (!dictType) return res.status(404).json({ error: '字典类型不存在' });

    const label = normalize(req.body.item_label);
    const value = normalize(req.body.item_value) || label;
    const sortOrder = toInt(req.body.sort_order, 100);
    const enabled = req.body.enabled === undefined ? 1 : (req.body.enabled ? 1 : 0);
    const remark = normalize(req.body.remark) || null;
    // 多语言显示名（留空则回退中文显示名）
    const labelEn = normalize(req.body.item_label_en) || null;
    const labelId = normalize(req.body.item_label_id) || null;
    if (!label) return res.status(400).json({ error: '显示名不能为空' });
    if (label.length > 100 || value.length > 100) return res.status(400).json({ error: '显示名和存储值不能超过 100 个字符' });
    const parentValue = type === 'expense_type' ? (normalize(req.body.parent_value) || null) : null;
    const parentErr = await checkParentValue(type, parentValue);
    if (parentErr) return res.status(400).json({ error: parentErr });

    if (type === EQUIPMENT_TYPE) {
      const dup: any = await query('SELECT id FROM equipment_types WHERE type_name = ?', [label]);
      if (dup.length) return res.status(400).json({ error: `设备类型「${label}」已存在` });
      const ins: any = await query(
        'INSERT INTO equipment_types (type_name, type_name_en, type_name_id, description, sort_order, is_active) VALUES (?, ?, ?, ?, ?, ?)',
        [label, labelEn, labelId, remark, sortOrder, enabled]
      );
      await logOperation(req, { operation_type: 'create', table_name: 'dict_items', record_id: ins.insertId, new_data: { type, label, sort_order: sortOrder } });
      return res.json({ message: '已新增', data: { id: ins.insertId } });
    }

    const dup: any = await query('SELECT id FROM dict_items WHERE type_code = ? AND (item_value = ? OR item_label = ?)', [type, value, label]);
    if (dup.length) return res.status(400).json({ error: `「${label}」或存储值「${value}」已存在` });
    const ins: any = await query(
      `INSERT INTO dict_items (type_code, item_value, item_label, item_label_en, item_label_id, sort_order, enabled, remark, parent_value)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [type, value, label, labelEn, labelId, sortOrder, enabled, remark, parentValue]
    );
    await logOperation(req, { operation_type: 'create', table_name: 'dict_items', record_id: ins.insertId, new_data: { type, label, value, sort_order: sortOrder } });
    res.json({ message: '已新增', data: { id: ins.insertId } });
  } catch (error: any) {
    console.error('新增字典项错误:', error.message);
    res.status(500).json({ error: '新增字典项失败' });
  }
});

// 修改字典项（显示名、存储值、排序、启停、备注）
router.put('/:type/items/:id', authenticate, authorize('admin'), async (req: Request, res) => {
  try {
    const { type } = req.params;
    const id = toInt(req.params.id);
    const dictType = await getType(type);
    if (!dictType) return res.status(404).json({ error: '字典类型不存在' });

    if (type === EQUIPMENT_TYPE) {
      const rows: any = await query('SELECT * FROM equipment_types WHERE id = ?', [id]);
      if (!rows.length) return res.status(404).json({ error: '设备类型不存在' });
      const old = rows[0];
      const label = req.body.item_label !== undefined ? normalize(req.body.item_label) : old.type_name;
      const labelEn = req.body.item_label_en !== undefined ? (normalize(req.body.item_label_en) || null) : old.type_name_en;
      const labelId = req.body.item_label_id !== undefined ? (normalize(req.body.item_label_id) || null) : old.type_name_id;
      const remark = req.body.remark !== undefined ? (normalize(req.body.remark) || null) : old.description;
      const sortOrder = req.body.sort_order !== undefined ? toInt(req.body.sort_order, old.sort_order) : old.sort_order;
      const enabled = req.body.enabled !== undefined ? (req.body.enabled ? 1 : 0) : old.is_active;
      if (!label) return res.status(400).json({ error: '显示名不能为空' });
      const dup: any = await query('SELECT id FROM equipment_types WHERE type_name = ? AND id <> ?', [label, id]);
      if (dup.length) return res.status(400).json({ error: `设备类型「${label}」已存在` });
      await query(
        'UPDATE equipment_types SET type_name = ?, type_name_en = ?, type_name_id = ?, description = ?, sort_order = ?, is_active = ? WHERE id = ?',
        [label, labelEn, labelId, remark, sortOrder, enabled, id]
      );
      await logOperation(req, {
        operation_type: 'update',
        table_name: 'dict_items',
        record_id: id,
        old_data: { type, label: old.type_name, enabled: !!old.is_active },
        new_data: { type, label, enabled: !!enabled },
      });
      return res.json({ message: '已保存' });
    }

    const rows: any = await query('SELECT * FROM dict_items WHERE id = ? AND type_code = ?', [id, type]);
    if (!rows.length) return res.status(404).json({ error: '字典项不存在' });
    const old = rows[0];

    const label = req.body.item_label !== undefined ? normalize(req.body.item_label) : old.item_label;
    const labelEn = req.body.item_label_en !== undefined ? (normalize(req.body.item_label_en) || null) : old.item_label_en;
    const labelId = req.body.item_label_id !== undefined ? (normalize(req.body.item_label_id) || null) : old.item_label_id;
    const value = req.body.item_value !== undefined ? normalize(req.body.item_value) : old.item_value;
    const remark = req.body.remark !== undefined ? (normalize(req.body.remark) || null) : old.remark;
    const sortOrder = req.body.sort_order !== undefined ? toInt(req.body.sort_order, old.sort_order) : old.sort_order;
    const enabled = req.body.enabled !== undefined ? (req.body.enabled ? 1 : 0) : old.enabled;
    const parentValue = type === 'expense_type'
      ? (req.body.parent_value !== undefined ? (normalize(req.body.parent_value) || null) : old.parent_value)
      : null;
    const parentErr = await checkParentValue(type, parentValue);
    if (parentErr) return res.status(400).json({ error: parentErr });
    if (!label) return res.status(400).json({ error: '显示名不能为空' });
    if (!value) return res.status(400).json({ error: '存储值不能为空' });

    // 存储值被业务逻辑依赖，或已被业务数据使用，不允许改值
    if (old.is_locked && value !== old.item_value) {
      return res.status(400).json({ error: '该存储值被业务逻辑使用，不能修改，只能修改显示名' });
    }
    if (value !== old.item_value) {
      const ref = await countReferences(type, old.item_value);
      if (ref.count > 0) {
        return res.status(400).json({ error: `已有 ${ref.count} 条${ref.name}使用存储值「${old.item_value}」，不能修改存储值` });
      }
    }
    const dup: any = await query(
      'SELECT id FROM dict_items WHERE type_code = ? AND (item_value = ? OR item_label = ?) AND id <> ?',
      [type, value, label, id]
    );
    if (dup.length) return res.status(400).json({ error: `「${label}」或存储值「${value}」已存在` });

    await query(
      `UPDATE dict_items SET item_value = ?, item_label = ?, item_label_en = ?, item_label_id = ?, sort_order = ?, enabled = ?, remark = ?, parent_value = ?
       WHERE id = ?`,
      [value, label, labelEn, labelId, sortOrder, enabled, remark, parentValue, id]
    );
    await logOperation(req, {
      operation_type: 'update',
      table_name: 'dict_items',
      record_id: id,
      old_data: { type, label: old.item_label, value: old.item_value, enabled: !!old.enabled },
      new_data: { type, label, value, enabled: !!enabled },
    });
    res.json({ message: '已保存' });
  } catch (error: any) {
    console.error('修改字典项错误:', error.message);
    res.status(500).json({ error: '修改字典项失败' });
  }
});

// 删除字典项（内置/被业务数据使用的项不允许删除）
router.delete('/:type/items/:id', authenticate, authorize('admin'), async (req: Request, res) => {
  try {
    const { type } = req.params;
    const id = toInt(req.params.id);
    if (!(await getType(type))) return res.status(404).json({ error: '字典类型不存在' });

    if (type === EQUIPMENT_TYPE) {
      const rows: any = await query('SELECT * FROM equipment_types WHERE id = ?', [id]);
      if (!rows.length) return res.status(404).json({ error: '设备类型不存在' });
      const used: any = await query('SELECT COUNT(*) AS c FROM equipment WHERE equipment_type_id = ?', [id]);
      if (Number(used[0]?.c || 0) > 0) {
        return res.status(409).json({ error: `已有 ${used[0].c} 台设备使用该类型，不能删除，请改为停用` });
      }
      await query('DELETE FROM equipment_types WHERE id = ?', [id]);
      await logOperation(req, { operation_type: 'delete', table_name: 'dict_items', record_id: id, old_data: { type, label: rows[0].type_name } });
      return res.json({ message: '已删除' });
    }

    const rows: any = await query('SELECT * FROM dict_items WHERE id = ? AND type_code = ?', [id, type]);
    if (!rows.length) return res.status(404).json({ error: '字典项不存在' });
    const item = rows[0];
    if (item.is_locked) {
      return res.status(400).json({ error: '该存储值被业务逻辑使用，不能删除，可改为停用' });
    }
    const ref = await countReferences(type, item.item_value);
    if (ref.count > 0) {
      return res.status(409).json({ error: `已有 ${ref.count} 条${ref.name}使用「${item.item_label}」，不能删除，请改为停用` });
    }
    await query('DELETE FROM dict_items WHERE id = ?', [id]);
    await logOperation(req, { operation_type: 'delete', table_name: 'dict_items', record_id: id, old_data: { type, label: item.item_label, value: item.item_value } });
    res.json({ message: '已删除' });
  } catch (error: any) {
    console.error('删除字典项错误:', error.message);
    res.status(500).json({ error: '删除字典项失败' });
  }
});

export default router;
