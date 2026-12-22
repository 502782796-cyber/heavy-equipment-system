import { Router } from 'express';
import pool, { query } from '../config/database';
import { authenticate, authorize } from '../middleware/auth';
import { logOperation } from '../middleware/operationLogger';
import { cleanParams } from '../utils/cleanParams';

// 物料管理：仓库 / 物料档案 / 供应商 / 入库单 / 出库单 / 库存流水
// 多仓库模型：仓库由 warehouses 表维护（仓库管理子模块），库存按「物料 + 仓库」记在 inventory_material_stock，
// materials.current_stock 仍为各仓库合计（兼容历史页面与统计）；平均成本按物料全局移动加权
// 价格权限：仅 admin 与仓库管理员可见价格，其余账号所有价格字段返回 '***' 掩码
const router = Router();

// 允许写入的角色（读接口只要求登录）
const WRITE_ROLES = ['admin', 'equipment_admin'];

// 业务校验失败（参数/引用数据不合法）：按 400 返回，与服务器错误区分开
class BizError extends Error {}

function round2(v: any): number {
  // 加极小量消除浮点误差（如 999.995 被算成 999.994999…），不影响真实数值
  const n = Number(v) || 0;
  return Math.round(n * 100 + 1e-7) / 100;
}

function toNum(v: any): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

