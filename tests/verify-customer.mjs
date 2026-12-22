/**
 * 客户档案校验（API 对账 + 无头 Chrome UI）
 * 覆盖：客户名单自动同步 / 回款聚合(应收·已回·未回·逾期) / 自动综合评分 /
 *       人工评分覆盖与清除 / 客户详情(名下项目·收入流水) / 星级与关键字筛选 / 页面渲染
 * 运行：node tests/verify-customer.mjs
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
const mysql = require('mysql2/promise')

const env = Object.fromEntries(
  fs.readFileSync(path.join(ROOT, 'backend/.env'), 'utf8')
    .split('\n').filter((l) => l.includes('=') && !l.trim().startsWith('#'))
    .map((l) => { const i = l.indexOf('='); return [l.slice(0, i).trim(), l.slice(i + 1).trim()] })
)
const TOKEN = jwt.sign({ id: 1, username: 'admin', role: 'admin', user_type: 'admin' }, env.JWT_SECRET, { expiresIn: '1h' })
const API = 'http://localhost:3000/api'
const apiGet = async (p) => (await fetch(`${API}${p}`, { headers: { Authorization: `Bearer ${TOKEN}` } })).json()
const apiPut = async (p, body) => (await fetch(`${API}${p}`, {
  method: 'PUT',
  headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
  body: JSON.stringify(body)
})).json()
const apiPost = async (p) => (await fetch(`${API}${p}`, { method: 'POST', headers: { Authorization: `Bearer ${TOKEN}` } })).json()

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
const fmt = (v) => `Rp ${moneyShort(v)}`
const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100

let failures = 0
const check = (name, ok, extra = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? '  ' + extra : ''}`)
  if (!ok) failures++
}

const db = await mysql.createConnection({
  host: env.DB_HOST || 'localhost',
  port: Number(env.DB_PORT || 3306),
  user: env.DB_USER || 'root',
  password: env.DB_PASSWORD || '',
  database: env.DB_NAME || 'heavy_equipment'
})

const dbCount = async (sql, params = []) => {
  const [rows] = await db.query(sql, params)
  return rows[0]
}

let mutatedId = null
try {
  // ---------- 1. 列表与自动同步 ----------
  const list = await apiGet('/customer?page_size=200')
  const dbCounts = await dbCount("SELECT COUNT(*) AS n FROM customers")
  const dbNames = await dbCount(`
    SELECT COUNT(DISTINCT TRIM(p.customer_name)) AS n
    FROM projects p
    WHERE p.project_type='sub' AND p.customer_name IS NOT NULL AND TRIM(p.customer_name) <> ''
  `)
  check('客户名单与子项目客户公司名称同步一致',
    list.total === Number(dbCounts.n) && list.total === Number(dbNames.n) && list.synced === 0,
    JSON.stringify({ api: list.total, customers: dbCounts.n, distinctInProjects: dbNames.n, synced: list.synced }))

  // 汇总口径与 SQL 全量聚合对账
  const dbSummary = await dbCount(`
    SELECT COALESCE(SUM(ir.amount),0) AS receivable,
           COALESCE(SUM(ir.payment_amount),0) AS received,
           COALESCE(SUM(CASE WHEN ir.amount > 0 AND COALESCE(ir.payment_amount,0) < ir.amount
             AND ir.payment_due_date IS NOT NULL AND ir.payment_due_date < CURDATE()
             THEN ir.amount - COALESCE(ir.payment_amount,0) ELSE 0 END),0) AS overdue
    FROM income_records ir JOIN projects p ON ir.project_id = p.id
    WHERE ir.status <> 'deleted' AND p.project_type='sub'
      AND p.customer_name IS NOT NULL AND TRIM(p.customer_name) <> ''
  `)
  check('回款总览(应收/已回/逾期)与收入明细聚合一致',
    Math.abs(list.summary.total_receivable - Number(dbSummary.receivable)) < 0.02 &&
    Math.abs(list.summary.total_received - Number(dbSummary.received)) < 0.02 &&
    Math.abs(list.summary.total_overdue - Number(dbSummary.overdue)) < 0.02,
    JSON.stringify({ api: list.summary, db: dbSummary }))

  // ---------- 1.5 客户评分月度定时任务 ----------
  const tasks = await apiGet('/scheduled-tasks')
  const scoreTask = (tasks.data || []).find((t) => t.task_key === 'customer_score_monthly')
  check('客户评分定时任务已注册（每月 1 号 03:20 执行）',
    !!scoreTask && scoreTask.enabled === true && scoreTask.cron_expr === '20 3 1 * *' && !!scoreTask.next_run_at,
    JSON.stringify(scoreTask && { cron: scoreTask.cron_expr, enabled: scoreTask.enabled, next: scoreTask.next_run_at }))
  const taskRun = await apiPost('/scheduled-tasks/customer_score_monthly/run')
  check('手动执行客户评分任务成功',
    taskRun.status === 'success' && /客户评分/.test(taskRun.message || ''),
    JSON.stringify(taskRun))

  const listAfter = await apiGet('/customer?page_size=200')
  check('评分按月缓存：有回款客户有评分与评分时间，无回款客户不评分',
    listAfter.data.every((r) => (r.invoice_count > 0
      ? r.auto_score != null && r.auto_stars >= 1 && !!r.score_updated_at
      : r.auto_score == null && r.score_updated_at == null)),
    JSON.stringify(listAfter.data.map((r) => ({ n: r.customer_name, s: r.auto_score, t: r.score_updated_at }))))

  // ---------- 2. 单客户聚合与自动评分 ----------
  const target = (listAfter.data || []).find((r) => r.customer_name === 'TEST 客户有限公司')
    || (listAfter.data || []).find((r) => r.invoice_count > 0)
  if (!target) { console.error('没有可校验的有收入客户'); process.exit(1) }
  const dbStat = await dbCount(`
    SELECT COALESCE(SUM(ir.amount),0) AS receivable,
           COALESCE(SUM(ir.payment_amount),0) AS received,
           COUNT(*) AS invoice_count,
           COALESCE(SUM(CASE WHEN ir.amount > 0 AND COALESCE(ir.payment_amount,0) < ir.amount
             AND ir.payment_due_date IS NOT NULL AND ir.payment_due_date < CURDATE()
             THEN ir.amount - COALESCE(ir.payment_amount,0) ELSE 0 END),0) AS overdue_amount,
           COALESCE(SUM(CASE WHEN ir.amount > 0 AND COALESCE(ir.payment_amount,0) < ir.amount
             AND ir.payment_due_date IS NOT NULL AND ir.payment_due_date < CURDATE()
             THEN 1 ELSE 0 END),0) AS overdue_count
    FROM income_records ir JOIN projects p ON ir.project_id = p.id
    WHERE ir.status <> 'deleted' AND p.project_type='sub' AND TRIM(p.customer_name) = ?
  `, [target.customer_name])

  const receivable = Number(dbStat.receivable)
  const received = Number(dbStat.received)
  const overdueAmount = Math.min(Number(dbStat.overdue_amount), receivable)
  const invoiceCount = Number(dbStat.invoice_count)
  const overdueCount = Number(dbStat.overdue_count)
  const rate = receivable > 0 ? Math.min(1, received / receivable) : 0
  const expectScore = Math.round((rate * 50 + (1 - overdueAmount / receivable) * 30 + ((invoiceCount - overdueCount) / invoiceCount) * 20) * 10) / 10

  check(`单客户回款聚合与 SQL 一致（${target.customer_name}）`,
    Math.abs(target.receivable - receivable) < 0.02 &&
    Math.abs(target.received - received) < 0.02 &&
    target.invoice_count === invoiceCount &&
    Math.abs(target.overdue_amount - Number(dbStat.overdue_amount)) < 0.02,
    JSON.stringify({ api: { r: target.receivable, p: target.received, n: target.invoice_count, o: target.overdue_amount }, db: dbStat }))
  check('自动综合评分 = 回款率50 + 逾期30 + 及时性20（含星级映射）',
    Math.abs(target.auto_score - expectScore) < 0.11 &&
    target.auto_stars >= 1 && target.auto_stars <= 5 &&
    Math.abs(target.score_breakdown.collection_rate - r2(rate * 100)) < 0.11,
    JSON.stringify({ api: target.auto_score, expect: expectScore, stars: target.auto_stars, breakdown: target.score_breakdown }))

  // ---------- 3. 人工评分覆盖与清除 ----------
  mutatedId = target.id
  const autoStars = target.auto_stars
  const patched = await apiPut(`/customer/${target.id}`, {
    manual_rating: autoStars === 1 ? 2 : 1,
    rating_note: '回归测试：人工覆盖'
  })
  const manualStars = autoStars === 1 ? 2 : 1
  const afterManual = (await apiGet('/customer?page_size=200')).data.find((r) => r.id === target.id)
  check('人工评分覆盖自动星级并标记来源',
    patched.data?.manual_rating === manualStars &&
    afterManual.final_stars === manualStars && afterManual.rating_source === 'manual' &&
    Math.abs(afterManual.auto_score - expectScore) < 0.11,
    JSON.stringify({ manual: afterManual.manual_rating, final: afterManual.final_stars, source: afterManual.rating_source }))

  const cleared = await apiPut(`/customer/${target.id}`, { manual_rating: null, rating_note: '' })
  const afterClear = (await apiGet('/customer?page_size=200')).data.find((r) => r.id === target.id)
  check('清除人工评分后回落到自动星级',
    cleared.data?.manual_rating === null &&
    afterClear.manual_rating === null && afterClear.final_stars === autoStars && afterClear.rating_source === 'auto',
    JSON.stringify({ final: afterClear.final_stars, source: afterClear.rating_source }))

  // ---------- 4. 详情：名下项目与收入流水 ----------
  const detail = await apiGet(`/customer/${target.id}`)
  const dbProjects = await dbCount(`
    SELECT COUNT(*) AS n FROM projects WHERE project_type='sub' AND TRIM(customer_name) = ?
  `, [target.customer_name])
  const incomes = await apiGet(`/customer/${target.id}/incomes?page_size=100`)
  const dbIncomeCount = await dbCount(`
    SELECT COUNT(*) AS n FROM income_records ir JOIN projects p ON ir.project_id = p.id
    WHERE ir.status <> 'deleted' AND p.project_type='sub' AND TRIM(p.customer_name) = ?
  `, [target.customer_name])
  check('客户详情包含名下子项目且项目数一致',
    Array.isArray(detail.data?.projects) && detail.data.projects.length === Number(dbProjects.n) &&
    detail.data.projects.reduce((s, p) => s + p.receivable, 0) >= 0,
    JSON.stringify({ projects: detail.data?.projects?.length, db: dbProjects.n }))
  check('客户收入流水条数与金额与 SQL 一致',
    incomes.total === Number(dbIncomeCount.n) &&
    incomes.data.length === Math.min(100, incomes.total) &&
    Math.abs(incomes.data.reduce((s, r) => s + Number(r.amount || 0), 0) - receivable) < 0.02,
    JSON.stringify({ total: incomes.total, db: dbIncomeCount.n, rows: incomes.data?.length, receivable }))

  // ---------- 5. 筛选与同步 ----------
  const five = await apiGet('/customer?stars=5&page_size=200')
  check('星级筛选只返回 5 星客户',
    five.total > 0 && five.data.every((r) => r.final_stars === 5),
    JSON.stringify({ total: five.total, stars: five.data.map((r) => r.final_stars) }))
  const kw = await apiGet(`/customer?keyword=${encodeURIComponent(target.customer_name)}&page_size=200`)
  check('关键字筛选命中目标客户',
    kw.total === 1 && kw.data[0].customer_name === target.customer_name,
    JSON.stringify({ total: kw.total }))
  const sync = await apiPost('/customer/sync')
  check('手动同步幂等（无新增客户）', sync.added === 0, JSON.stringify(sync))

  // ---------- 5.1 客户名称候选 + 子项目保存自动入档 ----------
  const names = await apiGet('/customer/names')
  check('客户名称候选接口返回档案名单（供子项目模糊匹配）',
    Array.isArray(names.data) && names.data.length > 0 &&
    names.data.some((r) => r.customer_name === list.data[0].customer_name),
    JSON.stringify({ count: names.data?.length, sample: names.data?.[0] }))

  const parents = await apiGet('/project?project_type=parent')
  const parent = (parents.data || [])[0]
  const stamp = Date.now()
  const newName = `测试入档客户-${stamp}`
  const renamed = `测试入档客户改-${stamp}`
  let tempSubId = null
  try {
    const created = await (await fetch(`${API}/project/sub`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        parent_id: parent.id, project_id: `TMP-${stamp}`,
        project_name: `测试入档子项目-${stamp}`, customer_name: newName, rental_mode: 'time'
      })
    })).json()
    tempSubId = created.id
    const addedRow = await dbCount('SELECT COUNT(*) AS n FROM customers WHERE customer_name = ?', [newName])
    check('新建子项目输入的新客户名称自动新增到客户档案',
      Boolean(created.id) && Number(addedRow.n) === 1,
      JSON.stringify({ projectId: created.id, inArchive: Number(addedRow.n) }))

    await fetch(`${API}/project/${created.id}`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ project_name: `测试入档子项目-${stamp}`, customer_name: renamed, rental_mode: 'time', status: 1 })
    })
    const renamedRow = await dbCount('SELECT COUNT(*) AS n FROM customers WHERE customer_name = ?', [renamed])
    check('编辑子项目改客户名称时新名称也自动新增到客户档案', Number(renamedRow.n) === 1, JSON.stringify({ inArchive: Number(renamedRow.n) }))
  } finally {
    // 清理：删测试子项目与临时客户（避免污染客户档案口径）
    if (tempSubId) await db.query('DELETE FROM projects WHERE id = ?', [tempSubId])
    await db.query('DELETE FROM customers WHERE customer_name IN (?, ?)', [newName, renamed])
  }

  // ---------- 6. UI 渲染 ----------
  const CHROME = '/root/.cache/ms-playwright/chromium-1148/chrome-linux/chrome'
  const PORT = 9361
  const WEB = 'http://localhost:8081'
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  const SHOT_DIR = path.join(ROOT, 'tests', '.shots')
  fs.mkdirSync(SHOT_DIR, { recursive: true })

  const chrome = spawn(CHROME, [
    '--headless=new', `--remote-debugging-port=${PORT}`, '--no-sandbox', '--disable-gpu',
    '--hide-scrollbars', '--window-size=1680,1000', 'about:blank'
  ], { stdio: 'ignore' })

  let ws
  try {
    await sleep(1500)
    const targets = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()
    const page = targets.find((t) => t.type === 'page')
    ws = new WebSocket(page.webSocketDebuggerUrl)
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
      fs.writeFileSync(path.join(SHOT_DIR, file), Buffer.from(r.result.data, 'base64'))
    }

    await send('Page.enable')
    await send('Runtime.enable')
    await send('Page.addScriptToEvaluateOnNewDocument', {
      source: `localStorage.setItem('token', ${JSON.stringify(TOKEN)});localStorage.setItem('userInfo', JSON.stringify({ id: 1, username: 'admin', role: 'admin', user_type: 'admin' }));localStorage.setItem('menu_open_groups', JSON.stringify(['group:project']));`
    })
    await send('Page.navigate', { url: `${WEB}/customers` })
    await sleep(5000)

    const ui = await evaluate(`(() => {
      const kpis = [...document.querySelectorAll('.kpi-row .kpi')].map(k => ({
        label: k.querySelector('.kpi-label')?.textContent.trim(),
        val: k.querySelector('.kpi-value')?.textContent.trim()
      }));
      const rows = [...document.querySelectorAll('.customer-table .el-table__body tr')];
      const first = rows[0];
      return {
        path: location.pathname,
        kpis,
        rows: rows.length,
        headers: [...document.querySelectorAll('.customer-table .el-table__header-wrapper th')].map(th => th.textContent.trim()),
        rowHeights: rows.map(tr => tr.offsetHeight),
        rowHeight: rows[0] ? rows[0].offsetHeight : 0,
        pageHeight: document.querySelector('.customer-page')?.getBoundingClientRect().height || 0,
        mainScroll: (() => {
          const m = document.querySelector('.main');
          return m ? { scroll: m.scrollHeight, client: m.clientHeight } : null;
        })(),
        noWrapCells: [...document.querySelectorAll('.customer-table .el-table__body td .cell')]
          .every(c => getComputedStyle(c).whiteSpace === 'nowrap'),
        firstCells: first ? [...first.querySelectorAll('td')].map(td => td.textContent.replace(/\\s+/g, ' ').trim()) : [],
        hasRate: !!first?.querySelector('.el-rate'),
        hasManualTag: (first?.textContent || '').includes('人工'),
        hasAutoTag: (first?.textContent || '').includes('自动'),
        menuHasCustomer: (document.querySelector('.nav-menu')?.textContent || '').includes('客户档案'),
        hasSyncBtn: [...document.querySelectorAll('.filter-card button')].some(b => b.textContent.includes('同步客户')),
        hasHint: document.body.textContent.includes('回款数据实时汇总收入明细'),
        pageSizeText: [...document.querySelectorAll('.pager .el-select__selected-item, .pager .el-select__placeholder')]
          .map(e => e.textContent.trim()).join('|'),
        overflow: document.documentElement.scrollWidth > window.innerWidth
      };
    })()`)
    check('客户档案页路由/菜单/同步按钮/无横向溢出',
      ui.path === '/customers' && ui.menuHasCustomer && ui.hasSyncBtn && !ui.overflow,
      JSON.stringify({ path: ui.path, menu: ui.menuHasCustomer, sync: ui.hasSyncBtn, overflow: ui.overflow }))
    check('提示文案已移除、列表默认 20 条/页',
      ui.hasHint === false && (ui.pageSizeText || '').includes('20'),
      JSON.stringify({ hint: ui.hasHint, pageSize: ui.pageSizeText }))
    check('回款总览 KPI 与接口一致',
      ui.kpis.length === 6 &&
      ui.kpis[0].val === String(list.summary.customer_count) &&
      ui.kpis[1].val === fmt(list.summary.total_receivable) &&
      ui.kpis[2].val === fmt(list.summary.total_received) &&
      ui.kpis[3].val === fmt(list.summary.total_outstanding) &&
      ui.kpis[4].val === fmt(list.summary.total_overdue) &&
      ui.kpis[5].val === `${list.summary.avg_collection_rate}%`,
      JSON.stringify({ kpis: ui.kpis, expect: list.summary }))
    const pageRows = Math.min(20, list.total)
    check('客户表格行数/首行评级渲染正确',
      ui.rows === pageRows && (ui.hasRate || ui.hasManualTag || ui.hasAutoTag),
      JSON.stringify({ rows: ui.rows, expect: pageRows, rate: ui.hasRate }))
    check('表格含逾期笔数/最长逾期天数列、已移除自动评分列',
      ui.headers.some(h => h.includes('逾期笔数')) &&
      ui.headers.some(h => h.includes('最长逾期天数')) &&
      !ui.headers.some(h => h.includes('自动评分')),
      JSON.stringify(ui.headers))
    check('列表所有行等高且单元格不换行',
      ui.rowHeights.length > 1 && new Set(ui.rowHeights).size === 1 && ui.noWrapCells,
      JSON.stringify({ heights: [...new Set(ui.rowHeights)], noWrap: ui.noWrapCells }))
    check('当前数据量下页面无纵向滚动条',
      !!ui.mainScroll && ui.mainScroll.scroll <= ui.mainScroll.client + 1,
      JSON.stringify({ ...ui.mainScroll, rows: ui.rows, rowHeight: ui.rowHeight }))
    await shot('customer-list.png')

    // 详情弹窗
    await evaluate(`document.querySelectorAll('.customer-table .el-table__body tr')[0].querySelector('button').click()`)
    await sleep(1600)
    const detailUi = await evaluate(`(() => {
      const dlg = [...document.querySelectorAll('.el-dialog')].find(d => d.querySelector('.el-dialog__title')?.textContent.includes('客户详情'));
      if (!dlg) return { open: false };
      const bodyTables = [...dlg.querySelectorAll('.el-table__body-wrapper table')];
      return {
        open: true,
        descText: (dlg.querySelector('.el-descriptions')?.textContent || '').replace(/\\s+/g, ' ').trim(),
        sections: dlg.querySelectorAll('.detail-section').length,
        projectRows: bodyTables[0] ? bodyTables[0].querySelectorAll('.el-table__body tr').length : 0,
        incomeRows: bodyTables[1] ? bodyTables[1].querySelectorAll('.el-table__body tr').length : 0,
        scoreNum: dlg.querySelector('.score-num')?.textContent.trim() || '',
        hasMonthlyHint: (dlg.textContent || '').includes('评分每月 1 日自动更新')
      };
    })()`)
    check('详情弹窗展示评分构成/名下项目/收入流水',
      detailUi.open && detailUi.sections === 2 && detailUi.projectRows === detail.data.projects.length &&
      detailUi.incomeRows === Math.min(10, incomes.total) && detailUi.scoreNum !== '' &&
      detailUi.hasMonthlyHint && detailUi.descText.includes('联系人'),
      JSON.stringify({ ...detailUi, expectProjects: detail.data.projects.length, expectIncomes: Math.min(10, incomes.total) }))
    await shot('customer-detail.png')
    await evaluate(`[...document.querySelectorAll('.el-dialog__footer button')].find(b => b.textContent.includes('关闭'))?.click()`)
    await sleep(700)

    // 编辑：人工 5 星保存 → 表格出现「人工」标记
    await evaluate(`document.querySelectorAll('.customer-table .el-table__body tr')[0].querySelectorAll('button')[1].click()`)
    await sleep(900)
    const editUi = await evaluate(`(() => {
      const dlg = [...document.querySelectorAll('.el-dialog')].find(d => d.querySelector('.el-dialog__title')?.textContent.includes('编辑客户档案'));
      if (!dlg) return { open: false };
      const items = dlg.querySelectorAll('.rating-editor .el-rate__item');
      if (items[4]) items[4].dispatchEvent(new MouseEvent('click', { bubbles: true }));
      return { open: true, rateItems: items.length };
    })()`)
    await sleep(400)
    await evaluate(`(() => {
      const dlg = [...document.querySelectorAll('.el-dialog')].find(d => d.querySelector('.el-dialog__title')?.textContent.includes('编辑客户档案'));
      dlg.querySelector('.el-dialog__footer .el-button--primary').click();
    })()`)
    await sleep(1800)
    const uiAfterSave = await evaluate(`(() => {
      const rows = [...document.querySelectorAll('.customer-table .el-table__body tr')];
      const first = rows[0];
      return {
        dialogOpen: [...document.querySelectorAll('.el-dialog')].some(d => d.offsetParent !== null),
        firstRowHasManual: (first?.textContent || '').includes('人工'),
        firstRowName: first?.querySelector('.name-text')?.textContent.trim() || ''
      };
    })()`)
    const savedList = await apiGet('/customer?page_size=200')
    const savedRow = savedList.data.find((r) => r.customer_name === uiAfterSave.firstRowName)
    check('编辑弹窗人工评分保存后列表标记「人工」',
      editUi.open && editUi.rateItems === 5 && !uiAfterSave.dialogOpen &&
      !!savedRow && savedRow.manual_rating === 5 && savedRow.rating_source === 'manual' &&
      uiAfterSave.firstRowHasManual,
      JSON.stringify({ edit: editUi, after: uiAfterSave, saved: savedRow && { m: savedRow.manual_rating, s: savedRow.rating_source } }))
    await shot('customer-edited.png')

    check('控制台无异常报错', consoleErrors.length === 0, consoleErrors.slice(0, 3).join(' | '))

    // 还原人工评分，保证可重复执行
    if (savedRow) await apiPut(`/customer/${savedRow.id}`, { manual_rating: null, rating_note: '' })
    mutatedId = null
  } finally {
    try { ws?.close() } catch { }
    chrome.kill('SIGKILL')
  }

  console.log(failures === 0 ? '\nALL PASS' : `\n${failures} FAIL`)
  process.exitCode = failures === 0 ? 0 : 1
} finally {
  // 异常中断时也还原人工评分，避免污染客户档案
  if (mutatedId) {
    try { await apiPut(`/customer/${mutatedId}`, { manual_rating: null, rating_note: '' }) } catch { }
  }
  try { await db.end() } catch { }
}
