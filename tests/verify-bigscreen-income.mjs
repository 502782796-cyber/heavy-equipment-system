/**
 * 可视化大屏收入总览校验（无头 Chrome + CDP）
 * 检查：左栏项目状态/岛屿分布已移除、收入总览三卡（昨日/当月/当年）金额与口径期间 chip 与 API 一致、
 *       点击金额下钻各项目收入明细（行/记录数/金额/合计逐行对账、昨日空态）、重复开合稳定、
 *       资产条告警设备卡（连续闲置>10天）计数与下钻天数/位置对账、
 *       底部状态筛选 tabs 不受影响、地图标记保留、1366/1600 视口无截断、控制台无 error
 * 运行：node tests/verify-bigscreen-income.mjs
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
// 实时口径基准：金额随结算/回款漂移，断言用「UI == API」而非硬编码快照
const apiGet = async (p) => (await fetch(`http://localhost:3000/api${p}`, { headers: { Authorization: `Bearer ${TOKEN}` } })).json()
const fmtFull = (v) => (Number(v) || 0).toLocaleString('zh-CN', { maximumFractionDigits: 2 })
const BS = (await apiGet('/report/bigscreen')).data
const STATS = BS.income_stats || {}
const DETAIL = {}
for (const k of ['yesterday', 'month', 'year']) DETAIL[k] = (await apiGet(`/report/bigscreen/income-detail?period=${k}`)).data
const PERIOD_TXT = { yesterday: STATS.yesterday_date || '', month: STATS.cur_month || '', year: String(STATS.cur_year || '') }
const LABELS = { yesterday: '昨日产值', month: '当月产值', year: '当年产值' }
const dNow = new Date()
const TODAY = `${dNow.getFullYear()}-${String(dNow.getMonth() + 1).padStart(2, '0')}-${String(dNow.getDate()).padStart(2, '0')}`
const ALERT = Number(BS.overview?.equipment?.alert_idle || 0) + Number(BS.overview?.equipment?.alert_fault || 0)
const ALERT_DETAIL = (await apiGet('/report/bigscreen/detail?type=alert')).data
const CHROME = '/root/.cache/ms-playwright/chromium-1148/chrome-linux/chrome'
const PORT = 9351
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
  await send('Page.navigate', { url: `${WEB}/bigscreen` })
  await sleep(4500)

  // 1) 左栏：项目状态/岛屿分布已移除，收入总览三卡金额/期间与 API 一致
  const layout = await evaluate(`(() => {
    const titles = [...document.querySelectorAll('.bs-col-left .bs-panel-title')].map(e => e.textContent.trim());
    const cards = [...document.querySelectorAll('.bs-inc-card')].map(c => ({
      label: c.querySelector('.bs-inc-label')?.textContent.trim(),
      period: c.querySelector('.bs-inc-period')?.textContent.trim(),
      val: c.querySelector('.bs-inc-val')?.textContent.trim(),
      valFit: (() => { const v = c.querySelector('.bs-inc-val'); return v.scrollWidth <= v.clientWidth + 1; })(),
      w: Math.round(c.getBoundingClientRect().width)
    }));
    const markers = document.querySelectorAll('.pk-marker').length;
    const ver = document.querySelector('.aside-version')?.textContent.replace(/\s+/g, ' ').trim();
    const overflow = document.documentElement.scrollWidth > window.innerWidth;
    const left = document.querySelector('.bs-col-left');
    const incPanel = document.querySelector('.bs-inc-card')?.closest('.bs-panel');
    const map = document.querySelector('.bs-col-map');
    const bar = document.querySelector('.bs-asset-bar');
    const assets = [...document.querySelectorAll('.bs-a-card')].map(c => ({
      label: c.querySelector('.bs-a-l')?.textContent.trim(),
      val: c.querySelector('.bs-a-v')?.textContent.trim(),
      alert: c.classList.contains('is-alert'),
      fit: (() => { const v = c.querySelector('.bs-a-v'); const l = c.querySelector('.bs-a-l'); return v.scrollWidth <= v.clientWidth + 1 && l.scrollWidth <= l.clientWidth + 1; })()
    }));
    return { titles, cards, markers, overflow, leftScroll: left.scrollHeight - left.clientHeight, path: location.pathname, ver,
      incBottom: Math.round(incPanel?.getBoundingClientRect().bottom || 0), mapBottom: Math.round(map?.getBoundingClientRect().bottom || 0),
      assets, assetOverflow: bar.scrollWidth > bar.clientWidth + 1 };
  })()`)
  check('大屏路由正常且左栏仅项目总览+产值总览（状态/岛屿面板已移除）',
    layout.path === '/bigscreen' && layout.titles.length === 2 && layout.titles[0].includes('项目总览') && layout.titles[1].includes('产值总览') && !layout.titles.join(',').includes('项目状态') && !layout.titles.join(',').includes('岛屿分布'),
    JSON.stringify(layout.titles))
  check('侧边栏版本号为 v1.0.6', layout.ver === 'v1.0.6 © 2026', JSON.stringify(layout.ver))
  const cardsOk = layout.cards.length === 3 && ['yesterday', 'month', 'year'].every((k, i) =>
    layout.cards[i].label === LABELS[k] && layout.cards[i].val === fmtFull(STATS[k]) + 'Rp' && layout.cards[i].period === PERIOD_TXT[k] && layout.cards[i].valFit && layout.cards[i].w > 100)
  check('三卡标签/金额/期间 chip 与 API 一致且金额无截断', cardsOk, JSON.stringify(layout.cards))
  check('地图标记保留且页面无横向溢出', layout.markers > 0 && !layout.overflow, JSON.stringify({ markers: layout.markers, overflow: layout.overflow, leftScroll: layout.leftScroll }))
  check('收入总览面板下边缘与地图下边缘对齐', Math.abs(layout.incBottom - layout.mapBottom) <= 2, JSON.stringify({ incBottom: layout.incBottom, mapBottom: layout.mapBottom }))
  check('资产条 10 卡含合并告警设备与待办任务：计数=闲置+故障与 API 一致、>0 时警示态激活、无横溢',
    layout.assets.length === 10 && layout.assets[3].label === '告警设备' && layout.assets[3].val === ALERT + '台' && layout.assets[3].alert === (ALERT > 0) && layout.assets[9].label === '待办任务' && !layout.assetOverflow && layout.assets.every(a => a.fit),
    JSON.stringify({ alert: layout.assets[3], expect: ALERT, n: layout.assets.length, bad: layout.assets.filter(a => !a.fit) }))
  await shot('bs-income.png')

  // 2) 逐卡点击下钻：弹窗行/记录数/金额/合计与 API 逐行对账（进行中项目无产值列 0）
  for (const [i, k] of ['yesterday', 'month', 'year'].entries()) {
    await evaluate(`document.querySelectorAll('.bs-inc-card')[${i}].click()`)
    await sleep(1000)
    const dlg = await evaluate(`(() => {
      const mask = [...document.querySelectorAll('.bs-mask.show')];
      const modal = mask[0]?.querySelector('.bs-modal');
      if (!modal) return { open: false };
      const rows = [...modal.querySelectorAll('tbody tr')].filter(tr => !tr.querySelector('.bs-empty')).map(tr => [...tr.querySelectorAll('td')].map(td => td.textContent.trim()));
      const zeroCells = [...modal.querySelectorAll('tbody td.c-money.v-zero')].map(td => td.textContent.trim());
      const empty = !!modal.querySelector('tbody .bs-empty');
      const foot = modal.querySelector('tfoot td.c-money')?.textContent.trim() || '';
      return {
        open: true, title: modal.querySelector('h2')?.textContent.trim(),
        heads: [...modal.querySelectorAll('thead th')].map(th => th.textContent.trim()),
        headTotal: modal.querySelector('.bs-modal-loc b')?.textContent.trim(),
        badge: modal.querySelector('.bs-modal-loc .bs-badge')?.textContent.trim(),
        period: modal.querySelector('.bs-modal-loc .num:not(.bs-badge)')?.textContent.trim(),
        rows, zeroCells, empty, foot
      };
    })()`)
    const D = DETAIL[k]
    const rowsOk = dlg.rows.length === D.rows.length && dlg.rows.every((r, ri) =>
      r[0] === D.rows[ri].project_code && r[1] === (D.rows[ri].is_platform ? '平台收入' : D.rows[ri].project_name) && r[2] === String(D.rows[ri].cnt) && r[3] === fmtFull(D.rows[ri].amount))
    const totalOk = dlg.headTotal === 'Rp ' + fmtFull(D.total) && (D.rows.length ? dlg.foot === fmtFull(D.total) : dlg.foot === '')
    const emptyOk = D.rows.length ? !dlg.empty : dlg.empty
    check(`下钻${LABELS[k]}：弹窗标题/期间/行数/逐行金额/合计与 API 对账`,
      dlg.open && dlg.title === `${LABELS[k]} · 产值明细` && dlg.heads[3] === '产值 (Rp)' && dlg.heads[4] === '趋势图' && !dlg.heads.includes('所属岛屿') && dlg.period === PERIOD_TXT[k] && dlg.badge === String(D.rows.length) && rowsOk && totalOk && emptyOk,
      JSON.stringify({ title: dlg.title, heads: dlg.heads, rows: dlg.rows.length, expect: D.rows.length, foot: dlg.foot, total: D.total, empty: dlg.empty }))
    // 周期内进行中项目全覆盖：无产值者以 0 行呈现（灰色 v-zero）
    const endTxt = k === 'yesterday' ? PERIOD_TXT.yesterday : TODAY
    const activeSubs = BS.projects.filter(p => Number(p.status) === 1 && (!p.start_date || String(p.start_date).slice(0, 10) <= endTxt))
    const coverOk = activeSubs.every(p => D.rows.some(r => r.project_code === p.project_id))
    const zeroExpect = D.rows.filter(r => Number(r.amount) === 0).length
    const zeroOk = dlg.zeroCells.length === zeroExpect && dlg.zeroCells.every(t => t === '0')
    check(`下钻${LABELS[k]}：进行中项目全覆盖(${activeSubs.length})、无产值显示0(${zeroExpect}行)`,
      coverOk && zeroOk && (k === 'yesterday' ? zeroExpect > 0 : true),
      JSON.stringify({ active: activeSubs.length, zeroRows: zeroExpect, zeroCells: dlg.zeroCells.length, missing: activeSubs.filter(p => !D.rows.some(r => r.project_code === p.project_id)).map(p => p.project_id) }))
    if (k === 'year') {
      const platN = D.rows.filter(r => r.is_platform).length
      const platRow = dlg.rows.find(r => r[1] === '平台收入')
      const noOldName = !dlg.rows.some(r => r[1] === '平台支出')
      check('平台收入合并单行展示（不再出现平台支出项目名）', platN === 1 && !!platRow && noOldName && platRow[0] === 'PLATFORM', JSON.stringify({ platN, platRow }))
      await evaluate(`(() => { const w = document.querySelector('.bs-mask.show .bs-detail-wrap'); if (w) w.scrollTop = w.scrollHeight; })()`)
      await sleep(300)
      await shot('bs-income-detail.png')
    }
    await evaluate(`[...document.querySelectorAll('.bs-mask.show .bs-close')].forEach(b => b.click())`)
    await sleep(500)
    const closed = await evaluate(`document.querySelectorAll('.bs-mask.show').length`)
    check(`关闭${LABELS[k]}弹窗遮罩收起`, closed === 0, String(closed))
  }

  // 2.5) 产值趋势：粒度随下钻的产值卡（当年→按年、当月→按月、昨日→按日可切月），弹窗内仅大图表
  const readTrend = () => evaluate(`(() => {
    const modal = document.querySelector('.bs-mask-top.show .bs-modal');
    if (!modal) return { open: false };
    const c = modal.querySelector('.bs-trend-chart canvas');
    let sig = 0;
    if (c) { const u = c.toDataURL(); for (let i = 0; i < u.length; i += 97) sig = (sig * 31 + u.charCodeAt(i)) | 0; }
    return {
      open: true, title: modal.querySelector('h2')?.textContent.trim(),
      month: modal.querySelector('.bs-month-txt')?.textContent.trim() || '',
      range: modal.querySelector('.bs-month-range')?.textContent.trim() || '',
      locs: [...modal.querySelectorAll('.bs-modal-loc > span')].map(s => s.textContent.replace(/\s+/g, ' ').trim()),
      chips: [...modal.querySelectorAll('.bs-metric-chip')].map(c => ({ t: c.textContent.trim(), on: c.classList.contains('on') })),
      canvas: modal.querySelectorAll('.bs-trend-chart canvas').length,
      cw: Math.round(c?.getBoundingClientRect().width || 0), ch: Math.round(c?.getBoundingClientRect().height || 0),
      hasTable: !!modal.querySelector('table'), monthBtns: modal.querySelectorAll('.bs-month-btn').length,
      empty: !!modal.querySelector('.bs-chart-empty'),
      prevDisabled: !!modal.querySelectorAll('.bs-month-btn')[0]?.disabled, sig
    };
  })()`)
  const openDetail = async (i) => { await evaluate(`document.querySelectorAll('.bs-inc-card')[${i}].click()`); await sleep(1000) }
  const clickView = async (code) => evaluate(`(() => {
    const tr = [...document.querySelectorAll('.bs-mask.show tbody tr')].find(t => t.querySelector('.bs-trend-btn') && t.children[0].textContent.trim() === ${JSON.stringify(code)});
    if (!tr) return false;
    tr.querySelector('.bs-trend-btn').click(); return true;
  })()`)
  const closeTop = async () => { await evaluate(`document.querySelectorAll('.bs-mask-top.show .bs-close').forEach(b => b.click())`); await sleep(500) }
  const closeMasks = async () => { await evaluate(`[...document.querySelectorAll('.bs-mask.show .bs-close')].forEach(b => b.click())`); await sleep(500) }
  // 头部三项合计（收入/支出/盈利）与接口对账 + 图表尺寸校验
  const headOk = (td, d) => td.locs?.[1] === `收入: Rp ${fmtFull(d.total)}` &&
    td.locs?.[2] === `支出: Rp ${fmtFull(d.cost_total)}` &&
    td.locs?.[3] === `盈利: Rp ${fmtFull(d.profit_total)}`
  const chartOk = (td) => td.empty ? !td.hasTable : (td.canvas >= 1 && td.cw >= 800 && td.ch >= 300 && !td.hasTable)
  // 每次打开趋势弹窗应重置为仅盈利
  const chipsDefaultOf = (td) => td.chips?.length === 3 && td.chips[0].on && !td.chips[1].on && !td.chips[2].on

  // A. 当年产值 → 按年：选多年跨度的项目，验证逐年桶与区间
  await openDetail(2)
  const yearRows = DETAIL.year.rows.filter((r) => !r.is_platform)
  let target = null, TRY = null
  for (const r of yearRows) {
    const t = (await apiGet(`/report/bigscreen/income-trend?project_id=${r.project_id}&granularity=year`)).data
    if (!TRY || t.rows.length > TRY.rows.length) { target = r; TRY = t }
    if (t.rows.length >= 2) break
  }
  await clickView(target?.project_code)
  await sleep(1400)
  const tdY = await readTrend()
  const sumOk = (d) => Math.abs(d.rows.reduce((a, r) => a + r.amount, 0) - d.total) < 0.01 &&
    Math.abs(d.rows.reduce((a, r) => a + r.cost, 0) - d.cost_total) < 0.01
  const chipsDefault = chipsDefaultOf(tdY)
  check('当年产值趋势按年：逐年桶/区间/头部合计与 API 对账，无月份切换且仅大图表',
    !!target && tdY.open && tdY.title === `${target.project_name} · 产值趋势 · 按年` &&
    tdY.locs?.[0] === `${TRY.rows.length}年` && tdY.range === `${TRY.start} ~ ${TRY.end}` &&
    headOk(tdY, TRY) && sumOk(TRY) && TRY.rows.length >= 2 &&
    chipsDefault && chartOk(tdY) && tdY.monthBtns === 0,
    JSON.stringify({ title: tdY.title, range: tdY.range, expect: `${TRY.start} ~ ${TRY.end}`, locs: tdY.locs, buckets: TRY.rows.map((r) => r.date), totals: [TRY.total, TRY.cost_total, TRY.profit_total], monthBtns: tdY.monthBtns, cw: tdY.cw, ch: tdY.ch, hasTable: tdY.hasTable }))
  await shot('bs-income-trend-year.png')
  // 口径多选：叠加收入/支出后至少保留一条，且每次切换图表都重绘（像素签名变化）
  await evaluate(`document.querySelectorAll('.bs-mask-top.show .bs-metric-chip')[1].click()`)
  await sleep(500)
  const s1 = await readTrend()
  await evaluate(`document.querySelectorAll('.bs-mask-top.show .bs-metric-chip')[2].click()`)
  await sleep(500)
  const s2 = await readTrend()
  await evaluate(`document.querySelectorAll('.bs-mask-top.show .bs-metric-chip')[0].click()`)
  await sleep(400)
  const s3 = await readTrend()
  await evaluate(`document.querySelectorAll('.bs-mask-top.show .bs-metric-chip')[1].click()`)
  await sleep(400)
  await evaluate(`document.querySelectorAll('.bs-mask-top.show .bs-metric-chip')[2].click()`)
  await sleep(400)
  const s4 = await readTrend()
  await shot('bs-income-trend-multi.png')
  check('趋势口径可多选：盈利+收入+支出叠加并重绘，至少保留一条（最后一条不可取消）',
    s1.chips.filter(c => c.on).length === 2 && s1.chips[1].on && s1.sig !== tdY.sig &&
    s2.chips.every(c => c.on) && s2.sig !== s1.sig &&
    !s3.chips[0].on && s3.chips[1].on && s3.chips[2].on &&
    s4.chips.filter(c => c.on).length === 1 && s4.chips[2].on &&
    JSON.stringify({ s1: s1.chips, s2: s2.chips, s3: s3.chips, s4: s4.chips, sig: [tdY.sig, s1.sig, s2.sig] }))
  await closeTop()
  check('关闭趋势弹窗后产值明细弹窗仍在', (await evaluate(`document.querySelectorAll('.bs-mask.show').length`)) === 1)
  await closeMasks()

  // B. 当月产值 → 按月：本年度逐月（含无收支月份补 0），可切换年份
  await openDetail(1)
  const curYear = String(STATS.cur_year)
  const monthRows = DETAIL.month.rows.filter((r) => !r.is_platform)
  // 优先选能切年份（min_year < 当前年）的项目，否则用首行（两侧年份按钮均禁用）
  let monthRow = null, TRM = null
  for (const r of monthRows) {
    const t = (await apiGet(`/report/bigscreen/income-trend?project_id=${r.project_id}&granularity=month&year=${curYear}`)).data
    if (!monthRow) { monthRow = r; TRM = t }
    if (t.min_year && t.min_year < curYear) { monthRow = r; TRM = t; break }
  }
  await clickView(monthRow.project_code)
  await sleep(1400)
  const tdM = await readTrend()
  check('当月产值趋势按月：本年度逐月桶/区间/头部合计与 API 对账，年份标签与切换按钮就位',
    tdM.open && tdM.title === `${monthRow.project_name} · 产值趋势 · 按月` &&
    tdM.month === curYear && tdM.locs?.[0] === `${TRM.rows.length}个月` && tdM.range === `${TRM.start} ~ ${TRM.end}` &&
    headOk(tdM, TRM) && sumOk(TRM) && TRM.rows.every((r) => /^\d{4}-\d{2}$/.test(r.date)) &&
    TRM.rows[TRM.rows.length - 1].date === STATS.cur_month &&
    chartOk(tdM) && tdM.monthBtns === 2 && chipsDefaultOf(tdM) &&
    tdM.prevDisabled === (String(TRM.min_year) === curYear),
    JSON.stringify({ title: tdM.title, year: tdM.month, range: tdM.range, expect: `${TRM.start} ~ ${TRM.end}`, locs: tdM.locs, buckets: TRM.rows.map((r) => r.date), totals: [TRM.total, TRM.cost_total, TRM.profit_total], monthBtns: tdM.monthBtns, minYear: TRM.min_year, prevDisabled: tdM.prevDisabled }))
  await shot('bs-income-trend-month.png')
  // 年份切换：上一年的月份桶/区间/头部合计与 API 对账，再切回当前年
  if (!tdM.prevDisabled) {
    const prevYear = String(Number(curYear) - 1)
    const TRP = (await apiGet(`/report/bigscreen/income-trend?project_id=${monthRow.project_id}&granularity=month&year=${prevYear}`)).data
    await evaluate(`document.querySelectorAll('.bs-mask-top.show .bs-month-btn')[0].click()`)
    await sleep(1500)
    const tdP = await readTrend()
    const prevAllZero = TRP.rows.every((r) => !Number(r.amount) && !Number(r.cost))
    check('按月趋势切换上一年：年份标签/区间/头部合计与 API 对账且图表重绘',
      tdP.month === prevYear && tdP.range === `${TRP.start} ~ ${TRP.end}` && tdP.locs?.[0] === `${TRP.rows.length}个月` &&
      headOk(tdP, TRP) && tdP.empty === prevAllZero && (prevAllZero || tdP.sig !== tdM.sig),
      JSON.stringify({ year: tdP.month, expect: prevYear, range: tdP.range, locs: tdP.locs, totals: [TRP.total, TRP.cost_total, TRP.profit_total], empty: tdP.empty }))
    await shot('bs-income-trend-month-prev.png')
    await evaluate(`document.querySelectorAll('.bs-mask-top.show .bs-month-btn')[1].click()`)
    await sleep(1500)
    const tdBack = await readTrend()
    check('按月趋势切回当前年：年份/区间/合计恢复且图表重绘',
      tdBack.month === curYear && tdBack.range === `${TRM.start} ~ ${TRM.end}` && headOk(tdBack, TRM) && tdBack.sig !== tdP.sig,
      JSON.stringify({ year: tdBack.month, expect: curYear, range: tdBack.range, locs: tdBack.locs }))
  }
  await closeTop()
  await closeMasks()

  // C. 昨日产值 → 按日：保留月份切换
  await openDetail(0)
  const curMonth = STATS.cur_month
  const dayRow = DETAIL.yesterday.rows.find((r) => !r.is_platform && Number(r.amount) > 0) || DETAIL.yesterday.rows.find((r) => !r.is_platform)
  const TRD = (await apiGet(`/report/bigscreen/income-daily?project_id=${dayRow.project_id}&month=${curMonth}`)).data
  await clickView(dayRow.project_code)
  await sleep(1400)
  const tdD = await readTrend()
  const dayAllZero = TRD.rows.every((r) => !Number(r.amount) && !Number(r.cost))
  check('昨日产值趋势按日：逐日桶/月份标签与头部合计与 API 对账，保留月份切换',
    tdD.open && tdD.title === `${dayRow.project_name} · 产值趋势 · 按日` &&
    tdD.locs?.[0] === `${TRD.rows.length}天` && tdD.month === curMonth &&
    tdD.range === `${TRD.min_month} ~ ${TRD.max_month}` && headOk(tdD, TRD) &&
    chartOk(tdD) && tdD.monthBtns === 2 && chipsDefaultOf(tdD) && tdD.empty === dayAllZero,
    JSON.stringify({ title: tdD.title, month: tdD.month, range: tdD.range, locs: tdD.locs, totals: [TRD.total, TRD.cost_total, TRD.profit_total], monthBtns: tdD.monthBtns, empty: tdD.empty, dayAllZero, canvas: tdD.canvas, cw: tdD.cw, ch: tdD.ch, chips: tdD.chips }))
  await shot('bs-income-trend-day.png')
  // 月份切换：上一月应重拉该月逐日数据（项目开始月为下限时直接校验下限）
  if (!tdD.prevDisabled) {
    await evaluate(`document.querySelectorAll('.bs-mask-top.show .bs-month-btn')[0].click()`)
    await sleep(1500)
    const td1 = await readTrend()
    const [py, pm] = curMonth.split('-').map(Number)
    const dPrev = new Date(py, pm - 2, 1)
    const prevMonth = `${dPrev.getFullYear()}-${String(dPrev.getMonth() + 1).padStart(2, '0')}`
    const TRP = (await apiGet(`/report/bigscreen/income-daily?project_id=${dayRow.project_id}&month=${prevMonth}`)).data
    check('产值趋势按日切换上一月：月份标签/头部合计与 API 对账且图表重绘',
      td1.month === prevMonth && td1.locs?.[0] === `${TRP.rows.length}天` && headOk(td1, TRP) &&
      (dayAllZero ? td1.empty : (td1.canvas >= 1 && td1.sig !== tdD.sig)),
      JSON.stringify({ month: td1.month, expect: prevMonth, locs: td1.locs, totals: [TRP.total, TRP.cost_total, TRP.profit_total], empty: td1.empty }))
  }
  await closeTop()
  await closeMasks()

  // 3) 告警设备卡下钻：合并闲置/故障两类 + 规则条，逐行天数/位置与 API 对账，降序与色阶正确
  await evaluate(`document.querySelectorAll('.bs-a-card')[3].click()`)
  await sleep(1200)
  const ad = await evaluate(`(() => {
    const modal = document.querySelector('.bs-mask.show .bs-modal');
    if (!modal) return { open: false };
    const rows = [...modal.querySelectorAll('tbody tr')].filter(tr => !tr.querySelector('.bs-empty')).map(tr => [...tr.querySelectorAll('td')].map(td => ({ t: td.textContent.trim(), cls: td.className, col: getComputedStyle(td).color })));
    return { open: true, title: modal.querySelector('h2')?.textContent.trim(), badge: modal.querySelector('.bs-modal-loc .bs-badge')?.textContent.trim(),
      rules: modal.querySelector('.bs-rule-bar')?.textContent.replace(/\s+/g, ' ').trim() || '',
      heads: [...modal.querySelectorAll('thead th')].map(th => th.textContent.trim()), rows };
  })()`)
  const A = ALERT_DETAIL
  const aRowsOk = ad.rows.length === A.rows.length && ad.rows.every((r, ri) => {
    const s = A.rows[ri];
    return r[0].t === s['设备编号'] && r[1].t === s['设备名称'] && r[2].t === s['型号'] && r[3].t === s['告警类型'] && r[4].t === fmtFull(s['连续天数']) && r[5].t === s['当前所在位置'];
  })
  const thr = (s) => s['告警类型'] === '闲置告警' ? 10 : 5
  const hiThr = (s) => s['告警类型'] === '闲置告警' ? 30 : 15
  const daysOk = A.rows.length > 0 && A.rows.every(s => Number(s['连续天数']) > thr(s)) &&
    A.rows.every((s, i) => i === 0 || Number(A.rows[i - 1]['连续天数']) >= Number(s['连续天数']))
  const colorOk = ad.rows.every((r, ri) => {
    const s = A.rows[ri];
    return r[4].cls.includes(Number(s['连续天数']) > hiThr(s) ? 'v-alert-hi' : 'v-alert-mid') &&
      r[4].col === (Number(s['连续天数']) > hiThr(s) ? 'rgb(244, 63, 94)' : 'rgb(245, 158, 11)') &&
      r[3].cls.includes(s['告警类型'] === '闲置告警' ? 'v-type-idle' : 'v-type-fault') &&
      r[3].col === (s['告警类型'] === '闲置告警' ? 'rgb(244, 63, 94)' : 'rgb(239, 83, 80)');
  })
  const locOk = ad.rows.every(r => r[5].t && r[5].t !== '-')
  const rulesOk = ad.rules.includes('告警规则') && ad.rules.includes('连续闲置超过 10 天') && ad.rules.includes('持续超过 5 天') && ad.rules.includes('重度') && ad.rules.includes('一般')
  const mixOk = A.rows.some(s => s['告警类型'] === '闲置告警') && A.rows.some(s => s['告警类型'] === '故障告警')
  check('告警设备下钻：合并两类+规则条提示、逐行天数/类型/位置对账、降序与色阶正确',
    ad.open && ad.title === '告警设备 · 明细' && ad.badge === String(ALERT) &&
    ad.heads.join(',') === '设备编号,设备名称,型号,告警类型,连续天数,当前所在位置' && aRowsOk && daysOk && colorOk && locOk && rulesOk && mixOk,
    JSON.stringify({ title: ad.title, rows: ad.rows.length, expect: A.rows.length, rules: ad.rules, badge: ad.badge }))
  await shot('bs-alert-detail.png')
  await evaluate(`[...document.querySelectorAll('.bs-mask.show .bs-close')].forEach(b => b.click())`)
  await sleep(500)
  const aClosed = await evaluate(`document.querySelectorAll('.bs-mask.show').length`)
  check('关闭告警设备弹窗遮罩收起', aClosed === 0, String(aClosed))

  // 4) 重复开合稳定：当年明细二次打开行内容不变
  await evaluate(`document.querySelectorAll('.bs-inc-card')[2].click()`)
  await sleep(900)
  const again = await evaluate(`[...document.querySelectorAll('.bs-mask.show tbody tr')].filter(tr => !tr.querySelector('.bs-empty')).map(tr => tr.textContent.trim())`)
  check('重复打开当年明细行内容稳定', again.length === DETAIL.year.rows.length, String(again.length))
  await evaluate(`[...document.querySelectorAll('.bs-mask.show .bs-close')].forEach(b => b.click())`)
  await sleep(400)

  // 5) 底部状态筛选 tabs 不受面板移除影响
  const tabs = await evaluate(`(() => {
    const tab = [...document.querySelectorAll('.bs-ftab')].find(e => e.textContent.trim() === '进行中');
    tab?.click();
    return !!tab;
  })()`)
  await sleep(600)
  const filtered = await evaluate(`(() => {
    const badges = [...document.querySelectorAll('.bs-col-table tbody tr .bs-badge')].map(e => e.textContent.trim());
    const all = [...document.querySelectorAll('.bs-ftab')].find(e => e.textContent.trim() === '全部');
    const n = badges.length;
    all?.click();
    return { n, uniq: [...new Set(badges)] };
  })()`)
  check('底部进行中筛选生效且可恢复全部', tabs && filtered.n > 0 && filtered.uniq.length === 1 && filtered.uniq[0] === '进行中', JSON.stringify(filtered))
  await sleep(400)

  // 6) 刷新按钮重拉后三卡仍与 API 一致
  await evaluate(`[...document.querySelectorAll('.bs-btn')].find(b => b.textContent.trim() === '刷新')?.click()`)
  await sleep(2500)
  const STATS2 = (await apiGet('/report/bigscreen')).data.income_stats || {}
  const refreshed = await evaluate(`[...document.querySelectorAll('.bs-inc-card .bs-inc-val')].map(e => e.textContent.trim())`)
  check('刷新后三卡金额与最新 API 一致', ['yesterday', 'month', 'year'].every((k, i) => refreshed[i] === fmtFull(STATS2[k]) + 'Rp'), JSON.stringify(refreshed))

  // 7) 1366×768 视口：三卡完整可见、金额不截断、无横溢
  await send('Emulation.setDeviceMetricsOverride', { width: 1366, height: 768, deviceScaleFactor: 1, mobile: false })
  await sleep(900)
  const narrow = await evaluate(`(() => {
    const left = document.querySelector('.bs-col-left').getBoundingClientRect();
    const cards = [...document.querySelectorAll('.bs-inc-card')].map(c => {
      const v = c.querySelector('.bs-inc-val');
      const r = c.getBoundingClientRect();
      return { w: Math.round(r.width), h: Math.round(r.height), bottom: Math.round(r.bottom), fit: v.scrollWidth <= v.clientWidth + 1, visible: r.width > 0 && r.height > 0 };
    });
    const col = document.querySelector('.bs-col-left');
    const incPanel = document.querySelector('.bs-inc-card')?.closest('.bs-panel');
    const map = document.querySelector('.bs-col-map');
    const bar = document.querySelector('.bs-asset-bar');
    const assets = [...document.querySelectorAll('.bs-a-card')].map(c => {
      const v = c.querySelector('.bs-a-v'); const l = c.querySelector('.bs-a-l');
      return { fit: v.scrollWidth <= v.clientWidth + 1 && l.scrollWidth <= l.clientWidth + 1,
        label: l.textContent.trim(), lw: l.scrollWidth, lc: l.clientWidth, vw: v.scrollWidth, vc: v.clientWidth, txt: v.textContent.trim() };
    });
    return { cards, leftBottom: Math.round(left.bottom), leftScroll: col.scrollHeight - col.clientHeight, overflow: document.documentElement.scrollWidth > window.innerWidth,
      incBottom: Math.round(incPanel?.getBoundingClientRect().bottom || 0), mapBottom: Math.round(map?.getBoundingClientRect().bottom || 0),
      assets, barOverflow: bar.scrollWidth > bar.clientWidth + 1 };
  })()`)
  check('1366×768 三卡整屏可见（末卡不被左栏滚动裁切）且金额无截断/无横溢',
    narrow.cards.length === 3 && narrow.cards.every(c => c.visible && c.fit && c.w > 100 && c.bottom <= narrow.leftBottom + 1) && narrow.leftScroll === 0 && !narrow.overflow,
    JSON.stringify(narrow))
  check('1366×768 收入面板下边缘仍与地图对齐', Math.abs(narrow.incBottom - narrow.mapBottom) <= 2, JSON.stringify({ incBottom: narrow.incBottom, mapBottom: narrow.mapBottom }))
  check('1366×768 资产条 10 卡标签/数值无截断且无横溢', narrow.assets.length === 10 && narrow.assets.every(a => a.fit) && !narrow.barOverflow, JSON.stringify({ n: narrow.assets.length, barOverflow: narrow.barOverflow, bad: narrow.assets.filter(a => !a.fit) }))
  await shot('bs-1366.png')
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