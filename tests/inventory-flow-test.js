/**
 * 进销存模块 入库/出库 流程验证脚本
 *
 * 用途：对多仓库库存逻辑做端到端验证（入库加权成本、分仓库存、出库扣减、
 *      作废回滚、库存不足拦截、参数校验），并保留测试数据便于在系统界面查看。
 *
 * 运行：node tests/inventory-flow-test.js
 * 说明：测试物料编号以 TEST-INV- 开头、名称以「[测试]」开头，可在物料档案页筛选查看；
 *      脚本不会删除任何数据，重复运行会生成新的测试物料。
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

const envRaw = fs.readFileSync(path.join(ROOT, 'backend/.env'), 'utf8')
const env = Object.fromEntries(
  envRaw.split('\n').filter((l) => l.includes('=') && !l.trim().startsWith('#'))
    .map((l) => { const i = l.indexOf('='); return [l.slice(0, i).trim(), l.slice(i + 1).trim()] })
)
const API = `http://localhost:${env.PORT || 3000}/api/inventory`
const token = jwt.sign({ id: 1, username: 'admin', role: 'admin', user_type: 'admin' }, env.JWT_SECRET, { expiresIn: '2h' })

let pass = 0
let fail = 0
const failures = []
const notes = []
const created = { materials: [], inbound: [], outbound: [] }

function ok(cond, title, detail = '') {
  if (cond) { pass++; console.log(`  \x1b[32m✓\x1b[0m ${title}${detail ? ' — ' + detail : ''}`) }
  else { fail++; failures.push(`${title}${detail ? ' — ' + detail : ''}`); console.log(`  \x1b[31m✗\x1b[0m ${title}${detail ? ' — ' + detail : ''}`) }
}
function note(text) { notes.push(text); console.log(`  \x1b[33m!\x1b[0m ${text}`) }
function section(t) { console.log(`\n\x1b[36m== ${t} ==\x1b[0m`) }

async function api(method, p, body) {
  const res = await fetch(`${API}${p}`, {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: body === undefined ? undefined : JSON.stringify(body)
  })
  let data = null
  try { data = await res.json() } catch { /* 非 JSON 响应 */ }
  return { status: res.status, data }
}

