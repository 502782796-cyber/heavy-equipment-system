/**
 * 支出汇总页视图切换器校验（无头 Chrome + CDP）
 * 检查：切换器与筛选同行、表格/图表视图切换、图表渲染尺寸、移动端无横向溢出、控制台无 error
 * 运行：node tests/verify-costsummary-switch.mjs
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
const PORT = 9344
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
  await send('Page.navigate', { url: `${WEB}/summary?tab=cost` })
  await sleep(3500)

  // 1) 切换器与筛选条件同行，且位于筛选右侧
  const layout = await evaluate(`(() => {
    const sw = document.querySelector('.summary-page .view-switch');
    const form = document.querySelector('.summary-page .filter-form');
    if (!sw || !form) return { ok: false };
    const a = sw.getBoundingClientRect(), b = form.getBoundingClientRect();
    return { ok: true, sameRow: Math.abs((a.top + a.height / 2) - (b.top + b.height / 2)) < 12, right: a.left >= b.right - 2, items: sw.querySelectorAll('.view-switch-item').length, labels: [...sw.querySelectorAll('.view-switch-item')].map(b => b.textContent.trim()) };
  })()`)
  check('切换器存在且与筛选同行居右', layout.ok && layout.sameRow && layout.right && layout.items === 2, JSON.stringify(layout))
  check('视图切换器两档文案：支出图表/支出折线图', layout.labels?.join(',') === '支出图表,支出折线图', JSON.stringify(layout.labels))

  // 2) 默认表格视图：整页全量行 + 无旧分页/类别标签残留
  const tableView = await evaluate(`(() => {
    const rows = document.querySelectorAll('.cost-summary .table-card .el-table__body tbody tr').length;
    const pager = !!document.querySelector('.el-pagination');
    const headless = !document.querySelector('.cost-summary .view-tabs .el-tabs__header') || getComputedStyle(document.querySelector('.cost-summary .view-tabs .el-tabs__header')).display === 'none';
    const tableVisible = !!document.querySelector('.cost-summary .table-card') && document.querySelector('.cost-summary .table-card').getBoundingClientRect().height > 100;
    const truncated = [...document.querySelectorAll('.cost-summary .table-card .num-cell, .cost-summary .table-card .total-cell, .cost-summary .table-card td.col-cat .cell')].filter(e => e.scrollWidth > e.clientWidth + 1).length;
    const sample = [...document.querySelectorAll('.cost-summary .table-card .num-cell, .cost-summary .table-card .total-cell, .cost-summary .table-card td.col-cat .cell')].filter(e => e.scrollWidth > e.clientWidth + 1).slice(0, 5).map(e => ({ cls: e.className, cw: e.clientWidth, sw: e.scrollWidth, txt: e.textContent, td: e.closest('td')?.className }));
    const hbar = document.querySelector('.cost-summary .table-card .el-scrollbar__bar.is-horizontal');
    const hscroll = !!hbar && getComputedStyle(hbar).display !== 'none';
    const bodyW = document.querySelector('.cost-summary .table-card .el-table__body')?.getBoundingClientRect().width || 0;
    const wrapW = document.querySelector('.cost-summary .table-card .el-table__body-wrapper')?.getBoundingClientRect().width || 0;
    const footerTruncated = [...document.querySelectorAll('.cost-summary .table-card .el-table__footer .cell')].filter(e => e.scrollWidth > e.clientWidth + 1).map(e => ({ t: e.textContent, cw: e.clientWidth, sw: e.scrollWidth, f: getComputedStyle(e).fontFamily.slice(0, 30), fs: getComputedStyle(e).fontSize }));
    const mbCells = [...document.querySelectorAll('.cost-summary .table-card .num-cell, .cost-summary .table-card .total-cell, .cost-summary .table-card .el-table__footer .cell')].filter(e => /[0-9][MB]$/.test(e.textContent.trim())).map(e => e.textContent);
    return { rows, pager, headless, tableVisible, truncated, sample, hscroll, bodyW: Math.round(bodyW), wrapW: Math.round(wrapW), footerTruncated, mbCells };
  })()`)
  check('表格视图一整页全量行、无分页组件、标签头隐藏', tableView.rows >= 20 && !tableView.pager && tableView.headless && tableView.tableVisible, JSON.stringify(tableView))
  check('金额单元格零截断', tableView.truncated === 0, `truncated=${tableView.truncated} sample=${JSON.stringify(tableView.sample)}`)
  check('无横向滚动条且总计行不截断', !tableView.hscroll && tableView.bodyW <= tableView.wrapW + 1 && tableView.footerTruncated.length === 0, `hscroll=${tableView.hscroll} bodyW=${tableView.bodyW} wrapW=${tableView.wrapW} footer=${JSON.stringify(tableView.footerTruncated)}`)
  check('表格数据无 M/B 缩写', tableView.mbCells.length === 0, JSON.stringify(tableView.mbCells.slice(0, 5)))
  await shot('cs-switch-table.png')

  // 2b) 窄屏桌面 1366×768：同样无横向滚动条、零截断
  await send('Emulation.setDeviceMetricsOverride', { width: 1366, height: 768, deviceScaleFactor: 1, mobile: false })
  await sleep(1000)
  const laptop = await evaluate(`(() => {
    const truncated = [...document.querySelectorAll('.cost-summary .table-card .num-cell, .cost-summary .table-card .total-cell, .cost-summary .table-card td.col-cat .cell')].filter(e => e.scrollWidth > e.clientWidth + 1).length;
    const hbar = document.querySelector('.cost-summary .table-card .el-scrollbar__bar.is-horizontal');
    const hscroll = !!hbar && getComputedStyle(hbar).display !== 'none';
    const footerTruncated = [...document.querySelectorAll('.cost-summary .table-card .el-table__footer .cell')].filter(e => e.scrollWidth > e.clientWidth + 1).length;
    return { truncated, hscroll, footerTruncated };
  })()`)
  check('1366 笔记本视口无横向滚动条且零截断', !laptop.hscroll && laptop.truncated === 0 && laptop.footerTruncated === 0, JSON.stringify(laptop))
  await send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 1000, deviceScaleFactor: 1, mobile: false })
  await sleep(800)

  // 3) 切到图表视图：滑块换档 + 两张折线图同屏渲染
  await evaluate(`document.querySelectorAll('.summary-page .view-switch-item')[1].click()`)
  await sleep(1500)
  const chartsView = await evaluate(`(() => {
    const thumb = document.querySelector('.summary-page .view-switch-thumb');
    const canvases = [...document.querySelectorAll('.cost-summary .chart-card canvas')].map(c => { let ink = 0; try { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; for (let i = 3; i < d.length; i += 40) if (d[i] > 0) ink++; } catch (e) { ink = -1 } return { w: c.width, h: c.height, ink } });
    const cards = [...document.querySelectorAll('.cost-summary .chart-card')].map(c => { const r = c.getBoundingClientRect(); return { top: Math.round(r.top), left: Math.round(r.left), w: Math.round(r.width) }; });
    const titles = [...document.querySelectorAll('.cost-summary .chart-title')].map(e => e.textContent.trim());
    const tableHidden = document.querySelector('.cost-summary .table-card').getBoundingClientRect().height === 0;
    return { isCharts: thumb.classList.contains('is-charts'), canvases, cards, titles, tableHidden };
  })()`)
  const rendered = chartsView.canvases.length === 2 && chartsView.canvases.every((c) => c.w > 100 && c.h > 100 && c.ink > 100)
  const sideBySide = chartsView.cards.length === 2 && Math.abs(chartsView.cards[0].top - chartsView.cards[1].top) < 8 && chartsView.cards[1].left > chartsView.cards[0].left
  check('图表视图：滑块换档、月度支出/类别趋势两折线图并排实际渲染', chartsView.isCharts && rendered && sideBySide && chartsView.tableHidden && chartsView.titles.join(',') === '月度支出,类别趋势', JSON.stringify(chartsView))
  await shot('cs-switch-charts.png')

  // 3b) 悬停十字准星 tooltip：含总支出/折旧/直接成本序列与 Rp 金额
  const hoverAt = await evaluate(`(() => { const r = document.querySelector('.cost-summary .chart-box').getBoundingClientRect(); return { x: Math.round(r.left + r.width * 0.55), y: Math.round(r.top + r.height * 0.5) } })()`)
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: hoverAt.x, y: hoverAt.y })
  await sleep(700)
  const tipText = await evaluate(`(() => { const el = [...document.querySelectorAll('.cost-summary .chart-box div')].find(d => d.style.position === 'absolute' && d.textContent.includes('Rp')); return el ? el.textContent : '' })()`)
  check('支出图表悬停 tooltip：含总支出/折旧/直接成本序列与 Rp 金额', tipText.includes('总支出') && tipText.includes('折旧') && tipText.includes('直接成本') && tipText.includes('Rp'), tipText.slice(0, 140))
  await shot('cs-switch-charts-tip.png')
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 5, y: 5 })
  await sleep(400)

  // 4) 切回表格视图稳定可重复
  await evaluate(`document.querySelectorAll('.summary-page .view-switch-item')[0].click()`)
  await sleep(900)
  const back = await evaluate(`(() => {
    const thumb = document.querySelector('.summary-page .view-switch-thumb');
    return { isTable: !thumb.classList.contains('is-charts'), tableH: Math.round(document.querySelector('.cost-summary .table-card').getBoundingClientRect().height) };
  })()`)
  check('切回表格视图正常', back.isTable && back.tableH > 100, JSON.stringify(back))
  await evaluate(`document.querySelectorAll('.summary-page .view-switch-item')[1].click()`)
  await sleep(900)
  const again = await evaluate(`[...document.querySelectorAll('.cost-summary .chart-card canvas')].every(c => c.width > 100)`)
  check('重复切换图表尺寸不丢失', again === true)

  // 4.5) 导出跟随视图：图表视图导出含两张图表快照的 Excel；表格视图导出仍为纯表格
  const DL_DIR = path.join(ROOT, 'tests', '.downloads')
  fs.mkdirSync(DL_DIR, { recursive: true })
  // 下载 plumbing：浏览器级 allowAndName + 页面级 Page.setDownloadBehavior（headless 实测可落盘组合）
  const ver = await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json()
  const bws = new WebSocket(ver.webSocketDebuggerUrl)
  await new Promise((r) => { bws.onopen = r })
  bws.send(JSON.stringify({ id: 9001, method: 'Browser.setDownloadBehavior', params: { behavior: 'allowAndName', downloadPath: DL_DIR, eventsEnabled: true } }))
  await send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: DL_DIR })
  const waitDownload = async (since) => {
    for (let i = 0; i < 70; i++) {
      await sleep(500)
      // 按 mtime 识别新落盘文件（同名覆盖下载不会改名）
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
  check('折线图档导出含两张图表快照且文件名随档名（支出折线图_）', !!chartFile && path.basename(chartFile).startsWith('支出折线图_') && chartBuf.slice(0, 2).toString() === 'PK' && chartBuf.includes(Buffer.from('xl/media/image1.png')) && chartBuf.includes(Buffer.from('xl/media/image2.png')), chartFile || 'no file')
  // 工作簿内容复核：两表各嵌一图；sheet1 口径三行（总支出=折旧+直接成本）；sheet2 类别趋势数据行
  if (chartFile) {
    const feRequire = createRequire(path.join(ROOT, 'frontend/'))
    const ExcelJS = feRequire('exceljs')
    const wb = new ExcelJS.Workbook()
    await wb.xlsx.readFile(chartFile)
    const names = wb.worksheets.map(w => w.name)
    const imgs = wb.worksheets.map(w => w.getImages().length)
    let totalRow = null, depRow = null, directRow = null
    wb.worksheets[0].eachRow(r => {
      const v = r.getCell(1).value
      if (v === '总支出') totalRow = r
      if (v === '折旧') depRow = r
      if (v === '直接成本') directRow = r
    })
    const splitOk = !!totalRow && !!depRow && !!directRow && Array.from({ length: 12 }, (_, m) => Math.abs(Number(totalRow.getCell(m + 2).value) - Number(depRow.getCell(m + 2).value) - Number(directRow.getCell(m + 2).value)) <= 1).every(Boolean) // 逐行四舍五入允许 ±1 尾差
    let catRows = 0
    wb.worksheets[1].eachRow(r => { if (typeof r.getCell(14).value === 'number') catRows++ })
    check('导出两表各嵌一图：口径三行自洽且类别趋势有数据', names.join(',') === '月度支出,类别趋势' && imgs.every(n => n === 1) && splitOk && Number(totalRow.getCell(14).value) > 0 && catRows >= 3, JSON.stringify({ names, imgs, splitOk, total: totalRow?.getCell(14).value, catRows }))
  }
  await evaluate(`document.querySelectorAll('.summary-page .view-switch-item')[0].click()`)
  await sleep(900)
  const t2 = Date.now()
  await clickExport() // 切回表格视图
  const tableFile = await waitDownload(t2)
  const tableBuf = tableFile ? fs.readFileSync(tableFile) : Buffer.alloc(0)
  check('表格档导出仍为纯表格无图片且文件名随档名（支出图表_）', !!tableFile && path.basename(tableFile).startsWith('支出图表_') && tableBuf.slice(0, 2).toString() === 'PK' && !tableBuf.includes(Buffer.from('xl/media/')), tableFile || 'no file')

  // 6) 统计报表支出标签：子项目下拉取消、名称超链接弹出全屏支出汇总窗口（不跳页）
  await send('Page.navigate', { url: `${WEB}/report` })
  await sleep(3000)
  await evaluate(`[...document.querySelectorAll('.metric-tabs .el-tabs__item')].find(e => e.textContent.trim() === '支出')?.click()`)
  await sleep(1200)
  const costTab = await evaluate(`(() => {
    const pane = document.querySelectorAll('.metric-tabs .el-tab-pane')[1];
    return { drills: pane.querySelectorAll('.proj-drill').length, links: pane.querySelectorAll('.proj-link').length, firstLink: pane.querySelector('.proj-link')?.textContent?.trim() || '' };
  })()`)
  check('支出标签子项目下拉取消、名称为超链接', costTab.drills === 0 && costTab.links > 0 && !!costTab.firstLink, JSON.stringify(costTab))
  await shot('report-cost-links.png')
  await evaluate(`document.querySelectorAll('.metric-tabs .el-tab-pane')[1].querySelector('.proj-link').click()`)
  await sleep(3500)
  const popup = await evaluate(`(() => {
    const dlg = [...document.querySelectorAll('.el-dialog')].find(d => d.querySelector('.cost-summary'));
    if (!dlg) return { open: false };
    const hbar = dlg.querySelector('.table-card .el-scrollbar__bar.is-horizontal');
    const truncated = [...dlg.querySelectorAll('.table-card .num-cell, .table-card .total-cell')].filter(e => e.scrollWidth > e.clientWidth + 1).length;
    const r = dlg.getBoundingClientRect();
    return {
      open: true, fullscreen: dlg.classList.contains('is-fullscreen'),
      title: dlg.querySelector('.el-dialog__title')?.textContent || '',
      rows: dlg.querySelectorAll('.table-card .el-table__body tbody tr').length,
      hscroll: !!hbar && getComputedStyle(hbar).display !== 'none', truncated,
      hasSwitch: !!dlg.querySelector('.view-switch'), switchLabels: [...dlg.querySelectorAll('.view-switch-item')].map(b => b.textContent.trim()), yearSelects: dlg.querySelectorAll('.filter-form .el-select').length,
      detailLinks: dlg.querySelectorAll('.detail-link').length,
      w: Math.round(r.width), h: Math.round(r.height), vw: window.innerWidth, vh: window.innerHeight,
      path: location.pathname,
    };
  })()`)
  check('超链接弹出全屏支出汇总窗口且不跳页', popup.open && popup.fullscreen && popup.path === '/report' && popup.w === popup.vw && popup.h === popup.vh && popup.rows > 0 && popup.hasSwitch && popup.yearSelects === 0, JSON.stringify(popup))
  check('弹窗为所选项目口径（折旧下钻可见）', popup.detailLinks >= 2, JSON.stringify({ detailLinks: popup.detailLinks }))
  check('嵌入弹窗切换器文案：支出图表/支出折线图', popup.switchLabels?.join(',') === '支出图表,支出折线图', JSON.stringify(popup.switchLabels))
  check('弹窗与页面同尺寸且无横滚/零截断', !popup.hscroll && popup.truncated === 0, JSON.stringify({ hscroll: popup.hscroll, truncated: popup.truncated }))
  check('弹窗标题含项目与年份', popup.title.includes(costTab.firstLink) && popup.title.includes('2026'), popup.title)
  await shot('cs-popup-table.png')
  await evaluate(`[...document.querySelectorAll('.el-dialog .view-switch-item')][1].click()`)
  await sleep(1500)
  const popupCharts = await evaluate(`(() => {
    const dlg = [...document.querySelectorAll('.el-dialog')].find(d => d.querySelector('.cost-summary'));
    return { canvases: [...dlg.querySelectorAll('.chart-card canvas')].map(c => { let ink = 0; try { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; for (let i = 3; i < d.length; i += 40) if (d[i] > 0) ink++; } catch (e) { ink = -1 } return { w: c.width, h: c.height, ink } }) };
  })()`)
  check('弹窗内图表视图并排渲染两图', popupCharts.canvases.length === 2 && popupCharts.canvases.every(c => c.w > 100 && c.h > 100 && c.ink > 100), JSON.stringify(popupCharts))
  await shot('cs-popup-charts.png')
  // 嵌套下钻明细弹窗应叠在支出汇总弹窗之上
  await evaluate(`[...document.querySelectorAll('.el-dialog .view-switch-item')][0].click()`)
  await sleep(800)
  await evaluate(`[...document.querySelectorAll('.el-dialog .detail-link')].pop()?.click()`)
  await sleep(1500)
  const nested = await evaluate(`(() => {
    const ovs = [...document.querySelectorAll('.el-overlay')].filter(o => getComputedStyle(o).display !== 'none');
    const costOv = ovs.find(o => o.querySelector('.cost-summary'));
    const detailOv = ovs.find(o => o.querySelector('.detail-meta'));
    const detailRows = detailOv ? detailOv.querySelectorAll('.el-table__body tbody tr').length : 0;
    const meta = detailOv ? (detailOv.querySelector('.detail-meta')?.textContent || '') : '';
    return { count: ovs.length, zCost: costOv ? +getComputedStyle(costOv).zIndex : null, zDetail: detailOv ? +getComputedStyle(detailOv).zIndex : null, detailRows, meta: meta.slice(0, 40) };
  })()`)
  check('下钻明细弹窗叠在支出汇总弹窗之上', nested.zDetail != null && nested.zCost != null && nested.zDetail > nested.zCost, JSON.stringify(nested))
  check('下钻明细弹窗有数据', nested.detailRows > 0 && !/共 0 条/.test(nested.meta), JSON.stringify({ rows: nested.detailRows, meta: nested.meta }))
  await evaluate(`[...document.querySelectorAll('.el-overlay')].filter(o => getComputedStyle(o).display !== 'none' && o.querySelector('.detail-meta')).pop()?.querySelector('.el-dialog__headerbtn')?.click()`)
  await sleep(600)
  await evaluate(`[...document.querySelectorAll('.el-overlay')].filter(o => getComputedStyle(o).display !== 'none' && o.querySelector('.cost-summary')).pop()?.querySelector('.el-dialog__headerbtn')?.click()`)
  await sleep(800)
  const closed = await evaluate(`[...document.querySelectorAll('.el-overlay')].filter(o => getComputedStyle(o).display !== 'none' && o.querySelector('.cost-summary')).length`)
  check('弹窗正常关闭', closed === 0, String(closed))
  await evaluate(`document.querySelectorAll('.metric-tabs .el-tab-pane')[1].querySelectorAll('.proj-link')[1].click()`)
  await sleep(3000)
  const second = await evaluate(`(() => {
    const dlg = [...document.querySelectorAll('.el-dialog')].find(d => d.querySelector('.cost-summary'));
    return { title: dlg?.querySelector('.el-dialog__title')?.textContent || '', rows: dlg?.querySelectorAll('.table-card .el-table__body tbody tr').length || 0 };
  })()`)
  check('换项目重开弹窗状态重置', second.title !== popup.title && second.rows > 0, JSON.stringify(second))
  await evaluate(`[...document.querySelectorAll('.el-overlay')].filter(o => getComputedStyle(o).display !== 'none' && o.querySelector('.cost-summary')).pop()?.querySelector('.el-dialog__headerbtn')?.click()`)
  await sleep(600)

  // 5) 移动端视口：回到支出汇总页面，无横向溢出、切换器整行
  await send('Page.navigate', { url: `${WEB}/summary?tab=cost` })
  await sleep(2500)
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true })
  await sleep(1200)
  const mobile = await evaluate(`(() => ({
    overflow: Math.max(document.documentElement.scrollWidth - document.documentElement.clientWidth, (() => { const m = document.querySelector('.main'); return m ? m.scrollWidth - m.clientWidth : 0 })()),
    swWidth: Math.round(document.querySelector('.summary-page .view-switch').getBoundingClientRect().width),
    mm: matchMedia('(max-width: 768px)').matches,
    cw: getComputedStyle(document.querySelector('.summary-page .view-switch')).width,
    rowW: Math.round(document.querySelector('.summary-page .filter-row').getBoundingClientRect().width),
    innerWidth: window.innerWidth
  }))()`)
  check('移动端无横向溢出且切换器整行', mobile.overflow <= 1 && mobile.swWidth >= mobile.rowW - 2 && mobile.rowW > 200, JSON.stringify(mobile))
  await shot('cs-switch-mobile.png')

  // 5b) 移动端图表视图：两折线图上下堆叠、高度压缩、无横向溢出（量页面实际滚动容器 .main）
  await evaluate(`document.querySelectorAll('.summary-page .view-switch-item')[1].click()`)
  await sleep(1500)
  await evaluate(`document.querySelector('.cost-summary .chart-box')?.scrollIntoView({ block: 'center' })`)
  await sleep(600)
  const mobileCharts = await evaluate(`(() => {
    const main = document.querySelector('.main');
    const overflow = Math.max(document.documentElement.scrollWidth - document.documentElement.clientWidth, main ? main.scrollWidth - main.clientWidth : 0);
    const canvases = [...document.querySelectorAll('.cost-summary .chart-card canvas')].map(c => ({ w: c.width, h: c.height }));
    const heights = [...document.querySelectorAll('.cost-summary .chart-box')].map(b => Math.round(b.getBoundingClientRect().height));
    return { overflow, canvases, heights };
  })()`)
  check('移动端图表视图无溢出、两图渲染且高度压缩', mobileCharts.overflow <= 1 && mobileCharts.canvases.length === 2 && mobileCharts.canvases.every(c => c.w > 100 && c.h > 100) && mobileCharts.heights.every(h => h >= 300 && h <= 340), JSON.stringify(mobileCharts))
  await shot('cs-switch-mobile-chart.png')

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