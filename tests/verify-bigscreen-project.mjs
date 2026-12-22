/**
 * 可视化大屏项目弹窗改造校验（无头 Chrome + CDP）
 * 检查：所属岛屿→区域 改名（底部表头/弹窗/收入明细表头）、地图标记点击弹窗去掉预算框与项目信息、
 *       直接展示开始月至今月度收入/支出/盈利表（逐月连续、逐行与 API 对账、盈利色阶、吸底合计）、
 *       重复开合稳定、1366 视口弹窗无横溢、控制台无 error
 * 运行：node tests/verify-bigscreen-project.mjs
 * 前置：nginx 8081 提供前端 dist，后端 3000 正常
 */
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import { createRequire } from 'module'
import { spawn } from 'child_process'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')
const require = createRequire(path.join(ROOT, 'backend/'))
const jwt = require('jsonwebtoken')
const env = Object.fromEntries(
  fs.readFileSync(path.join(ROOT, 'backend/.env'), 'utf8')
    .split('\n').filter((l) => l.includes('=') && !l.trim().startsWith('#'))
    .map((l) => { const i = l.indexOf('='); return [l.slice(0, i).trim(), l.slice(i + 1).trim()] })
)
const TOKEN = jwt.sign({ id: 1, username: 'admin', role: 'admin', user_type: 'admin' }, env.JWT_SECRET, { expiresIn: '1h' })
const apiGet = async (p) => (await fetch(`http://localhost:3000/api${p}`, { headers: { Authorization: `Bearer ${TOKEN}` } })).json()
const fmtFull = (v) => (Number(v) || 0).toLocaleString('zh-CN', { maximumFractionDigits: 2 })
const BS = (await apiGet('/report/bigscreen')).data
const MARKER_PROJECTS = (BS.projects || []).filter((p) => p.lat && p.lng)
const CHROME = '/root/.cache/ms-playwright/chromium-1148/chrome-linux/chrome'
const PORT = 9352
const WEB = 'http://localhost:8081'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const SHOT_DIR = path.join(ROOT, 'tests', '.shots')
fs.mkdirSync(SHOT_DIR, { recursive: true })

const chrome = spawn(CHROME, [
  '--headless=new', `--remote-debugging-port=${PORT}`, '--no-sandbox', '--disable-gpu',
  '--hide-scrollbars', '--window-size=1600,1000', 'about:blank'
], { stdio: 'ignore' })