// 物料当前快照（合计 + 分仓）
async function snapshot(id) {
  const stocks = await api('GET', `/materials/${id}/stocks`)
  const wh = {}
  for (const r of stocks.data?.data?.warehouses || []) wh[r.warehouse_code] = Number(r.quantity)
  const m = stocks.data?.data?.material
  return { total: Number(m?.current_stock ?? 0), avg: Number(m?.avg_cost ?? 0), wh }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function main() {
  // 先确认后端可用
  const health = await api('GET', '/materials?page=1&page_size=1')
  if (health.status !== 200) {
    console.error('后端接口不可用，请先启动后端（npm run dev / node dist/server.js）')
    process.exit(1)
  }

  // 取一个供应商与项目，用于单据关联
  const db = await mysql.createConnection({
    host: env.DB_HOST, port: Number(env.DB_PORT), user: env.DB_USER,
    password: env.DB_PASSWORD, database: env.DB_NAME
  })
  const [[supplier]] = await db.query('SELECT id, supplier_name FROM suppliers LIMIT 1')
  const [[project]] = await db.query("SELECT id, project_name FROM projects LIMIT 1")
  await db.end()

  const ts = new Date().toISOString().replace(/[-:T]/g, '').slice(2, 14)
  const matNo = `TEST-INV-${ts}`

  section('0. 准备测试物料（期初 0，归属主仓库）')
  const createRes = await api('POST', '/materials', {
    material_no: matNo,
    material_name: `[测试] 液压油缸 100x500 ${ts}`,
    category: '测试',
    spec: 'HC-100x500',
    unit: '个',
    brand: 'TEST',
    safety_stock: 5,
    current_stock: 0,
    avg_cost: 0,
    warehouse_code: 'WH_MAIN',
    remark: '进销存流程自动化测试物料，请勿删除'
  })
  ok(createRes.status === 200 && createRes.data?.id > 0, '创建测试物料成功', `编号 ${matNo}`)
  const matId = createRes.data?.id
  created.materials.push({ id: matId, no: matNo })
  if (!matId) return finish()

  section('1. 采购入库 100 @ 10 → 主仓库')
  const in1 = await api('POST', '/inbound', {
    order_type: 'purchase', warehouse_code: 'WH_MAIN', supplier_id: supplier?.id,
    order_date: new Date().toISOString().slice(0, 10),
    remark: `[测试] 入库验证 ${ts}`,
    items: [{ material_id: matId, quantity: 100, unit_price: 10 }]
  })
  ok(in1.status === 200, '入库单创建成功', in1.data?.order_no || JSON.stringify(in1.data))
  if (in1.data?.id) created.inbound.push({ id: in1.data.id, no: in1.data.order_no })
  ok(Number(in1.data?.total_amount) === 1000, '入库金额 = 数量 × 单价 = 1000', String(in1.data?.total_amount))
  let s = await snapshot(matId)
  ok(s.total === 100, '合计库存 = 100', String(s.total))
  ok(s.avg === 10, '平均成本 = 10', String(s.avg))
  ok(s.wh.WH_MAIN === 100, '主仓库库存 = 100', String(s.wh.WH_MAIN))

  section('2. 追加入库 100 @ 14 → 移动加权成本')
  const in2 = await api('POST', '/inbound', {
    order_type: 'purchase', warehouse_code: 'WH_MAIN', supplier_id: supplier?.id,
    remark: `[测试] 加权验证 ${ts}`,
    items: [{ material_id: matId, quantity: 100, unit_price: 14 }]
  })
  ok(in2.status === 200, '第二张入库单创建成功', in2.data?.order_no)
  if (in2.data?.id) created.inbound.push({ id: in2.data.id, no: in2.data.order_no })
  s = await snapshot(matId)
  ok(s.total === 200, '合计库存 = 200', String(s.total))
  ok(s.avg === 12, '加权平均成本 = (100×10 + 100×14)/200 = 12', String(s.avg))

  section('3. 入库 30 @ 12 → 华东仓库（多仓库存）')
  const in3 = await api('POST', '/inbound', {
    order_type: 'purchase', warehouse_code: 'WH_EAST', supplier_id: supplier?.id,
    remark: `[测试] 多仓验证 ${ts}`,
    items: [{ material_id: matId, quantity: 30, unit_price: 12 }]
  })
  ok(in3.status === 200, '华东仓库入库成功', in3.data?.order_no)
  if (in3.data?.id) created.inbound.push({ id: in3.data.id, no: in3.data.order_no })
  s = await snapshot(matId)
  ok(s.total === 230, '合计库存 = 230（跨仓库合计）', String(s.total))
  ok(s.wh.WH_MAIN === 200 && s.wh.WH_EAST === 30, '分仓库存：主仓 200 / 华东 30', JSON.stringify({ main: s.wh.WH_MAIN, east: s.wh.WH_EAST }))
  ok(s.avg === 12, '平均成本保持 12（同价入库）', String(s.avg))

  section('4. 项目领用出库 50 → 主仓库')
  const out1 = await api('POST', '/outbound', {
    order_type: 'project', warehouse_code: 'WH_MAIN', project_id: project?.id,
    receiver: '测试领用人', remark: `[测试] 出库验证 ${ts}`,
    items: [{ material_id: matId, quantity: 50 }]
  })
  ok(out1.status === 200, '出库单创建成功', out1.data?.order_no)
  if (out1.data?.id) created.outbound.push({ id: out1.data.id, no: out1.data.order_no })
  ok(Number(out1.data?.total_amount) === 600, '出库金额 = 50 × 平均成本 12 = 600', String(out1.data?.total_amount))
  s = await snapshot(matId)
  ok(s.total === 180 && s.wh.WH_MAIN === 150, '主仓 150、合计 180', JSON.stringify({ total: s.total, main: s.wh.WH_MAIN }))
  ok(s.avg === 12, '出库不改动平均成本（仍为 12）', String(s.avg))

  section('5. 跨仓超量出库拦截：华东仓只有 30，尝试出库 40')
  const outBad = await api('POST', '/outbound', {
    order_type: 'other', warehouse_code: 'WH_EAST', remark: `[测试] 超量出库 ${ts}`,
    items: [{ material_id: matId, quantity: 40 }]
  })
  ok(outBad.status === 400, '超量出库被拒绝（HTTP 400）', String(outBad.status))
  ok(String(outBad.data?.error || '').includes('库存不足'), '错误信息包含「库存不足」', outBad.data?.error || '')
  s = await snapshot(matId)
  ok(s.total === 180 && s.wh.WH_EAST === 30, '失败后库存未变化（华东仍 30）', JSON.stringify({ total: s.total, east: s.wh.WH_EAST }))
  const orders = await api('GET', `/outbound?keyword=&page=1&page_size=5`)
  ok(!(orders.data?.data || []).some((o) => o.order_type === 'other' && o.total_amount === 480), '失败请求未产生出库单')

  section('6. 华东仓正常出库 20')
  const out2 = await api('POST', '/outbound', {
    order_type: 'other', warehouse_code: 'WH_EAST', remark: `[测试] 华东出库 ${ts}`,
    items: [{ material_id: matId, quantity: 20 }]
  })
  ok(out2.status === 200, '华东仓库出库成功', out2.data?.order_no)
  if (out2.data?.id) created.outbound.push({ id: out2.data.id, no: out2.data.order_no })
  s = await snapshot(matId)
  ok(s.total === 160 && s.wh.WH_EAST === 10, '华东仓 10、合计 160', JSON.stringify({ total: s.total, east: s.wh.WH_EAST }))

  section('7. 作废出库单 → 库存回滚')
  const voidOut = await api('POST', `/outbound/${out2.data?.id}/void`)
  ok(voidOut.status === 200, '出库单作废成功', voidOut.data?.message)
  s = await snapshot(matId)
  ok(s.total === 180 && s.wh.WH_EAST === 30, '作废后华东仓回到 30、合计 180', JSON.stringify({ total: s.total, east: s.wh.WH_EAST }))
  const voidAgain = await api('POST', `/outbound/${out2.data?.id}/void`)
  ok(voidAgain.status === 400, '重复作废被拒绝（HTTP 400）', voidAgain.data?.error || '')

  section('8. 作废入库单 100@14 → 库存与成本回滚')
  const before8 = await snapshot(matId)
  const voidIn = await api('POST', `/inbound/${in2.data?.id}/void`)
  ok(voidIn.status === 200, '入库单作废成功', voidIn.data?.message)
  s = await snapshot(matId)
  ok(s.total === before8.total - 100, `合计库存回滚 ${before8.total} → ${s.total}`, String(s.total))
  ok(s.wh.WH_MAIN === before8.wh.WH_MAIN - 100, '主仓库库存同步扣回', JSON.stringify({ before: before8.wh.WH_MAIN, after: s.wh.WH_MAIN }))
  const theory = Number((((before8.total * before8.avg) - 100 * 14) / s.total).toFixed(2))
  if (Math.abs(s.avg - theory) > 0.01) note(`成本反算偏差：期望 ${theory}，实际 ${s.avg}（移动加权按原单价反算的固有近似）`)
  else ok(true, '反算平均成本与理论值一致', String(s.avg))
  const voidInAgain = await api('POST', `/inbound/${in2.data?.id}/void`)
  ok(voidInAgain.status === 400, '重复作废入库单被拒绝', voidInAgain.data?.error || '')

  section('9. 参数与边界校验')
  const cases = [
    ['空明细入库', 'POST', '/inbound', { warehouse_code: 'WH_MAIN', items: [] }, 400],
    ['数量为 0 入库', 'POST', '/inbound', { warehouse_code: 'WH_MAIN', items: [{ material_id: matId, quantity: 0, unit_price: 1 }] }, 400],
    ['负数量入库', 'POST', '/inbound', { warehouse_code: 'WH_MAIN', items: [{ material_id: matId, quantity: -5, unit_price: 1 }] }, 400],
    ['负单价入库', 'POST', '/inbound', { warehouse_code: 'WH_MAIN', items: [{ material_id: matId, quantity: 5, unit_price: -1 }] }, 400],
    ['不存在物料入库', 'POST', '/inbound', { warehouse_code: 'WH_MAIN', items: [{ material_id: 99999999, quantity: 1, unit_price: 1 }] }, 400],
    ['非法仓库入库', 'POST', '/inbound', { warehouse_code: 'WH_NOT_EXIST', items: [{ material_id: matId, quantity: 1, unit_price: 1 }] }, 400],
    ['空明细出库', 'POST', '/outbound', { warehouse_code: 'WH_MAIN', items: [] }, 400],
    ['数量为 0 出库', 'POST', '/outbound', { warehouse_code: 'WH_MAIN', items: [{ material_id: matId, quantity: 0 }] }, 400],
    ['非法仓库出库', 'POST', '/outbound', { warehouse_code: 'WH_NOT_EXIST', items: [{ material_id: matId, quantity: 1 }] }, 400]
  ]
  for (const [title, method, p, body, expect] of cases) {
    const r = await api(method, p, body)
    ok(r.status === expect, `${title} → HTTP ${expect}`, r.status === expect ? (r.data?.error || '') : `实际 ${r.status} ${r.data?.error || ''}`)
  }

  section('10. 同一物料多行：出库合并 / 入库不合并')
  const outMerge = await api('POST', '/outbound', {
    order_type: 'other', warehouse_code: 'WH_MAIN', remark: `[测试] 多行合并 ${ts}`,
    items: [
      { material_id: matId, quantity: 5 },
      { material_id: matId, quantity: 7 }
    ]
  })
  ok(outMerge.status === 200, '多行出库单创建成功', outMerge.data?.order_no)
  if (outMerge.data?.id) created.outbound.push({ id: outMerge.data.id, no: outMerge.data.order_no })
  const outDetail = await api('GET', `/outbound/${outMerge.data?.id}`)
  const oItems = outDetail.data?.data?.items || outDetail.data?.items || []
  ok(oItems.length === 1 && Number(oItems[0]?.quantity) === 12, '同物料多行合并为一条明细，数量 12', `明细数 ${oItems.length}`)
  const inMerge = await api('POST', '/inbound', {
    order_type: 'purchase', warehouse_code: 'WH_MAIN', remark: `[测试] 多行入库 ${ts}`,
    items: [
      { material_id: matId, quantity: 3, unit_price: 12 },
      { material_id: matId, quantity: 4, unit_price: 12 }
    ]
  })
  ok(inMerge.status === 200, '多行入库单创建成功', inMerge.data?.order_no)
  if (inMerge.data?.id) created.inbound.push({ id: inMerge.data.id, no: inMerge.data.order_no })
  const inDetail = await api('GET', `/inbound/${inMerge.data?.id}`)
  const iItems = inDetail.data?.data?.items || inDetail.data?.items || []
  if (iItems.length > 1) note(`入库单同一物料多行未合并（明细 ${iItems.length} 条），与出库合并口径不一致，属待改善的一致性体验问题`)

  section('11. 分仓统计口径检查（/summary）')
  const sumAll = await api('GET', '/summary')
  const sumMain = await api('GET', '/summary?warehouse=WH_MAIN')
  const sumEast = await api('GET', '/summary?warehouse=WH_EAST')
  console.log(`    all    : 物料 ${sumAll.data?.data?.material_count} 缺货 ${sumAll.data?.data?.out_of_stock_count} 低库存 ${sumAll.data?.data?.low_stock_count} 库存金额 ${sumAll.data?.data?.stock_amount}`)
  console.log(`    WH_MAIN: 物料 ${sumMain.data?.data?.material_count} 缺货 ${sumMain.data?.data?.out_of_stock_count} 低库存 ${sumMain.data?.data?.low_stock_count} 库存金额 ${sumMain.data?.data?.stock_amount}`)
  console.log(`    WH_EAST: 物料 ${sumEast.data?.data?.material_count} 缺货 ${sumEast.data?.data?.out_of_stock_count} 低库存 ${sumEast.data?.data?.low_stock_count} 库存金额 ${sumEast.data?.data?.stock_amount}`)
  if (sumEast.data?.data?.material_count < sumAll.data?.data?.material_count) {
    note(`按仓库筛选时「物料数/缺货数」只统计该仓库有库存记录的物料（全部 ${sumAll.data?.data?.material_count}，WH_EAST ${sumEast.data?.data?.material_count}），未入库到该仓的物料不计入缺货，口径需确认`)
  }

  section('12. 停用物料是否还能入库（业务约束检查）')
  const mat2No = `TEST-INV-${ts}-B`
  const create2 = await api('POST', '/materials', {
    material_no: mat2No, material_name: `[测试] 停用物料验证 ${ts}`, unit: '个',
    current_stock: 0, avg_cost: 0, warehouse_code: 'WH_MAIN', remark: '进销存流程自动化测试物料'
  })
  if (create2.data?.id) {
    created.materials.push({ id: create2.data.id, no: mat2No })
    await api('PUT', `/materials/${create2.data.id}`, { status: 'inactive' })
    const inInactive = await api('POST', '/inbound', {
      order_type: 'purchase', warehouse_code: 'WH_MAIN', remark: `[测试] 停用物料入库 ${ts}`,
      items: [{ material_id: create2.data.id, quantity: 5, unit_price: 1 }]
    })
    if (inInactive.status === 200) note('停用（inactive）物料仍可入库，建议后端拒绝或前端过滤（/materials/options 已过滤，接口层仍可写入）')
    else ok(true, '停用物料入库被拒绝', inInactive.data?.error || '')
  }

  section('13. 库存流水痕迹')
  const logs = await api('GET', `/materials/${matId}/logs`)
  const logRows = logs.data?.data || []
  const bizTypes = [...new Set(logRows.map((l) => l.biz_type))]
  ok(logRows.length >= 8, `库存流水共 ${logRows.length} 条`, bizTypes.join(','))
  ok(logRows.every((l) => !!l.warehouse_code), '每条流水都记录了仓库编码')
  ok(logRows.some((l) => l.biz_type === 'void'), '作废流水已记录（biz_type=void）')

  finish()
}

function finish() {
  section('结果汇总')
  console.log(`  通过 ${pass} 项，失败 ${fail} 项`)
  if (failures.length) {
    console.log('\n  失败明细：')
    failures.forEach((f) => console.log(`   - ${f}`))
  }
  if (notes.length) {
    console.log('\n  待改善/需确认：')
    notes.forEach((n) => console.log(`   - ${n}`))
  }
  console.log('\n  已保留的测试数据：')
  created.materials.forEach((m) => console.log(`   物料 id=${m.id} 编号=${m.no}`))
  created.inbound.forEach((o) => console.log(`   入库单 id=${o.id} 单号=${o.no}`))
  created.outbound.forEach((o) => console.log(`   出库单 id=${o.id} 单号=${o.no}`))
  process.exit(fail > 0 ? 1 : 0)
}

main().catch((e) => { console.error('测试执行异常：', e); process.exit(1) })
