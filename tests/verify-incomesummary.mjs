/**
 * 收入汇总页校验（无头 Chrome + CDP）
 * 检查：菜单/路由注册、收入看板（总收入/回款双柱图高度/下钻标记与 API 逐月一致、累计回款走势 SVG、设备构成环图/图例/分组清单）、
 *       零溢出、视图切换与图表渲染、双视图导出回读、月度收入明细下钻弹窗、项目筛选口径、移动端、控制台
 * 运行：node tests/verify-incomesummary.mjs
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
// 实时口径基准：金额随日历/结算漂移，断言用「UI == API」而非硬编码快照
const apiGet = async (p) => (await fetch(`http://localhost:3000/api${p}`, { headers: { Authorization: `Bearer ${TOKEN}` } })).json()
const fmt = (n) => Math.round(Number(n) || 0).toLocaleString('zh-CN')
const fmtRp = (v) => { const n = Math.round(Number(v) || 0); return n === 0 ? '-' : n < 0 ? `-Rp ${fmt(Math.abs(n))}` : `Rp ${fmt(n)}` }
const INC_ALL = (await apiGet('/report/income-summary?year=2026')).data
const INC_ITSS = (await apiGet('/report/income-summary?year=2026&project_id=11')).data
const monthLabel = (m) => `${m}月`
const rateOf = (d) => d.totals.grand_actual > 0 ? `${Math.round((Number(d.totals.received) || 0) / d.totals.grand_actual * 100)}%` : '-'
// 与页面同口径：柱高百分比（最小 2%）、紧凑刻度缩写、类型台数聚合
const chartMaxOf = (d) => Math.max(0, ...d.totals.monthly_received.map(v => Math.abs(Number(v) || 0)), ...d.totals.monthly_actual.map(v => Math.abs(Number(v) || 0)))
const barPctOf = (v, max) => (max > 0 ? Math.max(2, Math.round((Math.abs(Number(v) || 0) / max) * 100)) : 0)
const fmtCompact = (v) => { const n = Number(v) || 0; const a = Math.abs(n); const s = n < 0 ? '-' : ''; if (a >= 1e9) return `${s}${(a / 1e9).toFixed(1)}B`; if (a >= 1e6) return `${s}${Math.round(a / 1e6)}M`; if (a >= 1e3) return `${s}${Math.round(a / 1e3)}K`; return `${s}${Math.round(a)}` }
const typeMixOf = (d) => {
  const map = new Map()
  for (const g of d.equipment_groups) map.set(g.type_name || '未分类', (map.get(g.type_name || '未分类') || 0) + (Number(g.count) || 0))
  const total = d.equipment_groups.reduce((a, g) => a + (Number(g.count) || 0), 0) || 1
  return [...map.entries()].map(([key, count]) => ({ key, count, pct: Math.round((count / total) * 100) })).sort((a, b) => b.count - a.count)
}
const CHROME = '/root/.cache/ms-playwright/chromium-1148/chrome-linux/chrome'
const PORT = 9346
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
  await send('Page.navigate', { url: `${WEB}/summary?tab=income` })
  await sleep(4000)

  // 1) 菜单注册 + 页面加载：左侧菜单含收支汇总，收入域子视图筛选行 + 视图切换器同行
  const layout = await evaluate(`(() => {
    const menu = (document.querySelector('.nav-menu')?.textContent || '').includes('收支汇总');
    const sw = document.querySelector('.summary-page .view-switch');
    const form = document.querySelector('.summary-page .filter-form');
    if (!sw || !form) return { ok: false, menu };
    const a = sw.getBoundingClientRect(), b = form.getBoundingClientRect();
    return { ok: true, menu, sameRow: Math.abs((a.top + a.height / 2) - (b.top + b.height / 2)) < 12, right: a.left >= b.right - 2, items: sw.querySelectorAll('.view-switch-item').length, labels: [...sw.querySelectorAll('.view-switch-item')].map(b => b.textContent.trim()), path: location.pathname, domain: document.querySelector('.domain-switch-thumb')?.className || '' };
  })()`)
  check('菜单含收支汇总且收入域路由正常', layout.ok && layout.menu && layout.path === '/summary' && layout.domain.includes('is-income'), JSON.stringify(layout))
  check('视图切换器两档文案：收入图表/收入折线图', layout.labels?.join(',') === '收入图表,收入折线图', JSON.stringify(layout.labels))
  check('切换器与筛选同行居右', layout.ok && layout.sameRow && layout.right && layout.items === 2, JSON.stringify(layout))

  // 2) 收入看板：月度双柱图（柱高/下钻标记/当月高亮）+ 累计走势 SVG + 设备构成环图/图例/分组清单
  const dash = await evaluate(`(() => {
    const mp = document.querySelector('.income-summary .month-panel');
    const xp = document.querySelector('.income-summary .mix-panel');
    if (!mp || !xp) return { ok: false };
    const cols = [...document.querySelectorAll('.income-summary .m-col')].map(c => ({
      month: Number(c.dataset.month),
      label: c.querySelector('.m-label')?.textContent.trim() || '',
      drill: c.classList.contains('is-drill'),
      now: c.classList.contains('is-now'),
      rBar: c.querySelector('.bar-received') ? parseFloat(c.querySelector('.bar-received').style.height) : null,
      aBar: c.querySelector('.bar-actual') ? parseFloat(c.querySelector('.bar-actual').style.height) : null,
      tipLen: (c.querySelector('.m-tip')?.textContent || '').length
    }));
    const gridLines = [...document.querySelectorAll('.income-summary .m-grid .grid-line span')].map(e => e.textContent.trim());
    const avgLine = document.querySelector('.income-summary .avg-line')?.textContent.trim() || '';
    const cumVal = document.querySelector('.income-summary .cum-val')?.textContent.trim() || '';
    const cumSub = document.querySelector('.income-summary .cum-sub')?.textContent.trim() || '';
    const paths = [...document.querySelectorAll('.income-summary .cum-svg path')].map(p => (p.getAttribute('d') || '').length);
    const donutSegs = document.querySelectorAll('.income-summary .donut-seg').length;
    const center = document.querySelector('.income-summary .donut-center')?.textContent.replace(/\\s+/g, '') || '';
    const mixRows = [...document.querySelectorAll('.income-summary .mix-row')].map(r => ({
      name: r.querySelector('.mix-name')?.textContent.trim() || '',
      count: r.querySelector('.mix-count')?.textContent.trim() || '',
      pct: r.querySelector('.mix-pct')?.textContent.trim() || ''
    }));
    const groupRows = [...document.querySelectorAll('.income-summary .group-row')].map(r => ({
      name: r.querySelector('.eq-name')?.textContent.trim() || '',
      spec: r.querySelector('.spec-cell')?.textContent.trim() || '',
      qty: r.querySelector('.qty-cell')?.textContent.trim() || ''
    }));
    const mr = mp.getBoundingClientRect(), xr = xp.getBoundingClientRect();
    const side = xr.left > mr.right - 2 && Math.abs(mr.top - xr.top) < 8;
    const overflow = document.documentElement.scrollWidth - document.documentElement.clientWidth;
    const truncated = [...document.querySelectorAll('.income-summary .qty-cell, .income-summary .mix-count, .income-summary .mix-pct, .income-summary .kpi-num')].filter(e => e.scrollWidth > e.clientWidth + 1).length;
    return { ok: true, cols, gridLines, avgLine, cumVal, cumSub, paths, donutSegs, center, mixRows, groupRows, side, overflow, truncated };
  })()`)
  const G = INC_ALL.equipment_groups.length
  const cMax = chartMaxOf(INC_ALL)
  const receivedN = INC_ALL.totals.monthly_received.filter(v => (Number(v) || 0) !== 0).length
  const actualN = INC_ALL.totals.monthly_actual.filter(v => (Number(v) || 0) !== 0).length
  const barsOk = dash.ok && dash.cols.length === 12 && dash.cols.every((c, i) => {
    const r = Number(INC_ALL.totals.monthly_received[i]) || 0
    const a = Number(INC_ALL.totals.monthly_actual[i]) || 0
    return c.month === i + 1 && c.label === monthLabel(i + 1) && c.drill === ((INC_ALL.records_by_month[i] || []).length > 0) && c.tipLen > 10 &&
      (r !== 0 ? c.rBar === barPctOf(r, cMax) : c.rBar === null) &&
      (a !== 0 ? c.aBar === barPctOf(a, cMax) : c.aBar === null)
  })
  check('月度双柱图：12 月总收入/回款柱高与下钻标记与 API 逐月一致、零值月不渲染柱', barsOk && dash.cols.filter(c => c.rBar !== null).length === receivedN && dash.cols.filter(c => c.aBar !== null).length === actualN, JSON.stringify({ cols: dash.cols?.slice(0, 3), cMax, receivedN, actualN }))
  check('当月高亮 + 五档刻度 + 月均虚线', dash.cols?.[11]?.now === true && dash.gridLines?.length === 5 && dash.gridLines?.[0] === fmtCompact(cMax) && dash.avgLine?.includes('月均'), JSON.stringify({ now: dash.cols?.[11]?.now, gridLines: dash.gridLines, avgLine: dash.avgLine }))
  check('累计回款走势：回款/总收入读数与 API 一致、三条 SVG 路径有效', dash.cumVal === fmtRp(INC_ALL.totals.received) && dash.cumSub?.includes(fmtRp(INC_ALL.totals.grand_actual)) && dash.paths?.length === 3 && dash.paths.every(l => l > 20), JSON.stringify({ cumVal: dash.cumVal, cumSub: dash.cumSub, paths: dash.paths }))
  const mix = typeMixOf(INC_ALL)
  const totalUnits = INC_ALL.equipment_groups.reduce((a, g) => a + (Number(g.count) || 0), 0)
  const mixOk = dash.donutSegs === mix.length && dash.center === `${totalUnits}台总台数` &&
    dash.mixRows?.length === mix.length && dash.mixRows.every((r, i) => r.name === mix[i].key && r.count === `${mix[i].count}台` && r.pct === `${mix[i].pct}%`)
  check('设备构成环图：分段数/中心总台数/类型图例与 API 聚合一致', mixOk, JSON.stringify({ donutSegs: dash.donutSegs, center: dash.center, mixRows: dash.mixRows, expect: mix }))
  const groupOk = dash.groupRows?.length === G && dash.groupRows.every((r, i) => r.name === INC_ALL.equipment_groups[i].type_name && r.spec === (INC_ALL.equipment_groups[i].model || '-') && r.qty === `${INC_ALL.equipment_groups[i].count}台`)
  check('设备分组清单与 API 逐行一致、双面板横排零溢出', groupOk && dash.side && dash.overflow <= 1 && dash.truncated === 0, JSON.stringify({ n: dash.groupRows?.length, G, side: dash.side, overflow: dash.overflow, truncated: dash.truncated }))

  // 2a) 报告头 + 三卡指标带：数值与 API 实时口径一致
  const band = await evaluate(`(() => {
    const tiles = [...document.querySelectorAll('.income-summary .kpi-band .kpi-tile')].map(t => {
      const lbl = t.querySelector('.kpi-label');
      const c = lbl ? lbl.cloneNode(true) : null;
      c?.querySelectorAll('.kpi-info').forEach(x => x.remove());
      return {
        label: c?.textContent.trim() || '',
        num: t.querySelector('.kpi-num')?.textContent.trim() || '',
        sub: t.querySelector('.kpi-sub')?.textContent.trim() || '',
        track: !!t.querySelector('.kpi-track')
      };
    });
    const title = document.querySelector('.income-summary .report-title')?.textContent.trim() || '';
    const chip = document.querySelector('.income-summary .meta-chip')?.textContent.trim() || '';
    const note = document.querySelector('.income-summary .meta-note')?.textContent.trim() || '';
    const tileOverflow = [...document.querySelectorAll('.income-summary .kpi-band .kpi-num')].filter(e => e.scrollWidth > e.clientWidth + 1).length;
    return { tiles, title, chip, note, tileOverflow };
  })()`)
  const tilesOk = band.tiles.length === 3 &&
    band.tiles.map(t => t.label).join(',') === '总收入,实际收款,回款率' &&
    band.tiles[0].num === fmtRp(INC_ALL.totals.grand_actual) &&
    band.tiles[1].num === fmtRp(INC_ALL.totals.received) && band.tiles[2].num === rateOf(INC_ALL) &&
    band.tiles.filter(t => t.track).length === 2 && band.tileOverflow === 0
  check('报告头+三卡指标带：总收入/实收/回款率与 API 一致、两条进度条、口径说明', tilesOk && band.title.includes('收入汇总') && band.title.includes('2026') && band.chip === '全部项目' && band.note === '收入为开票确认口径，回款为实际收款', JSON.stringify(band))
  await shot('is-table.png')

  // 2b) 窄屏桌面 1366×768：双面板仍横排、无横向溢出
  await send('Emulation.setDeviceMetricsOverride', { width: 1366, height: 768, deviceScaleFactor: 1, mobile: false })
  await sleep(1000)
  const laptop = await evaluate(`(() => {
    const mr = document.querySelector('.income-summary .month-panel').getBoundingClientRect();
    const xr = document.querySelector('.income-summary .mix-panel').getBoundingClientRect();
    const overflow = document.documentElement.scrollWidth - document.documentElement.clientWidth;
    const truncated = [...document.querySelectorAll('.income-summary .qty-cell, .income-summary .mix-count, .income-summary .kpi-num')].filter(e => e.scrollWidth > e.clientWidth + 1).length;
    return { overflow, truncated, side: xr.left > mr.right - 2 };
  })()`)
  check('1366 笔记本视口双面板仍横排、零溢出零截断', laptop.side && laptop.overflow <= 1 && laptop.truncated === 0, JSON.stringify(laptop))
  await send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 1000, deviceScaleFactor: 1, mobile: false })
  await sleep(800)

  // 3) 月度柱条下钻：点击首个可下钻柱 → 该月全部收入记录（总收入/回款/未回款），合计=API 月度值
  const pick = await evaluate(`(() => {
    const col = document.querySelector('.income-summary .m-col.is-drill');
    if (!col) return { found: false };
    const month = Number(col.dataset.month);
    col.click();
    return { found: true, month };
  })()`)
  await sleep(1200)
  const dlg = await evaluate(`(() => {
    const d = [...document.querySelectorAll('.el-dialog')].find(x => (x.querySelector('.el-dialog__title')?.textContent || '').includes('月度收入明细'));
    if (!d) return { open: false };
    const trs = [...d.querySelectorAll('.el-table__body tbody tr')];
    const footer = [...d.querySelectorAll('.el-table__footer .cell')].map(e => e.textContent.trim());
    const title = d.querySelector('.el-dialog__title')?.textContent || '';
    const meta = d.querySelector('.detail-meta')?.textContent || '';
    const ids = trs.map(r => r.querySelectorAll('td .cell')[1]?.textContent.trim());
    const warn = d.querySelectorAll('.gap-warn').length;
    return { open: true, n: trs.length, footer, title, meta, ids, warn };
  })()`)
  const recs = INC_ALL.records_by_month[pick.month - 1] || []
  const sumAmt = Math.round(recs.reduce((a, r) => a + (Number(r.amount) || 0), 0))
  const sumPay = Math.round(recs.reduce((a, r) => a + (Number(r.payment_amount) || 0), 0))
  const sumGap = Math.round(recs.reduce((a, r) => a + ((Number(r.amount) || 0) - (Number(r.payment_amount) || 0)), 0))
  check('月度收入明细弹窗：记录数/编号逐行与 API 一致、合计=月度总收入/回款/未回款', dlg.open && dlg.n === recs.length && dlg.ids?.join(',') === recs.map(r => r.income_id).join(',') && dlg.footer?.[3] === fmt(sumAmt) && dlg.footer?.[4] === fmt(sumPay) && dlg.footer?.[5] === fmt(sumGap) && dlg.title.includes('月度收入明细') && dlg.title.includes(`${pick.month}月`), JSON.stringify({ ...dlg, pick }))
  check('弹窗 meta 口径/条数/合计 + 未回款>0 行琥珀警示', dlg.meta?.includes(`共 ${recs.length} 条`) && dlg.meta?.includes(fmt(sumAmt)) && dlg.meta?.includes(fmt(sumPay)) && dlg.warn === recs.filter(r => (Number(r.amount) || 0) > (Number(r.payment_amount) || 0)).length, JSON.stringify({ meta: dlg.meta, warn: dlg.warn }))
  await shot('is-detail.png')
  await evaluate(`[...document.querySelectorAll('.el-dialog')].forEach(d => d.querySelector('.el-dialog__headerbtn')?.click())`)
  await sleep(600)

  // 4) 切到图表视图：滑块换档 + 两图同屏渲染（canvas ink 采样）
  await evaluate(`document.querySelectorAll('.summary-page .view-switch-item')[1].click()`)
  await sleep(1800)
  const chartsView = await evaluate(`(() => {
    const thumb = document.querySelector('.summary-page .view-switch-thumb');
    const canvases = [...document.querySelectorAll('.income-summary .chart-card canvas')].map(c => { let ink = 0; try { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; for (let i = 3; i < d.length; i += 40) if (d[i] > 0) ink++; } catch (e) { ink = -1 } return { w: c.width, h: c.height, ink } });
    const cards = [...document.querySelectorAll('.income-summary .chart-card')].map(c => { const r = c.getBoundingClientRect(); return { top: Math.round(r.top), left: Math.round(r.left), w: Math.round(r.width) }; });
    const tableHidden = document.querySelector('.income-summary .table-card').getBoundingClientRect().height === 0;
    return { isCharts: thumb.classList.contains('is-charts'), canvases, cards, tableHidden };
  })()`)
  const rendered = chartsView.canvases.length === 1 && chartsView.canvases.every((c) => c.w > 100 && c.h > 100 && c.ink > 100)
  const fullRow = chartsView.cards.length === 1 && chartsView.cards[0].w > 800
  check('图表视图：滑块换档、月度收入折线单图整行实际渲染', chartsView.isCharts && rendered && fullRow && chartsView.tableHidden, JSON.stringify(chartsView))
  await shot('is-charts.png')

  // 4a) 悬停十字准星 tooltip：深墨蓝明细卡含双序列名与 Rp 金额
  const hoverAt = await evaluate(`(() => { const r = document.querySelector('.income-summary .chart-box').getBoundingClientRect(); return { x: Math.round(r.left + r.width * 0.55), y: Math.round(r.top + r.height * 0.5) } })()`)
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: hoverAt.x, y: hoverAt.y })
  await sleep(700)
  const tipText = await evaluate(`(() => { const el = [...document.querySelectorAll('.income-summary .chart-box div')].find(d => d.style.position === 'absolute' && d.textContent.includes('Rp')); return el ? el.textContent : '' })()`)
  check('图表悬停 tooltip：含总收入/回款序列与 Rp 金额', tipText.includes('总收入') && tipText.includes('回款') && tipText.includes('Rp'), tipText.slice(0, 120))
  await shot('is-charts-tip.png')
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 5, y: 5 })
  await sleep(400)

  // 4b) 切回表格再切图表，重复切换尺寸不丢失
  await evaluate(`document.querySelectorAll('.summary-page .view-switch-item')[0].click()`)
  await sleep(900)
  const back = await evaluate(`(() => ({ isTable: !document.querySelector('.summary-page .view-switch-thumb').classList.contains('is-charts'), tableH: Math.round(document.querySelector('.income-summary .table-card').getBoundingClientRect().height) }))()`)
  check('切回表格视图正常', back.isTable && back.tableH > 100, JSON.stringify(back))
  await evaluate(`document.querySelectorAll('.summary-page .view-switch-item')[1].click()`)
  await sleep(1200)
  const again = await evaluate(`[...document.querySelectorAll('.income-summary .chart-card canvas')].every(c => c.width > 100)`)
  check('重复切换图表尺寸不丢失', again === true)

  // 5) 导出跟随视图：图表视图导出含两张图表快照；表格视图导出纯表格
  const DL_DIR = path.join(ROOT, 'tests', '.downloads-income')
  fs.mkdirSync(DL_DIR, { recursive: true })
  const ver = await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json()
  const bws = new WebSocket(ver.webSocketDebuggerUrl)
  await new Promise((r) => { bws.onopen = r })
  bws.send(JSON.stringify({ id: 9001, method: 'Browser.setDownloadBehavior', params: { behavior: 'allowAndName', downloadPath: DL_DIR, eventsEnabled: true } }))
  await send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: DL_DIR })
  const waitDownload = async (since) => {
    for (let i = 0; i < 70; i++) {
      await sleep(500)
      const files = fs.readdirSync(DL_DIR)
        .filter(f => !f.endsWith('.crdownload'))
        .map(f => path.join(DL_DIR, f))
        .filter(p => fs.statSync(p).mtimeMs > since)
      if (files.length) {
        const s1 = fs.statSync(files[0]).size
        await sleep(400)
        if (s1 > 0 && fs.statSync(files[0]).size === s1) return files[0]
      }
    }
    return null
  }
  const clickExport = () => evaluate(`[...document.querySelectorAll('.summary-page .toolbar-actions button')].find(b => b.textContent.includes('导出'))?.click()`)
  const t1 = Date.now()
  await clickExport() // 当前为图表视图
  const chartFile = await waitDownload(t1)
  const chartBuf = chartFile ? fs.readFileSync(chartFile) : Buffer.alloc(0)
  check('折线图档导出仅含月度收入图快照且文件名随档名（收入折线图_）', !!chartFile && path.basename(chartFile).startsWith('收入折线图_') && chartBuf.slice(0, 2).toString() === 'PK' && chartBuf.includes(Buffer.from('xl/media/image1.png')) && !chartBuf.includes(Buffer.from('xl/media/image2.png')), chartFile || 'no file')
  if (chartFile) {
    const feRequire = createRequire(path.join(ROOT, 'frontend/'))
    const ExcelJS = feRequire('exceljs')
    const wb = new ExcelJS.Workbook()
    await wb.xlsx.readFile(chartFile)
    const names = wb.worksheets.map(w => w.name)
    const imgs = wb.worksheets.map(w => w.getImages().length)
    let actualRow = null, receivedRow = null, gapRow = null, metricHeader = false
    wb.worksheets[0].eachRow(r => {
      const v = r.getCell(1).value
      if (v === '总收入') actualRow = r
      if (v === '回款') receivedRow = r
      if (v === '未回款') gapRow = r
      if (v === '口径') metricHeader = true
    })
    const grandActual = actualRow ? Number(actualRow.getCell(14).value) : 0
    const grandReceived = receivedRow ? Number(receivedRow.getCell(14).value) : 0
    const grandGap = gapRow ? Number(gapRow.getCell(14).value) : 0
    const expectActual = Math.round(INC_ALL.totals.monthly_actual.reduce((a, v) => a + (Number(v) || 0), 0))
    const expectReceived = Math.round(INC_ALL.totals.monthly_received.reduce((a, v) => a + (Number(v) || 0), 0))
    const expectGap = Math.round(INC_ALL.totals.monthly_actual.reduce((a, v) => a + (Number(v) || 0), 0) - INC_ALL.totals.monthly_received.reduce((a, v) => a + (Number(v) || 0), 0))
    check('导出工作簿仅月度收入一表嵌一图且总收入/回款/未回款合计与 API 一致', names.length === 1 && names[0] === '月度收入' && imgs.length === 1 && imgs[0] === 1 && metricHeader && grandActual === expectActual && grandReceived === expectReceived && grandGap === expectGap, JSON.stringify({ names, imgs, grandActual, expectActual, grandReceived, expectReceived, grandGap }))
  }
  await evaluate(`document.querySelectorAll('.summary-page .view-switch-item')[0].click()`)
  await sleep(900)
  const t2 = Date.now()
  await clickExport() // 切回表格视图
  const tableFile = await waitDownload(t2)
  const tableBuf = tableFile ? fs.readFileSync(tableFile) : Buffer.alloc(0)
  check('看板档导出文件名随档名（收入图表_）且内嵌三张看板图快照', !!tableFile && path.basename(tableFile).startsWith('收入图表_') && tableBuf.slice(0, 2).toString() === 'PK' && tableBuf.includes(Buffer.from('xl/media/image1.png')) && tableBuf.includes(Buffer.from('xl/media/image2.png')) && tableBuf.includes(Buffer.from('xl/media/image3.png')), tableFile || 'no file')
  if (tableFile) {
    const feRequire = createRequire(path.join(ROOT, 'frontend/'))
    const ExcelJS = feRequire('exceljs')
    const wb = new ExcelJS.Workbook()
    await wb.xlsx.readFile(tableFile)
    const ws = wb.worksheets[0]
    const cellV = (r, c) => ws.getCell(r, c).value
    const merges = ws.model.merges || []
    const leftOk = Array.from({ length: G }, (_, i) => cellV(i + 2, 1) === INC_ALL.equipment_groups[i].type_name && cellV(i + 2, 3) === `${INC_ALL.equipment_groups[i].count}台`).every(Boolean)
    const emptyOk = (v) => v === '' || v === null || v === undefined
    const numOk = (v, expect) => (expect === 0 ? emptyOk(v) : Number(v) === expect)
    const monthsOkX = Array.from({ length: 12 }, (_, i) => cellV(i + 2, 5) === monthLabel(i + 1) && numOk(cellV(i + 2, 6), Math.round(INC_ALL.totals.monthly_actual[i])) && numOk(cellV(i + 2, 7), Math.round(INC_ALL.totals.monthly_received[i])) && numOk(cellV(i + 2, 8), Math.round(INC_ALL.totals.monthly_actual[i]) - Math.round(INC_ALL.totals.monthly_received[i]))).every(Boolean)
    const rateOk = cellV(14, 7) === '回款率' && cellV(14, 8) === rateOf(INC_ALL)
    const totalOk = cellV(15, 5) === '合计' && Number(cellV(15, 6)) === Math.round(INC_ALL.totals.grand_actual) && Number(cellV(15, 7)) === Math.round(INC_ALL.totals.received) && Number(cellV(15, 8)) === Math.round(INC_ALL.totals.grand_actual - INC_ALL.totals.received)
    const noStatusOk = emptyOk(cellV(1, 4)) && cellV(1, 5) === '月份' && cellV(1, 6) === '总收入' && cellV(1, 7) === '回款' && cellV(1, 8) === '未回款' && !merges.some(m => parseInt(m.replace(/[A-Z]/g, ''), 10) <= 15)
    check('表格导出：左表+总收入/回款/未回款三列与 API 一致、无合并块', ws.name === '收入汇总' && leftOk && monthsOkX && rateOk && totalOk && noStatusOk, JSON.stringify({ name: ws.name, merges, m1: [cellV(2, 6), cellV(2, 7), cellV(2, 8)], total: [cellV(15, 6), cellV(15, 7), cellV(15, 8)] }))
    const imgRows = ws.getImages().map(im => im.range.tl.row)
    check('看板图块位于数据表下方不压表（首图锚行≥表末+2）', imgRows.length === 3 && Math.min(...imgRows) >= Math.max(G, 14) + 3, JSON.stringify(imgRows))
  }

  // 6) 项目筛选口径：路由 query 携带 project_id=11（ITSS）分组/柱高/累计/实收/回款率同口径
  await send('Page.navigate', { url: `${WEB}/summary?tab=income&year=2026&project_id=11` })
  await sleep(3500)
  const scoped = await evaluate(`(() => {
    const groupN = document.querySelectorAll('.income-summary .group-row').length;
    const cumVal = document.querySelector('.income-summary .cum-val')?.textContent.trim();
    const tiles = [...document.querySelectorAll('.income-summary .kpi-band .kpi-tile')].map(t => t.querySelector('.kpi-num')?.textContent.trim() || '');
    const cols = [...document.querySelectorAll('.income-summary .m-col')].map(c => ({
      drill: c.classList.contains('is-drill'),
      rBar: c.querySelector('.bar-received') ? parseFloat(c.querySelector('.bar-received').style.height) : null,
      aBar: c.querySelector('.bar-actual') ? parseFloat(c.querySelector('.bar-actual').style.height) : null
    }));
    const center = document.querySelector('.income-summary .donut-center')?.textContent.replace(/\\s+/g, '') || '';
    const overflow = document.documentElement.scrollWidth - document.documentElement.clientWidth;
    return { groupN, cumVal, tiles, cols, center, overflow };
  })()`)
  const itssMax = chartMaxOf(INC_ITSS)
  const itssUnits = INC_ITSS.equipment_groups.reduce((a, g) => a + (Number(g.count) || 0), 0)
  const scopedBarsOk = scoped.cols?.length === 12 && scoped.cols.every((c, i) => {
    const r = Number(INC_ITSS.totals.monthly_received[i]) || 0
    const a = Number(INC_ITSS.totals.monthly_actual[i]) || 0
    return c.drill === ((INC_ITSS.records_by_month[i] || []).length > 0) && (r !== 0 ? c.rBar === barPctOf(r, itssMax) : c.rBar === null) && (a !== 0 ? c.aBar === barPctOf(a, itssMax) : c.aBar === null)
  })
  check('单项目口径：ITSS 分组/柱高/累计回款/实收/回款率与 API 一致', scoped.groupN === INC_ITSS.equipment_groups.length && scoped.cumVal === fmtRp(INC_ITSS.totals.received) && scoped.tiles?.[1] === fmtRp(INC_ITSS.totals.received) && scoped.tiles?.[2] === rateOf(INC_ITSS) && scoped.center === `${itssUnits}台总台数` && scopedBarsOk && scoped.overflow <= 1, JSON.stringify({ ...scoped, expect: [fmtRp(INC_ITSS.totals.received), rateOf(INC_ITSS)] }))
  await shot('is-project.png')

  // 7) 移动端视口：无横向溢出、切换器整行
  await send('Page.navigate', { url: `${WEB}/summary?tab=income` })
  await sleep(2500)
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true })
  await sleep(1200)
  const mobile = await evaluate(`(() => {
    const mpR = document.querySelector('.income-summary .month-panel').getBoundingClientRect();
    const xpR = document.querySelector('.income-summary .mix-panel').getBoundingClientRect();
    const groupN = document.querySelectorAll('.income-summary .group-row').length;
    const cols = document.querySelectorAll('.income-summary .m-col').length;
    return {
      overflow: Math.max(document.documentElement.scrollWidth - document.documentElement.clientWidth, (() => { const m = document.querySelector('.main'); return m ? m.scrollWidth - m.clientWidth : 0 })()),
      tilesVisible: [...document.querySelectorAll('.income-summary .kpi-band .kpi-tile')].every(t => t.getBoundingClientRect().right <= window.innerWidth + 1),
      colsFit: (() => { const p = document.querySelector('.income-summary .month-panel').getBoundingClientRect(); return [...document.querySelectorAll('.income-summary .m-col')].every(c => { const b = c.getBoundingClientRect(); return b.right <= p.right + 1 && b.left >= p.left - 1; }); })(),
      swWidth: Math.round(document.querySelector('.summary-page .view-switch').getBoundingClientRect().width),
      rowW: Math.round(document.querySelector('.summary-page .filter-row').getBoundingClientRect().width),
      stacked: xpR.top >= mpR.bottom - 2,
      groupN,
      cols,
      innerWidth: window.innerWidth
    };
  })()`)
  check('移动端无横向溢出、双面板上下堆叠且切换器整行', mobile.overflow <= 1 && mobile.tilesVisible && mobile.stacked && mobile.swWidth >= mobile.rowW - 2 && mobile.rowW > 200, JSON.stringify(mobile))
  check('移动端 12 月柱与分组清单完整渲染', mobile.cols === 12 && mobile.groupN === G, JSON.stringify({ cols: mobile.cols, groupN: mobile.groupN, G }))
  check('移动端 12 月柱全部落在面板内（网格不被 min-content 撑宽）', mobile.colsFit === true, JSON.stringify({ colsFit: mobile.colsFit }))
  await shot('is-mobile.png')
  // 滚动到月度面板补拍图表区（首屏仅指标带），目视月份标签/累计头窄屏排版
  await evaluate(`(() => { const m = document.querySelector('.main'); const p = document.querySelector('.income-summary .month-panel'); m.scrollTop = p.getBoundingClientRect().top + m.scrollTop - 60; return m.scrollTop })()`)
  await sleep(600)
  await shot('is-mobile-chart.png')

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