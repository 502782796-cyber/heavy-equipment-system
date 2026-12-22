/**
 * 重型设备管理系统 —— 全模块 API 系统性测试（只读为主）
 *
 * 覆盖：
 *  A. 健康检查、认证与 Token 校验
 *  B. 全部 GET 接口冒烟（按模块，使用真实样本 id），校验 2xx 与响应结构
 *  C. 权限矩阵（无 token / 普通员工角色越权）
 *  D. 参数与安全边界（SQL 注入关键字、分页极值、超长文本、非法 JSON）
 *
 * 运行：node tests/system-api-test.js
 * 说明：本脚本不写入业务数据（仅认证接口会记录 last_login）。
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
const secret = env.JWT_SECRET

const adminToken = jwt.sign({ id: 1, username: 'admin', role: 'admin', user_type: 'admin' }, secret, { expiresIn: '3h' })
// 普通员工角色（personnel）——用于越权检查
const staffToken = jwt.sign({ id: 9001, username: 'staff@test', role: 'personnel', user_type: 'personnel', personnel_id: 9001 }, secret, { expiresIn: '3h' })

let pass = 0
let fail = 0
const failures = []
const warnings = []
const timings = []

const C = { g: '\x1b[32m', r: '\x1b[31m', y: '\x1b[33m', c: '\x1b[36m', d: '\x1b[2m', x: '\x1b[0m' }
function ok(cond, title, detail = '') {
  if (cond) { pass++; console.log(`  ${C.g}✓${C.x} ${title}${detail ? C.d + ' — ' + detail + C.x : ''}`) }
  else { fail++; failures.push(`${title}${detail ? ' — ' + detail : ''}`); console.log(`  ${C.r}✗${C.x} ${title}${detail ? ' — ' + detail : ''}`) }
}
function warn(text) { warnings.push(text); console.log(`  ${C.y}!${C.x} ${text}`) }
function section(t) { console.log(`\n${C.c}== ${t} ==${C.x}`) }

async function req(method, p, { token = adminToken, body, rawBody } = {}) {
  const headers = {}
  if (token) headers.Authorization = `Bearer ${token}`
  if (body !== undefined || rawBody !== undefined) headers['Content-Type'] = 'application/json'
  const t0 = Date.now()
  let res
  try {
    res = await fetch(`${BASE}${p}`, {
      method, headers,
      body: rawBody !== undefined ? rawBody : body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(20000)
    })
  } catch (e) {
    return { status: 0, error: String(e.message || e), ms: Date.now() - t0 }
  }
  const ms = Date.now() - t0
  let json = null
  const text = await res.text()
  try { json = JSON.parse(text) } catch { /* 非 JSON */ }
  return { status: res.status, json, text, ms }
}

