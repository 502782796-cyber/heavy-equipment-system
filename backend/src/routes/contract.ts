import { Router } from 'express';
import pool, { query } from '../config/database';
import { authenticate, authorize } from '../middleware/auth';
import { logOperation } from '../middleware/operationLogger';
import { v4 as uuidv4 } from 'uuid';
import { cleanParams, cleanObject } from '../utils/cleanParams';
import { validateAmount } from '../utils/amount';

const router = Router();

// 付款周期合法性
const VALID_CYCLES = ['monthly', 'quarterly'];

// 单个合同最多设备明细行数
const MAX_ITEMS = 50;

// 附件列表序列化（口径同设备/审批附件）：只保留带 url 的对象；
// 兼容 JSON 字符串入参（列表行恢复有效时原样回传 attachments 字符串，避免误清空）
function serializeAttachments(v: any): string | null {
  if (v == null) return null;
  let arr: any = v;
  if (typeof arr === 'string') {
    try { arr = JSON.parse(arr); } catch { arr = []; }
  }
  arr = Array.isArray(arr) ? arr.filter((f: any) => f && typeof f.url === 'string') : [];
  return JSON.stringify(arr);
}

// 台数/期数校验（正整数）
function validatePositiveInt(v: any, label: string, def: number): { ok: true; value: number } | { ok: false; error: string } {
  if (v === undefined || v === null || v === '') return { ok: true, value: def };
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0 || n > 100000) return { ok: false, error: `${label}无效` };
  return { ok: true, value: n };
}

// 校验并规整设备明细数组；总价 = 各行小计之和（后端计算，不信任前端）
function normalizeItems(rawItems: any): { ok: true; items: { equipment_type_id: number; quantity: number; unit_price: number; line_total: number }[]; totalPrice: number } | { ok: false; error: string } {
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    return { ok: false, error: '请至少添加一条设备明细' };
  }
  if (rawItems.length > MAX_ITEMS) {
    return { ok: false, error: `设备明细最多 ${MAX_ITEMS} 条` };
  }

  const items: { equipment_type_id: number; quantity: number; unit_price: number; line_total: number }[] = [];
  let totalPrice = 0;

  for (let i = 0; i < rawItems.length; i++) {
    const raw = cleanObject(rawItems[i] || {});
    const rowNo = i + 1;

    const typeId = Number(raw.equipment_type_id);
    if (!Number.isInteger(typeId) || typeId <= 0) {
      return { ok: false, error: `第${rowNo}行：请选择设备类型` };
    }

    const qty = validatePositiveInt(raw.quantity, `第${rowNo}行：台数`, 1);
    if (!qty.ok) return { ok: false, error: qty.error };

    const price = validateAmount(raw.unit_price, `第${rowNo}行：单价`);
    if (!price.ok) return { ok: false, error: price.error };

    const lineTotal = Number(((qty.value ?? 1) * (price.value ?? 0)).toFixed(2));
    totalPrice = Number((totalPrice + lineTotal).toFixed(2));

    items.push({
      equipment_type_id: typeId,
      quantity: qty.value ?? 1,
      unit_price: price.value ?? 0,
      line_total: lineTotal
    });
  }

  return { ok: true, items, totalPrice };
}

// 校验明细中的设备类型均存在，返回不存在的行号（无则空数组）
async function findInvalidTypeRows(items: { equipment_type_id: number }[]): Promise<number[]> {
  const ids = [...new Set(items.map(it => it.equipment_type_id))];
  const rows: any = await query(`SELECT id FROM equipment_types WHERE id IN (${ids.map(() => '?').join(',')})`, ids);
  const validIds = new Set(rows.map((r: any) => r.id));
  const badRows: number[] = [];
  items.forEach((it, idx) => {
    if (!validIds.has(it.equipment_type_id)) badRows.push(idx + 1);
  });
  return badRows;
}

// 查询多个合同的明细（按合同分组）
async function loadItemsByContractIds(contractIds: number[]): Promise<Map<number, any[]>> {
  const map = new Map<number, any[]>();
  if (contractIds.length === 0) return map;
  const items: any = await query(`
    SELECT ci.*, t.type_name AS equipment_type_name
    FROM contract_items ci
    LEFT JOIN equipment_types t ON ci.equipment_type_id = t.id
    WHERE ci.contract_id IN (${contractIds.map(() => '?').join(',')})
    ORDER BY ci.id
  `, contractIds);
  for (const it of items) {
    if (!map.has(it.contract_id)) map.set(it.contract_id, []);
    map.get(it.contract_id)!.push(it);
  }
  return map;
}

