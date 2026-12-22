/**
 * 重型设备管理系统 —— 前端全页面系统性检查（无头 Chrome + CDP）
 *
 * 检查项：
 *  1. 20 个业务路由是否正常渲染（无白屏、有实际内容）
 *  2. 运行期 JS 异常 / console.error / 接口 4xx-5xx
 *  3. 页面级横向溢出（document 宽度超出视口）
 *  4. 关键页面表格/卡片数据是否加载
 *  5. 中 / 英 / 印尼三语切换后界面是否实际翻译
 *
 * 运行：node tests/system-ui-test.js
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
const WEB = 'http://localhost:8081'
const TOKEN = jwt.sign({ id: 1, username: 'admin', role: 'admin', user_type: 'admin' }, env.JWT_SECRET, { expiresIn: '2h' })
const CHROME = '/root/.cache/ms-playwright/chromium-1148/chrome-linux/chrome'
const PORT = 9333
const PROFILE = '/tmp/cdp-ui-test'

const PAGES = [
  ['仪表盘', '/dashboard'],
  ['可视化大屏', '/bigscreen'],
  ['设备管理', '/equipment'],
  ['项目管理', '/project'],
  ['人员管理', '/personnel'],
  ['结算管理', '/settlement'],
  ['合同管理', '/contracts'],
  ['物料档案', '/inventory/materials'],
  ['入库管理', '/inventory/inbound'],
  ['出库管理', '/inventory/outbound'],
  ['供应商管理', '/inventory/suppliers'],
  ['费用管理', '/cost'],
  ['收入管理', '/income'],
  ['回款管理', '/repayment'],
  ['统计报表', '/report'],
  ['操作日志', '/logs'],
  ['定时任务', '/scheduled-tasks'],
  ['字典管理', '/dicts'],
  ['审批管理', '/approval'],
  ['设备日历', '/equipment-calendar'],
  ['登录页', '/login', true],
  ['无权限页', '/no-permission']
]

const C = { g: '\x1b[32m', r: '\x1b[31m', y: '\x1b[33m', c: '\x1b[36m', d: '\x1b[2m', x: '\x1b[0m' }
let pass = 0
let fail = 0
const failures = []
const warnList = []
const ok = (cond, title, detail = '') => {
  if (cond) { pass++; console.log(`  ${C.g}✓${C.x} ${title}${detail ? C.d + ' — ' + detail + C.x : ''}`) }
  else { fail++; failures.push(`${title}${detail ? ' — ' + detail : ''}`); console.log(`  ${C.r}✗${C.x} ${title}${detail ? ' — ' + detail : ''}`) }
}
const warn = (t) => { warnList.push(t); console.log(`  ${C.y}!${C.x} ${t}`) }
const section = (t) => console.log(`\n${C.c}== ${t} ==${C.x}`)

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

class CDP {
  constructor(ws) {
    this.ws = ws
    this.id = 0
    this.pending = new Map()
    this.handlers = []
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data)
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id)
        this.pending.delete(msg.id)
        msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result)
      } else if (msg.method) {
        this.handlers.forEach((h) => h(msg))
      }
    })
  }
  send(method, params = {}, sessionId) {
    const id = ++this.id
    const payload = { id, method, params }
    if (sessionId) payload.sessionId = sessionId
    this.ws.send(JSON.stringify(payload))
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject })
      setTimeout(() => {
        if (this.pending.has(id)) { this.pending.delete(id); reject(new Error(`CDP timeout: ${method}`)) }
      }, 30000)
    })
  }
  on(fn) { this.handlers.push(fn) }
}

async function launch() {
  fs.rmSync(PROFILE, { recursive: true, force: true })
  const proc = spawn(CHROME, [
    '--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROFILE}`,
    '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage', '--window-size=1920,1080',
    '--force-device-scale-factor=1', 'about:blank'
  ], { stdio: 'ignore', detached: true })
  proc.unref()
  for (let i = 0; i < 40; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${PORT}/json/version`)
      const j = await r.json()
      if (j.webSocketDebuggerUrl) return { proc, wsUrl: j.webSocketDebuggerUrl }
    } catch { /* retry */ }
    await sleep(250)
  }
  throw new Error('Chrome 启动失败')
}