async function main() {
  // ---------- 样本数据 ----------
  const db = await mysql.createConnection({
    host: env.DB_HOST, port: Number(env.DB_PORT), user: env.DB_USER,
    password: env.DB_PASSWORD, database: env.DB_NAME
  })
  const one = async (sql, p = []) => (await db.query(sql, p))[0][0] || {}
  const ids = {
    equipment: (await one('SELECT id FROM equipment WHERE status IS NOT NULL ORDER BY id DESC LIMIT 1')).id,
    equipmentType: (await one('SELECT id FROM equipment_types LIMIT 1')).id,
    project: (await one('SELECT id FROM projects WHERE parent_id IS NOT NULL LIMIT 1')).id || (await one('SELECT id FROM projects LIMIT 1')).id,
    personnel: (await one('SELECT id FROM personnel WHERE status = 1 LIMIT 1')).id || (await one('SELECT id FROM personnel LIMIT 1')).id,
    contract: (await one('SELECT id FROM contracts LIMIT 1')).id,
    cost: (await one('SELECT id FROM cost_records ORDER BY id DESC LIMIT 1')).id,
    income: (await one('SELECT id FROM income_records ORDER BY id DESC LIMIT 1')).id,
    flow: (await one('SELECT id FROM approval_flows LIMIT 1')).id,
    approvalRequest: (await one('SELECT id FROM approval_requests LIMIT 1')).id,
    log: (await one('SELECT id FROM operation_logs LIMIT 1')).id,
    material: (await one('SELECT id FROM materials LIMIT 1')).id,
    inbound: (await one('SELECT id FROM inventory_inbound LIMIT 1')).id,
    outbound: (await one('SELECT id FROM inventory_outbound LIMIT 1')).id,
    upload: (() => {
      const dir = path.join(ROOT, 'backend/uploads')
      const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => !f.startsWith('.')) : []
      return files[0]
    })()
  }
  await db.end()
  console.log(`${C.d}样本 id：${JSON.stringify(ids)}${C.x}`)

  // ---------- A. 健康检查与认证 ----------
  section('A. 健康检查与认证')
  const health = await req('GET', '/health', { token: null })
  ok(health.status === 200 && health.json?.status === 'ok', '/api/health 健康检查', `HTTP ${health.status}`)

  const me = await req('GET', '/auth/me')
  ok(me.status === 200 && me.json?.data?.username === 'admin', '/auth/me 返回当前管理员信息', `HTTP ${me.status}`)

  const noToken = await req('GET', '/auth/me', { token: null })
  ok(noToken.status === 401, '未携带 token 访问受保护接口 → 401', `HTTP ${noToken.status}`)

  const badToken = await req('GET', '/auth/me', { token: 'eyJhbGciOiJIUzI1NiJ9.bad.payload' })
  ok(badToken.status === 401, '伪造 token 被拒绝 → 401', `HTTP ${badToken.status}`)

  const emptyLogin = await req('POST', '/auth/login', { token: null, body: {} })
  ok(emptyLogin.status === 400, '空账号密码登录 → 400', emptyLogin.json?.error || '')

  const wrongLogin = await req('POST', '/auth/login', { token: null, body: { username: 'admin', password: 'definitely-wrong-pwd' } })
  ok([400, 401].includes(wrongLogin.status), '错误密码登录被拒绝', `HTTP ${wrongLogin.status} ${wrongLogin.json?.error || ''}`)

  const meStaff = await req('GET', '/auth/me', { token: staffToken })
  ok(meStaff.status === 403 || meStaff.status === 200, '普通员工 /auth/me 正常响应（账号不存在时 403）', `HTTP ${meStaff.status}`)

  // ---------- B. 全模块 GET 接口冒烟 ----------
  section('B. 全模块 GET 接口冒烟')
  const GETS = [
    // 设备
    ['设备-类型列表', '/equipment/types'],
    ['设备-统计', '/equipment/stats/status'],
    ['设备-列表', '/equipment?page=1&page_size=5'],
    ['设备-详情', `/equipment/${ids.equipment}`],
    ['设备-明细详情', `/equipment/detail/${ids.equipment}`],
    // 项目
    ['项目-列表', '/project?page=1&page_size=5'],
    ['项目-设备类型', '/project/equipment-types'],
    ['项目-子项目', '/project/sub-projects'],
    ['项目-可用设备', '/project/available/equipment?project_id=' + ids.project],
    ['项目-详情', `/project/${ids.project}`],
    ['项目-项目设备', `/project/${ids.project}/equipment`],
    ['项目-可用人员', `/project/available/personnel?project_id=${ids.project}`],
    ['项目-项目人员', `/project/${ids.project}/personnel`],
    // 人员
    ['人员-列表', '/personnel?page=1&page_size=5'],
    ['人员-在职列表', '/personnel/active'],
    ['人员-详情', `/personnel/${ids.personnel}`],
    ['人员-菜单权限', `/personnel/${ids.personnel}/menu-permissions`],
    // 使用记录
    ['使用-列表', '/usage?page=1&page_size=5'],
    ['使用-在场', '/usage/active'],
    // 结算
    ['结算-项目列表', '/settlement/projects'],
    ['结算-设备列表', `/settlement/equipment?project_id=${ids.project}&date=2026-11-01`],
    ['结算-项目模式', `/settlement/project-mode?project_id=${ids.project}`],
    ['结算-已提交日期', `/settlement/submitted-dates?project_id=${ids.project}`],
    ['结算-月度汇总', `/settlement/monthly-summary?project_id=${ids.project}&year=2026&month=11`],
    // 费用
    ['费用-列表', '/cost?page=1&page_size=5'],
    ['费用-详情', `/cost/${ids.cost}`],
    ['费用-汇总统计', '/cost/stats/summary'],
    ['费用-按项目统计', '/cost/stats/by-project'],
    // 收入
    ['收入-列表', '/income?page=1&page_size=5'],
    ['收入-详情', `/income/${ids.income}`],
    ['收入-汇总统计', '/income/stats/summary'],
    ['收入-按项目统计', '/income/stats/by-project'],
    // 合同
    ['合同-列表', '/contract?page=1&page_size=5'],
    ['合同-下拉选项', '/contract/options'],
    ['合同-详情', `/contract/${ids.contract}`],
    // 报表
    ['报表-项目利润', '/report/project-profit'],
    ['报表-项目设备明细', `/report/project-equipment-detail?project_id=${ids.project}&year=2026&month=11`],
    ['报表-项目每日明细', `/report/project-daily-detail?project_id=${ids.project}&year=2026&month=11`],
    ['报表-项目每日矩阵', '/report/project-daily-matrix?year=2026&month=11'],
    ['报表-仪表盘', '/report/dashboard'],
    ['报表-大屏', '/report/bigscreen'],
    ['报表-大屏下钻', '/report/bigscreen/detail?type=using'],
    // 操作日志
    ['日志-列表', '/logs?page=1&page_size=5'],
    ['日志-详情', `/logs/${ids.log}`],
    ['日志-汇总', '/logs/stats/summary'],
    // 审批
    ['审批-流程列表', '/approval/flows'],
    ['审批-按类型取流程', '/approval/flows/type/expense_reimburse'],
    ['审批-申请列表', '/approval/requests?page=1&page_size=5'],
    ['审批-待我审批', '/approval/requests/pending'],
    ['审批-我发起的', '/approval/requests/my'],
    ['审批-抄送我的', '/approval/requests/cc'],
    ['审批-申请详情', `/approval/requests/${ids.approvalRequest}`],
    ['审批-可选审批人', '/approval/settings/available-approvers'],
    ['审批-流程审批人配置', `/approval/settings/approvers/${ids.flow}`],
    ['审批-全部审批人', '/approval/settings/all-approvers'],
    ['审批-流程抄送配置', `/approval/settings/cc/${ids.flow}`],
    ['审批-全部抄送', '/approval/settings/all-cc'],
    ['审批-统计', '/approval/stats'],
    ['审批-待办数量', '/approval/stats/pending-count'],
    ['审批-抄送未读数量', '/approval/stats/cc-unread-count'],
    // 设备日历 / 折旧
    ['设备日历-月度', `/equipment-calendar/equipment/${ids.equipment}/calendar/2026-11`],
    ['设备日历-折旧汇总', '/equipment-calendar/depreciation-summary/2026-11'],
    // 人员日历
    ['人员日历-月度', `/personnel-calendar/personnel/${ids.personnel}/calendar/2026-11`],
    // 请假
    ['请假-我的额度', '/leave/my-balance'],
    ['请假-记录', '/leave/records?page=1&page_size=5'],
    ['请假-额度批量', `/leave/balance/batch?ids=${ids.personnel}`],
    ['请假-个人额度', `/leave/balance/${ids.personnel}`],
    // 定时任务
    ['定时任务-列表', '/scheduled-tasks'],
    ['定时任务-cron预览', '/scheduled-tasks/cron-preview?expression=0%200%201%20*%20*'],
    ['定时任务-执行日志', '/scheduled-tasks/logs?page=1&page_size=5'],
    // 字典
    ['字典-类型列表', '/dicts/types'],
    ['字典-全部选项', '/dicts/options'],
    ['字典-仓库项', '/dicts/warehouse/items'],
    // 物料管理
    ['物料-物料列表', '/inventory/materials?page=1&page_size=5'],
    ['物料-物料选项', '/inventory/materials/options'],
    ['物料-分仓库存', `/inventory/materials/${ids.material}/stocks`],
    ['物料-物料流水', `/inventory/materials/${ids.material}/logs`],
    ['物料-供应商列表', '/inventory/suppliers?page=1&page_size=5'],
    ['物料-供应商选项', '/inventory/suppliers/options'],
    ['物料-入库单列表', '/inventory/inbound?page=1&page_size=5'],
    ['物料-入库单详情', `/inventory/inbound/${ids.inbound}`],
    ['物料-出库单列表', '/inventory/outbound?page=1&page_size=5'],
    ['物料-出库单详情', `/inventory/outbound/${ids.outbound}`],
    ['物料-统计', '/inventory/summary'],
    // 上传
    ['上传-文件信息', `/upload/info/${ids.upload || 'none.txt'}`]
  ]

  let slow = []
  for (const [name, p] of GETS) {
    const r = await req('GET', p)
    timings.push({ name, path: p, status: r.status, ms: r.ms })
    if (r.ms > 1500) slow.push(`${name} ${r.ms}ms`)
    if (r.status >= 200 && r.status < 300) {
      pass++
      console.log(`  ${C.g}✓${C.x} ${name} ${C.d}HTTP ${r.status} ${r.ms}ms${C.x}`)
    } else if (r.status === 400 || r.status === 404) {
      warn(`${name} → HTTP ${r.status}（${r.json?.error || r.json?.message || '无提示'}），可能缺必填参数或样本数据不存在`)
    } else {
      ok(false, `${name} 接口异常`, `HTTP ${r.status} ${r.json?.error || r.text?.slice(0, 120) || ''}`)
    }
    // 结构检查：列表接口应返回数组（字典 /dicts/options 返回按类型分组的对象，跳过）
    if (r.status === 200 && !p.startsWith('/dicts/options') && (p.includes('page=') || p.endsWith('/options') || p.endsWith('/types'))) {
      const body = r.json || {}
      const hasArray = Array.isArray(body.data) || Array.isArray(body) || Array.isArray(body.data?.list)
      if (!hasArray) warn(`${name} 返回结构非预期（未找到数组）: ${JSON.stringify(body).slice(0, 100)}`)
    }
  }
  if (slow.length) warn(`慢接口（>1.5s）：${slow.join('；')}`)

  // ---------- C. 权限矩阵 ----------
  section('C. 权限矩阵（未登录 / 普通员工越权）')
  const WRITE_PROBES = [
    ['POST', '/equipment', {}],
    ['POST', '/project/parent', {}],
    ['POST', '/personnel', {}],
    ['POST', '/cost', {}],
    ['POST', '/income', {}],
    ['POST', '/contract', {}],
    ['POST', '/inventory/materials', {}]
  ]
  for (const [m, p, body] of WRITE_PROBES) {
    const noAuth = await req(m, p, { token: null, body })
    ok(noAuth.status === 401, `${m} ${p} 未登录 → 401`, `HTTP ${noAuth.status}`)
    const asStaff = await req(m, p, { token: staffToken, body })
    ok([401, 403].includes(asStaff.status), `${m} ${p} 普通员工 → 403`, `HTTP ${asStaff.status}`)
  }

  const staffReadSensitive = await req('GET', '/approval/settings/all-approvers', { token: staffToken })
  ok([200, 401, 403].includes(staffReadSensitive.status), '普通员工读取审批配置不报 5xx', `HTTP ${staffReadSensitive.status}`)

  // ---------- D. 参数与安全边界 ----------
  section('D. 参数与安全边界')
  const inj = await req('GET', "/inventory/materials?page=1&page_size=5&keyword=" + encodeURIComponent("' OR 1=1 -- "))
  ok(inj.status === 200 && Array.isArray(inj.json?.data), 'SQL 注入关键字不会造成 5xx（参数化查询生效）', `HTTP ${inj.status}，返回 ${inj.json?.data?.length ?? 0} 条`)

  const inj2 = await req('GET', '/personnel?page=1&page_size=5&keyword=' + encodeURIComponent("%' UNION SELECT * FROM users -- "))
  ok(inj2.status !== 500, 'UNION 注入尝试未触发服务器错误', `HTTP ${inj2.status}`)

  const bigPage = await req('GET', '/personnel?page=1&page_size=99999')
  ok(bigPage.status === 200 && (bigPage.json?.data?.length ?? 0) <= 200, '超大 page_size 被限制在 200 以内', `返回 ${bigPage.json?.data?.length} 条`)

  const negPage = await req('GET', '/personnel?page=-5&page_size=5')
  ok(negPage.status === 200, '负数页码被纠正而不是报错', `HTTP ${negPage.status}`)

  const longKw = await req('GET', '/equipment?page=1&page_size=5&keyword=' + 'A'.repeat(5000))
  ok(longKw.status < 500, '超长关键词不导致 5xx', `HTTP ${longKw.status}`)

  const badJson = await req('POST', '/equipment', { rawBody: '{bad json' })
  ok(badJson.status >= 400 && badJson.status < 500, '非法 JSON 请求体返回 4xx', `HTTP ${badJson.status}`)

  const notFound = await req('GET', '/equipment/99999999')
  ok([404, 400].includes(notFound.status), '访问不存在的设备返回 404/400', `HTTP ${notFound.status}`)

  const wrongMethod = await req('DELETE', '/report/dashboard')
  ok([404, 405].includes(wrongMethod.status), '不支持的方法返回 404/405', `HTTP ${wrongMethod.status}`)

  const htmlHeader = await req('GET', '/personnel?page=1&page_size=5&keyword=' + encodeURIComponent('<script>alert(1)</script>'))
  ok(htmlHeader.status === 200, 'XSS 关键字查询正常返回（由前端转义负责）', `HTTP ${htmlHeader.status}`)

  // ---------- 汇总 ----------
  section('结果汇总')
  console.log(`  通过 ${pass} 项，失败 ${fail} 项，警告 ${warnings.length} 项`)
  console.log(`  接口平均响应 ${Math.round(timings.reduce((s, t) => s + t.ms, 0) / Math.max(1, timings.length))}ms，最慢：`)
  timings.sort((a, b) => b.ms - a.ms).slice(0, 5).forEach((t) => console.log(`    ${t.ms}ms  ${t.name} (${t.path})`))
  if (failures.length) {
    console.log(`\n  ${C.r}失败明细：${C.x}`)
    failures.forEach((f) => console.log(`   - ${f}`))
  }
  if (warnings.length) {
    console.log(`\n  ${C.y}警告明细：${C.x}`)
    warnings.forEach((w) => console.log(`   - ${w}`))
  }
  process.exit(fail > 0 ? 1 : 0)
}

main().catch((e) => { console.error('测试执行异常：', e); process.exit(1) })
