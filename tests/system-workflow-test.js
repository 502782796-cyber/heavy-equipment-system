/**
 * 重型设备管理系统 —— 审批与请假额度业务流程测试
 *
 * 覆盖：审批申请提交 → 撤回 → 重复撤回、审批参数边界、请假额度调整与回读。
 * 说明：审批记录无删除接口，测试单会以 withdrawn 状态保留（标题带 AUTOTEST 前缀，不进入待办）。
 *
 * 运行：node tests/system-workflow-test.js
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
const TAG = `AUTOTEST-${new Date().toISOString().replace(/\D/g, '').slice(2, 12)}`

let pass = 0
let fail = 0
const failures = []
const notes = []
const C = { g: '\x1b[32m', r: '\x1b[31m', y: '\x1b[33m', c: '\x1b[36m', d: '\x1b[2m', x: '\x1b[0m' }
const ok = (cond, title, detail = '') => {
  if (cond) { pass++; console.log(`  ${C.g}✓${C.x} ${title}${detail ? C.d + ' — ' + detail + C.x : ''}`) }
  else { fail++; failures.push(`${title}${detail ? ' — ' + detail : ''}`); console.log(`  ${C.r}✗${C.x} ${title}${detail ? ' — ' + detail : ''}`) }
}
const note = (t) => { notes.push(t); console.log(`  ${C.y}!${C.x} ${t}`) }
const section = (t) => console.log(`\n${C.c}== ${t} ==${C.x}`)

async function req(method, p, body) {
  let res
  try {
    res = await fetch(`${BASE}${p}`, {
      method,
      headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(20000)
    })
  } catch (e) { return { status: 0, error: String(e.message || e) } }
  const text = await res.text()
  let json = null
  try { json = JSON.parse(text) } catch { /* ignore */ }
  return { status: res.status, json, text }
}

async function main() {
  const db = await mysql.createConnection({
    host: env.DB_HOST, port: Number(env.DB_PORT), user: env.DB_USER,
    password: env.DB_PASSWORD, database: env.DB_NAME
  })
  const one = async (sql, p = []) => (await db.query(sql, p))[0][0] || {}
  const flow = await one("SELECT id, flow_type, flow_name FROM approval_flows WHERE flow_type = 'expense_reimburse' LIMIT 1")

  // ---------------- 1. 审批流程 ----------------
  section('1. 审批申请提交 / 撤回')
  const create = await req('POST', '/approval/requests', {
    flow_id: flow.id,
    flow_type: flow.flow_type,
    flow_name: flow.flow_name,
    title: `${TAG} 费用报销测试`,
    remark: TAG,
    form_data: [
      { field: 'amount', label: '金额', value: '100' },
      { field: 'reason', label: '事由', value: 'AUTOTEST 系统性测试' }
    ]
  })
  ok(create.status === 200 && create.json?.id > 0, '提交审批申请', `HTTP ${create.status} ${create.json?.error || ''} ${create.json?.request_no || ''}`)
  const rid = create.json?.id

  if (rid) {
    const detail = await req('GET', `/approval/requests/${rid}`)
    ok(detail.status === 200 && detail.json?.data?.status === 'pending', '新申请初始状态 pending', detail.json?.data?.status)

    const my = await req('GET', '/approval/requests/my')
    ok(JSON.stringify(my.json || {}).includes(`${TAG} 费用报销测试`), '我的申请列表包含新申请')

    const withdraw = await req('POST', `/approval/requests/${rid}/withdraw`)
    ok(withdraw.status === 200, '撤回申请', `HTTP ${withdraw.status} ${withdraw.json?.error || ''}`)

    const afterWd = await req('GET', `/approval/requests/${rid}`)
    ok(afterWd.json?.data?.status === 'withdrawn', '撤回后状态为 withdrawn', afterWd.json?.data?.status)

    const withdrawAgain = await req('POST', `/approval/requests/${rid}/withdraw`)
    ok(withdrawAgain.status === 400, '重复撤回被拒绝 → 400', withdrawAgain.json?.error || `HTTP ${withdrawAgain.status}`)

    const approveWithdrawn = await req('POST', `/approval/requests/${rid}/approve`, { action: 'approve', comment: 'x' })
    ok(approveWithdrawn.status === 400, '已撤回申请不可再审批 → 400', approveWithdrawn.json?.error || `HTTP ${approveWithdrawn.status}`)
  }

  const noFlow = await req('POST', '/approval/requests', { title: TAG })
  ok(noFlow.status === 400, '缺少流程的申请被拒绝 → 400', noFlow.json?.error || `HTTP ${noFlow.status}`)

  const ghost = await req('POST', '/approval/requests/99999999/withdraw')
  ok(ghost.status === 404, '撤回不存在的申请 → 404', `HTTP ${ghost.status}`)

  const ghostApprove = await req('POST', '/approval/requests/99999999/approve', { action: 'approve' })
  ok(ghostApprove.status === 404, '审批不存在的申请 → 404', `HTTP ${ghostApprove.status}`)

  const badAction = await req('POST', `/approval/requests/${rid}/approve`, { action: 'whatever' })
  ok([400, 404].includes(badAction.status), '非法审批动作被拒绝', `HTTP ${badAction.status}`)

  // ---------------- 2. 请假额度 ----------------
  section('2. 请假额度调整')
  const pCreate = await req('POST', '/personnel', {
    employee_id: `ATLV${Date.now().toString().slice(-9)}`,
    name: `${TAG}请假测试`, position: '测试岗', department: '测试部'
  })
  const pid = pCreate.json?.id
  ok(pCreate.status === 200 && pid > 0, '创建测试人员（用于额度校验）', `HTTP ${pCreate.status} ${pCreate.json?.error || ''}`)

  if (pid) {
    const before = await req('GET', `/leave/balance/${pid}`)
    ok(before.status === 200, '读取假期额度', `HTTP ${before.status}`)

    const quota = await req('PUT', `/leave/quota/${pid}`, { welfare_leave_quota: 12, welfare_leave_used_adjust: 2 })
    ok(quota.status === 200, '调整福利假额度', `HTTP ${quota.status} ${quota.json?.error || ''}`)

    const after = await req('GET', `/leave/balance/${pid}`)
    const welfare = (after.json?.data || []).find?.((b) => b.leave_type === '福利假') || (after.json?.data?.balances || []).find?.((b) => b.leave_type === '福利假')
    ok(welfare && Number(welfare.quota) === 12, '额度调整已生效（福利假 12 天）', JSON.stringify(welfare).slice(0, 120))

    const batch = await req('GET', `/leave/balance/batch?ids=${pid}`)
    ok(batch.status === 200 && Array.isArray(batch.json?.data), '批量额度查询返回数组', `HTTP ${batch.status}`)

    const ghostQuota = await req('PUT', '/leave/quota/99999999', { welfare_leave_quota: 1 })
    if (ghostQuota.status === 200) note('调整不存在人员的假期额度返回 200（未校验人员存在性），建议改为 404')

    const del = await req('DELETE', `/personnel/${pid}`)
    ok(del.status === 200, '删除测试人员', `HTTP ${del.status}`)
  }

  await db.end()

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
  console.log(`\n  本次保留的审批测试单：${rid ? `#${rid}（状态 withdrawn，标题「${TAG} 费用报销测试」）` : '无'}`)
  process.exit(fail > 0 ? 1 : 0)
}

main().catch((e) => { console.error('测试执行异常：', e); process.exit(1) })
