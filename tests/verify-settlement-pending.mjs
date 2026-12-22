/**
 * 项目结算页三表格布局校验（无头 Chrome + CDP）
 * 覆盖：计费方式提示（起步价计时带起步价起点=项目开始日的日 + 问号 hover 说明）/ 三表格（左填报/中当日产值/右月度产值）/
 *       右表月份切换（不可超当月）/ 生成结算单按钮在工具栏右上角（无 KPI、无底部结算单列表）/
 *       生成结算单先弹期间选择弹窗 / 预览对账 / 导出文件名带起止日期 + 逐日明细工作表 / 导出归档与未结算起点推进
 * 运行：node tests/verify-settlement-pending.mjs
 * 前置：nginx 8081 提供前端 dist，后端 3000 正常
 * 数据安全：测试前快照本项目真实归档结算单，结束后原样恢复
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
const mysql = require('mysql2/promise')
const env = Object.fromEntries(
  fs.readFileSync(path.join(ROOT, 'backend/.env'), 'utf8')
    .split('\n').filter((l) => l.includes('=') && !l.trim().startsWith('#'))
    .map((l) => { const i = l.indexOf('='); return [l.slice(0, i).trim(), l.slice(i + 1).trim()] })
)
const TOKEN = jwt.sign({ id: 1, username: 'admin', role: 'admin', user_type: 'admin' }, env.JWT_SECRET, { expiresIn: '1h' })
const apiGet = async (p) => (await fetch(`http://localhost:3000/api${p}`, { headers: { Authorization: `Bearer ${TOKEN}` } })).json()
// 与 frontend/src/utils/money.ts 的 formatMoneyShort 同口径
const moneyShort = (v) => {
  const n = Number(v)
  if (!isFinite(n)) return '-'
  const abs = Math.abs(n)
  const trim = (x) => String(Math.round(x * 100) / 100)
  if (abs >= 1e9) return trim(n / 1e9) + 'B'
  if (abs >= 1e6) return trim(n / 1e6) + 'M'
  return n.toLocaleString('zh-CN', { maximumFractionDigits: 2 })
}
const showAmount = (v) => `Rp ${moneyShort(v)}`

const dNow = new Date()
const pad = (n) => String(n).padStart(2, '0')
const TODAY = `${dNow.getFullYear()}-${pad(dNow.getMonth() + 1)}-${pad(dNow.getDate())}`
const CUR_Y = dNow.getFullYear()
const CUR_M = dNow.getMonth() + 1
const CUR_YM = `${CUR_Y}-${pad(CUR_M)}`
const PREV = new Date(CUR_Y, CUR_M - 2, 1)
const PREV_YM = `${PREV.getFullYear()}-${pad(PREV.getMonth() + 1)}`
const NEXT_DAY = (() => { const d = new Date(dNow); d.setDate(d.getDate() + 1); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` })()

// 选一个有未结算数据的项目（区间汇总/预览才有行）
const PROJECTS = (await apiGet('/settlement/projects')).data || []
let PID = null
let PENDING = null
for (const p of PROJECTS) {
  const r = await apiGet(`/settlement/pending-period?project_id=${p.id}`)
  if (r.data?.start_date && r.data.has_data) { PID = p.id; PENDING = r.data; break }
}
if (!PID) { console.error('没有可用的未结算项目，终止'); process.exit(1) }
const PROJ = PROJECTS.find((p) => p.id === PID)

const db = await mysql.createConnection({
  host: env.DB_HOST || 'localhost',
  port: Number(env.DB_PORT || 3306),
  user: env.DB_USER || 'root',
  password: env.DB_PASSWORD || '',
  database: env.DB_NAME || 'heavy_equipment'
})
// 快照真实归档 → 清空本项目归档，保证起点从最早填报日开始（测试可重复执行，结束后恢复）
const [REPORT_SNAPSHOT] = await db.query('SELECT * FROM settlement_reports WHERE project_id = ?', [PID])
await db.query('DELETE FROM settlement_reports WHERE project_id = ?', [PID])
PENDING = (await apiGet(`/settlement/pending-period?project_id=${PID}`)).data
const START = PENDING.start_date

const MODE = (await apiGet(`/settlement/project-mode?project_id=${PID}`)).data
const ANCHOR_DAY = MODE.rental_mode === 'time' && MODE.start_date ? Number(MODE.start_date.slice(8, 10)) : null
const MONTH_STATUS = (await apiGet(`/settlement/month-status?project_id=${PID}&year=${CUR_Y}&month=${CUR_M}`)).data || []
const RANGE = await apiGet(`/settlement/range-summary?project_id=${PID}&start_date=${START}&end_date=${TODAY}`)
const DAILY = (await apiGet(`/settlement/daily-detail?project_id=${PID}&start_date=${START}&end_date=${TODAY}`)).data || []
const MONTH = await apiGet(`/settlement/monthly-summary?project_id=${PID}&year=${CUR_Y}&month=${CUR_M}`)
const PREV_MONTH = await apiGet(`/settlement/monthly-summary?project_id=${PID}&year=${PREV.getFullYear()}&month=${PREV.getMonth() + 1}`)
// 当日产值取最近一个已提交日（今天可能尚未填报），保证中表有行可对账
// MySQL DATE 经 JSON 序列化为 UTC 时刻（东八区显示为前一日 T16:00Z），须按本地时区归一化后再比较
const normDate = (d) => { const dt = new Date(d); return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}` }
const SUBMITTED = ((await apiGet(`/settlement/submitted-dates?project_id=${PID}`)).data || []).map(normDate)
const TARGET_DATE = SUBMITTED.filter((d) => d <= TODAY).sort().pop() || TODAY
const DAY = await apiGet(`/settlement/day-summary?project_id=${PID}&date=${TARGET_DATE}`)

const filledDays = MONTH_STATUS.filter((d) => d.date <= TODAY).length
const greenDays = MONTH_STATUS.filter((d) => d.date <= TODAY && Number(d.submitted) >= Number(d.records)).length
const orangeDays = MONTH_STATUS.filter((d) => d.date <= TODAY && Number(d.submitted) < Number(d.records)).length
const redDays = Math.max(0, dNow.getDate() - MONTH_STATUS.filter((d) => d.date <= TODAY).length)

const CHROME = '/root/.cache/ms-playwright/chromium-1148/chrome-linux/chrome'
const PORT = 9357
const WEB = 'http://localhost:8081'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const SHOT_DIR = path.join(ROOT, 'tests', '.shots')
const DL_DIR = path.join(ROOT, 'tests', '.downloads-settlement')
fs.mkdirSync(SHOT_DIR, { recursive: true })
fs.mkdirSync(DL_DIR, { recursive: true })

const chrome = spawn(CHROME, [
  '--headless=new', `--remote-debugging-port=${PORT}`, '--no-sandbox', '--disable-gpu',
  '--hide-scrollbars', '--window-size=1600,1000', 'about:blank'
], { stdio: 'ignore' })

let failures = 0
const check = (name, ok, extra = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? '  ' + extra : ''}`)
  if (!ok) failures++
}

let ws
try {
  await sleep(1500)
  const targets = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()
  const page = targets.find((t) => t.type === 'page')
  ws = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((r) => { ws.onopen = r })
  let seq = 0
  const pendingMap = new Map()
  const consoleErrors = []
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data)
    if (msg.id && pendingMap.has(msg.id)) { pendingMap.get(msg.id)(msg); pendingMap.delete(msg.id) }
    if (msg.method === 'Runtime.exceptionThrown') consoleErrors.push('exception: ' + JSON.stringify(msg.params.exceptionDetails?.exception?.description || msg.params).slice(0, 200))
    if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') consoleErrors.push('console: ' + (msg.params.args || []).map((a) => a.value || a.description || '').join(' ').slice(0, 200))
  }
  const send = (method, params = {}) => new Promise((res, rej) => {
    const id = ++seq
    pendingMap.set(id, res)
    ws.send(JSON.stringify({ id, method, params }))
    setTimeout(() => { if (pendingMap.has(id)) { pendingMap.delete(id); rej(new Error('CDP timeout ' + method)) } }, 15000)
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
  await send('Page.navigate', { url: `${WEB}/settlement` })
  await sleep(5000)

  // 1) 工具栏：截止日期行/KPI/底部结算单列表已移除；计费方式提示 + 起步价起点；生成按钮在右上角；三表格
  const top = await evaluate(`(() => {
    const row = document.querySelector('.tb-row');
    const btn = document.querySelector('.toolbar .generate-btn');
    const rowRect = row?.getBoundingClientRect();
    const btnRect = btn?.getBoundingClientRect();
    return {
      path: location.pathname,
      hasPeriodRow: !!document.querySelector('.tb-period'),
      hasKpis: !!document.querySelector('.tb-kpis'),
      hasReportsPanel: !!document.querySelector('.reports-panel'),
      genBtnText: btn?.textContent.replace(/\\s+/g, ' ').trim() || '',
      btnAtRight: !!btnRect && !!rowRect && btnRect.right >= rowRect.right - 24 && btnRect.top >= rowRect.top - 1 && btnRect.bottom <= rowRect.bottom + 1,
            dateBeforePricing: (() => {
              const fields = [...document.querySelectorAll('.tb-row .tb-field')];
              const dateField = fields.find(f => f.textContent.includes('填报日期'));
              const pricing = document.querySelector('.tb-pricing');
              return !!dateField && !!pricing && dateField.getBoundingClientRect().left < pricing.getBoundingClientRect().left;
            })(),
      pricingTag: document.querySelector('.tb-pricing .el-tag')?.textContent.replace(/\\s+/g, ' ').trim() || '',
      pricingDetail: document.querySelector('.pricing-detail')?.textContent.trim() || '',
      anchor: document.querySelector('.tb-pricing .settle-anchor')?.textContent.replace(/\\s+/g, ' ').trim() || '',
      anchorHelp: !!document.querySelector('.tb-pricing .settle-anchor .anchor-help'),
      panels: ['.tri-left', '.tri-mid', '.tri-right'].map(s => !!document.querySelector(s)),
      midTitle: document.querySelector('.tri-mid .panel-title')?.textContent.replace(/\\s+/g, ' ').trim() || '',
      rightTitle: document.querySelector('.tri-right .panel-title')?.textContent.replace(/\\s+/g, ' ').trim() || '',
      monthLabel: document.querySelector('.month-switch-label')?.textContent.trim() || '',
      overflow: document.documentElement.scrollWidth > window.innerWidth
    };
  })()`)
  check('结算页路由正常：截止日期行/底部结算单列表已删、三表格齐备、无横向溢出',
    top.path === '/settlement' && !top.hasPeriodRow && !top.hasReportsPanel && top.panels.every(Boolean) && !top.overflow &&
    top.midTitle.includes('当日产值') && top.rightTitle.includes('月度项目产值'),
    JSON.stringify(top))
  check('计费方式提示与接口一致（起步价计时带起步价起点=项目开始日的日 + 问号标识，不再 inline 显示项目开始日期）',
    top.pricingTag.includes('计费方式') && top.pricingDetail.length > 0 &&
    (ANCHOR_DAY == null || (top.anchor.includes(`起步价起点：${ANCHOR_DAY} 日`) && top.anchorHelp && !top.anchor.includes('项目开始'))),
    JSON.stringify({ tag: top.pricingTag, detail: top.pricingDetail, anchor: top.anchor, anchorHelp: top.anchorHelp, expectDay: ANCHOR_DAY, startDate: MODE.start_date }))
  check('KPI 已移除，生成结算单按钮位于工具栏右上角',
    !top.hasKpis && top.genBtnText.includes('生成结算单') && top.btnAtRight,
    JSON.stringify({ hasKpis: top.hasKpis, genBtnText: top.genBtnText, btnAtRight: top.btnAtRight }))
      check('工具栏顺序：填报日期在计费方式提示之前',
        top.dateBeforePricing,
        JSON.stringify({ dateBeforePricing: top.dateBeforePricing }))
  // 1b) 问号 hover：起步价起点设定说明含项目开始时间
  const helpRect = await evaluate(`(() => { const r = document.querySelector('.tb-pricing .anchor-help')?.getBoundingClientRect(); return r ? { x: r.x + r.width / 2, y: r.y + r.height / 2 } : null })()`)
  let tipText = ''
  if (helpRect) {
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: helpRect.x, y: helpRect.y })
    await sleep(600)
    tipText = await evaluate(`[...document.querySelectorAll('.el-popper[role="tooltip"]')].filter(e => getComputedStyle(e).display !== 'none').map(e => e.textContent.replace(/\\s+/g, ' ').trim()).join(' | ')`)
    await shot('settlement-anchor-tip.png')
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 5, y: 5 })
    await sleep(300)
  }
  check('起步价起点问号 hover 说明：设定为项目开始时间（含开始日期）',
    ANCHOR_DAY == null || (tipText.includes('起步价起点设定为项目开始时间') && tipText.includes(MODE.start_date)),
    JSON.stringify({ tipText, expectDate: MODE.start_date }))
  await shot('settlement-top.png')

  // 2) 日历：填报进度 + 绿/橙/红状态点 与 month-status 对账
  await evaluate(`document.querySelector('.tb-field input[readonly]')?.click()`)
  await sleep(700)
  const cal = await evaluate(`(() => {
    const pop = document.querySelector('.popover-calendar');
    if (!pop) return { open: false };
    return {
      open: true,
      progress: pop.querySelector('.progress-text')?.textContent.trim(),
      green: pop.querySelectorAll('.settlement-calendar .dot.green').length,
      orange: pop.querySelectorAll('.settlement-calendar .dot.orange').length,
      red: pop.querySelectorAll('.settlement-calendar .dot.red').length,
      legend: pop.querySelectorAll('.calendar-legend span').length
    };
  })()`)
  check('日历填报进度文案与状态点数量与接口一致',
    cal.open && cal.progress === `已填 ${filledDays}/${dNow.getDate()} 天` &&
    cal.green === greenDays && cal.orange === orangeDays && cal.red === redDays && cal.legend === 3,
    JSON.stringify({ cal, expect: { filledDays, greenDays, orangeDays, redDays } }))
  // 通过日历切到最近已提交日（中表当日产值才有行）
  if (TARGET_DATE !== TODAY) {
    const dayNum = String(Number(TARGET_DATE.slice(8, 10)))
    await evaluate(`(() => {
      const cells = [...document.querySelectorAll('.popover-calendar .calendar-day:not(.is-disabled)')];
      const hit = cells.find(c => c.querySelector('.day-number')?.textContent.trim() === '${dayNum}');
      hit?.click();
    })()`)
    await sleep(1500)
  } else {
    await evaluate(`document.querySelector('.tb-field input[readonly]')?.click()`)
    await sleep(400)
  }
  await shot('settlement-calendar.png')

  // 3) 中表当日产值 + 右表月度产值 与接口对账
  const tables = await evaluate(`(() => {
    const mid = document.querySelector('.tri-mid');
    const right = document.querySelector('.tri-right');
    const chip = mid.querySelector('.date-chip')?.textContent.trim() || '';
    return {
      chip,
      midRows: mid.querySelectorAll('.el-table__body tr').length,
      midTotal: mid.querySelector('.total-value')?.textContent.trim() || '',
      rightRows: right.querySelectorAll('.el-table__body tr').length,
      rightTotal: right.querySelector('.total-value')?.textContent.trim() || '',
      monthLabel: right.querySelector('.month-switch-label')?.textContent.trim() || '',
      nextDisabled: right.querySelectorAll('.month-switch button')[1]?.disabled
    };
  })()`)
  check('中表当日产值：日期/行数/合计与 day-summary 一致',
    tables.chip === TARGET_DATE && tables.midRows === DAY.data.length && tables.midTotal === showAmount(DAY.grand_total),
    JSON.stringify({ view: { chip: tables.chip, rows: tables.midRows, total: tables.midTotal }, expect: { date: TARGET_DATE, rows: DAY.data.length, total: showAmount(DAY.grand_total) } }))
  check('右表月度产值：默认当月、行数/合计与 monthly-summary 一致、不可切到未来月',
    tables.monthLabel === CUR_YM && tables.rightRows === MONTH.data.length &&
    tables.rightTotal === showAmount(MONTH.grand_total) && tables.nextDisabled === true,
    JSON.stringify({ view: tables, expect: { ym: CUR_YM, rows: MONTH.data.length, total: showAmount(MONTH.grand_total) } }))

  // 右表切换到上月再切回
  await evaluate(`document.querySelectorAll('.tri-right .month-switch button')[0]?.click()`)
  await sleep(1200)
  const prevView = await evaluate(`(() => {
    const right = document.querySelector('.tri-right');
    return {
      monthLabel: right.querySelector('.month-switch-label')?.textContent.trim() || '',
      rows: right.querySelectorAll('.el-table__body tr').length,
      total: right.querySelector('.total-value')?.textContent.trim() || '',
      nextDisabled: right.querySelectorAll('.month-switch button')[1]?.disabled
    };
  })()`)
  check('右表可切换前面月份且数据与接口一致',
    prevView.monthLabel === PREV_YM && prevView.rows === PREV_MONTH.data.length &&
    prevView.total === showAmount(PREV_MONTH.grand_total) && prevView.nextDisabled === false,
    JSON.stringify({ view: prevView, expect: { ym: PREV_YM, rows: PREV_MONTH.data.length, total: showAmount(PREV_MONTH.grand_total) } }))
  await evaluate(`document.querySelectorAll('.tri-right .month-switch button')[1]?.click()`)
  await sleep(1200)
  await shot('settlement-tri.png')

  // 3b) 月度汇总只计到今天：填报天数=当月已提交天数（库中可能存在造数写入的未来日期，不得计入）
  const monthSubmittedDays = SUBMITTED.filter((d) => d.slice(0, 7) === CUR_YM && d <= TODAY).length
  check('月度汇总不含未来日期：填报天数=当月已提交天数',
    MONTH.data.length > 0 && MONTH.data.every((r) => Number(r.days_count) === monthSubmittedDays),
    JSON.stringify({ days: MONTH.data.map((r) => r.days_count), expect: monthSubmittedDays }))
  const futDay = await fetch(`http://localhost:3000/api/settlement/day-summary?project_id=${PID}&date=${NEXT_DAY}`, { headers: { Authorization: `Bearer ${TOKEN}` } })
  const futSub = await fetch('http://localhost:3000/api/settlement/submit', {
    method: 'POST',
    headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ project_id: PID, date: NEXT_DAY, records: [{ equipment_id: 1, settlement_status: '使用正常', work_hours: 8 }] })
  })
  check('接口拒绝未来日期（当日产值查询/提交填报均 400）',
    futDay.status === 400 && futSub.status === 400,
    JSON.stringify({ day: futDay.status, submit: futSub.status }))

  // 4) 生成结算单：先弹期间选择弹窗（默认未结算起点~今天），确认后进入预览对账
  await evaluate(`document.querySelector('.toolbar .generate-btn')?.click()`)
  await sleep(800)
  const periodDlg = await evaluate(`(() => {
    const dlg = [...document.querySelectorAll('.el-dialog')].find(d => d.querySelector('.period-fields'));
    if (!dlg || dlg.closest('.el-overlay')?.style.display === 'none') return { open: false };
    const inputs = [...dlg.querySelectorAll('.period-fields input')].map(i => i.value);
    const quick = [...dlg.querySelectorAll('.period-quick button')].map(b => b.textContent.trim());
    const hint = dlg.querySelector('.period-dialog-hint')?.textContent.replace(/\\s+/g, ' ').trim() || '';
    return { open: true, inputs, quick, hint, helpIcon: !!dlg.querySelector('.settle-anchor .anchor-help') };
  })()`)
  check('生成结算单先弹期间弹窗：默认未结算起点~今天、快捷项齐备、天数提示正确',
    periodDlg.open && periodDlg.inputs[0] === START && periodDlg.inputs[1] === TODAY &&
    periodDlg.quick.length === 3 && periodDlg.hint.includes(`共 ${PENDING.unsettled_days} 天`) &&
    (ANCHOR_DAY == null || (periodDlg.hint.includes(`起步价起点：${ANCHOR_DAY} 日`) && periodDlg.helpIcon)),
    JSON.stringify({ view: periodDlg, expect: { start: START, end: TODAY, days: PENDING.unsettled_days } }))
  await shot('settlement-period-dialog.png')
  await evaluate(`(() => {
    const dlg = [...document.querySelectorAll('.el-dialog')].find(d => d.querySelector('.period-fields'));
    [...dlg.querySelectorAll('.el-dialog__footer button, .el-dialog__body + * button, button')].find(b => b.textContent.includes('生成结算单'))?.click();
  })()`)
  await sleep(2500)
  const opening = await evaluate(`(() => {
    const dlg = document.querySelector('.el-overlay .preview-header')?.closest('.el-dialog');
    if (!dlg) return { open: false };
    // 设备名称/型号/数量/期间/小计为可编辑控件，需读 input.value
    const cell = (td) => { const inp = td.querySelector('input'); return inp ? inp.value : td.textContent.trim(); };
    const rows = [...dlg.querySelectorAll('.preview-table .el-table__body tr')].map(tr => [...tr.querySelectorAll('td')].map(cell));
    const badge = dlg.querySelector('.period-badge')?.textContent.replace(/\\s+/g, ' ').trim() || '';
    const find = (label) => rows.find(r => r[1] === label);
    const num = (s) => {
      const t = String(s || '').replace(/\\./g, '').replace(',', '.');
      return parseFloat(t.replace(/[^0-9.-]/g, '')) || 0;
    };
    const isEquip = (r) => !!r[1] && !['Sub Total', 'Total Amount'].includes(r[1]) && !r[1].includes('PPN') && !r[1].includes('PPH');
    const sub = find('Sub Total');
    const total = find('Total Amount');
    return {
      open: true, badge, rows: rows.length,
      equipRows: rows.filter(isEquip).length,
      subAmount: num(sub?.at(-1)),
      totalAmount: num(total?.at(-1)),
      hint: dlg.querySelector('.export-hint')?.textContent.replace(/\\s+/g, ' ').trim() || ''
    };
  })()`)
  const apiSub = RANGE.data.reduce((s, r) => s + (Number(r.total_amount) || 0), 0)
  const apiTotal = apiSub + apiSub * 0.11 - apiSub * 0.02
  check('结算单预览：期间徽标/设备行/Sub Total/Total 与接口一致',
    opening.open && opening.badge === `${START} ~ ${TODAY}` &&
    opening.equipRows === RANGE.data.length &&
    Math.abs(opening.subAmount - apiSub) < 0.02 &&
    Math.abs(opening.totalAmount - apiTotal) < 0.05 &&
    opening.hint.includes('逐日明细'),
    JSON.stringify({ view: opening, expect: { rows: RANGE.data.length, sub: apiSub, total: apiTotal } }))
  await shot('settlement-preview.png')

  // 5) 导出：文件名带起止日期 + 两个工作表（结算单/逐日明细）
  const ver = await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json()
  const bws = new WebSocket(ver.webSocketDebuggerUrl)
  await new Promise((r) => { bws.onopen = r })
  bws.send(JSON.stringify({ id: 9001, method: 'Browser.setDownloadBehavior', params: { behavior: 'allow', downloadPath: DL_DIR, eventsEnabled: true } }))
  await send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: DL_DIR })
  const waitDownload = async (since) => {
    for (let i = 0; i < 60; i++) {
      await sleep(500)
      const files = fs.readdirSync(DL_DIR)
        .filter((f) => !f.endsWith('.crdownload'))
        .map((f) => path.join(DL_DIR, f))
        .filter((p) => fs.statSync(p).mtimeMs > since)
      if (files.length) {
        const s1 = fs.statSync(files[0]).size
        await sleep(400)
        if (s1 > 0 && fs.statSync(files[0]).size === s1) return files[0]
      }
    }
    return null
  }
  const t0 = Date.now()
  await evaluate(`[...document.querySelectorAll('.preview-actions button')].find(b => b.textContent.includes('导出'))?.click()`)
  const file = await waitDownload(t0)
  const rangeLabel = `${START.replace(/-/g, '')}-${TODAY.replace(/-/g, '')}`
  const expectName = `设备租赁合同结算单_${rangeLabel}_${PROJ.project_name}.xlsx`
  check('导出文件名带起止日期',
    !!file && path.basename(file) === expectName,
    JSON.stringify({ got: file ? path.basename(file) : null, expect: expectName }))
  if (file) {
    const feRequire = createRequire(path.join(ROOT, 'frontend/'))
    const ExcelJS = feRequire('exceljs')
    const wb = new ExcelJS.Workbook()
    await wb.xlsx.readFile(file)
    const names = wb.worksheets.map((w) => w.name)
    const detail = wb.getWorksheet('逐日明细')
    const rows = detail ? detail.rowCount : 0
    const head = detail ? detail.getRow(1).values.slice(1) : []
    check('工作簿含结算单+逐日明细两表且明细行数与接口一致',
      names.length === 2 && names[0] === rangeLabel && names[1] === '逐日明细' &&
      rows === DAILY.length + 1 &&
      head.join(',').includes('设备编号'),
      JSON.stringify({ names, rows, expectRows: DAILY.length + 1, head }))
  }

  // 6) 导出即结算：服务端归档 + 未结算起点推进；页面无底部列表/KPI，生成按钮保留
  await sleep(1800)
  const reports = (await apiGet(`/settlement/reports?project_id=${PID}&limit=5`)).data || []
  const saved = reports[0]
  check('导出后结算单已归档且金额/区间与预览一致',
    !!saved && saved.period_start === START && saved.period_end === TODAY &&
    Math.abs(Number(saved.total_amount) - apiTotal) < 0.05 &&
    Math.abs(Number(saved.subtotal) - apiSub) < 0.02,
    JSON.stringify({ saved, expect: { start: START, end: TODAY, sub: apiSub, total: apiTotal } }))
  const afterPending = (await apiGet(`/settlement/pending-period?project_id=${PID}`)).data
  check('未结算起点推进到截止日次日（已结算完则天数为 0）',
    afterPending.start_date === NEXT_DAY && afterPending.unsettled_days === 0 && afterPending.settled_up === true,
    JSON.stringify({ afterPending, expect: { start: NEXT_DAY, days: 0 } }))
  const afterView = await evaluate(`(() => {
    const dlg = document.querySelector('.el-overlay .preview-header')?.closest('.el-dialog');
    return {
      previewOpen: !!dlg && dlg.closest('.el-overlay')?.style.display !== 'none',
      hasReportsPanel: !!document.querySelector('.reports-panel'),
      hasKpis: !!document.querySelector('.tb-kpis'),
      genBtn: !!document.querySelector('.toolbar .generate-btn')
    };
  })()`)
  check('导出后页面无底部结算单列表与 KPI，生成按钮保留在工具栏',
    !afterView.hasReportsPanel && !afterView.hasKpis && afterView.genBtn,
    JSON.stringify(afterView))
  await shot('settlement-archived.png')

  // 7) 结算完成后重开期间弹窗：提示上次结算至今天、起点晚于终点确认置灰；关闭后控制台无错误
  await evaluate(`[...document.querySelectorAll('.preview-actions button')].find(b => b.textContent.includes('关闭'))?.click()`)
  await sleep(900)
  await evaluate(`document.querySelector('.toolbar .generate-btn')?.click()`)
  await sleep(800)
  const afterDlg = await evaluate(`(() => {
    const dlg = [...document.querySelectorAll('.el-dialog')].find(d => d.querySelector('.period-fields'));
    if (!dlg || dlg.closest('.el-overlay')?.style.display === 'none') return { open: false };
    const hint = dlg.querySelector('.period-dialog-hint')?.textContent.replace(/\\s+/g, ' ').trim() || '';
    const confirmBtn = [...dlg.querySelectorAll('button')].filter(b => b.textContent.includes('生成结算单')).pop();
    return { open: true, hint, confirmDisabled: confirmBtn?.disabled };
  })()`)
  check('结算完成后期间弹窗提示上次结算至今天且确认置灰',
    afterDlg.open && afterDlg.hint.includes(`上次结算至 ${TODAY}`) && afterDlg.confirmDisabled === true,
    JSON.stringify(afterDlg))
  await evaluate(`(() => {
    const dlg = [...document.querySelectorAll('.el-dialog')].find(d => d.querySelector('.period-fields'));
    [...dlg.querySelectorAll('button')].find(b => b.textContent.includes('关闭'))?.click();
  })()`)
  await sleep(600)
  check('控制台无异常报错', consoleErrors.length === 0, consoleErrors.slice(0, 3).join(' | '))

  console.log(failures === 0 ? '\nALL PASS' : `\n${failures} FAIL`)
  process.exitCode = failures === 0 ? 0 : 1
} finally {
  try { ws?.close() } catch {}
  chrome.kill('SIGKILL')
  // 恢复真实归档数据：先清掉测试写入，再原样插回快照
  try {
    await db.query('DELETE FROM settlement_reports WHERE project_id = ?', [PID])
    if (REPORT_SNAPSHOT.length) {
      const cols = Object.keys(REPORT_SNAPSHOT[0])
      await db.query(
        `INSERT INTO settlement_reports (${cols.join(',')}) VALUES ?`,
        [REPORT_SNAPSHOT.map((r) => cols.map((c) => r[c]))]
      )
    }
    await db.end()
  } catch {}
}