// 获取合同列表（含设备明细汇总）
router.get('/', authenticate, async (req, res) => {
  try {
    const { contract_no, customer_name, equipment_type_id, status } = req.query;

    let sql = `
      SELECT c.*
      FROM contracts c
      WHERE 1=1
    `;
    const params: any[] = [];

    // 状态过滤（只接受合法值，其余视为不过滤）
    if (status === 'active' || status === 'inactive') {
      sql += ' AND c.status = ?';
      params.push(status);
    }

    // 合同编号模糊查询
    if (contract_no) {
      sql += ' AND c.contract_no LIKE ?';
      params.push(`%${contract_no}%`);
    }

    // 供应商名称模糊查询
    if (customer_name) {
      sql += ' AND c.customer_name LIKE ?';
      params.push(`%${customer_name}%`);
    }

    // 按设备类型筛选：合同下任一明细命中即返回
    if (equipment_type_id) {
      sql += ' AND EXISTS (SELECT 1 FROM contract_items ci WHERE ci.contract_id = c.id AND ci.equipment_type_id = ?)';
      params.push(equipment_type_id);
    }

    sql += ' ORDER BY c.created_at DESC';

    // 获取总数
    let countSql = `SELECT COUNT(*) as total FROM contracts c WHERE 1=1`;
    let countParams: any[] = [];

    if (status === 'active' || status === 'inactive') { countSql += ' AND c.status = ?'; countParams.push(status); }
    if (contract_no) { countSql += ' AND c.contract_no LIKE ?'; countParams.push(`%${contract_no}%`); }
    if (customer_name) { countSql += ' AND c.customer_name LIKE ?'; countParams.push(`%${customer_name}%`); }
    if (equipment_type_id) { countSql += ' AND EXISTS (SELECT 1 FROM contract_items ci WHERE ci.contract_id = c.id AND ci.equipment_type_id = ?)'; countParams.push(equipment_type_id); }

    const countRes: any = await query(countSql, countParams);
    const total = countRes[0]?.total || 0;

    // 分页
    const page = parseInt(req.query.page as string) || 1;
    const pageSize = parseInt(req.query.page_size as string) || 10;
    const offset = (page - 1) * pageSize;

    sql += ' LIMIT ? OFFSET ?';
    params.push(parseInt(pageSize as any), parseInt(offset as any));

    const records: any = await query(sql, params);

    // 批量加载本页合同的明细
    const itemsMap = await loadItemsByContractIds(records.map((r: any) => r.id));
    for (const r of records) {
      r.items = itemsMap.get(r.id) || [];
      r.total_quantity = r.items.reduce((s: number, it: any) => s + Number(it.quantity || 0), 0);
      r.items_summary = r.items
        .map((it: any) => `${it.equipment_type_name || '-'}×${it.quantity}`)
        .join('、');
    }

    res.json({
      data: records,
      total,
      page,
      page_size: pageSize
    });
  } catch (error: any) {
    console.error('获取合同列表错误:', error.message);
    res.status(500).json({ error: '获取合同列表失败' });
  }
});

// 合同下拉选项（设备档案采购合同选择用）：返回有效合同及关键付款信息 + 明细
// 注意：必须注册在 /:id 之前，否则会被当作 id=options 处理
router.get('/options', authenticate, async (req, res) => {
  try {
    const contracts: any = await query(`
      SELECT c.id, c.contract_no, c.customer_name, c.advance_payment, c.total_price,
             c.payment_cycle, c.installments
      FROM contracts c
      WHERE c.status = 'active'
      ORDER BY c.created_at DESC
    `);
    const itemsMap = await loadItemsByContractIds(contracts.map((c: any) => c.id));
    for (const c of contracts) {
      c.items = (itemsMap.get(c.id) || []).map((it: any) => ({
        equipment_type_id: it.equipment_type_id,
        equipment_type_name: it.equipment_type_name,
        quantity: it.quantity,
        unit_price: it.unit_price,
        line_total: it.line_total
      }));
    }
    res.json({ data: contracts });
  } catch (error: any) {
    console.error('获取合同选项错误:', error.message);
    res.status(500).json({ error: '获取合同选项失败' });
  }
});