// 本地日期 YYYY-MM-DD
function todayStr(): string {
  const d = new Date();
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

// 规整日期：空值取今天，非法值返回 null
function normalizeDate(v: any): string | null {
  if (v === undefined || v === null || v === '') return null;
  const s = String(v).slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null;
}

function genOrderNo(prefix: string): string {
  const d = new Date();
  const stamp = `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}`;
  const rand = Math.floor(Math.random() * 9000 + 1000);
  return `${prefix}${stamp}${rand}`;
}

function getOperator(req: any): string {
  return req?.user?.username || 'system';
}

// 价格掩码哨兵：前端 formatMoney 识别后显示为 ******
const PRICE_MASK = '***';

// 价格可见性：admin 角色或任意仓库的管理员（系统账号/人员账号双池）可见价格
async function canViewPrice(req: any): Promise<boolean> {
  const u = req?.user;
  if (!u) return false;
  if (u.role === 'admin') return true;
  const isPersonnel = u.user_type === 'personnel';
  const managerType = isPersonnel ? 'personnel' : 'user';
  const managerId = Number(isPersonnel ? (u.personnel_id || u.id) : u.id);
  if (!Number.isInteger(managerId) || managerId <= 0) return false;
  const rows: any = await query(
    'SELECT id FROM warehouses WHERE manager_type = ? AND manager_id = ? LIMIT 1',
    [managerType, managerId]
  );
  return rows.length > 0;
}

// 默认仓库：历史数据、未指定仓库的旧单据都归入主仓库
const DEFAULT_WAREHOUSE = 'WH_MAIN';

function normalizeWarehouse(v: any): string {
  const s = String(v ?? '').trim();
  return s || DEFAULT_WAREHOUSE;
}

// 仓库必须在 warehouses 表中存在且启用
async function assertWarehouse(code: string): Promise<string> {
  const rows: any = await query(
    'SELECT warehouse_name FROM warehouses WHERE warehouse_code = ? AND enabled = 1',
    [code]
  );
  if (!rows.length) throw new BizError('仓库不存在或已停用，请先在仓库管理中维护仓库');
  return code;
}

// 仓库名称（用于报错提示）
async function warehouseLabel(code: string): Promise<string> {
  const rows: any = await query(
    'SELECT warehouse_name FROM warehouses WHERE warehouse_code = ?',
    [code]
  );
  return rows[0]?.warehouse_name || code;
}

// 读某仓库库存（runner 可传连接池或事务连接）
async function readWarehouseQty(runner: any, materialId: number, code: string, lock = false): Promise<number> {
  const [rows]: any = await runner.query(
    `SELECT quantity FROM inventory_material_stock WHERE material_id = ? AND warehouse_code = ?${lock ? ' FOR UPDATE' : ''}`,
    [materialId, code]
  );
  return (rows as any[]).length ? toNum((rows as any[])[0].quantity) : 0;
}

// 写某仓库库存（不存在则新建）
async function writeWarehouseQty(runner: any, materialId: number, code: string, qty: number): Promise<void> {
  await runner.query(
    `INSERT INTO inventory_material_stock (material_id, warehouse_code, quantity) VALUES (?, ?, ?)
     ON DUPLICATE KEY UPDATE quantity = VALUES(quantity)`,
    [materialId, code, round2(qty)]
  );
}

function parsePaging(req: any): { page: number; pageSize: number; offset: number } {
  const page = Math.max(1, parseInt(String(req.query.page || '1'), 10) || 1);
  const pageSize = Math.min(200, Math.max(1, parseInt(String(req.query.page_size || '20'), 10) || 20));
  return { page, pageSize, offset: (page - 1) * pageSize };
}

function mapMaterial(row: any, priceVisible = true) {
  return {
    ...row,
    safety_stock: toNum(row.safety_stock),
    current_stock: toNum(row.current_stock),
    avg_cost: priceVisible ? toNum(row.avg_cost) : PRICE_MASK,
    stock_amount: priceVisible ? round2(toNum(row.current_stock) * toNum(row.avg_cost)) : PRICE_MASK
  };
}

function mapOrder(row: any, priceVisible = true) {
  return { ...row, total_amount: priceVisible ? toNum(row.total_amount) : PRICE_MASK };
}

// 回执单附件序列化：与设备/合同/项目附件同口径，存 JSON 数组 [{filename,url,storageName,size,mimetype}]
function serializeAttachments(v: any): string | null {
  if (v == null) return null;
  const arr = Array.isArray(v) ? v.filter((f: any) => f && typeof f.url === 'string') : [];
  return JSON.stringify(arr);
}

function mapOrderItem(row: any, priceVisible = true) {
  return {
    ...row,
    quantity: toNum(row.quantity),
    unit_price: row.unit_price === undefined ? undefined : (priceVisible ? toNum(row.unit_price) : PRICE_MASK),
    unit_cost: row.unit_cost === undefined ? undefined : (priceVisible ? toNum(row.unit_cost) : PRICE_MASK),
    amount: priceVisible ? toNum(row.amount) : PRICE_MASK
  };
}

// 按单号批量取明细，返回 { 单头ID: 明细[] }
async function fetchItemsByOrders(table: string, fk: string, orderIds: number[], priceVisible = true): Promise<Record<number, any[]>> {
  const grouped: Record<number, any[]> = {};
  if (!orderIds.length) return grouped;
  const placeholders = orderIds.map(() => '?').join(',');
  const items: any = await query(
    `SELECT * FROM ${table} WHERE ${fk} IN (${placeholders}) ORDER BY id`,
    orderIds
  );
  for (const it of items) {
    if (!grouped[it[fk]]) grouped[it[fk]] = [];
    grouped[it[fk]].push(mapOrderItem(it, priceVisible));
  }
  return grouped;
}

/* ============================ 仓库管理 ============================ */

// 管理员校验：类型与 ID 必须成对，且存在于对应账号池
async function normalizeManager(type: any, id: any): Promise<{ type: string; id: number } | null> {
  const t = String(type ?? '').trim();
  if (!t && (id === undefined || id === null || id === '')) return null;
  if (t !== 'user' && t !== 'personnel') throw new BizError('管理员类型不合法');
  const n = Number(id);
  if (!Number.isInteger(n) || n <= 0) throw new BizError('请选择管理员');
  const table = t === 'user' ? 'users' : 'personnel';
  const rows: any = await query(`SELECT id FROM ${table} WHERE id = ?`, [n]);
  if (!rows.length) throw new BizError('管理员账号不存在');
  return { type: t, id: n };
}

// 仓库管理员候选池：系统账号 + 已开通登录的人员档案
router.get('/warehouses/managers/options', authenticate, async (_req, res) => {
  try {
    const users: any = await query('SELECT id, username, role FROM users ORDER BY id');
    const personnel: any = await query(
      'SELECT id, name, employee_id, department FROM personnel WHERE account_enabled = 1 ORDER BY id'
    );
    res.json({ data: { users, personnel } });
  } catch (error: any) {
    console.error('获取仓库管理员选项错误:', error.message);
    res.status(500).json({ error: '获取仓库管理员选项失败' });
  }
});

// 仓库下拉选项（兼容原字典结构 {value,label,label_en,label_id}，供物料/入库/出库页使用）
router.get('/warehouses/options', authenticate, async (_req, res) => {
  try {
    const rows: any = await query(
      'SELECT id, warehouse_code, warehouse_name, name_en, name_id FROM warehouses WHERE enabled = 1 ORDER BY sort_order, id'
    );
    res.json({
      data: rows.map((r: any) => ({
        id: r.id,
        value: r.warehouse_code,
        label: r.warehouse_name,
        label_en: r.name_en || null,
        label_id: r.name_id || null
      }))
    });
  } catch (error: any) {
    console.error('获取仓库选项错误:', error.message);
    res.status(500).json({ error: '获取仓库选项失败' });
  }
});

// 仓库列表（含管理员名称、物料种类数、库存总量与库存金额；金额按价格权限掩码）
router.get('/warehouses', authenticate, async (req, res) => {
  try {
    const priceVisible = await canViewPrice(req);
    const where: string[] = [];
    const params: any[] = [];
    const keyword = String(req.query.keyword || '').trim();
    if (keyword) {
      where.push('(w.warehouse_code LIKE ? OR w.warehouse_name LIKE ? OR w.name_en LIKE ? OR w.name_id LIKE ?)');
      const k = `%${keyword}%`;
      params.push(k, k, k, k);
    }
    const enabled = String(req.query.enabled || '').trim();
    if (enabled === '1' || enabled === '0') {
      where.push('w.enabled = ?');
      params.push(Number(enabled));
    }
    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const rows: any = await query(`
      SELECT w.*,
        CASE w.manager_type WHEN 'user' THEN u.username WHEN 'personnel' THEN p.name END AS manager_name,
        COALESCE(st.material_kinds, 0) AS material_kinds,
        COALESCE(st.total_qty, 0) AS total_qty,
        COALESCE(st.stock_amount, 0) AS stock_amount
      FROM warehouses w
      LEFT JOIN users u ON w.manager_type = 'user' AND u.id = w.manager_id
      LEFT JOIN personnel p ON w.manager_type = 'personnel' AND p.id = w.manager_id
      LEFT JOIN (
        SELECT s.warehouse_code,
          COUNT(DISTINCT s.material_id) AS material_kinds,
          SUM(s.quantity) AS total_qty,
          SUM(s.quantity * m.avg_cost) AS stock_amount
        FROM inventory_material_stock s
        JOIN materials m ON m.id = s.material_id
        GROUP BY s.warehouse_code
      ) st ON st.warehouse_code = w.warehouse_code
      ${whereSql}
      ORDER BY w.sort_order, w.id
    `, params);
    res.json({
      data: rows.map((r: any) => ({
        ...r,
        enabled: !!r.enabled,
        material_kinds: Number(r.material_kinds || 0),
        total_qty: toNum(r.total_qty),
        stock_amount: priceVisible ? round2(r.stock_amount) : PRICE_MASK
      })),
      price_visible: priceVisible
    });
  } catch (error: any) {
    console.error('获取仓库列表错误:', error.message);
    res.status(500).json({ error: '获取仓库列表失败' });
  }
});

// 新建仓库（编码留空自动生成；创建后编码不可修改，避免历史库存/单据引用失效）
router.post('/warehouses', authenticate, authorize(...WRITE_ROLES), async (req, res) => {
  try {
    const body = req.body || {};
    const name = String(body.warehouse_name || '').trim();
    if (!name) return res.status(400).json({ error: '仓库名称不能为空' });
    if (name.length > 100) return res.status(400).json({ error: '仓库名称不能超过 100 个字符' });

    const code = String(body.warehouse_code || '').trim() || genOrderNo('WH');
    if (!/^[A-Za-z0-9_-]{1,50}$/.test(code)) {
      return res.status(400).json({ error: '仓库编码只能包含字母、数字、下划线和中划线，不超过 50 位' });
    }
    const dup: any = await query('SELECT id FROM warehouses WHERE warehouse_code = ?', [code]);
    if (dup.length) return res.status(400).json({ error: `仓库编码「${code}」已存在` });

    const manager = await normalizeManager(body.manager_type, body.manager_id);
    const [result]: any = await pool.query(`
      INSERT INTO warehouses (warehouse_code, warehouse_name, name_en, name_id, manager_type, manager_id, remark, enabled, sort_order)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, cleanParams([
      code, name, body.name_en || null, body.name_id || null,
      manager ? manager.type : null, manager ? manager.id : null,
      body.remark || null, body.enabled === false || body.enabled === 0 ? 0 : 1,
      Number.isFinite(Number(body.sort_order)) ? Math.trunc(Number(body.sort_order)) : 100
    ]));

    await logOperation(req, {
      operation_type: 'create',
      table_name: 'warehouses',
      record_id: result.insertId,
      new_data: { warehouse_code: code, warehouse_name: name, manager_type: manager?.type || null, manager_id: manager?.id || null }
    });
    res.json({ message: '仓库创建成功', id: result.insertId, warehouse_code: code });
  } catch (error: any) {
    console.error('创建仓库错误:', error.message);
    if (error instanceof BizError) return res.status(400).json({ error: error.message });
    res.status(500).json({ error: '创建仓库失败' });
  }
});

// 修改仓库（编码不可改；主仓库为系统兑底不允许停用）
router.put('/warehouses/:id', authenticate, authorize(...WRITE_ROLES), async (req, res) => {
  try {
    const { id } = req.params;
    const rows: any = await query('SELECT * FROM warehouses WHERE id = ?', [id]);
    if (!rows.length) return res.status(404).json({ error: '仓库不存在' });
    const old = rows[0];

    const body = req.body || {};
    const name = String(body.warehouse_name ?? old.warehouse_name).trim();
    if (!name) return res.status(400).json({ error: '仓库名称不能为空' });

    const enabled = body.enabled === undefined ? old.enabled : (body.enabled ? 1 : 0);
    if (old.warehouse_code === DEFAULT_WAREHOUSE && !enabled) {
      return res.status(400).json({ error: '主仓库为系统默认仓库，不能停用' });
    }

    let managerType = old.manager_type;
    let managerId = old.manager_id;
    if (body.manager_type !== undefined || body.manager_id !== undefined) {
      const m = await normalizeManager(body.manager_type, body.manager_id);
      managerType = m ? m.type : null;
      managerId = m ? m.id : null;
    }

    await query(`
      UPDATE warehouses SET warehouse_name = ?, name_en = ?, name_id = ?, manager_type = ?, manager_id = ?,
        remark = ?, enabled = ?, sort_order = ? WHERE id = ?
    `, cleanParams([
      name, body.name_en ?? old.name_en, body.name_id ?? old.name_id,
      managerType, managerId, body.remark ?? old.remark, enabled,
      body.sort_order === undefined ? old.sort_order : Math.trunc(Number(body.sort_order) || 0), id
    ]));

    await logOperation(req, {
      operation_type: 'update',
      table_name: 'warehouses',
      record_id: Number(id),
      old_data: { warehouse_name: old.warehouse_name, manager_type: old.manager_type, manager_id: old.manager_id, enabled: !!old.enabled },
      new_data: { warehouse_name: name, manager_type: managerType, manager_id: managerId, enabled: !!enabled }
    });
    res.json({ message: '仓库更新成功' });
  } catch (error: any) {
    console.error('更新仓库错误:', error.message);
    if (error instanceof BizError) return res.status(400).json({ error: error.message });
    res.status(500).json({ error: '更新仓库失败' });
  }
});

// 删除仓库（主仓库/有库存记录/被单据或流水引用的仓库不允许删除，提示改为停用）
router.delete('/warehouses/:id', authenticate, authorize(...WRITE_ROLES), async (req, res) => {
  try {
    const { id } = req.params;
    const rows: any = await query('SELECT * FROM warehouses WHERE id = ?', [id]);
    if (!rows.length) return res.status(404).json({ error: '仓库不存在' });
    const wh = rows[0];
    if (wh.warehouse_code === DEFAULT_WAREHOUSE) {
      return res.status(400).json({ error: '主仓库为系统默认仓库，不能删除' });
    }

    const stock: any = await query(
      'SELECT COUNT(*) AS c FROM inventory_material_stock WHERE warehouse_code = ?',
      [wh.warehouse_code]
    );
    if (Number(stock[0]?.c || 0) > 0) {
      return res.status(400).json({ error: `该仓库已有 ${stock[0].c} 种物料的库存记录，不能删除，可改为停用` });
    }
    const orders: any = await query(
      `SELECT (SELECT COUNT(*) FROM inventory_inbound WHERE warehouse_code = ?)
            + (SELECT COUNT(*) FROM inventory_outbound WHERE warehouse_code = ?) AS c`,
      [wh.warehouse_code, wh.warehouse_code]
    );
    if (Number(orders[0]?.c || 0) > 0) {
      return res.status(400).json({ error: `已有 ${orders[0].c} 张出入库单使用该仓库，不能删除，可改为停用` });
    }
    const logs: any = await query(
      'SELECT COUNT(*) AS c FROM inventory_stock_logs WHERE warehouse_code = ?',
      [wh.warehouse_code]
    );
    if (Number(logs[0]?.c || 0) > 0) {
      return res.status(400).json({ error: `已有 ${logs[0].c} 条库存流水使用该仓库，不能删除，可改为停用` });
    }

    await query('DELETE FROM warehouses WHERE id = ?', [id]);
    await logOperation(req, {
      operation_type: 'delete',
      table_name: 'warehouses',
      record_id: Number(id),
      old_data: { warehouse_code: wh.warehouse_code, warehouse_name: wh.warehouse_name }
    });
    res.json({ message: '仓库已删除' });
  } catch (error: any) {
    console.error('删除仓库错误:', error.message);
    res.status(500).json({ error: '删除仓库失败' });
  }
});

// 某仓库的全部物料（含库存为 0 的记录；成本/金额按价格权限掩码）
router.get('/warehouses/:id/materials', authenticate, async (req, res) => {
  try {
    const priceVisible = await canViewPrice(req);
    const { id } = req.params;
    const whs: any = await query('SELECT * FROM warehouses WHERE id = ?', [id]);
    if (!whs.length) return res.status(404).json({ error: '仓库不存在' });
    const wh = whs[0];

    const keyword = String(req.query.keyword || '').trim();
    const params: any[] = [wh.warehouse_code];
    let sql = `
      SELECT m.id AS material_id, m.material_no, m.material_name, m.category, m.spec, m.unit, m.status,
        s.quantity, m.avg_cost
      FROM inventory_material_stock s
      JOIN materials m ON m.id = s.material_id
      WHERE s.warehouse_code = ?`;
    if (keyword) {
      sql += ' AND (m.material_no LIKE ? OR m.material_name LIKE ? OR m.spec LIKE ?)';
      const k = `%${keyword}%`;
      params.push(k, k, k);
    }
    sql += ' ORDER BY m.material_no';
    const rows: any = await query(sql, params);

    res.json({
      data: {
        warehouse: {
          id: wh.id, warehouse_code: wh.warehouse_code, warehouse_name: wh.warehouse_name,
          name_en: wh.name_en, name_id: wh.name_id
        },
        materials: rows.map((r: any) => ({
          ...r,
          quantity: toNum(r.quantity),
          avg_cost: priceVisible ? toNum(r.avg_cost) : PRICE_MASK,
          amount: priceVisible ? round2(toNum(r.quantity) * toNum(r.avg_cost)) : PRICE_MASK
        }))
      },
      price_visible: priceVisible
    });
  } catch (error: any) {
    console.error('获取仓库物料错误:', error.message);
    res.status(500).json({ error: '获取仓库物料失败' });
  }
});

/* ============================ 物料档案 ============================ */

// 物料下拉选项（入库/出库单选择物料用；传 warehouse 时返回该仓库库存）
router.get('/materials/options', authenticate, async (req, res) => {
  try {
    const priceVisible = await canViewPrice(req);
    const keyword = String(req.query.keyword || '').trim();
    const warehouse = String(req.query.warehouse || '').trim();
    const byWarehouse = !!warehouse && warehouse !== 'all';
    const params: any[] = [];
    let sql = `SELECT m.id, m.material_no, m.material_name, m.spec, m.unit, m.safety_stock, m.avg_cost,
      ${byWarehouse ? 'COALESCE(s.quantity, 0)' : 'm.current_stock'} AS current_stock
      FROM materials m`;
    if (byWarehouse) {
      sql += ' LEFT JOIN inventory_material_stock s ON s.material_id = m.id AND s.warehouse_code = ?';
      params.push(warehouse);
    }
    sql += " WHERE m.status = 'active'";
    if (keyword) {
      sql += ' AND (m.material_no LIKE ? OR m.material_name LIKE ? OR m.spec LIKE ?)';
      const k = `%${keyword}%`;
      params.push(k, k, k);
    }
    sql += ' ORDER BY m.material_no LIMIT 100';
    const rows: any = await query(sql, params);
    res.json({ data: rows.map((r: any) => mapMaterial(r, priceVisible)) });
  } catch (error: any) {
    console.error('获取物料选项错误:', error.message);
    res.status(500).json({ error: '获取物料选项失败' });
  }
});

// 物料列表（传 warehouse 时当前库存、库存状态按该仓库统计）
router.get('/materials', authenticate, async (req, res) => {
  try {
    const priceVisible = await canViewPrice(req);
    const { page, pageSize, offset } = parsePaging(req);
    const warehouse = String(req.query.warehouse || '').trim();
    const byWarehouse = !!warehouse && warehouse !== 'all';
    const stockExpr = byWarehouse ? 'COALESCE(s.quantity, 0)' : 'm.current_stock';
    const where: string[] = [];
    const params: any[] = [];

    const keyword = String(req.query.keyword || '').trim();
    if (keyword) {
      where.push('(m.material_no LIKE ? OR m.material_name LIKE ? OR m.spec LIKE ? OR m.brand LIKE ?)');
      const k = `%${keyword}%`;
      params.push(k, k, k, k);
    }
    const category = String(req.query.category || '').trim();
    if (category) {
      where.push('m.category = ?');
      params.push(category);
    }
    const status = String(req.query.status || '').trim();
    if (status) {
      where.push('m.status = ?');
      params.push(status);
    }
    const stockStatus = String(req.query.stock_status || '').trim();
    if (stockStatus === 'out') {
      where.push(`${stockExpr} <= 0`);
    } else if (stockStatus === 'low') {
      where.push(`${stockExpr} > 0 AND m.safety_stock > 0 AND ${stockExpr} <= m.safety_stock`);
    } else if (stockStatus === 'normal') {
      where.push(`(m.safety_stock <= 0 OR ${stockExpr} > m.safety_stock)`);
    }

    const joinParams: any[] = byWarehouse ? [warehouse] : [];
    const fromSql = `FROM materials m${byWarehouse ? ' LEFT JOIN inventory_material_stock s ON s.material_id = m.id AND s.warehouse_code = ?' : ''}`;
    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const totalRows: any = await query(`SELECT COUNT(*) AS cnt ${fromSql} ${whereSql}`, [...joinParams, ...params]);
    const rows: any = await query(
      `SELECT m.*${byWarehouse ? ', COALESCE(s.quantity, 0) AS warehouse_stock' : ''} ${fromSql} ${whereSql}
       ORDER BY m.material_no LIMIT ? OFFSET ?`,
      [...joinParams, ...params, pageSize, offset]
    );

    const data = rows.map((r: any) => {
      if (!byWarehouse) return mapMaterial(r, priceVisible);
      // 指定仓库时 current_stock 表示该仓库库存，同时保留各仓库合计数
      return { ...mapMaterial({ ...r, current_stock: toNum(r.warehouse_stock) }, priceVisible), total_stock: toNum(r.current_stock) };
    });

    res.json({ data, total: Number(totalRows[0]?.cnt || 0), page, page_size: pageSize, warehouse: byWarehouse ? warehouse : '', price_visible: priceVisible });
  } catch (error: any) {
    console.error('获取物料列表错误:', error.message);
    res.status(500).json({ error: '获取物料列表失败' });
  }
});

// 新增物料
router.post('/materials', authenticate, authorize(...WRITE_ROLES), async (req, res) => {
  try {
    const body = req.body || {};
    const name = String(body.material_name || '').trim();
    if (!name) return res.status(400).json({ error: '物料名称不能为空' });

    const materialNo = String(body.material_no || '').trim() || genOrderNo('WL');
    const dup: any = await query('SELECT id FROM materials WHERE material_no = ?', [materialNo]);
    if (dup.length > 0) return res.status(400).json({ error: '物料编号已存在' });

    const safety = toNum(body.safety_stock);
    if (safety < 0) return res.status(400).json({ error: '安全库存不能为负数' });

    // 期初库存：建档时允许录入，归属到指定仓库（默认主仓库），作为成本基准写入一条流水
    const initStock = Math.max(0, toNum(body.current_stock));
    const initCost = Math.max(0, toNum(body.avg_cost));
    const warehouseCode = normalizeWarehouse(body.warehouse_code);
    if (initStock > 0) await assertWarehouse(warehouseCode);

    const [result]: any = await pool.query(`
      INSERT INTO materials (material_no, material_name, category, spec, unit, brand,
        safety_stock, current_stock, avg_cost, remark, status)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, cleanParams([
      materialNo, name, body.category || null, body.spec || null, body.unit || null, body.brand || null,
      round2(safety), round2(initStock), round2(initCost), body.remark || null,
      body.status === 'inactive' ? 'inactive' : 'active'
    ]));

    if (initStock > 0) {
      await query(
        `INSERT INTO inventory_material_stock (material_id, warehouse_code, quantity) VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE quantity = VALUES(quantity)`,
        [result.insertId, warehouseCode, round2(initStock)]
      );
      await query(`
        INSERT INTO inventory_stock_logs (material_id, material_no, material_name, warehouse_code, biz_type, biz_no,
          change_qty, before_qty, after_qty, unit_price, operator, remark)
        VALUES (?, ?, ?, ?, 'opening', ?, ?, 0, ?, ?, ?, '期初库存')
      `, [result.insertId, materialNo, name, warehouseCode, materialNo, round2(initStock), round2(initStock), round2(initCost), getOperator(req)]);
    }

    await logOperation(req, {
      operation_type: 'create',
      table_name: 'materials',
      record_id: result.insertId,
      new_data: { material_no: materialNo, material_name: name }
    });

    res.json({ message: '物料创建成功', id: result.insertId, material_no: materialNo });
  } catch (error: any) {
    console.error('创建物料错误:', error.message);
    if (error instanceof BizError) return res.status(400).json({ error: error.message });
    res.status(500).json({ error: '创建物料失败' });
  }
});

// 更新物料（库存与成本只能通过单据变动，这里不允许修改）
router.put('/materials/:id', authenticate, authorize(...WRITE_ROLES), async (req, res) => {
  try {
    const { id } = req.params;
    const exists: any = await query('SELECT * FROM materials WHERE id = ?', [id]);
    if (!exists.length) return res.status(404).json({ error: '物料不存在' });

    const body = req.body || {};
    const name = String(body.material_name ?? exists[0].material_name).trim();
    if (!name) return res.status(400).json({ error: '物料名称不能为空' });

    const safety = body.safety_stock === undefined ? toNum(exists[0].safety_stock) : toNum(body.safety_stock);
    if (safety < 0) return res.status(400).json({ error: '安全库存不能为负数' });

    const materialNo = String(body.material_no || exists[0].material_no).trim();
    if (materialNo !== exists[0].material_no) {
      const dup: any = await query('SELECT id FROM materials WHERE material_no = ? AND id <> ?', [materialNo, id]);
      if (dup.length > 0) return res.status(400).json({ error: '物料编号已存在' });
    }

    await query(`
      UPDATE materials SET material_no = ?, material_name = ?, category = ?, spec = ?, unit = ?, brand = ?,
        safety_stock = ?, remark = ?, status = ? WHERE id = ?
    `, cleanParams([
      materialNo, name, body.category ?? exists[0].category, body.spec ?? exists[0].spec,
      body.unit ?? exists[0].unit, body.brand ?? exists[0].brand,
      round2(safety), body.remark ?? exists[0].remark,
      body.status === 'inactive' ? 'inactive' : 'active', id
    ]));

    await logOperation(req, {
      operation_type: 'update',
      table_name: 'materials',
      record_id: Number(id),
      old_data: { material_no: exists[0].material_no, material_name: exists[0].material_name },
      new_data: { material_no: materialNo, material_name: name }
    });

    res.json({ message: '物料更新成功' });
  } catch (error: any) {
    console.error('更新物料错误:', error.message);
    res.status(500).json({ error: '更新物料失败' });
  }
});

// 删除物料（软删除；有库存的物料不允许停用）
router.delete('/materials/:id', authenticate, authorize(...WRITE_ROLES), async (req, res) => {
  try {
    const { id } = req.params;
    const rows: any = await query('SELECT * FROM materials WHERE id = ?', [id]);
    if (!rows.length) return res.status(404).json({ error: '物料不存在' });
    if (toNum(rows[0].current_stock) > 0) {
      return res.status(400).json({ error: '该物料仍有库存，请先出库清零后再删除' });
    }

    await query("UPDATE materials SET status = 'inactive' WHERE id = ?", [id]);
    await logOperation(req, {
      operation_type: 'delete',
      table_name: 'materials',
      record_id: Number(id),
      old_data: { material_no: rows[0].material_no, material_name: rows[0].material_name }
    });
    res.json({ message: '物料已停用' });
  } catch (error: any) {
    console.error('删除物料错误:', error.message);
    res.status(500).json({ error: '删除物料失败' });
  }
});

// 物料分仓库存明细（按仓库管理中启用的仓库列表返回，无记录补 0）
router.get('/materials/:id/stocks', authenticate, async (req, res) => {
  try {
    const priceVisible = await canViewPrice(req);
    const { id } = req.params;
    const mats: any = await query('SELECT * FROM materials WHERE id = ?', [id]);
    if (!mats.length) return res.status(404).json({ error: '物料不存在' });
    const rows: any = await query(`
      SELECT w.warehouse_code, w.warehouse_name AS item_label, w.name_en AS item_label_en, w.name_id AS item_label_id,
        COALESCE(s.quantity, 0) AS quantity
      FROM warehouses w
      LEFT JOIN inventory_material_stock s ON s.material_id = ? AND s.warehouse_code = w.warehouse_code
      WHERE w.enabled = 1
      ORDER BY w.sort_order, w.id
    `, [Number(id)]);
    res.json({
      data: {
        material: mapMaterial(mats[0], priceVisible),
        warehouses: rows.map((r: any) => ({
          ...r,
          quantity: toNum(r.quantity),
          amount: priceVisible ? round2(toNum(r.quantity) * toNum(mats[0].avg_cost)) : PRICE_MASK
        }))
      },
      price_visible: priceVisible
    });
  } catch (error: any) {
    console.error('获取分仓库存错误:', error.message);
    res.status(500).json({ error: '获取分仓库存失败' });
  }
});

// 物料库存流水
router.get('/materials/:id/logs', authenticate, async (req, res) => {
  try {
    const priceVisible = await canViewPrice(req);
    const { id } = req.params;
    const rows: any = await query(
      'SELECT * FROM inventory_stock_logs WHERE material_id = ? ORDER BY id DESC LIMIT 200',
      [id]
    );
    res.json({
      data: rows.map((r: any) => ({
        ...r,
        change_qty: toNum(r.change_qty),
        before_qty: toNum(r.before_qty),
        after_qty: toNum(r.after_qty),
        unit_price: priceVisible ? toNum(r.unit_price) : PRICE_MASK
      }))
    });
  } catch (error: any) {
    console.error('获取库存流水错误:', error.message);
    res.status(500).json({ error: '获取库存流水失败' });
  }
});

/* ============================ 供应商 ============================ */

router.get('/suppliers', authenticate, async (req, res) => {
  try {
    const { page, pageSize, offset } = parsePaging(req);
    const where: string[] = [];
    const params: any[] = [];
    const keyword = String(req.query.keyword || '').trim();
    if (keyword) {
      where.push('(supplier_no LIKE ? OR supplier_name LIKE ? OR contact_person LIKE ? OR phone LIKE ?)');
      const k = `%${keyword}%`;
      params.push(k, k, k, k);
    }
    const status = String(req.query.status || '').trim();
    if (status) {
      where.push('status = ?');
      params.push(status);
    }
    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const totalRows: any = await query(`SELECT COUNT(*) AS cnt FROM suppliers ${whereSql}`, params);
    const rows: any = await query(
      `SELECT * FROM suppliers ${whereSql} ORDER BY supplier_no LIMIT ? OFFSET ?`,
      [...params, pageSize, offset]
    );
    res.json({ data: rows, total: Number(totalRows[0]?.cnt || 0), page, page_size: pageSize });
  } catch (error: any) {
    console.error('获取供应商列表错误:', error.message);
    res.status(500).json({ error: '获取供应商列表失败' });
  }
});

router.get('/suppliers/options', authenticate, async (_req, res) => {
  try {
    const rows: any = await query("SELECT id, supplier_no, supplier_name FROM suppliers WHERE status = 'active' ORDER BY supplier_name LIMIT 200");
    res.json({ data: rows });
  } catch (error: any) {
    console.error('获取供应商选项错误:', error.message);
    res.status(500).json({ error: '获取供应商选项失败' });
  }
});

router.post('/suppliers', authenticate, authorize(...WRITE_ROLES), async (req, res) => {
  try {
    const body = req.body || {};
    const name = String(body.supplier_name || '').trim();
    if (!name) return res.status(400).json({ error: '供应商名称不能为空' });

    const supplierNo = String(body.supplier_no || '').trim() || genOrderNo('GYS');
    const dup: any = await query('SELECT id FROM suppliers WHERE supplier_no = ?', [supplierNo]);
    if (dup.length > 0) return res.status(400).json({ error: '供应商编号已存在' });

    const [result]: any = await pool.query(`
      INSERT INTO suppliers (supplier_no, supplier_name, contact_person, phone, email, wa_wechat, address, remark, status)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, cleanParams([
      supplierNo, name, body.contact_person || null, body.phone || null,
      body.email || null, body.wa_wechat || null, body.address || null,
      body.remark || null, body.status === 'inactive' ? 'inactive' : 'active'
    ]));

    await logOperation(req, {
      operation_type: 'create',
      table_name: 'suppliers',
      record_id: result.insertId,
      new_data: { supplier_no: supplierNo, supplier_name: name }
    });
    res.json({ message: '供应商创建成功', id: result.insertId, supplier_no: supplierNo });
  } catch (error: any) {
    console.error('创建供应商错误:', error.message);
    res.status(500).json({ error: '创建供应商失败' });
  }
});

router.put('/suppliers/:id', authenticate, authorize(...WRITE_ROLES), async (req, res) => {
  try {
    const { id } = req.params;
    const rows: any = await query('SELECT * FROM suppliers WHERE id = ?', [id]);
    if (!rows.length) return res.status(404).json({ error: '供应商不存在' });

    const body = req.body || {};
    const name = String(body.supplier_name ?? rows[0].supplier_name).trim();
    if (!name) return res.status(400).json({ error: '供应商名称不能为空' });

    await query(`
      UPDATE suppliers SET supplier_name = ?, contact_person = ?, phone = ?, email = ?, wa_wechat = ?, address = ?, remark = ?, status = ?
      WHERE id = ?
    `, cleanParams([
      name, body.contact_person ?? rows[0].contact_person, body.phone ?? rows[0].phone,
      body.email ?? rows[0].email, body.wa_wechat ?? rows[0].wa_wechat,
      body.address ?? rows[0].address, body.remark ?? rows[0].remark,
      body.status === 'inactive' ? 'inactive' : 'active', id
    ]));

    await logOperation(req, {
      operation_type: 'update',
      table_name: 'suppliers',
      record_id: Number(id),
      old_data: { supplier_name: rows[0].supplier_name },
      new_data: { supplier_name: name }
    });
    res.json({ message: '供应商更新成功' });
  } catch (error: any) {
    console.error('更新供应商错误:', error.message);
    res.status(500).json({ error: '更新供应商失败' });
  }
});

router.delete('/suppliers/:id', authenticate, authorize(...WRITE_ROLES), async (req, res) => {
  try {
    const { id } = req.params;
    const rows: any = await query('SELECT * FROM suppliers WHERE id = ?', [id]);
    if (!rows.length) return res.status(404).json({ error: '供应商不存在' });

    await query("UPDATE suppliers SET status = 'inactive' WHERE id = ?", [id]);
    await logOperation(req, {
      operation_type: 'delete',
      table_name: 'suppliers',
      record_id: Number(id),
      old_data: { supplier_name: rows[0].supplier_name }
    });
    res.json({ message: '供应商已停用' });
  } catch (error: any) {
    console.error('删除供应商错误:', error.message);
    res.status(500).json({ error: '删除供应商失败' });
  }
});

/* ============================ 入库单 ============================ */

router.get('/inbound', authenticate, async (req, res) => {
  try {
    const priceVisible = await canViewPrice(req);
    const { page, pageSize, offset } = parsePaging(req);
    const where: string[] = [];
    const params: any[] = [];
    const keyword = String(req.query.keyword || '').trim();
    if (keyword) {
      where.push('(order_no LIKE ? OR supplier_name LIKE ? OR remark LIKE ?)');
      const k = `%${keyword}%`;
      params.push(k, k, k);
    }
    const supplierId = String(req.query.supplier_id || '').trim();
    if (supplierId) {
      where.push('supplier_id = ?');
      params.push(Number(supplierId));
    }
    const whFilter = String(req.query.warehouse || '').trim();
    if (whFilter && whFilter !== 'all') {
      where.push('warehouse_code = ?');
      params.push(whFilter);
    }
    const status = String(req.query.status || '').trim();
    if (status) {
      where.push('status = ?');
      params.push(status);
    }
    const startDate = normalizeDate(req.query.start_date);
    if (startDate) {
      where.push('order_date >= ?');
      params.push(startDate);
    }
    const endDate = normalizeDate(req.query.end_date);
    if (endDate) {
      where.push('order_date <= ?');
      params.push(endDate);
    }

    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const sumWhereSql = where.length ? `${whereSql} AND status = 'confirmed'` : "WHERE status = 'confirmed'";
    const totalRows: any = await query(`SELECT COUNT(*) AS cnt FROM inventory_inbound ${whereSql}`, params);
    const sumRows: any = await query(`SELECT COALESCE(SUM(total_amount),0) AS amt FROM inventory_inbound ${sumWhereSql}`, params);
    const rows: any = await query(
      `SELECT * FROM inventory_inbound ${whereSql} ORDER BY order_date DESC, id DESC LIMIT ? OFFSET ?`,
      [...params, pageSize, offset]
    );

    // 附上明细，列表展开行直接展示（避免逐单再请求）
    const itemsByOrder: Record<number, any[]> = await fetchItemsByOrders(
      'inventory_inbound_items', 'inbound_id', rows.map((r: any) => r.id), priceVisible
    );

    res.json({
      data: rows.map((r: any) => ({ ...mapOrder(r, priceVisible), items: itemsByOrder[r.id] || [] })),
      total: Number(totalRows[0]?.cnt || 0),
      summary_amount: priceVisible ? round2(sumRows[0]?.amt) : PRICE_MASK,
      page,
      page_size: pageSize,
      price_visible: priceVisible
    });
  } catch (error: any) {
    console.error('获取入库单列表错误:', error.message);
    res.status(500).json({ error: '获取入库单列表失败' });
  }
});

router.get('/inbound/:id', authenticate, async (req, res) => {
  try {
    const priceVisible = await canViewPrice(req);
    const { id } = req.params;
    const rows: any = await query('SELECT * FROM inventory_inbound WHERE id = ?', [id]);
    if (!rows.length) return res.status(404).json({ error: '入库单不存在' });
    const items: any = await query('SELECT * FROM inventory_inbound_items WHERE inbound_id = ? ORDER BY id', [id]);
    res.json({ data: { ...mapOrder(rows[0], priceVisible), items: items.map((it: any) => mapOrderItem(it, priceVisible)) } });
  } catch (error: any) {
    console.error('获取入库单详情错误:', error.message);
    res.status(500).json({ error: '获取入库单详情失败' });
  }
});

router.post('/inbound', authenticate, authorize(...WRITE_ROLES), async (req, res) => {
  const conn = await pool.getConnection();
  try {
    const priceVisible = await canViewPrice(req);
    const body = req.body || {};
    const rawItems = Array.isArray(body.items) ? body.items : [];
    if (rawItems.length === 0) return res.status(400).json({ error: '请至少添加一条入库明细' });
    if (rawItems.length > 100) return res.status(400).json({ error: '入库明细最多 100 条' });

    const orderDate = normalizeDate(body.order_date) || todayStr();
    const orderType = body.order_type === 'return' ? 'return' : 'purchase';

    // 明细校验与规整
    const items: { material_id: number; quantity: number; unit_price: number }[] = [];
    for (let i = 0; i < rawItems.length; i++) {
      const raw = rawItems[i] || {};
      const materialId = Number(raw.material_id);
      if (!Number.isInteger(materialId) || materialId <= 0) {
        return res.status(400).json({ error: `第 ${i + 1} 行：请选择物料` });
      }
      const qty = toNum(raw.quantity);
      if (qty <= 0) return res.status(400).json({ error: `第 ${i + 1} 行：入库数量必须大于 0` });
      const price = toNum(raw.unit_price);
      if (price < 0) return res.status(400).json({ error: `第 ${i + 1} 行：入库单价不能为负数` });
      items.push({ material_id: materialId, quantity: round2(qty), unit_price: round2(price) });
    }

    // 供应商快照
    let supplierName: string | null = null;
    const supplierId = body.supplier_id ? Number(body.supplier_id) : null;
    if (supplierId) {
      const sp: any = await query('SELECT supplier_name FROM suppliers WHERE id = ?', [supplierId]);
      if (!sp.length) return res.status(400).json({ error: '供应商不存在' });
      supplierName = sp[0].supplier_name;
    }

    // 入库仓库（单据级）
    const warehouseCode = normalizeWarehouse(body.warehouse_code);
    await assertWarehouse(warehouseCode);
    const whLabel = await warehouseLabel(warehouseCode);

    await conn.beginTransaction();

    let orderNo = genOrderNo('RK');
    const dupNo: any = await conn.query('SELECT id FROM inventory_inbound WHERE order_no = ?', [orderNo]);
    if ((dupNo[0] as any[]).length > 0) orderNo = genOrderNo('RK') + Math.floor(Math.random() * 10);

    const [head]: any = await conn.query(`
      INSERT INTO inventory_inbound (order_no, supplier_id, supplier_name, warehouse_code, order_date, order_type,
        total_amount, remark, status, created_by)
      VALUES (?, ?, ?, ?, ?, ?, 0, ?, 'confirmed', ?)
    `, cleanParams([orderNo, supplierId, supplierName, warehouseCode, orderDate, orderType, body.remark || null, getOperator(req)]));

    const inboundId = head.insertId;
    let totalAmount = 0;

    for (const it of items) {
      const [mrows]: any = await conn.query('SELECT * FROM materials WHERE id = ? FOR UPDATE', [it.material_id]);
      if (!(mrows as any[]).length) throw new BizError(`物料 ID ${it.material_id} 不存在`);
      const material = (mrows as any[])[0];
      if (material.status !== 'active') throw new BizError(`物料「${material.material_name}」已停用，不能入库`);

      const amount = round2(it.quantity * it.unit_price);
      totalAmount = round2(totalAmount + amount);

      await conn.query(`
        INSERT INTO inventory_inbound_items (inbound_id, material_id, material_no, material_name, spec, unit,
          quantity, unit_price, amount)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `, [
        inboundId, material.id, material.material_no, material.material_name, material.spec, material.unit,
        it.quantity, it.unit_price, amount
      ]);

      const beforeQty = toNum(material.current_stock);
      const beforeAvg = toNum(material.avg_cost);
      const afterQty = round2(beforeQty + it.quantity);
      // 加权平均成本：(原库存金额 + 本次入库金额) / 原库存 + 本次数量
      const afterAvg = afterQty > 0
        ? round2((beforeQty * beforeAvg + it.quantity * it.unit_price) / afterQty)
        : round2(it.unit_price);

      await conn.query('UPDATE materials SET current_stock = ?, avg_cost = ? WHERE id = ?', [afterQty, afterAvg, material.id]);

      // 该仓库库存同步增加
      const whBefore = await readWarehouseQty(conn, material.id, warehouseCode, true);
      const whAfter = round2(whBefore + it.quantity);
      await writeWarehouseQty(conn, material.id, warehouseCode, whAfter);

      await conn.query(`
        INSERT INTO inventory_stock_logs (material_id, material_no, material_name, warehouse_code, biz_type, biz_no,
          change_qty, before_qty, after_qty, unit_price, operator, remark)
        VALUES (?, ?, ?, ?, 'inbound', ?, ?, ?, ?, ?, ?, ?)
      `, [
        material.id, material.material_no, material.material_name, warehouseCode, orderNo,
        it.quantity, whBefore, whAfter, it.unit_price, getOperator(req),
        `${orderType === 'return' ? '退货入库' : '采购入库'} · ${whLabel}`
      ]);
    }

    await conn.query('UPDATE inventory_inbound SET total_amount = ? WHERE id = ?', [totalAmount, inboundId]);
    await conn.commit();

    await logOperation(req, {
      operation_type: 'create',
      table_name: 'inventory_inbound',
      record_id: inboundId,
      new_data: { order_no: orderNo, total_amount: totalAmount, items: items.length }
    });

    res.json({ message: '入库成功', id: inboundId, order_no: orderNo, total_amount: priceVisible ? totalAmount : PRICE_MASK });
  } catch (error: any) {
    try { await conn.rollback(); } catch { /* ignore */ }
    console.error('创建入库单错误:', error.message);
    if (error instanceof BizError) return res.status(400).json({ error: error.message });
    res.status(500).json({ error: '创建入库单失败' });
  } finally {
    conn.release();
  }
});

// 作废入库单：回滚库存（成本按原入库单价反算）
router.post('/inbound/:id/void', authenticate, authorize(...WRITE_ROLES), async (req, res) => {
  const conn = await pool.getConnection();
  try {
    const { id } = req.params;
    await conn.beginTransaction();

    const [heads]: any = await conn.query('SELECT * FROM inventory_inbound WHERE id = ? FOR UPDATE', [id]);
    if (!(heads as any[]).length) {
      await conn.rollback();
      return res.status(404).json({ error: '入库单不存在' });
    }
    const head = (heads as any[])[0];
    if (head.status === 'void') {
      await conn.rollback();
      return res.status(400).json({ error: '该入库单已作废' });
    }

    const [items]: any = await conn.query('SELECT * FROM inventory_inbound_items WHERE inbound_id = ?', [id]);
    // 历史单据可能没有仓库字段，回退主仓库
    const warehouseCode = normalizeWarehouse(head.warehouse_code);
    const whLabel = await warehouseLabel(warehouseCode);
    for (const it of items as any[]) {
      const [mrows]: any = await conn.query('SELECT * FROM materials WHERE id = ? FOR UPDATE', [it.material_id]);
      if (!(mrows as any[]).length) continue;
      const material = (mrows as any[])[0];

      const beforeQty = toNum(material.current_stock);
      const qty = toNum(it.quantity);
      const afterQty = round2(beforeQty - qty);
      if (afterQty < 0) throw new BizError('库存不足，无法作废该入库单（物料可能已出库）');

      // 该仓库库存同步扣回
      const whBefore = await readWarehouseQty(conn, material.id, warehouseCode, true);
      const whAfter = round2(whBefore - qty);
      if (whAfter < 0) {
        throw new BizError(`仓库「${whLabel}」库存不足，无法作废该入库单（已从该仓库出库）`);
      }

      // 反算加权平均成本
      const beforeAvg = toNum(material.avg_cost);
      const afterAvg = afterQty > 0
        ? round2((beforeQty * beforeAvg - qty * toNum(it.unit_price)) / afterQty)
        : 0;

      await conn.query('UPDATE materials SET current_stock = ?, avg_cost = ? WHERE id = ?',
        [afterQty, Math.max(0, afterAvg), material.id]);
      await writeWarehouseQty(conn, material.id, warehouseCode, whAfter);

      await conn.query(`
        INSERT INTO inventory_stock_logs (material_id, material_no, material_name, warehouse_code, biz_type, biz_no,
          change_qty, before_qty, after_qty, unit_price, operator, remark)
        VALUES (?, ?, ?, ?, 'void', ?, ?, ?, ?, ?, ?, ?)
      `, [
        material.id, material.material_no, material.material_name, warehouseCode, head.order_no,
        -qty, whBefore, whAfter, toNum(it.unit_price), getOperator(req), `作废入库单 · ${whLabel}`
      ]);
    }

    await conn.query("UPDATE inventory_inbound SET status = 'void' WHERE id = ?", [id]);
    await conn.commit();

    await logOperation(req, {
      operation_type: 'update',
      table_name: 'inventory_inbound',
      record_id: Number(id),
      old_data: { status: 'confirmed' },
      new_data: { status: 'void' }
    });

    res.json({ message: '入库单已作废，库存已回滚' });
  } catch (error: any) {
    try { await conn.rollback(); } catch { /* ignore */ }
    console.error('作废入库单错误:', error.message);
    if (error instanceof BizError) return res.status(400).json({ error: error.message });
    res.status(500).json({ error: '作废入库单失败' });
  } finally {
    conn.release();
  }
});

/* ============================ 出库单 ============================ */

router.get('/outbound', authenticate, async (req, res) => {
  try {
    const priceVisible = await canViewPrice(req);
    const { page, pageSize, offset } = parsePaging(req);
    const where: string[] = [];
    const params: any[] = [];
    const keyword = String(req.query.keyword || '').trim();
    if (keyword) {
      where.push('(order_no LIKE ? OR project_name LIKE ? OR receiver LIKE ? OR remark LIKE ?)');
      const k = `%${keyword}%`;
      params.push(k, k, k, k);
    }
    const projectId = String(req.query.project_id || '').trim();
    if (projectId) {
      where.push('project_id = ?');
      params.push(Number(projectId));
    }
    const whFilter = String(req.query.warehouse || '').trim();
    if (whFilter && whFilter !== 'all') {
      where.push('warehouse_code = ?');
      params.push(whFilter);
    }
    const status = String(req.query.status || '').trim();
    if (status) {
      where.push('status = ?');
      params.push(status);
    }
    const startDate = normalizeDate(req.query.start_date);
    if (startDate) {
      where.push('order_date >= ?');
      params.push(startDate);
    }
    const endDate = normalizeDate(req.query.end_date);
    if (endDate) {
      where.push('order_date <= ?');
      params.push(endDate);
    }

    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const totalRows: any = await query(`SELECT COUNT(*) AS cnt FROM inventory_outbound ${whereSql}`, params);
    const sumRows: any = await query(
      `SELECT COALESCE(SUM(total_amount),0) AS amt FROM inventory_outbound ${whereSql}${whereSql ? ' AND' : ' WHERE'} status = 'confirmed'`,
      params
    );
    const rows: any = await query(
      `SELECT * FROM inventory_outbound ${whereSql} ORDER BY order_date DESC, id DESC LIMIT ? OFFSET ?`,
      [...params, pageSize, offset]
    );

    // 附上明细，列表展开行直接展示（避免逐单再请求）
    const itemsByOrder: Record<number, any[]> = await fetchItemsByOrders(
      'inventory_outbound_items', 'outbound_id', rows.map((r: any) => r.id), priceVisible
    );

    res.json({
      data: rows.map((r: any) => ({ ...mapOrder(r, priceVisible), items: itemsByOrder[r.id] || [] })),
      total: Number(totalRows[0]?.cnt || 0),
      summary_amount: priceVisible ? round2(sumRows[0]?.amt) : PRICE_MASK,
      page,
      page_size: pageSize,
      price_visible: priceVisible
    });
  } catch (error: any) {
    console.error('获取出库单列表错误:', error.message);
    res.status(500).json({ error: '获取出库单列表失败' });
  }
});

router.get('/outbound/:id', authenticate, async (req, res) => {
  try {
    const priceVisible = await canViewPrice(req);
    const { id } = req.params;
    const rows: any = await query('SELECT * FROM inventory_outbound WHERE id = ?', [id]);
    if (!rows.length) return res.status(404).json({ error: '出库单不存在' });
    const items: any = await query('SELECT * FROM inventory_outbound_items WHERE outbound_id = ? ORDER BY id', [id]);
    res.json({ data: { ...mapOrder(rows[0], priceVisible), items: items.map((it: any) => mapOrderItem(it, priceVisible)) } });
  } catch (error: any) {
    console.error('获取出库单详情错误:', error.message);
    res.status(500).json({ error: '获取出库单详情失败' });
  }
});

// 保存回执单附件（详情页上传即存；不影响单据状态与库存）
router.put('/outbound/:id/receipt', authenticate, authorize(...WRITE_ROLES), async (req, res) => {
  try {
    const { id } = req.params;
    const rows: any = await query('SELECT id, order_no, attachments FROM inventory_outbound WHERE id = ?', [id]);
    if (!rows.length) return res.status(404).json({ error: '出库单不存在' });
    const value = serializeAttachments(req.body?.attachments);
    await query('UPDATE inventory_outbound SET attachments = ? WHERE id = ?', [value, id]);
    await logOperation(req, {
      operation_type: 'update',
      table_name: 'inventory_outbound',
      record_id: Number(id),
      old_data: { attachments: rows[0].attachments },
      new_data: { attachments: value }
    });
    res.json({ message: '回执单已保存' });
  } catch (error: any) {
    console.error('保存回执单错误:', error.message);
    res.status(500).json({ error: '保存回执单失败' });
  }
});

router.post('/outbound', authenticate, authorize(...WRITE_ROLES), async (req, res) => {
  const conn = await pool.getConnection();
  try {
    const priceVisible = await canViewPrice(req);
    const body = req.body || {};
    const rawItems = Array.isArray(body.items) ? body.items : [];
    if (rawItems.length === 0) return res.status(400).json({ error: '请至少添加一条出库明细' });
    if (rawItems.length > 100) return res.status(400).json({ error: '出库明细最多 100 条' });

    const orderDate = normalizeDate(body.order_date) || todayStr();
    const orderType = body.order_type === 'other' ? 'other' : 'project';

    // 出库仓库（单据级）
    const warehouseCode = normalizeWarehouse(body.warehouse_code);
    await assertWarehouse(warehouseCode);
    const whLabel = await warehouseLabel(warehouseCode);

    // 同一物料多行时合并数量
    const merged = new Map<number, number>();
    for (let i = 0; i < rawItems.length; i++) {
      const raw = rawItems[i] || {};
      const materialId = Number(raw.material_id);
      if (!Number.isInteger(materialId) || materialId <= 0) {
        return res.status(400).json({ error: `第 ${i + 1} 行：请选择物料` });
      }
      const qty = toNum(raw.quantity);
      if (qty <= 0) return res.status(400).json({ error: `第 ${i + 1} 行：出库数量必须大于 0` });
      merged.set(materialId, round2((merged.get(materialId) || 0) + qty));
    }

    let projectName: string | null = null;
    const projectId = body.project_id ? Number(body.project_id) : null;
    if (projectId) {
      const pj: any = await query('SELECT project_name FROM projects WHERE id = ?', [projectId]);
      if (!pj.length) return res.status(400).json({ error: '领用项目不存在' });
      projectName = pj[0].project_name;
    }

    await conn.beginTransaction();

    let orderNo = genOrderNo('CK');
    const dupNo: any = await conn.query('SELECT id FROM inventory_outbound WHERE order_no = ?', [orderNo]);
    if ((dupNo[0] as any[]).length > 0) orderNo = genOrderNo('CK') + Math.floor(Math.random() * 10);

    const [head]: any = await conn.query(`
      INSERT INTO inventory_outbound (order_no, project_id, project_name, receiver, warehouse_code, order_date, order_type,
        total_amount, remark, status, created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, 'confirmed', ?)
    `, cleanParams([
      orderNo, projectId, projectName, body.receiver || null, warehouseCode, orderDate, orderType,
      body.remark || null, getOperator(req)
    ]));

    const outboundId = head.insertId;
    let totalAmount = 0;

    for (const [materialId, quantity] of merged.entries()) {
      const [mrows]: any = await conn.query('SELECT * FROM materials WHERE id = ? FOR UPDATE', [materialId]);
      if (!(mrows as any[]).length) throw new BizError(`物料 ID ${materialId} 不存在`);
      const material = (mrows as any[])[0];

      const beforeQty = toNum(material.current_stock);
      // 出库只能从单据所选仓库的出库，按该仓库现有库存校验
      const whBefore = await readWarehouseQty(conn, material.id, warehouseCode, true);
      if (quantity > whBefore) {
        throw new BizError(`物料「${material.material_name}」在仓库「${whLabel}」库存不足，当前库存 ${whBefore}，本次出库 ${quantity}`);
      }

      const unitCost = toNum(material.avg_cost);
      const amount = round2(quantity * unitCost);
      totalAmount = round2(totalAmount + amount);
      const afterQty = round2(beforeQty - quantity);
      const whAfter = round2(whBefore - quantity);
      // 合计库存与分仓库存口径不一致时兜底拦截，避免出现负库存
      if (afterQty < 0) {
        throw new BizError(`物料「${material.material_name}」合计库存异常（${beforeQty}），请先核对分仓库存`);
      }

      await conn.query(`
        INSERT INTO inventory_outbound_items (outbound_id, material_id, material_no, material_name, spec, unit,
          quantity, unit_cost, amount)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `, [
        outboundId, material.id, material.material_no, material.material_name, material.spec, material.unit,
        quantity, unitCost, amount
      ]);

      // materials.current_stock 仍保留为各仓库合计
      await conn.query('UPDATE materials SET current_stock = ? WHERE id = ?', [afterQty, material.id]);
      await writeWarehouseQty(conn, material.id, warehouseCode, whAfter);

      await conn.query(`
        INSERT INTO inventory_stock_logs (material_id, material_no, material_name, warehouse_code, biz_type, biz_no,
          change_qty, before_qty, after_qty, unit_price, operator, remark)
        VALUES (?, ?, ?, ?, 'outbound', ?, ?, ?, ?, ?, ?, ?)
      `, [
        material.id, material.material_no, material.material_name, warehouseCode, orderNo,
        -quantity, whBefore, whAfter, unitCost, getOperator(req),
        `${orderType === 'project' ? '项目领用' : '其他出库'} · ${whLabel}`
      ]);
    }

    await conn.query('UPDATE inventory_outbound SET total_amount = ? WHERE id = ?', [totalAmount, outboundId]);
    await conn.commit();

    await logOperation(req, {
      operation_type: 'create',
      table_name: 'inventory_outbound',
      record_id: outboundId,
      new_data: { order_no: orderNo, total_amount: totalAmount, items: merged.size }
    });

    res.json({ message: '出库成功', id: outboundId, order_no: orderNo, total_amount: priceVisible ? totalAmount : PRICE_MASK });
  } catch (error: any) {
    try { await conn.rollback(); } catch { /* ignore */ }
    console.error('创建出库单错误:', error.message);
    if (error instanceof BizError) return res.status(400).json({ error: error.message });
    res.status(500).json({ error: '创建出库单失败' });
  } finally {
    conn.release();
  }
});

// 作废出库单：库存原样回滚（成本价不变）
router.post('/outbound/:id/void', authenticate, authorize(...WRITE_ROLES), async (req, res) => {
  const conn = await pool.getConnection();
  try {
    const { id } = req.params;
    await conn.beginTransaction();

    const [heads]: any = await conn.query('SELECT * FROM inventory_outbound WHERE id = ? FOR UPDATE', [id]);
    if (!(heads as any[]).length) {
      await conn.rollback();
      return res.status(404).json({ error: '出库单不存在' });
    }
    const head = (heads as any[])[0];
    if (head.status === 'void') {
      await conn.rollback();
      return res.status(400).json({ error: '该出库单已作废' });
    }

    const [items]: any = await conn.query('SELECT * FROM inventory_outbound_items WHERE outbound_id = ?', [id]);
    // 历史单据可能没有仓库字段，回退主仓库
    const warehouseCode = normalizeWarehouse(head.warehouse_code);
    const whLabel = await warehouseLabel(warehouseCode);
    for (const it of items as any[]) {
      const [mrows]: any = await conn.query('SELECT * FROM materials WHERE id = ? FOR UPDATE', [it.material_id]);
      if (!(mrows as any[]).length) continue;
      const material = (mrows as any[])[0];

      const beforeQty = toNum(material.current_stock);
      const qty = toNum(it.quantity);
      const afterQty = round2(beforeQty + qty);

      // 该仓库库存同步加回
      const whBefore = await readWarehouseQty(conn, material.id, warehouseCode, true);
      const whAfter = round2(whBefore + qty);

      await conn.query('UPDATE materials SET current_stock = ? WHERE id = ?', [afterQty, material.id]);
      await writeWarehouseQty(conn, material.id, warehouseCode, whAfter);

      await conn.query(`
        INSERT INTO inventory_stock_logs (material_id, material_no, material_name, warehouse_code, biz_type, biz_no,
          change_qty, before_qty, after_qty, unit_price, operator, remark)
        VALUES (?, ?, ?, ?, 'void', ?, ?, ?, ?, ?, ?, ?)
      `, [
        material.id, material.material_no, material.material_name, warehouseCode, head.order_no,
        qty, whBefore, whAfter, toNum(it.unit_cost), getOperator(req), `作废出库单 · ${whLabel}`
      ]);
    }

    await conn.query("UPDATE inventory_outbound SET status = 'void' WHERE id = ?", [id]);
    await conn.commit();

    await logOperation(req, {
      operation_type: 'update',
      table_name: 'inventory_outbound',
      record_id: Number(id),
      old_data: { status: 'confirmed' },
      new_data: { status: 'void' }
    });

    res.json({ message: '出库单已作废，库存已回滚' });
  } catch (error: any) {
    try { await conn.rollback(); } catch { /* ignore */ }
    console.error('作废出库单错误:', error.message);
    if (error instanceof BizError) return res.status(400).json({ error: error.message });
    res.status(500).json({ error: '作废出库单失败' });
  } finally {
    conn.release();
  }
});

/* ============================ 统计 ============================ */

router.get('/summary', authenticate, async (req, res) => {
  try {
    const priceVisible = await canViewPrice(req);
    // 按仓库统计：不传或 all 时统计全部仓库合计
    const whFilter = String(req.query.warehouse || '').trim();
    const byWarehouse = !!whFilter && whFilter !== 'all';

    const mat: any = byWarehouse
      ? await query(`
        SELECT
          COUNT(*) AS material_count,
          SUM(CASE WHEN COALESCE(s.quantity, 0) <= 0 THEN 1 ELSE 0 END) AS out_count,
          SUM(CASE WHEN COALESCE(s.quantity, 0) > 0 AND m.safety_stock > 0 AND COALESCE(s.quantity, 0) <= m.safety_stock THEN 1 ELSE 0 END) AS low_count,
          COALESCE(SUM(COALESCE(s.quantity, 0) * m.avg_cost), 0) AS stock_amount
        FROM materials m
        LEFT JOIN inventory_material_stock s ON s.material_id = m.id AND s.warehouse_code = ?
        WHERE m.status = 'active'
      `, [whFilter])
      : await query(`
        SELECT
          COUNT(*) AS material_count,
          SUM(CASE WHEN current_stock <= 0 THEN 1 ELSE 0 END) AS out_count,
          SUM(CASE WHEN current_stock > 0 AND safety_stock > 0 AND current_stock <= safety_stock THEN 1 ELSE 0 END) AS low_count,
          COALESCE(SUM(current_stock * avg_cost), 0) AS stock_amount
        FROM materials WHERE status = 'active'
      `);

    const monthStart = `${new Date().getFullYear()}-${pad2(new Date().getMonth() + 1)}-01`;
    const whSql = byWarehouse ? ' AND warehouse_code = ?' : '';
    const whParams = byWarehouse ? [whFilter] : [];
    const inb: any = await query(`
      SELECT COUNT(*) AS cnt, COALESCE(SUM(total_amount),0) AS amt
      FROM inventory_inbound WHERE status = 'confirmed' AND order_date >= ?${whSql}
    `, [monthStart, ...whParams]);
    const outb: any = await query(`
      SELECT COUNT(*) AS cnt, COALESCE(SUM(total_amount),0) AS amt
      FROM inventory_outbound WHERE status = 'confirmed' AND order_date >= ?${whSql}
    `, [monthStart, ...whParams]);

    res.json({
      data: {
        warehouse: byWarehouse ? whFilter : 'all',
        material_count: Number(mat[0]?.material_count || 0),
        low_stock_count: Number(mat[0]?.low_count || 0),
        out_of_stock_count: Number(mat[0]?.out_count || 0),
        stock_amount: priceVisible ? round2(mat[0]?.stock_amount) : PRICE_MASK,
        month_inbound_count: Number(inb[0]?.cnt || 0),
        month_inbound_amount: priceVisible ? round2(inb[0]?.amt) : PRICE_MASK,
        month_outbound_count: Number(outb[0]?.cnt || 0),
        month_outbound_amount: priceVisible ? round2(outb[0]?.amt) : PRICE_MASK
      },
      price_visible: priceVisible
    });
  } catch (error: any) {
    console.error('获取物料统计错误:', error.message);
    res.status(500).json({ error: '获取物料统计失败' });
  }
});

export default router;
