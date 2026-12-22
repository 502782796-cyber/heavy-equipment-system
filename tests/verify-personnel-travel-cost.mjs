/**
 * 人员档案费用明细差旅口径校验（无头 Chrome + CDP）
 * 背景：字典撤销机票/酒店住宿后报销归档为差旅交通费（description 带住宿起止/行程标记），
 *       人员年度费用口径须凭标记还原类型，否则审批同步的差旅费用在员工档案费用明细不可见。
 * 检查：SP202611258824（162 号田鸿）住宿/机票两行在费用明细弹窗可见、统计卡/已用/明细逐行与 API 对账、
 *       档案列表年度已用同源、控制台无 error
 * 运行：node tests/verify-personnel-travel-cost.mjs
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
const fmtInt = (v) => Number(v || 0).toLocaleString()
const PID = 190 // 工号 162 田鸿
const SUM = (await apiGet(`/personnel/${PID}/cost-summary?year=2026`)).data
const LIST = (await apiGet('/personnel?keyword=162')).data.find((p) => p.id === PID)
const CHROME = '/root/.cache/ms-playwright/chromium-1148/chrome-linux/chrome'
const PORT = 9353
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

  await send('Page.enable')
  await send('Runtime.enable')
  await send('Page.addScriptToEvaluateOnNewDocument', {
    source: `localStorage.setItem('token', ${JSON.stringify(TOKEN)});localStorage.setItem('userInfo', JSON.stringify({ id: 1, username: 'admin', role: 'admin', user_type: 'admin' }));`
  })
  await send('Page.navigate', { url: `${WEB}/personnel` })
  await sleep(4000)

  // 1) 搜索工号 162 定位田鸿（列表客户端分页 20/页，目标行可能不在首页）→ 编辑弹窗 → 查看费用明细
  const searched = await evaluate(`(() => {
    const input = document.querySelector('.pa-filter-keyword input');
    if (!input) return false;
    input.value = '162';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    const btn = [...document.querySelectorAll('button')].find(b => b.textContent.includes('搜索'));
    if (!btn) return false;
    btn.click(); return true;
  })()`)
  await sleep(1200)
  const opened = await evaluate(`(() => {
    const row = [...document.querySelectorAll('.el-table__body tr')].find(tr => tr.textContent.includes('田鸿'));
    if (!row) return false;
    const btn = [...row.querySelectorAll('button')].find(b => b.textContent.trim() === '编辑');
    if (!btn) return false;
    btn.click(); return true;
  })()`)
  await sleep(1200)
  const costOpened = await evaluate(`(() => {
    const btn = [...document.querySelectorAll('.el-dialog button')].find(b => b.textContent.includes('查看') && b.textContent.includes('费用明细'));
    if (!btn) return false;
    btn.click(); return true;
  })()`)
  await sleep(1200)
  const dlg = await evaluate(`(() => {
    const d = [...document.querySelectorAll('.el-dialog')].find(x => (x.querySelector('.el-dialog__title')?.textContent || '').startsWith('费用明细'));
    if (!d) return { open: false };
    return {
      open: true,
      title: d.querySelector('.el-dialog__title')?.textContent.trim(),
      cards: [...d.querySelectorAll('.pc-card')].map(c => ({ label: c.querySelector('.pc-card-label')?.textContent.trim(), value: c.querySelector('.pc-card-value')?.textContent.trim() })),
      used: d.querySelector('.pc-used strong')?.textContent.trim(),
      rows: [...d.querySelectorAll('.pc-table .el-table__body tr')].map(tr => [...tr.querySelectorAll('td')].map(td => td.textContent.trim()))
    };
  })()`)
  check('162 号编辑弹窗可打开费用明细弹窗', searched && opened && costOpened && dlg.open && dlg.title === '费用明细 - 田鸿', JSON.stringify({ searched, opened, costOpened, title: dlg.title }))
  const cards = dlg.cards || []
  const rows = dlg.rows || []
  const cardsOk = cards.length === 4 &&
    cards[0].value === `${SUM.flight_count}次` &&
    cards[1].value === 'Rp ' + fmtInt(SUM.flight_amount) &&
    cards[2].value === 'Rp ' + fmtInt(SUM.hotel_amount) &&
    cards[3].value === 'Rp ' + fmtInt(SUM.labor_amount)
  check('统计卡：机票次数/机票金额/酒店住宿/劳保费与 API 对账', cardsOk, JSON.stringify(cards))
  check('当前已使用与 API total_used 对账', dlg.used === 'Rp ' + fmtInt(SUM.total_used), JSON.stringify({ used: dlg.used, expect: SUM.total_used }))
  const rowsOk = rows.length === SUM.records.length && rows.every((r, i) => {
    const s = SUM.records[i]
    return r[0] === s.cost_date && r[1] === s.expense_type && r[2] === 'Rp ' + fmtInt(s.amount) && r[4] === s.created_by
  })
  const spRows = rows.filter((r) => r[4] === '审批同步:SP202611258824')
  const spOk = spRows.length === 2 &&
    spRows.some((r) => r[1] === '机票' && r[2] === 'Rp 1,000,000') &&
    spRows.some((r) => r[1] === '酒店住宿' && r[2] === 'Rp 100,000')
  check('明细逐行日期/类型/金额/来源与 API 对账', rowsOk, JSON.stringify({ rows: rows.length, expect: SUM.records.length }))
  check('SP202611258824 住宿/机票两行可见且类型还原', spOk, JSON.stringify(spRows))
  check('档案列表年度已用与费用明细同源', Number(LIST.annual_cost_used) === Number(SUM.total_used), JSON.stringify({ used: LIST.annual_cost_used, total: SUM.total_used, status: LIST.cost_status }))
  await shot('pn-cost-dialog.png')

  check('控制台无 error', consoleErrors.length === 0, consoleErrors.slice(0, 3).join(' | '))
  console.log(failures === 0 ? 'ALL PASS' : `FAILURES: ${failures}`)
} catch (e) {
  console.log('FAIL  script error: ' + (e?.message || e))
  failures++
} finally {
  chrome.kill()
  process.exit(failures === 0 ? 0 : 1)
}