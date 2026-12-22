/**
 * 任务派发校验（API 全流程）
 * 覆盖：发起人指派 / 待我处理与数据可见范围 / 非流程人员无权查看 / 当前处理人转派 /
 *       仅当前处理人可转派·结束 / 结束后不可再转派 / 流转轨迹与流程人员 / 已完成筛选 /
 *       私密可见性：所有账号（含管理）仅见自身关联任务，其他人任务互相不可见 /
 *       指派/转派仅限已开通账号的在职人员（2026-12-15）
 * 运行：node tests/verify-task-flow.mjs
 * 前置：后端 3000 正常，task_flows / task_flow_steps 已建表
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
const API = 'http://localhost:3000/api'
const adminToken = jwt.sign({ id: 1, username: 'admin', role: 'admin', user_type: 'admin' }, env.JWT_SECRET, { expiresIn: '1h' })
const personnelToken = (id) => jwt.sign({ id, user_type: 'personnel', personnel_id: id, role: 'personnel' }, env.JWT_SECRET, { expiresIn: '1h' })

const call = async (token, method, p, body) => {
  const res = await fetch(`${API}${p}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined
  })
  let data = null
  try { data = await res.json() } catch { data = null }
  return { status: res.status, data }
}

let failures = 0
const check = (name, ok, extra = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? '  ' + extra : ''}`)
  if (!ok) failures++
}

const db = await mysql.createConnection({
  host: env.DB_HOST || 'localhost',
  port: Number(env.DB_PORT || 3306),
  user: env.DB_USER || 'root',
  password: env.DB_PASSWORD || '',
  database: env.DB_NAME || 'heavy_equipment'
})

let taskId = null
let visTaskId = null
try {
  const [[p1], [p2]] = await Promise.all([
    db.query('SELECT id, name FROM personnel WHERE status = 1 AND account_enabled = 1 ORDER BY id LIMIT 1').then(([r]) => r),
    db.query('SELECT id, name FROM personnel WHERE status = 1 AND account_enabled = 1 ORDER BY id LIMIT 1 OFFSET 1').then(([r]) => r)
  ])
  check('存在至少两名已开通账号的在职人员可用于流转', !!p1 && !!p2 && p1.id !== p2.id, JSON.stringify({ p1: p1?.name, p2: p2?.name }))
  if (!p1 || !p2) throw new Error('缺少测试人员')
  const [pNo] = await db.query('SELECT id, name FROM personnel WHERE status = 1 AND account_enabled = 0 ORDER BY id LIMIT 1').then(([r]) => r)
  check('存在未开通账号的在职人员用于负向验证', !!pNo, JSON.stringify({ pNo: pNo?.name }))
  if (!pNo) throw new Error('缺少未开通账号测试人员')

  const t1 = personnelToken(p1.id)
  const t2 = personnelToken(p2.id)
  const title = `自动化派发测试-${Date.now()}`

  // ---------- 1. 发起人直接指派 ----------
  const bad = await call(adminToken, 'POST', '/task-flows', { title: '' })
  check('任务标题为空时拒绝创建', bad.status === 400, `status=${bad.status}`)

  const assignNoAcc = await call(adminToken, 'POST', '/task-flows', { title: `未开通账号指派负向-${Date.now()}`, assignee_id: pNo.id })
  check('指派给未开通账号人员被拒绝', assignNoAcc.status === 400 && assignNoAcc.data?.error === '只能指派给已开通账号的人员',
    JSON.stringify({ status: assignNoAcc.status, error: assignNoAcc.data?.error }))

  const activeAll = await call(adminToken, 'GET', '/personnel/active')
  const activeAcc = await call(adminToken, 'GET', '/personnel/active?account_enabled=1')
  const [dbAccRows] = await db.query('SELECT id FROM personnel WHERE status = 1 AND account_enabled = 1')
  const sortIds = (arr) => arr.map((x) => x.id).sort((a, b) => a - b)
  check('在职下拉 account_enabled=1 仅返回已开通账号人员',
    JSON.stringify(sortIds(activeAcc.data?.data || [])) === JSON.stringify(sortIds(dbAccRows))
    && (activeAll.data?.data || []).some((x) => x.id === pNo.id)
    && !(activeAcc.data?.data || []).some((x) => x.id === pNo.id),
    JSON.stringify({ filtered: (activeAcc.data?.data || []).length, all: (activeAll.data?.data || []).length }))

  const created = await call(adminToken, 'POST', '/task-flows', {
    title, description: '验证发起人指派、逐级转派与结束', priority: 3, assignee_id: p1.id, remark: '请尽快处理',
    attachments: [
      { filename: '回归附件.txt', url: '/api/upload/regression-att.txt', storageName: 'regression-att.txt', size: 12, mimetype: 'text/plain' },
      { bogus: true }
    ]
  })
  taskId = created.data?.id
  check('发起人创建任务并直接指派成功', created.status === 200 && !!taskId && /^TF\d{8}-\d{4}$/.test(created.data.task_no || ''),
    JSON.stringify({ id: taskId, no: created.data?.task_no }))

  const [[row]] = await db.query('SELECT * FROM task_flows WHERE id = ?', [taskId])
  check('任务主表记录了发起人与当前处理人', row && row.current_personnel_id === p1.id && row.status === 'in_progress' && row.creator_type === 'admin',
    JSON.stringify({ current: row?.current_personnel_name, creator: row?.creator_name }))
  const rowAtt = JSON.parse(row.attachments || '[]')
  check('附件以 JSON 数组落库且过滤无效项', rowAtt.length === 1 && rowAtt[0].filename === '回归附件.txt' && rowAtt[0].storageName === 'regression-att.txt',
    JSON.stringify(rowAtt))

  // ---------- 2. 可见范围 ----------
  const pending = await call(t1, 'GET', '/task-flows?scope=pending')
  const p1Row = (pending.data?.data || []).find((r) => r.id === taskId)
  check('被指派人「待我处理」中能看到任务且可操作', !!p1Row && p1Row.can_act === true && pending.data.pending_count >= 1,
    JSON.stringify({ can_act: p1Row?.can_act, pending: pending.data?.pending_count }))

  const p2List = await call(t2, 'GET', '/task-flows')
  check('未被指派的人在列表看不到该任务', !(p2List.data?.data || []).some((r) => r.id === taskId))

  const p2Detail = await call(t2, 'GET', `/task-flows/${taskId}`)
  check('非流程人员无权查看任务详情', p2Detail.status === 403, `status=${p2Detail.status}`)

  const d0 = await call(adminToken, 'GET', `/task-flows/${taskId}`)
  check('发起人可查看详情与首条流转记录', d0.status === 200 && d0.data.data.steps.length === 1 && d0.data.data.steps[0].action === 'assign'
    && d0.data.data.participants.length === 1, JSON.stringify({ steps: d0.data.data?.steps?.length, participants: d0.data.data?.participants?.length }))
  const d0Att = JSON.parse(d0.data.data.attachments || '[]')
  check('详情返回附件供只读展示', d0Att.length === 1 && d0Att[0].url === '/api/upload/regression-att.txt')
  const listAtt = await call(adminToken, 'GET', '/task-flows?page=1&page_size=100')
  const listRow = (listAtt.data?.data || []).find((r) => r.id === taskId)
  check('列表返回附件供卡片角标计数', !!listRow && JSON.parse(listRow.attachments || '[]').length === 1)
  check('发起人（非当前处理人）没有转派/结束权限', d0.data.data.permissions.can_transfer === false && d0.data.data.permissions.can_finish === false)

  // ---------- 3. 当前处理人继续指定其他人 ----------
  const transferByOther = await call(t2, 'POST', `/task-flows/${taskId}/transfer`, { to_personnel_id: p1.id })
  check('非当前处理人不能转派', transferByOther.status === 403, `status=${transferByOther.status}`)

  const transferSelf = await call(t1, 'POST', `/task-flows/${taskId}/transfer`, { to_personnel_id: p1.id })
  check('不能转派给自己', transferSelf.status === 400, `status=${transferSelf.status}`)

  const transferNoAcc = await call(t1, 'POST', `/task-flows/${taskId}/transfer`, { to_personnel_id: pNo.id })
  check('转派给未开通账号人员被拒绝', transferNoAcc.status === 400 && transferNoAcc.data?.error === '只能转派给已开通账号的人员',
    JSON.stringify({ status: transferNoAcc.status, error: transferNoAcc.data?.error }))

  const transferred = await call(t1, 'POST', `/task-flows/${taskId}/transfer`, { to_personnel_id: p2.id, remark: '转给二线处理' })
  check('当前处理人可继续指定其他人', transferred.status === 200, JSON.stringify(transferred.data))

  const afterTransfer = await call(t1, 'GET', `/task-flows/${taskId}`)
  check('转派后原处理人仍可查看进展（流程上的人）', afterTransfer.status === 200 && afterTransfer.data.data.current_personnel_id === p2.id
    && afterTransfer.data.data.steps.length === 2 && afterTransfer.data.data.steps[1].action === 'transfer',
    JSON.stringify({ current: afterTransfer.data.data?.current_personnel_name, steps: afterTransfer.data.data?.steps?.length }))

  const p2Pending = await call(t2, 'GET', '/task-flows?scope=pending')
  check('接收人「待我处理」中出现该任务', (p2Pending.data?.data || []).some((r) => r.id === taskId && r.can_act === true))

  const transferAgain = await call(t1, 'POST', `/task-flows/${taskId}/transfer`, { to_personnel_id: p2.id })
  check('已转出的人不能再转派', transferAgain.status === 403, `status=${transferAgain.status}`)

  // ---------- 4. 最后的人结束任务 ----------
  const finishByOther = await call(t1, 'POST', `/task-flows/${taskId}/finish`, {})
  check('非当前处理人不能结束任务', finishByOther.status === 403, `status=${finishByOther.status}`)

  const finished = await call(t2, 'POST', `/task-flows/${taskId}/finish`, { remark: '处理完成' })
  check('最后一位处理人可以结束任务', finished.status === 200, JSON.stringify(finished.data))

  const afterFinish = await call(adminToken, 'GET', `/task-flows/${taskId}`)
  const fin = afterFinish.data.data
  check('结束后状态与结束人正确落库', fin.status === 'finished' && fin.finished_by === p2.name && !!fin.finished_at,
    JSON.stringify({ status: fin?.status, by: fin?.finished_by }))
  check('流转轨迹完整（指派→转派→结束）且流程人员齐全', fin.steps.length === 3
    && fin.steps[2].action === 'finish' && fin.participants.length === 2 && fin.permissions.can_finish === false,
    JSON.stringify({ actions: fin.steps.map((s) => s.action), participants: fin.participants.map((x) => x.name) }))

  const transferAfterFinish = await call(t2, 'POST', `/task-flows/${taskId}/transfer`, { to_personnel_id: p1.id })
  check('已结束的任务不能再转派', transferAfterFinish.status === 400, `status=${transferAfterFinish.status}`)

  const doneList = await call(adminToken, 'GET', `/task-flows?status=finished&keyword=${encodeURIComponent(created.data.task_no)}`)
  check('已完成状态与编号筛选能命中任务', (doneList.data?.data || []).some((r) => r.id === taskId), `total=${doneList.data?.total}`)

  const mineCreated = await call(adminToken, 'GET', '/task-flows?scope=created')
  check('「我发起的」包含该任务', (mineCreated.data?.data || []).some((r) => r.id === taskId), `created=${mineCreated.data?.created_count}`)

  // ---------- 5. 私密可见性：其他人的任务互相不可见（含管理账号） ----------
  const [p3] = await db.query('SELECT id, name FROM personnel WHERE status = 1 AND account_enabled = 1 ORDER BY id LIMIT 1 OFFSET 2').then(([r]) => r)
  check('存在第三名已开通账号的无关人员用于私密可见性验证', !!p3 && p3.id !== p1.id && p3.id !== p2.id, JSON.stringify({ p3: p3?.name }))
  if (!p3) throw new Error('缺少第三名测试人员')
  const t3 = personnelToken(p3.id)
  const adminBefore = await call(adminToken, 'GET', '/task-flows?page=1&page_size=100')
  const visCreated = await call(t1, 'POST', '/task-flows', { title: `私密可见性回归-${Date.now()}`, priority: 2, assignee_id: p2.id })
  visTaskId = visCreated.data?.id
  check('人员账号可发起任务', visCreated.status === 200 && !!visTaskId, JSON.stringify({ id: visTaskId }))

  const visLists = await Promise.all([t1, t2, t3, adminToken].map((tk) => call(tk, 'GET', '/task-flows?page=1&page_size=100')))
  const seen = visLists.map((r) => (r.data?.data || []).some((x) => x.id === visTaskId))
  check('发起人/当前处理人可见，无关人员与管理账号不可见', seen[0] === true && seen[1] === true && seen[2] === false && seen[3] === false, JSON.stringify(seen))
  const adminAfter = await call(adminToken, 'GET', '/task-flows?page=1&page_size=100')
  check('管理账号列表总数不因他人任务增加', adminAfter.data?.total === adminBefore.data?.total, `${adminBefore.data?.total} → ${adminAfter.data?.total}`)
  const visDetails = await Promise.all([t1, t2, t3, adminToken].map((tk) => call(tk, 'GET', `/task-flows/${visTaskId}`)))
  check('详情同口径：无关人员与管理账号 403', visDetails[0].status === 200 && visDetails[1].status === 200 && visDetails[2].status === 403 && visDetails[3].status === 403, visDetails.map((r) => r.status).join(','))

  const visTransfer = await call(t2, 'POST', `/task-flows/${visTaskId}/transfer`, { to_personnel_id: p3.id })
  check('转派后新处理人进入可见范围', visTransfer.status === 200, JSON.stringify(visTransfer.data))
  const [p3After, p2Still, adminStill] = await Promise.all([
    call(t3, 'GET', `/task-flows/${visTaskId}`),
    call(t2, 'GET', `/task-flows/${visTaskId}`),
    call(adminToken, 'GET', `/task-flows/${visTaskId}`)
  ])
  check('新处理人可见、转出者仍可见、管理仍无权', p3After.status === 200 && p2Still.status === 200 && adminStill.status === 403, [p3After.status, p2Still.status, adminStill.status].join(','))
  const visFinish = await call(t3, 'POST', `/task-flows/${visTaskId}/finish`, {})
  const adminAfterFinish = await call(adminToken, 'GET', `/task-flows/${visTaskId}`)
  check('结束后不扩大可见范围（管理仍不可见）', visFinish.status === 200 && adminAfterFinish.status === 403, [visFinish.status, adminAfterFinish.status].join(','))
} catch (e) {
  console.error('测试异常:', e)
  failures++
} finally {
  if (taskId) {
    await db.query('DELETE FROM task_flow_steps WHERE task_id = ?', [taskId])
    await db.query('DELETE FROM task_flows WHERE id = ?', [taskId])
    console.log(`已清理测试任务 #${taskId}`)
  }
  if (visTaskId) {
    await db.query('DELETE FROM task_flow_steps WHERE task_id = ?', [visTaskId])
    await db.query('DELETE FROM task_flows WHERE id = ?', [visTaskId])
    console.log(`已清理私密可见性测试任务 #${visTaskId}`)
  }
  await db.end()
}

console.log(failures === 0 ? '\nALL PASS' : `\n${failures} FAILED`)
process.exit(failures === 0 ? 0 : 1)
