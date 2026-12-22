/**
 * 数据管理菜单分组校验（无头 Chrome + CDP）
 * 检查：分组含 5 个子菜单（支出明细/支出汇总/收入明细/收入汇总/统计报表）、自动展开/折叠、
 *       面包屑分组名、收起侧栏悬浮弹出、权限配置分组前缀、移动端无溢出、控制台无 error
 * 运行：node tests/verify-data-menu.mjs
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
const CHROME = '/root/.cache/ms-playwright/chromium-1148/chrome-linux/chrome'
const PORT = 9347
const WEB = 'http://localhost:8081'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const SHOT_DIR = path.join(ROOT, 'tests', '.shots')
fs.mkdirSync(SHOT_DIR, { recursive: true })
const CHILDREN = ['支出明细', '收入明细', '收支汇总', '统计报表']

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
  const mouseMove = (x, y) => send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y })

  await send('Page.enable')
  await send('Runtime.enable')
  await send('Page.addScriptToEvaluateOnNewDocument', {
    source: `localStorage.setItem('token', ${JSON.stringify(TOKEN)});localStorage.setItem('userInfo', JSON.stringify({ id: 1, username: 'admin', role: 'admin', user_type: 'admin' }));`
  })
  await send('Page.navigate', { url: `${WEB}/cost-summary` })
  await sleep(3500)

  // 1) 分组存在、进入组内页面自动展开、4 个子菜单顺序正确、当前页高亮（/cost-summary 已重定向到收支汇总）
  const group = await evaluate(`(() => {
    const titles = [...document.querySelectorAll('.nav-group-title')];
    const g = titles.find(e => e.textContent.includes('数据管理'));
    if (!g) return { ok: false, titles: titles.map(e => e.textContent.trim()) };
    const wrap = g.closest('.nav-group');
    const sub = wrap.querySelector('.nav-sub');
    const children = [...sub.querySelectorAll('.nav-sub-item')].map(e => e.textContent.trim());
    const visible = getComputedStyle(sub).display !== 'none';
    const active = sub.querySelector('.nav-sub-item.active')?.textContent.trim() || '';
    const topItems = [...document.querySelectorAll('.nav-menu > .nav-item, .nav-menu > a.nav-item')].map(e => e.textContent.trim());
    const leaked = topItems.filter(t => ${JSON.stringify(CHILDREN)}.some(c => t.includes(c)));
    const crumb = document.querySelector('.page-breadcrumb')?.textContent || '';
    return { ok: true, children, visible, active, leaked, crumb: crumb.replace(/\\s+/g, ' ').trim(), childActive: g.classList.contains('child-active') };
  })()`)
  check('数据管理分组含 4 个子菜单且顺序正确', group.ok && JSON.stringify(group.children) === JSON.stringify(CHILDREN), JSON.stringify(group))
  check('进入组内页面自动展开且当前页高亮', group.ok && group.visible && group.active === '收支汇总' && group.childActive, JSON.stringify({ visible: group.visible, active: group.active }))
  check('子菜单不再出现在顶层且面包屑含分组名', group.ok && group.leaked.length === 0 && group.crumb.includes('数据管理') && group.crumb.includes('收支汇总'), JSON.stringify({ leaked: group.leaked, crumb: group.crumb }))
  await shot('dm-menu.png')

  // 2) 分组标题点击折叠/展开
  await evaluate(`[...document.querySelectorAll('.nav-group-title')].find(e => e.textContent.includes('数据管理')).click()`)
  await sleep(500)
  const collapsed = await evaluate(`(() => {
    const sub = [...document.querySelectorAll('.nav-group')].find(e => e.textContent.includes('数据管理')).querySelector('.nav-sub');
    return getComputedStyle(sub).display === 'none';
  })()`)
  await evaluate(`[...document.querySelectorAll('.nav-group-title')].find(e => e.textContent.includes('数据管理')).click()`)
  await sleep(500)
  const reopened = await evaluate(`(() => {
    const sub = [...document.querySelectorAll('.nav-group')].find(e => e.textContent.includes('数据管理')).querySelector('.nav-sub');
    return getComputedStyle(sub).display !== 'none';
  })()`)
  check('分组标题点击折叠/展开正常', collapsed === true && reopened === true, JSON.stringify({ collapsed, reopened }))

  // 3) 点击子菜单切换路由且高亮跟随
  await evaluate(`[...document.querySelectorAll('.nav-sub-item')].find(e => e.textContent.trim() === '收支汇总').click()`)
  await sleep(2500)
  const nav = await evaluate(`(() => ({
    path: location.pathname,
    active: document.querySelector('.nav-sub-item.active')?.textContent.trim() || '',
    crumb: (document.querySelector('.page-breadcrumb')?.textContent || '').replace(/\\s+/g, ' ').trim()
  }))()`)
  check('子菜单点击跳转收支汇总且高亮/面包屑跟随', nav.path === '/summary' && nav.active === '收支汇总' && nav.crumb.includes('数据管理'), JSON.stringify(nav))

  // 4) 收起侧栏：分组悬浮弹出子菜单并可点击跳转
  await evaluate(`document.querySelector('.collapse-toggle').click()`)
  await sleep(800)
  const railRects = await evaluate(`[...document.querySelectorAll('.aside.collapsed .nav-menu div.nav-item')].map(e => { const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })`)
  let pop = null
  for (const r of railRects) {
    await mouseMove(r.x, r.y)
    await sleep(700)
    pop = await evaluate(`(() => {
      const p = [...document.querySelectorAll('.nav-group-popper')].find(e => getComputedStyle(e).display !== 'none' && e.textContent.includes('数据管理'));
      if (!p) return null;
      return { title: p.querySelector('.nav-pop-title')?.textContent.trim(), items: [...p.querySelectorAll('.nav-pop-item')].map(e => e.textContent.trim()) };
    })()`)
    if (pop) break
  }
  check('收起侧栏悬浮弹出数据管理子菜单', !!pop && JSON.stringify(pop.items) === JSON.stringify(CHILDREN), JSON.stringify(pop))
  await shot('dm-popover.png')
  if (pop) {
    await evaluate(`[...document.querySelectorAll('.nav-group-popper .nav-pop-item')].find(e => e.textContent.trim() === '统计报表').click()`)
    await sleep(2500)
    const popped = await evaluate(`location.pathname`)
    check('悬浮弹出内点击统计报表跳转正常', popped === '/report', String(popped))
  }
  await evaluate(`document.querySelector('.collapse-toggle').click()`)
  await sleep(800)

  // 5) 人员权限配置：勾选项带 数据管理 / 前缀
  await send('Page.navigate', { url: `${WEB}/personnel` })
  await sleep(3000)
  await evaluate(`[...document.querySelectorAll('button')].find(b => b.textContent.trim() === '权限')?.click()`)
  await sleep(1200)
  const perm = await evaluate(`(() => {
    const d = [...document.querySelectorAll('.el-dialog')].find(x => x.querySelector('.perm-grid'));
    if (!d) return { open: false };
    const labels = [...d.querySelectorAll('.perm-item')].map(e => e.textContent.replace(/\\s+/g, ' ').trim());
    const prefixed = labels.filter(t => t.startsWith('数据管理 /'));
    return { open: true, prefixed, count: labels.length };
  })()`)
  check('权限配置含数据管理分组前缀的 4 个子菜单', perm.open && perm.prefixed.length === 4 && CHILDREN.every(c => perm.prefixed.some(t => t.endsWith(c))), JSON.stringify(perm))
  await shot('dm-perm.png')
  await evaluate(`[...document.querySelectorAll('.el-dialog')].find(x => x.querySelector('.perm-grid'))?.querySelector('.el-dialog__headerbtn')?.click()`)
  await sleep(600)

  // 6) 移动端：无横向溢出
  await send('Page.navigate', { url: `${WEB}/summary?tab=income` })
  await sleep(2500)
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true })
  await sleep(1200)
  const mobile = await evaluate(`(() => ({ overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth }))()`)
  check('移动端无横向溢出', mobile.overflow <= 1, JSON.stringify(mobile))
  await shot('dm-mobile.png')

  const realErrors = consoleErrors.filter((e) => !/favicon|404/.test(e))
  check('控制台无 error/异常', realErrors.length === 0, realErrors.slice(0, 3).join(' | '))
  ws.close()
} catch (e) {
  failures++
  console.log('FAIL  脚本异常: ' + (e?.message || e))
} finally {
  chrome.kill()
}
console.log(failures === 0 ? 'ALL PASS' : `${failures} FAILURES`)
process.exit(failures === 0 ? 0 : 1)