// 获取单条合同详情（含明细）
router.get('/:id', authenticate, async (req, res) => {
  try {
    const { id } = req.params;
    const records: any = await query('SELECT * FROM contracts WHERE id = ?', [id]);

    if (records.length === 0) {
      return res.status(404).json({ error: '合同不存在' });
    }

    const contract = records[0];
    const itemsMap = await loadItemsByContractIds([contract.id]);
    contract.items = itemsMap.get(contract.id) || [];
    contract.total_quantity = contract.items.reduce((s: number, it: any) => s + Number(it.quantity || 0), 0);

    res.json({ data: contract });
  } catch (error: any) {
    console.error('获取合同详情错误:', error.message);
    res.status(500).json({ error: '获取合同详情失败' });
  }
});

// 校验并规整合同主表字段（创建/更新共用）；totalPrice 由明细汇总传入
// oldAttachments：更新时未显式传 attachments 则保留原值（合并语义，同设备档案）
function normalizeContractFields(body: any, totalPrice: number, oldAttachments: string | null = null) {
  const cleaned = cleanObject(body || {});

  const inst = validatePositiveInt(cleaned.installments, '分期数', 1);
  if (!inst.ok) return { ok: false as const, error: inst.error };

  const advance = validateAmount(cleaned.advance_payment, '预付款');
  if (!advance.ok) return { ok: false as const, error: advance.error };

  // 预付款不能超过设备总价
  if ((advance.value ?? 0) > totalPrice) {
    return { ok: false as const, error: '预付款不能大于设备总价' };
  }

  const cycle = VALID_CYCLES.includes(cleaned.payment_cycle) ? cleaned.payment_cycle : 'monthly';

  const has = (k: string) => Object.prototype.hasOwnProperty.call(body || {}, k);
  const attachmentsValue = has('attachments') ? serializeAttachments(body.attachments) : (oldAttachments ?? null);

  return {
    ok: true as const,
    value: {
      customer_name: typeof cleaned.customer_name === 'string' ? cleaned.customer_name.trim() : '',
      total_price: totalPrice,
      advance_payment: advance.value ?? 0,
      payment_cycle: cycle,
      installments: inst.value ?? 1,
      sign_date: cleaned.sign_date || null,
      notes: cleaned.notes || null,
      status: cleaned.status === 'inactive' ? 'inactive' : 'active',
      attachments: attachmentsValue
    }
  };
}