async function main() {
  const { proc, wsUrl } = await launch()
  const ws = new WebSocket(wsUrl)
  await new Promise((res, rej) => { ws.addEventListener('open', res); ws.addEventListener('error', rej) })
  const cdp = new CDP(ws)

  const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' })
  const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true })
  const S = sessionId

  const errors = []
  cdp.on((msg) => {
    if (msg.sessionId !== S) return
    if (msg.method === 'Runtime.exceptionThrown') {
      const d = msg.params.exceptionDetails
      errors.push(`JS异常: ${d.exception?.description || d.text}`)
    }
    if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
      errors.push('console.error: ' + msg.params.args.map((a) => a.value ?? a.description ?? '').join(' '))
    }
    if (msg.method === 'Network.responseReceived') {
      const r = msg.params.response
      if (r.status >= 400 && !r.url.includes('favicon')) errors.push(`HTTP ${r.status} ${r.url.replace(WEB, '')}`)
    }
    if (msg.method === 'Network.loadingFailed' && !msg.params.errorText.includes('ERR_ABORTED')) {
      errors.push(`请求失败: ${msg.params.errorText}`)
    }
  })

  await cdp.send('Page.enable', {}, S)
  await cdp.send('Runtime.enable', {}, S)
  await cdp.send('Network.enable', {}, S)

  const inject = `
    localStorage.setItem('token', ${JSON.stringify(TOKEN)});
    localStorage.setItem('userInfo', JSON.stringify({ id: 1, username: 'admin', role: 'admin', user_type: 'admin' }));
  `
  await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: inject }, S)

  const evaluate = async (expr) => {
    const r = await cdp.send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }, S)
    return r.result?.value
  }

  const goto = async (url, wait = 2200) => {
    errors.length = 0
    await cdp.send('Page.navigate', { url }, S)
    await sleep(wait)
  }

  const probe = `(() => {
    const de = document.documentElement, b = document.body;
    const txt = (b.innerText || '');
    const overs = [...document.querySelectorAll('*')].filter(el => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.right > de.clientWidth + 2 && getComputedStyle(el).position !== 'fixed'
        && !el.closest('.el-table__body-wrapper') && !el.closest('.el-scrollbar__wrap');
    }).slice(0, 3).map(el => el.className && String(el.className).slice(0, 40));
    return {
      path: location.pathname,
      textLen: txt.length,
      cjk: (txt.match(/[\\u4e00-\\u9fa5]/g) || []).length,
      docW: de.scrollWidth, clientW: de.clientWidth,
      overflow: de.scrollWidth > de.clientWidth + 1,
      overflowEls: overs,
      rows: document.querySelectorAll('.el-table__row').length,
      cards: document.querySelectorAll('.el-card').length,
      emptyText: document.querySelectorAll('.el-table__empty-text').length,
      errMsg: [...document.querySelectorAll('.el-message--error')].map(e => e.innerText).join(' | '),
      dialogs: document.querySelectorAll('.el-dialog').length,
      hasLogin: !!document.querySelector('input[type=password]')
    };
  })()`

  section('1. 页面渲染与运行期错误')
  const stats = {}
  for (const [name, route, isLogin] of PAGES) {
    if (isLogin) {
      // 登录页需要清掉注入的 token，否则会被守卫重定向
      await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: `localStorage.removeItem('token'); localStorage.removeItem('userInfo');` }, S)
    }
    await goto(WEB + route, route === '/bigscreen' ? 3500 : 2400)
    const info = await evaluate(probe)
    stats[route] = info
    const realErrors = errors.filter((e) => !e.includes('401') || !isLogin)
    const title = `${name} ${route}`
    if (!info) { ok(false, title, '页面未响应'); continue }
    const rendered = isLogin ? info.hasLogin : info.textLen > 60
    ok(rendered, `${title} 渲染`, `文本 ${info.textLen} 字，表格 ${info.rows} 行，卡片 ${info.cards} 个`)
    ok(realErrors.length === 0, `${title} 无运行期错误`, realErrors.slice(0, 3).join(' / '))
    if (info.overflow) warn(`${title} 出现页面级横向溢出：doc ${info.docW} > 视口 ${info.clientW}，元素 ${JSON.stringify(info.overflowEls)}`)
    if (info.errMsg) warn(`${title} 显示错误提示：${info.errMsg.slice(0, 120)}`)
    if (isLogin) {
      await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: inject }, S)
    }
  }

  section('2. 关键页面数据加载')
  const dataExpect = [
    ['/equipment', (i) => i.rows > 0, '设备列表有数据行'],
    ['/personnel', (i) => i.rows > 0, '人员列表有数据行'],
    ['/inventory/materials', (i) => i.rows > 0, '物料列表有数据行'],
    ['/cost', (i) => i.rows > 0, '费用列表有数据行'],
    ['/approval', (i) => i.rows > 0 || i.cards > 0, '审批页有内容'],
    ['/dashboard', (i) => i.textLen > 200, '仪表盘有内容']
  ]
  for (const [route, fn, desc] of dataExpect) {
    const info = stats[route]
    ok(!!info && fn(info), desc, info ? `表格 ${info.rows} 行` : '无数据')
  }

  section('3. 三语切换')
  // 通过真实 UI 切换语言：.locale-trigger → 下拉项
  const switchLang = async (label) => {
    await evaluate(`document.querySelector('.locale-trigger')?.click()`)
    await sleep(400)
    const clicked = await evaluate(`(() => {
      const items = [...document.querySelectorAll('.el-dropdown-menu__item')].filter(e => e.offsetParent !== null);
      const target = items.find(e => e.innerText.trim() === ${JSON.stringify(label)});
      if (target) { target.click(); return true; }
      return items.map(e => e.innerText.trim()).join('|');
    })()`)
    await sleep(1200)
    return { clicked, info: await evaluate(probe) }
  }

  await goto(WEB + '/equipment', 2600)
  const zhInfo = await evaluate(probe)
  const en = await switchLang('English')
  if (en.clicked !== true) warn(`英文语言项未找到，实际下拉项：${en.clicked}`)
  ok(en.clicked === true, '语言下拉可切换到 English', `CJK 字符 ${zhInfo.cjk} → ${en.info.cjk}`)
  ok(en.info.cjk < zhInfo.cjk * 0.6, '英文界面已实际翻译（中文字符显著减少）', `${zhInfo.cjk} → ${en.info.cjk}`)
  ok(!en.info.overflow, '英文界面无页面级横向溢出', `doc ${en.info.docW} / 视口 ${en.info.clientW}`)

  const idL = await switchLang('Bahasa Indonesia')
  ok(idL.clicked === true, '语言下拉可切换到 Bahasa Indonesia', `CJK 字符 ${en.info.cjk} → ${idL.info.cjk}`)
  ok(!idL.info.overflow, '印尼语界面无页面级横向溢出', `doc ${idL.info.docW} / 视口 ${idL.info.clientW}`)

  // 关键页在英文下复核
  for (const route of ['/inventory/materials', '/cost', '/approval']) {
    await goto(WEB + route, 2400)
    const info = await evaluate(probe)
    const errs = errors.slice(0, 2)
    ok(!info.overflow, `英文界面 ${route} 无横向溢出`, `doc ${info.docW} / 视口 ${info.clientW}`)
    ok(errs.length === 0, `英文界面 ${route} 无运行期错误`, errs.join(' / '))
  }

  // 切回中文
  const zh = await switchLang('中文')
  ok(zh.clicked === true, '可切回中文')

  section('结果汇总')
  console.log(`  通过 ${pass} 项，失败 ${fail} 项，警告 ${warnList.length} 项`)
  if (failures.length) {
    console.log(`\n  ${C.r}失败明细：${C.x}`)
    failures.forEach((f) => console.log(`   - ${f}`))
  }
  if (warnList.length) {
    console.log(`\n  ${C.y}警告明细：${C.x}`)
    warnList.forEach((w) => console.log(`   - ${w}`))
  }

  ws.close()
  try { process.kill(-proc.pid, 'SIGKILL') } catch { try { proc.kill('SIGKILL') } catch { /* ignore */ } }
  fs.rmSync(PROFILE, { recursive: true, force: true })
  process.exit(fail > 0 ? 1 : 0)
}

main().catch((e) => { console.error('UI 测试执行异常：', e); process.exit(1) })
