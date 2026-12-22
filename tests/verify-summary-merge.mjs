/**
 * 收支汇总合并页 + 盈利汇总域专项校验（无头 Chrome + CDP）
 * 检查：深链 tab=profit、三域滑块切换与状态保活、共享筛选传播（ITSS 口径）、
 *       盈利看板（diverging 利润柱/零轴/直标/模式切换、累计利润走势、资金口径指标栈/成本结构）、
 *       月度盈利明细弹窗（设备×当月）、盈利图表渲染、双视图导出回读、旧路由 redirect、移动端、控制台
 * 运行：node tests/verify-summary-merge.mjs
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
// 实时口径基准：盈利/成本随在场日历与月度结算漂移，断言用「UI == API」而非硬编码快照
const apiGet = async (p) => (await fetch(`http://localhost:3000/api${p}`, { headers: { Authorization: `Bearer ${TOKEN}` } })).json()
const fmt = (n) => Math.round(Number(n) || 0).toLocaleString('zh-CN')
const fmtRp = (v) => { const n = Math.round(Number(v) || 0); return n === 0 ? '-' : n < 0 ? `-Rp ${fmt(Math.abs(n))}` : `Rp ${fmt(n)}` }
const PROFIT_ALL = (await apiGet('/report/profit-summary?year=2026')).data
const PROFIT_ITSS = (await apiGet('/report/profit-summary?year=2026&project_id=11')).data
const INCOME_ITSS = (await apiGet('/report/income-summary?year=2026&project_id=11')).data
// 与页面同口径的派生指标：利润=收入-支出；浮动盈亏=实际已收款-支出；浮动盈亏(不含折旧)=利润+折旧
const depTotal = (d) => d.rows.reduce((a, r) => a + (r.monthly_depreciation || []).reduce((x, y) => x + (Number(y) || 0), 0), 0)
const kpiOf = (d) => {
  const income = d.totals.grand_income, cost = d.totals.grand_cost, received = Number(d.totals.received) || 0
  return { income, cost, profit: income - cost, received, float: received - cost, exDep: income - cost + depTotal(d) }
}
const KPI_ALL = kpiOf(PROFIT_ALL)
const KPI_ITSS = kpiOf(PROFIT_ITSS)
// 与页面同口径：利润柱零轴定位/柱高、紧凑缩写、容差比较
const fmtCompact = (v) => { const n = Number(v) || 0; const a = Math.abs(n); const s = n < 0 ? '-' : ''; if (a >= 1e9) return `${s}${(a / 1e9).toFixed(1)}B`; if (a >= 1e6) return `${s}${Math.round(a / 1e6)}M`; if (a >= 1e3) return `${s}${Math.round(a / 1e3)}K`; return `${s}${Math.round(a)}` }
const near = (a, b) => Math.abs(Number(a) - Number(b)) < 0.01
const profitsOf = (d) => d.totals.monthly_income.map((v, i) => (Number(v) || 0) - (Number(d.totals.monthly_cost[i]) || 0))
const pnlGeom = (profits) => {
  const maxPos = Math.max(0, ...profits)
  const maxNeg = Math.max(0, ...profits.map(v => -v))
  const range = maxPos + maxNeg
  const zero = range > 0 ? (maxNeg / range) * 100 : 50
  return { range, zero }
}
const CHROME = '/root/.cache/ms-playwright/chromium-1148/chrome-linux/chrome'
const PORT = 9348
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

  // A) 深链 /summary?tab=profit：盈利域默认选中，其余两域隐藏
  await send('Page.navigate', { url: `${WEB}/summary?tab=profit` })
  await sleep(4500)
  const deep = await evaluate(`(() => {
    const thumb = document.querySelector('.summary-page .domain-switch-thumb');
    const items = [...document.querySelectorAll('.summary-page .domain-switch-item')].map(b => b.textContent.trim());
    const h = (sel) => { const e = document.querySelector(sel); return e ? Math.round(e.getBoundingClientRect().height) : -1 };
    return { domain: thumb?.className || '', items, profitH: h('.profit-summary .table-card'), costH: h('.cost-summary .table-card'), incomeH: h('.income-summary .table-card'), path: location.pathname };
  })()`)
  check('深链 tab=profit：三档滑块金色档、盈利可见其余隐藏', deep.domain.includes('is-profit') && deep.items.length === 3 && deep.profitH > 100 && deep.costH === 0 && deep.incomeH === 0 && deep.path === '/summary', JSON.stringify(deep))
  // A1b) 单行工具栏：筛选/刷新导出/域切换/视图切换 同一行，子组件不再自带工具栏
  const oneRow = await evaluate(`(() => {
    const c = (sel) => { const e = document.querySelector(sel); if (!e) return null; const r = e.getBoundingClientRect(); return r.top + r.height / 2 };
    const f = c('.summary-page .filter-form'), a = c('.summary-page .toolbar-actions'), d = c('.summary-page .domain-switch'), v = c('.summary-page .view-switch');
    return { f: Math.round(f), a: Math.round(a), d: Math.round(d), v: Math.round(v), same: [f, a, d, v].every(x => x != null && Math.abs(x - f) < 12), childToolbar: !!document.querySelector('.profit-summary .filter-card'), labels: [...document.querySelectorAll('.summary-page .view-switch-item')].map(b => b.textContent.trim()) };
  })()`)
  check('筛选/按钮/域切换/视图切换单行显示', oneRow.same && !oneRow.childToolbar, JSON.stringify(oneRow))
  check('盈利域视图切换器两档文案：盈利图表/盈利折线图', oneRow.labels?.join(',') === '盈利图表,盈利折线图', JSON.stringify(oneRow.labels))
  await shot('sm-profit.png')

  // A2) 盈利看板：月度盈亏全景（diverging 柱/零轴/直标）+ 累计利润走势 + 资金口径指标栈/成本结构
  const dash = await evaluate(`(() => {
    const pp = document.querySelector('.profit-summary .pnl-panel');
    const cp = document.querySelector('.profit-summary .cash-panel');
    if (!pp || !cp) return { ok: false };
    const cols = [...document.querySelectorAll('.profit-summary .p-col')].map(c => {
      const bar = c.querySelector('.bar-profit');
      const val = c.querySelector('.p-val');
      return {
        month: Number(c.dataset.month),
        label: c.querySelector('.m-label')?.textContent.trim() || '',
        neg: !!bar && bar.classList.contains('is-neg'),
        hasBar: !!bar,
        bottom: bar ? parseFloat(bar.style.bottom) : null,
        height: bar ? parseFloat(bar.style.height) : null,
        val: val?.textContent.trim() || '',
        valNeg: val?.classList.contains('neg-text') || false,
        tip: c.querySelector('.m-tip')?.textContent || ''
      };
    });
    const zeroLine = document.querySelector('.profit-summary .zero-line');
    const zeroBottom = zeroLine ? parseFloat(zeroLine.style.bottom) : null;
    const cumValEl = document.querySelector('.profit-summary .cum-val');
    const cumVal = cumValEl?.textContent.trim() || '';
    const cumValNeg = cumValEl?.classList.contains('neg-text') || false;
    const cumSub = document.querySelector('.profit-summary .cum-sub')?.textContent.trim() || '';
    const svgOk = [...document.querySelectorAll('.profit-summary .cum-svg path')].every(p => (p.getAttribute('d') || '').length > 20) && !!document.querySelector('.profit-summary .cum-zero');
    const stats = [...document.querySelectorAll('.profit-summary .stat-row')].map(r => ({
      label: r.querySelector('.stat-label')?.textContent.trim() || '',
      val: r.querySelector('.stat-val')?.textContent.trim() || '',
      neg: r.querySelector('.stat-val')?.classList.contains('neg') || false
    }));
    const depW = parseFloat(document.querySelector('.profit-summary .seg-dep')?.style.width || '0');
    const directW = parseFloat(document.querySelector('.profit-summary .seg-direct')?.style.width || '0');
    const note = document.querySelector('.profit-summary .cash-note')?.textContent.trim() || '';
    const pr = pp.getBoundingClientRect(), cr = cp.getBoundingClientRect();
    const side = cr.left > pr.right - 2 && Math.abs(pr.top - cr.top) < 8;
    const overflow = document.documentElement.scrollWidth - document.documentElement.clientWidth;
    const truncated = [...document.querySelectorAll('.profit-summary .stat-val, .profit-summary .kpi-num')].filter(e => e.scrollWidth > e.clientWidth + 1).length;
    return { ok: true, cols, zeroBottom, cumVal, cumValNeg, cumSub, svgOk, stats, depW, directW, note, side, overflow, truncated };
  })()`)
  const profitMonths = profitsOf(PROFIT_ALL)
  const { range, zero } = pnlGeom(profitMonths)
  const negMonths = profitMonths.filter(v => v < 0).length
  const barsOk = dash.ok && dash.cols.length === 12 && dash.cols.every((c, i) => {
    const p = profitMonths[i]
    const h = p !== 0 && range > 0 ? Math.max(1.5, (Math.abs(p) / range) * 100) : 0
    return c.month === i + 1 && c.label === `${i + 1}月` && c.hasBar === (p !== 0) && c.neg === (p < 0) &&
      c.val === fmtCompact(p) && c.valNeg === (p < 0) && c.tip.includes(fmtRp(p)) &&
      (p !== 0 ? near(c.bottom, p >= 0 ? zero : zero - h) && near(c.height, h) : true)
  })
  check('盈亏全景：12 月 diverging 柱零轴定位/柱高/红绿/直标与 API 逐月一致', barsOk && dash.cols.filter(c => c.neg).length === negMonths && near(dash.zeroBottom, zero), JSON.stringify({ cols: dash.cols?.slice(0, 3), zero, negMonths }))
  check('累计利润走势：读数/负值红字与 API 一致、SVG 路径与零线有效', dash.cumVal === fmtRp(KPI_ALL.profit) && dash.cumValNeg === (KPI_ALL.profit < 0) && dash.cumSub?.includes(fmtRp(KPI_ALL.income)) && dash.cumSub?.includes(fmtRp(KPI_ALL.cost)) && dash.svgOk, JSON.stringify({ cumVal: dash.cumVal, cumValNeg: dash.cumValNeg, cumSub: dash.cumSub, svgOk: dash.svgOk }))
  const statsOk = dash.stats?.length === 4 &&
    dash.stats.map(s => s.label).join(',') === '实际已收款,实际支出,浮动盈亏,浮动盈亏(不含设备折旧)' &&
    dash.stats[0].val === fmtRp(KPI_ALL.received) && dash.stats[1].val === fmtRp(KPI_ALL.cost) &&
    dash.stats[2].val === fmtRp(KPI_ALL.float) && dash.stats[3].val === fmtRp(KPI_ALL.exDep) &&
    dash.stats.every(s => s.neg === (s.val.startsWith('-Rp')))
  const depPctAll = KPI_ALL.cost > 0 ? Math.round((depTotal(PROFIT_ALL) / KPI_ALL.cost) * 100) : 0
  check('资金口径四指标栈与 API 一致、成本结构折旧占比/注记存在', statsOk && near(dash.depW, depPctAll) && near(dash.directW, 100 - depPctAll) && dash.note?.includes('折旧为非现金支出'), JSON.stringify({ stats: dash.stats, depW: dash.depW, depPctAll, note: dash.note }))
  check('双面板横排、零溢出零截断', dash.side && dash.overflow <= 1 && dash.truncated === 0, JSON.stringify({ side: dash.side, overflow: dash.overflow, truncated: dash.truncated }))

  // A2a) 报告头 + 四卡指标带：总收入/总支出/利润/利润率与 API 实时口径一致
  const band = await evaluate(`(() => {
    const tiles = [...document.querySelectorAll('.profit-summary .kpi-band .kpi-tile')].map(t => ({
      label: t.querySelector('.kpi-label')?.textContent.trim() || '',
      num: t.querySelector('.kpi-num')?.textContent.trim() || '',
      track: !!t.querySelector('.kpi-track')
    }));
    const title = document.querySelector('.profit-summary .report-title')?.textContent.trim() || '';
    const chip = document.querySelector('.profit-summary .meta-chip')?.textContent.trim() || '';
    const tileOverflow = [...document.querySelectorAll('.profit-summary .kpi-band .kpi-num')].filter(e => e.scrollWidth > e.clientWidth + 1).length;
    return { tiles, title, chip, tileOverflow };
  })()`)
  const marginAll = KPI_ALL.income > 0 ? `${Math.round((KPI_ALL.profit / KPI_ALL.income) * 100)}%` : '-'
  const bandOk = band.tiles.length === 4 &&
    band.tiles.map(t => t.label).join(',') === '总收入,总支出,利润,利润率' &&
    band.tiles[0].num === fmtRp(KPI_ALL.income) && band.tiles[1].num === fmtRp(KPI_ALL.cost) &&
    band.tiles[2].num === fmtRp(KPI_ALL.profit) && band.tiles[3].num === marginAll &&
    band.tiles.filter(t => t.track).length === 1 && band.tileOverflow === 0
  check('报告头+四卡指标带：总收入/总支出/利润/利润率与 API 一致、利润率带进度条', bandOk && band.title.includes('盈利汇总') && band.title.includes('2026') && band.chip === '全部项目', JSON.stringify(band))

  // A2c) 盈亏模式切换：收支对比双柱共用刻度，切回利润 diverging 柱恢复
  await evaluate(`[...document.querySelectorAll('.profit-summary .mode-item')].find(b => b.textContent.includes('收支对比'))?.click()`)
  await sleep(900)
  const compare = await evaluate(`(() => {
    const thumb = document.querySelector('.profit-summary .mode-thumb');
    const cols = [...document.querySelectorAll('.profit-summary .p-col')].map(c => ({
      inc: c.querySelector('.bar-inc') ? parseFloat(c.querySelector('.bar-inc').style.height) : null,
      cost: c.querySelector('.bar-cost') ? parseFloat(c.querySelector('.bar-cost').style.height) : null,
      profitBar: !!c.querySelector('.bar-profit')
    }));
    const ticks = [...document.querySelectorAll('.profit-summary .m-grid .grid-line span')].map(e => e.textContent.trim());
    return { isCompare: thumb.classList.contains('is-compare'), cols, ticks };
  })()`)
  const maxIC = Math.max(0, ...PROFIT_ALL.totals.monthly_income.map(v => Math.abs(Number(v) || 0)), ...PROFIT_ALL.totals.monthly_cost.map(v => Math.abs(Number(v) || 0)))
  const cmpOk = compare.isCompare && compare.cols.length === 12 && compare.cols.every((c, i) => {
    const inc = Number(PROFIT_ALL.totals.monthly_income[i]) || 0
    const cost = Number(PROFIT_ALL.totals.monthly_cost[i]) || 0
    return !c.profitBar &&
      (inc !== 0 ? near(c.inc, Math.max(2, (Math.abs(inc) / maxIC) * 100)) : c.inc === null) &&
      (cost !== 0 ? near(c.cost, Math.max(2, (Math.abs(cost) / maxIC) * 100)) : c.cost === null)
  })
  check('收支对比模式：双柱高度与 API 逐月一致、刻度缩略、利润柱隐藏', cmpOk && compare.ticks[0] === fmtCompact(maxIC), JSON.stringify({ isCompare: compare.isCompare, ticks: compare.ticks, c0: compare.cols[0] }))
  await evaluate(`[...document.querySelectorAll('.profit-summary .mode-item')].find(b => b.textContent.trim() === '利润')?.click()`)
  await sleep(900)
  const backMode = await evaluate(`(() => ({ profitBars: document.querySelectorAll('.profit-summary .bar-profit').length, isCompare: document.querySelector('.profit-summary .mode-thumb').classList.contains('is-compare') }))()`)
  check('切回利润模式 diverging 柱恢复', !backMode.isCompare && backMode.profitBars === profitMonths.filter(v => v !== 0).length, JSON.stringify(backMode))

  // A2b) 1366 笔记本视口
  await send('Emulation.setDeviceMetricsOverride', { width: 1366, height: 768, deviceScaleFactor: 1, mobile: false })
  await sleep(1000)
  const laptop = await evaluate(`(() => {
    const pr = document.querySelector('.profit-summary .pnl-panel').getBoundingClientRect();
    const cr = document.querySelector('.profit-summary .cash-panel').getBoundingClientRect();
    const overflow = document.documentElement.scrollWidth - document.documentElement.clientWidth;
    const truncated = [...document.querySelectorAll('.profit-summary .stat-val, .profit-summary .kpi-num')].filter(e => e.scrollWidth > e.clientWidth + 1).length;
    const c = (sel) => { const e = document.querySelector(sel); const r = e.getBoundingClientRect(); return r.top + r.height / 2 };
    const f = c('.summary-page .filter-form');
    const rowSame = ['.summary-page .toolbar-actions', '.summary-page .domain-switch', '.summary-page .view-switch'].every(s => Math.abs(c(s) - f) < 12);
    return { overflow, truncated, side: cr.left > pr.right - 2, rowSame };
  })()`)
  check('1366 笔记本视口双面板横排、零溢出零截断', laptop.side && laptop.overflow <= 1 && laptop.truncated === 0, JSON.stringify(laptop))
  check('1366 视口工具栏仍单行', laptop.rowSame === true, JSON.stringify({ rowSame: laptop.rowSame }))
  await send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 1000, deviceScaleFactor: 1, mobile: false })
  await sleep(800)

  // A3) 盈利下钻：点击负利润柱 → 该月全部设备明细弹窗，总计利润=API 月度值
  const pick = await evaluate(`(() => {
    const col = [...document.querySelectorAll('.profit-summary .p-col')].find(c => c.querySelector('.bar-profit.is-neg'));
    if (!col) return { found: false };
    const month = Number(col.dataset.month);
    col.click();
    return { found: true, month };
  })()`)
  await sleep(1200)
  const dlg = await evaluate(`(() => {
    const d = [...document.querySelectorAll('.el-dialog')].find(x => (x.querySelector('.el-dialog__title')?.textContent || '').includes('月度盈利明细'));
    if (!d) return { open: false };
    const trs = [...d.querySelectorAll('.el-table__body tbody tr')];
    const footer = [...d.querySelectorAll('.el-table__footer .cell')].map(e => e.textContent.trim());
    const meta = d.querySelector('.detail-meta')?.textContent || '';
    const title = d.querySelector('.el-dialog__title')?.textContent || '';
    const heads = [...d.querySelectorAll('.el-table__header th .cell')].map(e => e.textContent.trim());
    return { open: true, n: trs.length, footer, meta: meta.slice(0, 120), title, heads };
  })()`)
  check('月度盈利明细弹窗：全量设备行、七列（设备/类型/收入/折旧/直接成本/总成本/盈利）', dlg.open && dlg.n === PROFIT_ALL.rows.length && dlg.heads.length === 7 && dlg.title.includes('月度盈利明细') && dlg.title.includes(`${pick.month}月`), JSON.stringify({ n: dlg.n, heads: dlg.heads, title: dlg.title, month: pick.month }))
  check('弹窗总计利润与该月 API 值一致、口径说明存在', dlg.footer[6] === fmt(profitMonths[pick.month - 1]) && dlg.meta.includes('盈利为收入减折旧分摊与直接支出'), JSON.stringify({ footerProfit: dlg.footer[6], expect: fmt(profitMonths[pick.month - 1]), meta: dlg.meta }))
  await shot('sm-profit-detail.png')
  await evaluate(`[...document.querySelectorAll('.el-dialog')].find(x => (x.querySelector('.el-dialog__title')?.textContent || '').includes('月度盈利明细'))?.querySelector('.el-dialog__headerbtn')?.click()`)
  await sleep(600)

  // A4) 盈利图表视图：利润折线（零轴分色+累计副线）整行单图渲染（canvas ink 采样）
  await evaluate(`document.querySelectorAll('.summary-page .view-switch-item')[1].click()`)
  await sleep(1800)
  const chartsView = await evaluate(`(() => {
    const thumb = document.querySelector('.summary-page .view-switch-thumb');
    const canvases = [...document.querySelectorAll('.profit-summary .chart-card canvas')].map(c => { let ink = 0; try { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; for (let i = 3; i < d.length; i += 40) if (d[i] > 0) ink++; } catch (e) { ink = -1 } return { w: c.width, h: c.height, ink } });
    const cards = [...document.querySelectorAll('.profit-summary .chart-card')].map(c => { const r = c.getBoundingClientRect(); return { top: Math.round(r.top), left: Math.round(r.left), w: Math.round(r.width) }; });
    const titles = [...document.querySelectorAll('.profit-summary .chart-title')].map(e => e.textContent.trim());
    const tableHidden = document.querySelector('.profit-summary .table-card').getBoundingClientRect().height === 0;
    return { isCharts: thumb.classList.contains('is-charts'), canvases, cards, titles, tableHidden };
  })()`)
  const rendered = chartsView.canvases.length === 1 && chartsView.canvases.every((c) => c.w > 100 && c.h > 100 && c.ink > 100)
  const fullRow = chartsView.cards.length === 1 && chartsView.cards[0].w > 800
  check('盈利图表：月度盈利折线单图整行实际渲染', chartsView.isCharts && rendered && fullRow && chartsView.tableHidden && chartsView.titles.join(',') === '月度盈利', JSON.stringify(chartsView))
  await shot('sm-profit-charts.png')

  // A4b) 悬停十字准星 tooltip：含利润/累计利润双序列与 Rp 金额
  const hoverAt = await evaluate(`(() => { const r = document.querySelector('.profit-summary .chart-box').getBoundingClientRect(); return { x: Math.round(r.left + r.width * 0.55), y: Math.round(r.top + r.height * 0.5) } })()`)
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: hoverAt.x, y: hoverAt.y })
  await sleep(700)
  const tipText = await evaluate(`(() => { const el = [...document.querySelectorAll('.profit-summary .chart-box div')].find(d => d.style.position === 'absolute' && d.textContent.includes('Rp')); return el ? el.textContent : '' })()`)
  check('盈利图表悬停 tooltip：含利润/累计利润序列与 Rp 金额', tipText.includes('利润') && tipText.includes('累计利润') && tipText.includes('Rp'), tipText.slice(0, 120))
  await shot('sm-profit-charts-tip.png')
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 5, y: 5 })
  await sleep(400)

  // A5) 双视图导出：图表视图导出单 sheet 嵌月度盈利图（盈利对比表已移除）、总计口径正确；表格视图导出纯表格
  const DL_DIR = path.join(ROOT, 'tests', '.downloads-summary')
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
  await clickExport() // 图表视图
  const chartFile = await waitDownload(t1)
  const chartBuf = chartFile ? fs.readFileSync(chartFile) : Buffer.alloc(0)
  check('折线图档导出仅含月度盈利图快照且文件名随档名（盈利折线图_）', !!chartFile && path.basename(chartFile).startsWith('盈利折线图_') && chartBuf.slice(0, 2).toString() === 'PK' && chartBuf.includes(Buffer.from('xl/media/image1.png')) && !chartBuf.includes(Buffer.from('xl/media/image2.png')), chartFile || 'no file')
  if (chartFile) {
    const feRequire = createRequire(path.join(ROOT, 'frontend/'))
    const ExcelJS = feRequire('exceljs')
    const wb = new ExcelJS.Workbook()
    await wb.xlsx.readFile(chartFile)
    const names = wb.worksheets.map(w => w.name)
    const imgs = wb.worksheets.map(w => w.getImages().length)
    let totalRow = null
    wb.worksheets[0].eachRow(r => { if (r.getCell(1).value === '总计') totalRow = r })
    const inc = totalRow ? Number(totalRow.getCell(2).value) : 0
    const profit = totalRow ? Number(totalRow.getCell(4).value) : 0
    check('导出工作簿仅月度盈利一表嵌一图，总计与 API 口径一致', names.length === 1 && names[0] === '月度盈利' && imgs.length === 1 && imgs[0] === 1 && inc === Math.round(PROFIT_ALL.totals.grand_income) && profit === Math.round(PROFIT_ALL.totals.grand), JSON.stringify({ names, imgs, inc, profit }))
  }
  await evaluate(`document.querySelectorAll('.summary-page .view-switch-item')[0].click()`)
  await sleep(900)
  const t2 = Date.now()
  await clickExport() // 表格视图
  const tableFile = await waitDownload(t2)
  const tableBuf = tableFile ? fs.readFileSync(tableFile) : Buffer.alloc(0)
  check('看板档导出文件名随档名（盈利图表_）且内嵌两张看板图快照', !!tableFile && path.basename(tableFile).startsWith('盈利图表_') && tableBuf.slice(0, 2).toString() === 'PK' && tableBuf.includes(Buffer.from('xl/media/image1.png')) && tableBuf.includes(Buffer.from('xl/media/image2.png')), tableFile || 'no file')
  if (tableFile) {
    const feRequire = createRequire(path.join(ROOT, 'frontend/'))
    const ExcelJS = feRequire('exceljs')
    const wb = new ExcelJS.Workbook()
    await wb.xlsx.readFile(tableFile)
    const ws = wb.worksheets[0]
    const cellV = (r, c) => ws.getCell(r, c).value
    const merges = (ws.model.merges || []).filter(m => m.startsWith('E'))
    const monthsOkX = Array.from({ length: 12 }, (_, i) =>
      cellV(i + 2, 1) === `${i + 1}月` && Number(cellV(i + 2, 2)) === Math.round(PROFIT_ALL.totals.monthly_income[i]) && Number(cellV(i + 2, 3)) === Math.round(PROFIT_ALL.totals.monthly_cost[i]) && Number(cellV(i + 2, 4)) === Math.round(PROFIT_ALL.totals.monthly_income[i] - PROFIT_ALL.totals.monthly_cost[i])).every(Boolean)
    const kpiOkX = merges.length === 6 && Number(cellV(2, 5)) === Math.round(KPI_ALL.received) && cellV(4, 5) === '实际支出' && Number(cellV(6, 5)) === Math.round(KPI_ALL.cost) && cellV(8, 5) === '浮动盈亏' && Number(cellV(10, 5)) === Math.round(KPI_ALL.float) && cellV(12, 5) === '浮动盈亏(不含设备折旧)'
    const totalOkX = cellV(14, 1) === '合计' && Number(cellV(14, 2)) === Math.round(KPI_ALL.income) && Number(cellV(14, 3)) === Math.round(KPI_ALL.cost) && Number(cellV(14, 4)) === Math.round(KPI_ALL.profit) && Number(cellV(14, 5)) === Math.round(KPI_ALL.exDep)
    check('表格导出：12 月行+合计、右栏 6 合并块、金额与 API 一致', ws.name === '盈利汇总' && monthsOkX && kpiOkX && totalOkX, JSON.stringify({ name: ws.name, merges, m1: [cellV(2, 2), cellV(2, 3), cellV(2, 4)], total: [cellV(14, 2), cellV(14, 3), cellV(14, 4), cellV(14, 5)] }))
    const imgRows = ws.getImages().map(im => im.range.tl.row)
    check('看板图块位于月度表下方不压表（首图锚行≥16）', imgRows.length === 2 && Math.min(...imgRows) >= 16, JSON.stringify(imgRows))
  }

  // B) 共享筛选传播：ITSS（project_id=11）盈利看板同口径；切收入域同口径
  await send('Page.navigate', { url: `${WEB}/summary?tab=profit&year=2026&project_id=11` })
  await sleep(4000)
  const scopedProfit = await evaluate(`(() => {
    const cols = [...document.querySelectorAll('.profit-summary .p-col')].map(c => {
      const bar = c.querySelector('.bar-profit');
      return { hasBar: !!bar, neg: !!bar && bar.classList.contains('is-neg'), bottom: bar ? parseFloat(bar.style.bottom) : null, height: bar ? parseFloat(bar.style.height) : null };
    });
    const cumVal = document.querySelector('.profit-summary .cum-val')?.textContent.trim();
    const stats = [...document.querySelectorAll('.profit-summary .stat-row .stat-val')].map(e => e.textContent.trim());
    const sel = [...document.querySelectorAll('.summary-page .filter-form .el-select__selected-item, .summary-page .filter-form .el-select__placeholder')].map(e => e.textContent.trim());
    const overflow = document.documentElement.scrollWidth - document.documentElement.clientWidth;
    return { cols, cumVal, stats, sel, overflow };
  })()`)
  const itssProfits = profitsOf(PROFIT_ITSS)
  const iGeom = pnlGeom(itssProfits)
  const scopedBarsOk = scopedProfit.cols.length === 12 && scopedProfit.cols.every((c, i) => {
    const p = itssProfits[i]
    const h = p !== 0 && iGeom.range > 0 ? Math.max(1.5, (Math.abs(p) / iGeom.range) * 100) : 0
    return c.hasBar === (p !== 0) && c.neg === (p < 0) && (p !== 0 ? near(c.bottom, p >= 0 ? iGeom.zero : iGeom.zero - h) && near(c.height, h) : true)
  })
  check('ITSS 盈利口径与 API 一致（柱高/累计/资金口径）', scopedBarsOk && scopedProfit.cumVal === fmtRp(KPI_ITSS.profit) && scopedProfit.stats[0] === fmtRp(KPI_ITSS.received) && scopedProfit.stats[2] === fmtRp(KPI_ITSS.float) && scopedProfit.stats[3] === fmtRp(KPI_ITSS.exDep) && scopedProfit.overflow <= 1, JSON.stringify({ ...scopedProfit, expect: [fmtRp(KPI_ITSS.profit), fmtRp(KPI_ITSS.received)] }))
  await evaluate(`document.querySelectorAll('.summary-page .domain-switch-item')[1].click()`)
  await sleep(2500)
  const scopedIncome = await evaluate(`(() => {
    const groupN = document.querySelectorAll('.income-summary .group-row').length;
    const cols = document.querySelectorAll('.income-summary .m-col').length;
    const tiles = [...document.querySelectorAll('.income-summary .kpi-band .kpi-tile')].map(t => t.querySelector('.kpi-num')?.textContent.trim() || '');
    const thumb = document.querySelector('.summary-page .domain-switch-thumb')?.className || '';
    const overflow = document.documentElement.scrollWidth - document.documentElement.clientWidth;
    return { groupN, cols, tiles, thumb, tab: new URLSearchParams(location.search).get('tab'), overflow, visible: document.querySelector('.income-summary .table-card').getBoundingClientRect().height > 100 };
  })()`)
  check('切收入域共享筛选生效：ITSS 看板口径与 API 一致、query tab=income', scopedIncome.cols === 12 && scopedIncome.groupN === INCOME_ITSS.equipment_groups.length && scopedIncome.tiles[0] === fmtRp(INCOME_ITSS.totals.grand_actual) && scopedIncome.tiles[1] === fmtRp(INCOME_ITSS.totals.received) && scopedIncome.thumb.includes('is-income') && scopedIncome.tab === 'income' && scopedIncome.overflow <= 1 && scopedIncome.visible, JSON.stringify({ ...scopedIncome, expect: [fmtRp(INCOME_ITSS.totals.grand_actual), fmtRp(INCOME_ITSS.totals.received)] }))
  await shot('sm-income.png')
  await evaluate(`document.querySelectorAll('.summary-page .domain-switch-item')[0].click()`)
  await sleep(2500)
  const scopedCost = await evaluate(`(() => {
    const card = document.querySelector('.cost-summary .table-card');
    const rows = document.querySelectorAll('.cost-summary .table-card .el-table__body tbody tr').length;
    const thumb = document.querySelector('.summary-page .domain-switch-thumb')?.className || '';
    const truncated = [...document.querySelectorAll('.cost-summary .table-card .num-cell, .cost-summary .table-card .total-cell')].filter(e => e.scrollWidth > e.clientWidth + 1).length;
    return { rows, thumb, tab: new URLSearchParams(location.search).get('tab'), truncated, visible: card.getBoundingClientRect().height > 100, h: Math.round(card.getBoundingClientRect().height) };
  })()`)
  check('切支出域共享筛选生效且隐藏后列宽自适应（零截断）', scopedCost.rows > 0 && scopedCost.thumb.includes('is-cost') && scopedCost.tab === 'cost' && scopedCost.truncated === 0 && scopedCost.visible, JSON.stringify(scopedCost))
  await shot('sm-cost.png')

  // C) 状态保活：收入域切图表 → 切盈利 → 切回收入，图表视图与渲染保持
  await evaluate(`document.querySelectorAll('.summary-page .domain-switch-item')[1].click()`)
  await sleep(1200)
  await evaluate(`document.querySelectorAll('.summary-page .view-switch-item')[1].click()`)
  await sleep(1200)
  await evaluate(`document.querySelectorAll('.summary-page .domain-switch-item')[2].click()`)
  await sleep(1200)
  await evaluate(`document.querySelectorAll('.summary-page .domain-switch-item')[1].click()`)
  await sleep(1500)
  const keep = await evaluate(`(() => {
    const thumb = document.querySelector('.summary-page .view-switch-thumb');
    const canvases = [...document.querySelectorAll('.income-summary .chart-card canvas')].map(c => ({ w: c.width, h: c.height }));
    return { isCharts: thumb.classList.contains('is-charts'), canvases, domain: document.querySelector('.summary-page .domain-switch-thumb')?.className || '', labels: [...document.querySelectorAll('.summary-page .view-switch-item')].map(b => b.textContent.trim()) };
  })()`)
  check('三域往返切换子视图状态保活（图表视图不丢失、尺寸正常）', keep.isCharts && keep.domain.includes('is-income') && keep.canvases.length === 1 && keep.canvases.every(c => c.w > 100 && c.h > 100), JSON.stringify(keep))
  check('切回收入域后切换器文案随域更新：收入图表/收入折线图', keep.labels?.join(',') === '收入图表,收入折线图', JSON.stringify(keep.labels))

  // D) 旧路由 redirect：/cost-summary、/income-summary → /summary?tab=…
  await send('Page.navigate', { url: `${WEB}/cost-summary?year=2026` })
  await sleep(2500)
  const r1 = await evaluate(`(() => ({ path: location.pathname, tab: new URLSearchParams(location.search).get('tab'), year: new URLSearchParams(location.search).get('year'), domain: document.querySelector('.summary-page .domain-switch-thumb')?.className || '' }))()`)
  check('旧路由 /cost-summary 重定向 /summary?tab=cost 保留 query', r1.path === '/summary' && r1.tab === 'cost' && r1.year === '2026' && r1.domain.includes('is-cost'), JSON.stringify(r1))
  await send('Page.navigate', { url: `${WEB}/income-summary` })
  await sleep(2500)
  const r2 = await evaluate(`(() => ({ path: location.pathname, tab: new URLSearchParams(location.search).get('tab'), domain: document.querySelector('.summary-page .domain-switch-thumb')?.className || '' }))()`)
  check('旧路由 /income-summary 重定向 /summary?tab=income', r2.path === '/summary' && r2.tab === 'income' && r2.domain.includes('is-income'), JSON.stringify(r2))

  // E) 移动端：无横向溢出、域切换器整行
  await send('Page.navigate', { url: `${WEB}/summary?tab=profit` })
  await sleep(3000)
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true })
  await sleep(1500)
  const mobile = await evaluate(`(() => ({
    overflow: Math.max(document.documentElement.scrollWidth - document.documentElement.clientWidth, (() => { const m = document.querySelector('.main'); return m ? m.scrollWidth - m.clientWidth : 0 })()),
    tilesVisible: [...document.querySelectorAll('.summary-page .kpi-band .kpi-tile')].every(t => t.getBoundingClientRect().right <= window.innerWidth + 1),
    valOverlap: (() => { const r = [...document.querySelectorAll('.profit-summary .p-col .p-val')].map(e => e.getBoundingClientRect()); let n = 0; for (let i = 1; i < r.length; i++) { const a = r[i - 1], b = r[i]; if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) n++; } return n; })(),
    colsFit: (() => { const p = document.querySelector('.profit-summary .pnl-panel').getBoundingClientRect(); return [...document.querySelectorAll('.profit-summary .p-col')].every(c => { const b = c.getBoundingClientRect(); return b.right <= p.right + 1 && b.left >= p.left - 1; }); })(),
    dsWidth: Math.round(document.querySelector('.summary-page .domain-switch').getBoundingClientRect().width),
    rowW: Math.round(document.querySelector('.summary-page .filter-row').getBoundingClientRect().width),
    itemH: Math.max(...[...document.querySelectorAll('.summary-page .domain-switch-item')].map(e => Math.round(e.getBoundingClientRect().height))),
    headerH: Math.round(document.querySelector('.page-breadcrumb').getBoundingClientRect().height),
    pnlCols: document.querySelectorAll('.profit-summary .p-col').length,
    stacked: (() => { const a = document.querySelector('.profit-summary .pnl-panel').getBoundingClientRect(); const b = document.querySelector('.profit-summary .cash-panel').getBoundingClientRect(); return b.top >= a.bottom - 2 })(),
    innerWidth: window.innerWidth
  }))()`)
  check('移动端无横向溢出且域切换器整行', mobile.overflow <= 1 && mobile.tilesVisible && mobile.dsWidth >= mobile.rowW - 2 && mobile.rowW > 200, JSON.stringify(mobile))
  check('移动端三档标签单行不堆字、顶栏面包屑单行', mobile.itemH <= 34 && mobile.headerH <= 30, JSON.stringify({ itemH: mobile.itemH, crumbH: mobile.headerH }))
  check('移动端盈利看板 12 柱完整、双面板上下堆叠', mobile.pnlCols === 12 && mobile.stacked && mobile.colsFit === true, JSON.stringify({ pnlCols: mobile.pnlCols, stacked: mobile.stacked, colsFit: mobile.colsFit }))
  check('移动端相邻月直标零交叠（错行避让生效）', mobile.valOverlap === 0, JSON.stringify({ valOverlap: mobile.valOverlap }))
  await shot('sm-mobile.png')
  // 滚动到盈亏面板补拍图表区（首屏仅指标带），目视错行直标/胶囊
  await evaluate(`(() => { const m = document.querySelector('.main'); const p = document.querySelector('.profit-summary .pnl-panel'); m.scrollTop = p.getBoundingClientRect().top + m.scrollTop - 60; return m.scrollTop })()`)
  await sleep(600)
  await shot('sm-mobile-chart.png')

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