// 创建合同（含设备明细，事务写入）
router.post('/', authenticate, authorize('admin'), async (req, res) => {
  const connection = await pool.getConnection();
  try {
    const itemsNorm = normalizeItems(req.body?.items);
    if (!itemsNorm.ok) return res.status(400).json({ error: itemsNorm.error });
    const { items, totalPrice } = itemsNorm;

    const norm = normalizeContractFields(req.body, totalPrice);
    if (!norm.ok) return res.status(400).json({ error: norm.error });
    const f = norm.value;

    if (!f.customer_name) return res.status(400).json({ error: '供应商不能为空' });

    // 设备类型存在性校验
    const badRows = await findInvalidTypeRows(items);
    if (badRows.length > 0) {
      return res.status(400).json({ error: `第${badRows.join('、')}行：设备类型不存在` });
    }

    // 合同编号：前端可传，留空自动生成 CT-XXXXXXXX
    const contractNo = typeof req.body?.contract_no === 'string' && req.body.contract_no.trim()
      ? req.body.contract_no.trim()
      : `CT-${uuidv4().slice(0, 8).toUpperCase()}`;

    // 编号唯一性预检查（避免 DB 500）
    const dup: any = await query('SELECT id FROM contracts WHERE contract_no = ?', [contractNo]);
    if (dup.length > 0) {
      return res.status(400).json({ error: '合同编号已存在' });
    }

    await connection.beginTransaction();

    const [result]: any = await connection.query(`
      INSERT INTO contracts (
        contract_no, customer_name, total_price, advance_payment,
        payment_cycle, installments, sign_date, notes, status, created_by, attachments
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, cleanParams([
      contractNo, f.customer_name, f.total_price, f.advance_payment,
      f.payment_cycle, f.installments, f.sign_date, f.notes, f.status,
      (req as any).user?.username || 'admin', f.attachments
    ]));

    const contractId = result.insertId;

    for (const it of items) {
      await connection.query(`
        INSERT INTO contract_items (contract_id, equipment_type_id, quantity, unit_price, line_total)
        VALUES (?, ?, ?, ?, ?)
      `, [contractId, it.equipment_type_id, it.quantity, it.unit_price, it.line_total]);
    }

    await connection.commit();

    await logOperation(req, {
      operation_type: 'create',
      table_name: 'contract',
      record_id: contractId,
      new_data: {
        contract_no: contractNo,
        customer_name: f.customer_name,
        items: items.map(it => ({ ...it }))
      }
    });

    res.json({ message: '合同创建成功', contract_no: contractNo, id: contractId });
  } catch (error: any) {
    await connection.rollback();
    console.error('创建合同错误:', error.message);
    res.status(500).json({ error: '创建合同失败' });
  } finally {
    connection.release();
  }
});

// 更新合同（明细整体替换，事务写入）
router.put('/:id', authenticate, authorize('admin'), async (req, res) => {
  const connection = await pool.getConnection();
  try {
    const { id } = req.params;

    const existing: any = await query('SELECT * FROM contracts WHERE id = ?', [id]);
    if (existing.length === 0) {
      return res.status(404).json({ error: '合同不存在' });
    }
    const old = existing[0];
    const oldItemsMap = await loadItemsByContractIds([old.id]);
    const oldItems = oldItemsMap.get(old.id) || [];

    const itemsNorm = normalizeItems(req.body?.items);
    if (!itemsNorm.ok) return res.status(400).json({ error: itemsNorm.error });
    const { items, totalPrice } = itemsNorm;

    const norm = normalizeContractFields(req.body, totalPrice, old.attachments ?? null);
    if (!norm.ok) return res.status(400).json({ error: norm.error });
    const f = norm.value;

    if (!f.customer_name) return res.status(400).json({ error: '供应商不能为空' });

    const badRows = await findInvalidTypeRows(items);
    if (badRows.length > 0) {
      return res.status(400).json({ error: `第${badRows.join('、')}行：设备类型不存在` });
    }

    await connection.beginTransaction();

    await connection.query(`
      UPDATE contracts SET
        customer_name = ?,
        total_price = ?,
        advance_payment = ?,
        payment_cycle = ?,
        installments = ?,
        sign_date = ?,
        notes = ?,
        status = ?,
        attachments = ?
      WHERE id = ?
    `, cleanParams([
      f.customer_name, f.total_price, f.advance_payment, f.payment_cycle,
      f.installments, f.sign_date, f.notes, f.status, f.attachments, id
    ]));

    // 明细整体替换
    await connection.query('DELETE FROM contract_items WHERE contract_id = ?', [id]);
    for (const it of items) {
      await connection.query(`
        INSERT INTO contract_items (contract_id, equipment_type_id, quantity, unit_price, line_total)
        VALUES (?, ?, ?, ?, ?)
      `, [id, it.equipment_type_id, it.quantity, it.unit_price, it.line_total]);
    }

    await connection.commit();

    await logOperation(req, {
      operation_type: 'update',
      table_name: 'contract',
      record_id: Number(id),
      old_data: { ...old, items: oldItems },
      new_data: { id: Number(id), ...f, items }
    });

    res.json({ message: '合同更新成功' });
  } catch (error: any) {
    await connection.rollback();
    console.error('更新合同错误:', error.message);
    res.status(500).json({ error: '更新合同失败' });
  } finally {
    connection.release();
  }
});

// 删除合同（软删除 - 设置为 inactive）
router.delete('/:id', authenticate, authorize('admin'), async (req, res) => {
  try {
    const { id } = req.params;

    const existing: any = await query('SELECT * FROM contracts WHERE id = ?', [id]);
    if (existing.length === 0) {
      return res.status(404).json({ error: '合同不存在' });
    }

    await query('UPDATE contracts SET status = ? WHERE id = ?', ['inactive', id]);

    await logOperation(req, {
      operation_type: 'delete',
      table_name: 'contract',
      record_id: Number(id),
      old_data: existing[0]
    });

    res.json({ message: '合同已失效' });
  } catch (error: any) {
    console.error('删除合同错误:', error.message);
    res.status(500).json({ error: '操作失败' });
  }
});

export default router;
