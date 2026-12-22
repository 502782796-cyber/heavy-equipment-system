/**
 * 重型设备管理系统 —— 全模块写流程（CRUD）系统测试
 *
 * 覆盖：设备、母/子项目、项目设备/人员关联、人员档案与账号权限、
 *       合同（含明细）、费用、收入、设备签到/签退、字典项、供应商、物料。
 * 所有测试数据统一使用 AUTOTEST 前缀，结束后自动清理，不污染真实业务数据。
 *
 * 运行：node tests/system-crud-test.js
 */
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import { createRequire } from 'module'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')
const require = createRequire(path.join(ROOT, 'backend/'))
const jwt = require('jsonwebtoken')
const mysql = require('mysql2/promise')

const env = Object.fromEntries(
  fs.readFileSync(path.join(ROOT, 'backend/.env'), 'utf8')
    .split('\n').filter((l) => l.includes('=') && !l.trim().startsWith('#'))
    .map((l) => { const i = l.indexOf('='); return [l.slice(0, i).trim(), l.slice(i + 1).trim()] })
)
const BASE = `http://localhost:${env.PORT || 3000}/api`
const TOKEN = jwt.sign({ id: 1, username: 'admin', role: 'admin', user_type: 'admin' }, env.JWT_SECRET, { expiresIn: '2h' })
const TS = new Date().toISOString().replace(/\D/g, '').slice(2, 12)
const TAG = `AUTOTEST-${TS}`

let pass = 0
let fail = 0
const failures = []
const notes = []
const C = { g: '\x1b[32m', r: '\x1b[31m', y: '\x1b[33m', c: '\x1b[36m', d: '\x1b[2m', x: '\x1b[0m' }
const ok = (cond, title, detail = '') => {
  if (cond) { pass++; console.log(`  ${C.g}✓${C.x} ${title}${detail ? C.d + ' — ' + detail + C.x : ''}`) }
  else { fail++; failures.push(`${title}${detail ? ' — ' + detail : ''}`); console.log(`  ${C.r}✗${C.x} ${title}${detail ? ' — ' + detail : ''}`) }
}
const section = (t) => console.log(`\n${C.c}== ${t} ==${C.x}`)
const note = (t) => { notes.push(t); console.log(`  ${C.y}!${C.x} ${t}`) }

async function req(method, p, body) {
  const t0 = Date.now()
  let res
  try {
    res = await fetch(`${BASE}${p}`, {
      method,
      headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(20000)
    })
  } catch (e) { return { status: 0, error: String(e.message || e), ms: Date.now() - t0 } }
  const text = await res.text()
  let json = null
  try { json = JSON.parse(text) } catch { /* ignore */ }
  return { status: res.status, json, text, ms: Date.now() - t0 }
}

/** 创建的资源，按逆序清理 */
const created = []
const track = (type, id, extra = {}) => created.push({ type, id, ...extra })