let failures = 0
const check = (name, ok, extra = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? '  ' + extra : ''}`)
  if (!ok) failures++
}

// 月份连续序列：start → end 逐月
const monthSeq = (start, end) => {
  const out = []
  let [y, m] = start.split('-').map(Number)
  const [ey, em] = end.split('-').map(Number)
  while (y < ey || (y === ey && m <= em)) { out.push(`${y}-${String(m).padStart(2, '0')}`); m++; if (m > 12) { m = 1; y++ } }
  return out
}

try {
  await sleep(1500)
  const targets = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()
  const page = targets.find((t) => t.type === 'page')
  const ws = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((r) => { ws.onopen = r })
  let seq = 0
  const pending = new Map()
  const consoleErrors = []
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data)
    if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id) }
    if (msg.method === 'Runtime.exceptionThrown') consoleErrors.push('exception: ' + JSON.stringify(msg.params.exceptionDetails?.exception?.description || msg.params).slice(0, 200))
    if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') consoleErrors.push('console: ' + (msg.params.args || []).map((a) => a.value || a.description || '').join(' ').slice(0, 200))
  }
  const send = (method, params = {}) => new Promise((res, rej) => {
    const id = ++seq
    pending.set(id, res)
    ws.send(JSON.stringify({ id, method, params }))
    setTimeout(() => { if (pending.has(id)) { pending.delete(id); rej(new Error('CDP timeout ' + method)) } }, 15000)
  })
  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
    if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 300))
    return r.result?.result?.value
  }
  const shot = async (file) => {
    const r = await send('Page.captureScreenshot', { format: 'png' })
    const p = path.join(SHOT_DIR, file)
    fs.writeFileSync(p, Buffer.from(r.result.data, 'base64'))
    return p
  }
  const readProjectModal = () => evaluate(`(() => {
    const modal = document.querySelector('.bs-mask.show .bs-modal:not(.bs-modal-wide)');
    if (!modal) return { open: false };
    const rows = [...modal.querySelectorAll('tbody tr')].filter(tr => !tr.querySelector('.bs-empty')).map(tr => [...tr.querySelectorAll('td')].map(td => ({ t: td.textContent.trim(), cls: td.className, col: getComputedStyle(td).color })));
    const wrap = modal.querySelector('.bs-detail-wrap');
    return {
      open: true,
      title: modal.querySelector('h2')?.textContent.trim(),
      loc: modal.querySelector('.bs-modal-loc')?.textContent.trim(),
      stats: [...modal.querySelectorAll('.bs-hstat')].map(e => e.textContent.replace(/\s+/g, ' ').trim()),
      locFit: (() => { const l = modal.querySelector('.bs-modal-loc'); return l.scrollWidth <= l.clientWidth + 1; })(),
      heads: [...modal.querySelectorAll('thead th')].map(th => th.textContent.trim()),
      rows,
      foot: [...(modal.querySelectorAll('tfoot td') || [])].map(td => ({ t: td.textContent.trim(), cls: td.className })),
      empty: !!modal.querySelector('tbody .bs-empty'),
      hasBudgetGrid: !!modal.querySelector('.bs-m-grid'),
      text: modal.textContent,
      wrapOverflow: wrap ? wrap.scrollWidth - wrap.clientWidth : -1,
      modalBottom: Math.round(modal.getBoundingClientRect().bottom),
      modalWidth: Math.round(modal.getBoundingClientRect().width)
    };
  })()`)
  const clickMarker = async (i) => {
    await evaluate(`document.querySelectorAll('.leaflet-marker-icon')[${i}].dispatchEvent(new MouseEvent('click', { bubbles: true }))`)
    await sleep(1200)
  }
  const closeModal = async () => {
    await evaluate(`[...document.querySelectorAll('.bs-mask.show .bs-close')].forEach(b => b.click())`)
    await sleep(500)
  }

  await send('Page.enable')
  await send('Runtime.enable')
  await send('Page.addScriptToEvaluateOnNewDocument', {
    source: `localStorage.setItem('token', ${JSON.stringify(TOKEN)});localStorage.setItem('userInfo', JSON.stringify({ id: 1, username: 'admin', role: 'admin', user_type: 'admin' }));`
  })
  await send('Page.navigate', { url: `${WEB}/bigscreen` })
  await sleep(4500)

  // 1) 改名：底部项目表头 区域（不再出现 所属岛屿）
  const heads = await evaluate(`[...document.querySelectorAll('.bs-col-table thead th')].map(th => th.textContent.trim())`)
  check('底部项目表头所属岛屿已改为区域', heads.includes('区域') && !heads.includes('所属岛屿'), JSON.stringify(heads))
  const markers = await evaluate(`document.querySelectorAll('.leaflet-marker-icon').length`)
  check('地图标记可点击数量与有坐标项目一致', markers === MARKER_PROJECTS.length, JSON.stringify({ markers, expect: MARKER_PROJECTS.length }))

  // 2) 点开第一个标记：预算框/项目信息移除，月度表逐行对账
  const P0 = MARKER_PROJECTS[0]
  const M0 = (await apiGet(`/report/bigscreen/project-monthly?project_id=${P0.id}`)).data
  await clickMarker(0)
  const d0 = await readProjectModal()
  const seq0 = monthSeq(M0.start_month, M0.end_month)
  const rowsOk0 = d0.rows.length === M0.rows.length && d0.rows.every((r, i) =>
    r[0].t === M0.rows[i].month && r[1].t === fmtFull(M0.rows[i].income) && r[2].t === fmtFull(M0.rows[i].cost) && r[3].t === fmtFull(M0.rows[i].profit))
  const seqOk = d0.rows.map((r) => r[0].t).join(',') === seq0.join(',')
  const signOk = d0.rows.every((r, i) => r[3].cls.includes(M0.rows[i].profit > 0 ? 'v-up' : M0.rows[i].profit < 0 ? 'v-down' : 'v-zero')) &&
    d0.rows.every((r, i) => M0.rows[i].profit === 0 ? true : r[3].col !== r[1].col)
  const footOk = d0.foot.length === 4 && d0.foot[1].t === fmtFull(M0.totals.income) && d0.foot[2].t === fmtFull(M0.totals.cost) && d0.foot[3].t === fmtFull(M0.totals.profit)
  check('项目弹窗：预算框与项目信息已移除', d0.open && !d0.hasBudgetGrid && !d0.text.includes('项目信息') && !d0.text.includes('预算'), JSON.stringify({ title: d0.title, hasBudgetGrid: d0.hasBudgetGrid }))
  check('弹窗头部：项目名/编号/区域/月份范围', d0.title === P0.project_name && d0.loc.includes(P0.project_id) && d0.loc.includes('区域：') && d0.loc.includes(`${M0.start_month} ~ ${M0.end_month}`), JSON.stringify({ title: d0.title, loc: d0.loc }))
  check('弹窗头部保留设备数/人员数计数且单行不溢', d0.stats.length === 2 && d0.stats[0] === `设备数 ${P0.equipment_count}` && d0.stats[1] === `人员数 ${P0.personnel_count}` && d0.locFit, JSON.stringify({ stats: d0.stats, expect: [P0.equipment_count, P0.personnel_count], locFit: d0.locFit }))
  check('月度表头为 月份/收入/支出/盈利 (Rp)', d0.heads.join(',') === '月份,收入 (Rp),支出 (Rp),盈利 (Rp)', JSON.stringify(d0.heads))
  check('月度行自开始月连续至当月且逐行金额/盈利与 API 对账', rowsOk0 && seqOk && d0.rows[d0.rows.length - 1][0].t === M0.end_month, JSON.stringify({ rows: d0.rows.length, expect: M0.rows.length, first: d0.rows[0]?.[0].t, last: d0.rows[d0.rows.length - 1]?.[0].t }))
  check('盈利色阶（正青绿/负玫红/零灰）与吸底合计对账', signOk && footOk, JSON.stringify({ foot: d0.foot.map((f) => f.t), totals: M0.totals }))
  check('弹窗表格无横向溢出', d0.wrapOverflow <= 0, JSON.stringify({ wrapOverflow: d0.wrapOverflow }))
  await evaluate(`(() => { const w = document.querySelector('.bs-mask.show .bs-detail-wrap'); if (w) w.scrollTop = w.scrollHeight; })()`)
  await sleep(300)
  await shot('bs-project-monthly.png')
  await closeModal()
  check('关闭项目弹窗遮罩收起', (await evaluate(`document.querySelectorAll('.bs-mask.show').length`)) === 0)

  // 3) 第二个标记（开始日期缺失回退首笔记录月）重复开合稳定
  const P1 = MARKER_PROJECTS[1] || MARKER_PROJECTS[0]
  const M1 = (await apiGet(`/report/bigscreen/project-monthly?project_id=${P1.id}`)).data
  await clickMarker(1)
  const d1 = await readProjectModal()
  const rowsOk1 = d1.rows.length === M1.rows.length && d1.rows.every((r, i) =>
    r[0].t === M1.rows[i].month && r[1].t === fmtFull(M1.rows[i].income) && r[2].t === fmtFull(M1.rows[i].cost) && r[3].t === fmtFull(M1.rows[i].profit))
  check('第二项目弹窗月度表与 API 对账（含开始日期缺失回退）', d1.open && d1.title === P1.project_name && rowsOk1 && d1.rows[0]?.[0].t === M1.start_month, JSON.stringify({ title: d1.title, rows: d1.rows.length, start: M1.start_month }))
  await closeModal()
  await clickMarker(0)
  const d0b = await readProjectModal()
  check('重复打开第一项目月度表内容稳定', d0b.rows.length === M0.rows.length && d0b.rows.every((r, i) => r[0].t === M0.rows[i].month), String(d0b.rows.length))
  await closeModal()

  // 4) 收入明细表头同步改名 区域
  await evaluate(`document.querySelectorAll('.bs-inc-card')[2].click()`)
  await sleep(1000)
  const incHeads = await evaluate(`[...document.querySelectorAll('.bs-mask.show .bs-modal-wide thead th')].map(th => th.textContent.trim())`)
  check('收入明细表头所属岛屿同步改为区域', incHeads.includes('区域') && !incHeads.includes('所属岛屿'), JSON.stringify(incHeads))
  await closeModal()

  // 5) 1366×768：弹窗不超视口、表格无横溢
  await send('Emulation.setDeviceMetricsOverride', { width: 1366, height: 768, deviceScaleFactor: 1, mobile: false })
  await sleep(900)
  await clickMarker(0)
  const dn = await readProjectModal()
  check('1366×768 项目弹窗整屏可见且表格无横溢', dn.open && dn.modalBottom <= 768 && dn.modalWidth <= 1366 && dn.wrapOverflow <= 0, JSON.stringify({ bottom: dn.modalBottom, width: dn.modalWidth, wrapOverflow: dn.wrapOverflow }))
  await shot('bs-project-1366.png')
  await closeModal()
  await send('Emulation.clearDeviceMetricsOverride')
  await sleep(700)

  check('控制台无 error', consoleErrors.length === 0, consoleErrors.slice(0, 3).join(' | '))
  console.log(failures === 0 ? 'ALL PASS' : `FAILURES: ${failures}`)
} catch (e) {
  console.log('FAIL  script error: ' + (e?.message || e))
  failures++
} finally {
  chrome.kill()
  process.exit(failures === 0 ? 0 : 1)
}