async function main() {
  const db = await mysql.createConnection({
    host: env.DB_HOST, port: Number(env.DB_PORT), user: env.DB_USER,
    password: env.DB_PASSWORD, database: env.DB_NAME
  })
  const one = async (sql, p = []) => (await db.query(sql, p))[0][0] || {}
  const typeId = (await one('SELECT id FROM equipment_types WHERE is_active = 1 ORDER BY id LIMIT 1')).id
  const warehouse = (await one("SELECT item_value FROM dict_items WHERE type_code = 'warehouse' AND enabled = 1 LIMIT 1")).item_value || 'WH_MAIN'

  // ---------------- 1. 人员 ----------------
  section('1. 人员档案 CRUD + 账号/菜单权限')
  const pNo = `AT${TS}`
  const pCreate = await req('POST', '/personnel', {
    employee_id: pNo, name: `${TAG}员工`, gender: '男', phone: '13800000000',
    email: `${TAG.toLowerCase()}@example.com`, hire_date: '2026-11-01',
    department: '测试部', position: '测试岗', basic_salary: 5000
  })
  ok(pCreate.status === 200 && pCreate.json?.id > 0, '新增人员档案', `HTTP ${pCreate.status} ${pCreate.json?.error || ''}`)
  const pid = pCreate.json?.id
  if (pid) track('personnel', pid)

  const pGet = await req('GET', `/personnel/${pid}`)
  ok(pGet.status === 200 && pGet.json?.data?.name === `${TAG}员工`, '读取新建人员详情', `HTTP ${pGet.status}`)

  const pDup = await req('POST', '/personnel', { employee_id: pNo, name: `${TAG}重复`, position: '测试岗' })
  ok(pDup.status === 400, '重复工号被拒绝 → 400', pDup.json?.error || `HTTP ${pDup.status}`)

  const pMissing = await req('POST', '/personnel', { employee_id: `AT-MISS-${TS}`, name: '缺岗位' })
  ok(pMissing.status === 400, '缺少必填列（岗位）→ 400 而不是 500', pMissing.json?.error || `HTTP ${pMissing.status}`)

  const pPut = await req('PUT', `/personnel/${pid}`, {
    employee_id: pNo, name: `${TAG}员工改`, gender: '男', phone: '13900000000',
    email: `${TAG.toLowerCase()}@example.com`, hire_date: '2026-11-01',
    department: '测试部', position: '测试岗', basic_salary: 6000, status: 1
  })
  ok(pPut.status === 200, '修改人员资料', `HTTP ${pPut.status} ${pPut.json?.error || ''}`)
  const pAfter = await req('GET', `/personnel/${pid}`)
  ok(pAfter.json?.data?.name === `${TAG}员工改` && Number(pAfter.json?.data?.basic_salary) === 6000, '修改后数据已生效')

  const accOn = await req('PUT', `/personnel/${pid}/account`, { enabled: true })
  ok(accOn.status === 200, '开启人员系统账号', `HTTP ${accOn.status} ${accOn.json?.error || ''}`)
  const accOff = await req('PUT', `/personnel/${pid}/account`, { enabled: false })
  ok(accOff.status === 200, '关闭人员系统账号', `HTTP ${accOff.status} ${accOff.json?.error || ''}`)

  const mpPut = await req('PUT', `/personnel/${pid}/menu-permissions`, { menu_permissions: ['dashboard', 'equipment'] })
  ok(mpPut.status === 200, '设置菜单权限', `HTTP ${mpPut.status} ${mpPut.json?.error || ''}`)
  const mpGet = await req('GET', `/personnel/${pid}/menu-permissions`)
  const mpList = mpGet.json?.data?.menu_permissions || mpGet.json?.menu_permissions || []
  ok(Array.isArray(mpList) && mpList.includes('equipment'), '菜单权限回读一致', JSON.stringify(mpList).slice(0, 60))

  // ---------------- 2. 设备 ----------------
  section('2. 设备档案 CRUD')
  const eqNo = `AT-EQ-${TS}`
  const eCreate = await req('POST', '/equipment', {
    equipment_id: eqNo, equipment_type_id: typeId, model: 'AUTOTEST-M1', brand: 'AUTOTEST',
    status: '闲置中', purchase_date: '2026-11-01', total_price: 100000, is_paid_off: 1, remarks: TAG
  })
  ok(eCreate.status === 200 && eCreate.json?.id > 0, '新增设备', `HTTP ${eCreate.status} ${eCreate.json?.error || ''}`)
  const eid = eCreate.json?.id
  if (eid) track('equipment', eid)

  const eGet = await req('GET', `/equipment/${eid}`)
  ok(eGet.status === 200 && eGet.json?.data?.equipment_id === eqNo, '读取新建设备详情', `HTTP ${eGet.status}`)

  const eDup = await req('POST', '/equipment', { equipment_id: eqNo, equipment_type_id: typeId })
  ok(eDup.status === 400, '重复设备编号被拒绝 → 400', eDup.json?.error || `HTTP ${eDup.status}`)

  const ePut = await req('PUT', `/equipment/${eid}`, { model: 'AUTOTEST-M2', brand: 'AUTOTEST', status: '闲置中', remarks: TAG + '-改' })
  ok(ePut.status === 200, '修改设备', `HTTP ${ePut.status} ${ePut.json?.error || ''}`)
  const eAfter = await req('GET', `/equipment/${eid}`)
  ok(eAfter.json?.data?.model === 'AUTOTEST-M2', '设备修改已生效', eAfter.json?.data?.model)

  // ---------------- 3. 项目 ----------------
  section('3. 母项目 / 子项目 + 设备与人员关联')
  const parentCreate = await req('POST', '/project/parent', {
    project_id: `AT-PJ-${TS}`, project_name: `${TAG}母项目`, project_address: '测试地址',
    project_manager: '测试经理', start_date: '2026-11-01', end_date: '2026-12-31'
  })
  ok(parentCreate.status === 200 && parentCreate.json?.id > 0, '新增母项目', `HTTP ${parentCreate.status} ${parentCreate.json?.error || ''}`)
  const parentId = parentCreate.json?.id
  if (parentId) track('project', parentId)

  const parentDup = await req('POST', '/project/parent', {
    project_id: `AT-PJ-${TS}`, project_name: `${TAG}母项目重复`
  })
  ok(parentDup.status === 400, '重复项目编号被拒绝 → 400', parentDup.json?.error || `HTTP ${parentDup.status}`)

  const subCreate = await req('POST', '/project/sub', {
    parent_id: parentId, project_id: `AT-SUB-${TS}`, project_name: `${TAG}子项目`,
    project_address: '测试地址', project_manager: '测试经理',
    start_date: '2026-11-01', end_date: '2026-12-31', budget: 50000,
    rental_mode: 'time', base_hours: 200, base_price: 10000, overtime_rate: 60, unit_price: 0, region: '测试区'
  })
  ok(subCreate.status === 200 && subCreate.json?.id > 0, '新增子项目', `HTTP ${subCreate.status} ${subCreate.json?.error || ''}`)
  const subId = subCreate.json?.id
  if (subId) track('project', subId)

  const subGet = await req('GET', `/project/${subId}`)
  ok(subGet.status === 200 && subGet.json?.data?.parent_id === parentId, '子项目挂载到母项目')

  const subPut = await req('PUT', `/project/${subId}`, {
    project_name: `${TAG}子项目改`, project_address: '测试地址2', project_manager: '测试经理',
    start_date: '2026-11-01', end_date: '2026-12-31', budget: 60000,
    rental_mode: 'time', base_hours: 200, base_price: 10000, overtime_rate: 60, unit_price: 0, status: 1, region: '测试区'
  })
  ok(subPut.status === 200, '修改子项目', `HTTP ${subPut.status} ${subPut.json?.error || ''}`)

  const bindEq = await req('POST', `/project/${subId}/equipment`, { equipment_id: eid })
  ok(bindEq.status === 200, '项目绑定设备', `HTTP ${bindEq.status} ${bindEq.json?.error || ''}`)
  const eqList = await req('GET', `/project/${subId}/equipment`)
  const eqBound = JSON.stringify(eqList.json || {}).includes(String(eid))
  ok(eqBound, '项目设备列表包含新绑定设备')

  const bindPs = await req('POST', `/project/${subId}/personnel/batch`, { personnel_ids: [pid] })
  ok(bindPs.status === 200, '项目绑定人员', `HTTP ${bindPs.status} ${bindPs.json?.error || ''}`)
  const psList = await req('GET', `/project/${subId}/personnel`)
  ok(JSON.stringify(psList.json || {}).includes(String(pid)), '项目人员列表包含新绑定人员')

  // ---------------- 4. 使用记录 ----------------
  section('4. 设备签到 / 签退')
  const checkin = await req('POST', '/usage/checkin', {
    project_id: subId, equipment_id: eid, primary_operator_id: pid,
    start_location: '测试起点', notes: TAG
  })
  ok(checkin.status === 200 && checkin.json?.usage_id, '设备签到', `HTTP ${checkin.status} ${checkin.json?.error || ''}`)
  const usageId = checkin.json?.usage_id
  if (usageId) track('usage', usageId)

  if (usageId) {
    const active = await req('GET', '/usage/active')
    ok(JSON.stringify(active.json || {}).includes(usageId), '在场设备列表包含签到记录')
    const eqUsing = await req('GET', `/equipment/${eid}`)
    ok(Number(eqUsing.json?.data?.status) === 2, '签到后设备状态变为「使用中」', String(eqUsing.json?.data?.status))

    const checkout = await req('POST', '/usage/checkout', { usage_id: usageId, end_location: '测试终点', fuel_consumption: 10 })
    ok(checkout.status === 200, '设备签退', `HTTP ${checkout.status} ${checkout.json?.error || ''}`)
    const eqIdle = await req('GET', `/equipment/${eid}`)
    ok(Number(eqIdle.json?.data?.status) === 1, '签退后设备状态恢复「闲置中」', String(eqIdle.json?.data?.status))

    const dupCheckout = await req('POST', '/usage/checkout', { usage_id: usageId })
    ok(dupCheckout.status === 400, '重复签退被拒绝 → 400', dupCheckout.json?.error || `HTTP ${dupCheckout.status}`)

    const ghostCheckout = await req('POST', '/usage/checkout', { usage_id: 'USAGE-NOT-EXIST' })
    ok(ghostCheckout.status === 404, '签退不存在的记录 → 404', `HTTP ${ghostCheckout.status}`)
  }

  // ---------------- 5. 合同 ----------------
  section('5. 合同 + 明细')
  const cCreate = await req('POST', '/contract', {
    contract_no: `AT-HT-${TS}`, customer_name: `${TAG}客户`, sign_date: '2026-11-01',
    payment_cycle: 'monthly', installments: 2, advance_payment: 0, notes: TAG,
    items: [{ equipment_type_id: typeId, quantity: 2, unit_price: 50000 }]
  })
  ok(cCreate.status === 200 && cCreate.json?.id > 0, '新增合同（含 1 条明细）', `HTTP ${cCreate.status} ${cCreate.json?.error || ''}`)
  const cid = cCreate.json?.id
  if (cid) track('contract', cid)
  const cGet = await req('GET', `/contract/${cid}`)
  ok(cGet.status === 200 && Number(cGet.json?.data?.total_price) === 100000, '合同总价按明细自动计算 = 100000', String(cGet.json?.data?.total_price))

  const cItems = cGet.json?.data?.items || []
  ok(Array.isArray(cItems) && cItems.length === 1 && Number(cItems[0].line_total) === 100000, '合同明细行小计正确')

  const cPut = await req('PUT', `/contract/${cid}`, {
    contract_no: `AT-HT-${TS}`, customer_name: `${TAG}客户改`, sign_date: '2026-11-01',
    payment_cycle: 'monthly', installments: 2, advance_payment: 0, notes: TAG + '-改', status: 'active',
    items: [{ equipment_type_id: typeId, quantity: 3, unit_price: 50000 }]
  })
  ok(cPut.status === 200, '修改合同明细', `HTTP ${cPut.status} ${cPut.json?.error || ''}`)
  const cAfter = await req('GET', `/contract/${cid}`)
  ok(Number(cAfter.json?.data?.total_price) === 150000, '修改后总价重算 = 150000', String(cAfter.json?.data?.total_price))

  const cBad = await req('POST', '/contract', { customer_name: 'X', items: [{ equipment_type_id: 999999, quantity: 1, unit_price: 1 }] })
  ok(cBad.status === 400, '不存在设备类型的合同明细被拒绝 → 400', cBad.json?.error || '')

  // ---------------- 6. 费用 ----------------
  section('6. 费用记录')
  const coCreate = await req('POST', '/cost', {
    project_id: subId, amount: 1234.56, expense_category: '其他', expense_type: '其他',
    cost_type: '其他', cost_date: '2026-11-01', payment_status: 'pending', status: 'active',
    payment_description: TAG, notes: TAG
  })
  ok(coCreate.status === 200 && coCreate.json?.id > 0, '新增费用记录', `HTTP ${coCreate.status} ${coCreate.json?.error || ''}`)
  const coid = coCreate.json?.id
  if (coid) track('cost', coid)
  const coGet = await req('GET', `/cost/${coid}`)
  ok(Number(coGet.json?.data?.amount) === 1234.56, '费用金额保存正确', String(coGet.json?.data?.amount))

  const coPut = await req('PUT', `/cost/${coid}`, {
    project_id: subId, amount: 2000, expense_category: '其他', expense_type: '其他',
    cost_type: '其他', cost_date: '2026-11-01', payment_status: 'paid', status: 'active', notes: TAG + '-改'
  })
  ok(coPut.status === 200, '修改费用记录', `HTTP ${coPut.status} ${coPut.json?.error || ''}`)
  const coNeg = await req('POST', '/cost', { amount: -100 })
  ok(coNeg.status === 400, '负数金额被拒绝 → 400', coNeg.json?.error || '')
  const coBadNum = await req('POST', '/cost', { amount: 'abc' })
  ok(coBadNum.status === 400, '非法金额被拒绝 → 400', coBadNum.json?.error || '')

  // ---------------- 7. 收入 ----------------
  section('7. 收入记录')
  const inCreate = await req('POST', '/income', {
    project_id: subId, income_category: '其他', description: TAG,
    amount: 5000, payment_amount: 2000, income_date: '2026-11-01', status: 'active'
  })
  ok(inCreate.status === 200 && inCreate.json?.id > 0, '新增收入记录', `HTTP ${inCreate.status} ${inCreate.json?.error || ''}`)
  const inid = inCreate.json?.id
  if (inid) track('income', inid)
  const inPut = await req('PUT', `/income/${inid}`, {
    project_id: subId, income_category: '其他', description: TAG + '-改',
    amount: 6000, payment_amount: 3000, income_date: '2026-11-02', status: 'active'
  })
  ok(inPut.status === 200, '修改收入记录', `HTTP ${inPut.status} ${inPut.json?.error || ''}`)
  const inGet = await req('GET', `/income/${inid}`)
  ok(Number(inGet.json?.data?.amount) === 6000, '收入金额保存正确', String(inGet.json?.data?.amount))

  // ---------------- 8. 字典 ----------------
  section('8. 字典项')
  const dictVal = `AT_DICT_${TS}`
  const dCreate = await req('POST', '/dicts/expense_type/items', {
    item_value: dictVal, item_label: `${TAG}字典项`, item_label_en: 'AUTOTEST', sort_order: 999
  })
  ok(dCreate.status === 200, '新增字典项', `HTTP ${dCreate.status} ${dCreate.json?.error || ''}`)
  const dList = await req('GET', '/dicts/expense_type/items')
  const dictItems = dList.json?.data || []
  const dictItem = Array.isArray(dictItems) ? dictItems.find((x) => x.item_value === dictVal) : null
  ok(!!dictItem, '字典项出现在列表中')
  if (dictItem) track('dict', dictItem.id)

  if (dictItem) {
    const dPut = await req('PUT', `/dicts/expense_type/items/${dictItem.id}`, {
      item_value: dictVal, item_label: `${TAG}字典项改`, sort_order: 999, enabled: 1
    })
    ok(dPut.status === 200, '修改字典项', `HTTP ${dPut.status} ${dPut.json?.error || ''}`)
    const dDel = await req('DELETE', `/dicts/expense_type/items/${dictItem.id}`)
    ok(dDel.status === 200, '删除未被引用的字典项', `HTTP ${dDel.status} ${dDel.json?.error || ''}`)
    if (dDel.status === 200) created.splice(created.findIndex((x) => x.type === 'dict'), 1)
  }

  // ---------------- 9. 供应商 / 物料 ----------------
  section('9. 物料管理：供应商与物料')
  const sCreate = await req('POST', '/inventory/suppliers', {
    supplier_no: `AT-GYS-${TS}`, supplier_name: `${TAG}供应商`, contact_person: '测试联系人', phone: '13700000000'
  })
  ok(sCreate.status === 200 && sCreate.json?.id > 0, '新增供应商', `HTTP ${sCreate.status} ${sCreate.json?.error || ''}`)
  const sid = sCreate.json?.id
  if (sid) track('supplier', sid)
  const sPut = await req('PUT', `/inventory/suppliers/${sid}`, {
    supplier_no: `AT-GYS-${TS}`, supplier_name: `${TAG}供应商改`, contact_person: '测试联系人2', status: 'active'
  })
  ok(sPut.status === 200, '修改供应商', `HTTP ${sPut.status} ${sPut.json?.error || ''}`)

  const mCreate = await req('POST', '/inventory/materials', {
    material_no: `AT-WL-${TS}`, material_name: `${TAG}物料`, unit: '个', spec: '测试规格',
    safety_stock: 5, current_stock: 10, avg_cost: 8.5, warehouse_code: warehouse
  })
  ok(mCreate.status === 200 && mCreate.json?.id > 0, '新增物料（期初 10 件）', `HTTP ${mCreate.status} ${mCreate.json?.error || ''}`)
  const mid = mCreate.json?.id
  if (mid) track('material', mid)

  if (mid) {
    const mStocks = await req('GET', `/inventory/materials/${mid}/stocks`)
    ok(JSON.stringify(mStocks.json || {}).includes(warehouse), '期初库存写入指定仓库')
    const mLogs = await req('GET', `/inventory/materials/${mid}/logs`)
    ok(JSON.stringify(mLogs.json || {}).includes('opening'), '期初库存生成流水记录')
    const mPut = await req('PUT', `/inventory/materials/${mid}`, {
      material_no: `AT-WL-${TS}`, material_name: `${TAG}物料改`, unit: '个', safety_stock: 5
    })
    ok(mPut.status === 200, '修改物料', `HTTP ${mPut.status} ${mPut.json?.error || ''}`)
    const mDel = await req('DELETE', `/inventory/materials/${mid}`)
    ok(mDel.status === 400, '有库存的物料禁止删除 → 400', mDel.json?.error || `HTTP ${mDel.status}`)
    note(`测试物料 #${mid} 有 10 件期初库存，脚本结束时会连同库存/流水一并清理（业务上需先出库清零再删）`)
  }

  // ---------------- 10. 项目解绑与清理 ----------------
  section('10. 反向操作与清理')
  const unbindEq = await req('DELETE', `/project/${subId}/equipment/${eid}`)
  ok(unbindEq.status === 200, '解绑项目设备', `HTTP ${unbindEq.status}`)
  const unbindPs = await req('DELETE', `/project/${subId}/personnel/${pid}`)
  ok(unbindPs.status === 200, '解绑项目人员', `HTTP ${unbindPs.status}`)

  const subDel = await req('DELETE', `/project/${subId}`)
  ok(subDel.status === 200, '删除子项目', `HTTP ${subDel.status} ${subDel.json?.error || ''}`)
  if (subDel.status === 200) { created.splice(created.findIndex((x) => x.type === 'project' && x.id === subId), 1) }
  const parentDel = await req('DELETE', `/project/${parentId}`)
  ok(parentDel.status === 200, '删除母项目', `HTTP ${parentDel.status} ${parentDel.json?.error || ''}`)
  if (parentDel.status === 200) { created.splice(created.findIndex((x) => x.type === 'project' && x.id === parentId), 1) }

  const eqDel = await req('DELETE', `/equipment/${eid}`)
  ok(eqDel.status === 200, '删除设备', `HTTP ${eqDel.status} ${eqDel.json?.error || ''}`)
  if (eqDel.status === 200) {
    created.splice(created.findIndex((x) => x.type === 'equipment'), 1)
    const eqGone = await req('GET', `/equipment/${eid}`)
    ok([404, 400].includes(eqGone.status), '删除后设备不可再查询', `HTTP ${eqGone.status}`)
  }

  const psDel = await req('DELETE', `/personnel/${pid}`)
  ok(psDel.status === 200, '删除人员（软删除：置为离职）', `HTTP ${psDel.status} ${psDel.json?.error || ''}`)
  if (psDel.status === 200) {
    const resigned = (await db.query('SELECT status FROM personnel WHERE id = ?', [pid]))[0][0]
    ok(Number(resigned?.status) === 0, '软删除后人员状态为离职（0）', String(resigned?.status))
    // 测试数据不留在离职名单里，物理清理
    await db.query('DELETE FROM personnel WHERE id = ?', [pid])
    created.splice(created.findIndex((x) => x.type === 'personnel'), 1)
  }

  const cDel = await req('DELETE', `/contract/${cid}`)
  ok(cDel.status === 200, '删除合同（软删除：置为失效）', `HTTP ${cDel.status} ${cDel.json?.error || ''}`)
  if (cDel.status === 200) {
    const gone = (await db.query('SELECT status FROM contracts WHERE id = ?', [cid]))[0][0]
    ok(gone?.status === 'inactive', '软删除后合同状态为 inactive', gone?.status)
    await db.query('DELETE FROM contract_items WHERE contract_id = ?', [cid])
    await db.query('DELETE FROM contracts WHERE id = ?', [cid])
    created.splice(created.findIndex((x) => x.type === 'contract'), 1)
  }

  const coDel = await req('DELETE', `/cost/${coid}`)
  ok(coDel.status === 200, '删除费用记录', `HTTP ${coDel.status} ${coDel.json?.error || ''}`)
  if (coDel.status === 200) { created.splice(created.findIndex((x) => x.type === 'cost'), 1) }

  const inDel = await req('DELETE', `/income/${inid}`)
  ok(inDel.status === 200, '删除收入记录', `HTTP ${inDel.status} ${inDel.json?.error || ''}`)
  if (inDel.status === 200) { created.splice(created.findIndex((x) => x.type === 'income'), 1) }

  const sDel = await req('DELETE', `/inventory/suppliers/${sid}`)
  ok(sDel.status === 200, '删除供应商（软删除：置为停用）', `HTTP ${sDel.status} ${sDel.json?.error || ''}`)
  if (sDel.status === 200) {
    const off = (await db.query('SELECT status FROM suppliers WHERE id = ?', [sid]))[0][0]
    ok(off?.status === 'inactive', '软删除后供应商状态为 inactive', off?.status)
    await db.query('DELETE FROM suppliers WHERE id = ?', [sid])
    created.splice(created.findIndex((x) => x.type === 'supplier'), 1)
  }

  // 残留清理（避免失败时污染数据）
  if (created.length) {
    console.log(`\n${C.y}清理残留测试数据：${created.map((x) => x.type + '#' + x.id).join(', ')}${C.x}`)
    for (const item of created.reverse()) {
      if (item.type === 'material') {
        const r = await req('DELETE', `/inventory/materials/${item.id}`)
        if (r.status !== 200) {
          await db.query('DELETE FROM inventory_material_stock WHERE material_id = ?', [item.id])
          await db.query('DELETE FROM inventory_stock_logs WHERE material_id = ?', [item.id])
          await db.query('DELETE FROM materials WHERE id = ?', [item.id])
        }
      }
      if (item.type === 'usage') await db.query('DELETE FROM equipment_usage WHERE usage_id = ?', [item.id])
      if (item.type === 'supplier') await req('DELETE', `/inventory/suppliers/${item.id}`)
      if (item.type === 'contract') await req('DELETE', `/contract/${item.id}`)
      if (item.type === 'cost') await req('DELETE', `/cost/${item.id}`)
      if (item.type === 'income') await req('DELETE', `/income/${item.id}`)
      if (item.type === 'project') await req('DELETE', `/project/${item.id}`)
      if (item.type === 'equipment') await req('DELETE', `/equipment/${item.id}`)
      if (item.type === 'personnel') await req('DELETE', `/personnel/${item.id}`)
    }
  }
  await db.end()

  // ---------------- 汇总 ----------------
  section('结果汇总')
  console.log(`  通过 ${pass} 项，失败 ${fail} 项，提示 ${notes.length} 项`)
  if (failures.length) {
    console.log(`\n  ${C.r}失败明细：${C.x}`)
    failures.forEach((f) => console.log(`   - ${f}`))
  }
  if (notes.length) {
    console.log(`\n  ${C.y}待改善提示：${C.x}`)
    notes.forEach((n) => console.log(`   - ${n}`))
  }
  process.exit(fail > 0 ? 1 : 0)
}

main().catch((e) => { console.error('测试执行异常：', e); process.exit(1) })
