// From backend: node tests/expenseReimbursements.cjs [build-dir]
// Uses only table definitions from DB_NAME. All fixtures and route calls use an isolated disposable schema.
const assert = require('node:assert/strict')
const mysql = require('mysql2/promise')
const path = require('node:path')
const { randomUUID } = require('node:crypto')
require('dotenv').config()
const source = process.env.DB_NAME
assert.match(source, /^\w+$/)
const build = path.resolve(process.argv[2] || 'dist')
const schema = 'hes_expense_test_' + randomUUID().replaceAll('-', '')
process.env.DB_NAME = schema

async function main() {
  const root = await mysql.createConnection({
    host: process.env.DB_HOST, port: +process.env.DB_PORT, user: process.env.DB_USER, password: process.env.DB_PASSWORD
  })
  let created = false
  let db
  try {
    await root.query('CREATE DATABASE ' + schema + ' CHARACTER SET utf8mb4')
    created = true
    db = require(build + '/config/database')
    const q = db.query
    const first = async (sql, params) => (await q(sql, params))[0]
    const { currentDb, year } = await first('SELECT DATABASE() AS currentDb, YEAR(CURDATE()) AS year')
    assert.equal(currentDb, schema)
    for (const table of ['approval_requests','approval_records','approval_flows','approval_flow_approvers',
      'approval_flow_cc','projects','personnel','users','cost_records','operation_logs']) {
      await q('CREATE TABLE ' + table + ' LIKE ' + source + '.' + table)
    }
    await q("INSERT INTO projects (id,project_id,project_name) VALUES (1,'P1','测试项目')")
    await q("INSERT INTO personnel (id,employee_id,name,position,account_enabled) VALUES (7,'T07','测试甲','司机',1),(8,'T08','测试乙','司机',1)")
    await q("INSERT INTO users (id,username,password_hash,role) VALUES (9,'reviewer','unused','admin')")
    await q("INSERT INTO approval_flows (id,flow_code,flow_name,flow_type) VALUES (1,'A','费用报销','expense_reimburse'),(8,'B','批量报销','batch_expense')")
    await q('INSERT INTO approval_flow_approvers (flow_id,approval_level,approver_id) VALUES (1,1,9),(8,1,9),(8,2,9)')

    // Exercise real submit, approval, list and annual detail handlers with local fixture identities.
    const approval = require(build + '/routes/approval').default
    const personnel = require(build + '/routes/personnel').default
    async function call(router, route, { id, body, userId = 9, query = {}, expected = 200 } = {}) {
      const handler = router.stack.find(s => s.route?.path === route && s.route.methods[body ? 'post' : 'get']).route.stack.at(-1).handle
      let code = 200, result
      const res = { status(n) { code = n; return this }, json(data) { result = data } }
      const user = { id: userId, user_type: userId === 9 ? 'admin' : 'personnel', username: 'fixture' }
      await handler({ user, params: { id }, body, query, ip: '127.0.0.1', get: () => 'fixture' }, res)
      assert.equal(code, expected, JSON.stringify(result))
      return result
    }
    const submit = (body, expected) => call(approval, '/requests', { body, userId: 7, expected })
    const approve = (id, action = 'approve', expected) => call(approval, '/requests/:id/approve', { id, body: { action }, expected })
    const summary = async (id, y = year) => (await call(personnel, '/:id/cost-summary', { id, query: { year: y } })).data
    const count = async () => (await first('SELECT COUNT(*) AS n FROM cost_records')).n
    const hotel = { kind: '住宿', amount: 300.12, start_date: year+'-07-05', end_date: year+'-07-06' }
    const flight = { kind: '机票', amount: 500.24, departure: '上海', arrival: '香港' }
    const other = { kind: '其他', amount: 20, description: '行程：市内公交' }
    const base = { expense_date: year+'-07-07', expense_category: '人员支出', expense_type: '差旅交通费', project_id: 1 }
    const fields = row => Object.entries(row).map(([field, value]) => ({ field, value }))
    const single = (items, extra = {}) => ({ flow_id: 1, flow_type: 'expense_reimburse', flow_name: '费用报销',
      form_data: fields({ ...base, travel_items: JSON.stringify(items), ...extra }) })
    const batch = rows => ({ flow_id: 8, flow_type: 'batch_expense', flow_name: '批量报销', form_data: fields({ batch_items: JSON.stringify(rows) }) })

    for (const invalid of [[], [{...other, description: ' '}], [{...other, amount: 0}], [{...flight, arrival: ''}],
      [{...hotel, end_date: year+'-07-04'}], [{...other, kind: 'unknown'}]]) {
      await submit(single(invalid), 400)
      await submit(batch([{...base, travel_items: invalid}]), 400)
    }
    await submit(single([flight], { personnel_id: 99 }), 400)
    const { prepareExpenseForm, processExpenseApproval } = require(build + '/services/expenseReimbursements')
    await assert.rejects(prepareExpenseForm(single([hotel]).form_data, false, null), /请选择报销人员/)
    assert.equal((await first('SELECT COUNT(*) n FROM approval_requests')).n, 0)

    const a = await submit(single([other]))
    await approve(a.id)
    assert.equal(await count(), 1)
    assert.equal((await summary(7)).total_used, 0)
    const b = await submit(single([hotel, flight], { amount: 99, expense_date: (year-1)+'-12-31' }))
    await approve(b.id)
    assert.equal((await summary(7, year-1)).flight_count, 1)
    assert.equal((await summary(7, year-1)).total_used, 800.36)
    assert.equal((await summary(7)).total_used, 0)

    const mixed = batch([
      { ...base, personnel_id: 8, travel_items: [hotel, flight, other], amount: 1 },
      { ...base, expense_type: '房租水电费', amount: 40 },
      { ...base, travel_items: [flight], amount: 500.24 }
    ])
    const c = await submit(mixed)
    await approve(c.id)
    assert.equal(await count(), 3)
    await approve(c.id)
    await approve(c.id, 'approve', 400)
    assert.equal(await count(), 8)
    const totals = await summary(8)
    assert.equal(totals.hotel_amount, 300.12)
    assert.equal(totals.flight_amount, 500.24)
    assert.equal(totals.flight_count, 1)
    assert.equal(totals.total_used, 800.36)
    assert.equal((await summary(7)).total_used, 500.24)
    const list = (await call(personnel, '/')).data
    assert.equal(+list.find(p => p.id === 8).annual_cost_used, 800.36)
    assert.equal(+list.find(p => p.id === 7).annual_cost_used, 500.24)
    const d = await submit(mixed)
    await approve(d.id, 'reject')
    assert.equal(await count(), 8)

    // A failed expense insert must roll back both the approval record and the request status.
    const e = await submit(single([flight]))
    const request = await first('SELECT * FROM approval_requests WHERE id = ?', [e.id])
    const recordSql = 'INSERT INTO approval_records (request_id,request_no,approver_id,approver_name,approval_level,action) VALUES (?,?,9,"test",1,"approve")'
    await assert.rejects(processExpenseApproval(request, 'approve', recordSql, [e.id, e.request_no], [['invalid']]), {code:'ER_WRONG_VALUE_COUNT_ON_ROW'})
    assert.equal((await first('SELECT status FROM approval_requests WHERE id = ?', [e.id])).status, 'pending')
    assert.equal((await first('SELECT COUNT(*) n FROM approval_records WHERE request_id = ?', [e.id])).n, 0)
    await approve(e.id)
    assert.equal(await count(), 9)

    // Old records continue to work, including the separate labor category.
    await q(`INSERT INTO cost_records (cost_id,personnel_id,cost_type,expense_type,description,amount,cost_date,status) VALUES
       ('A',8,'差旅交通费','差旅交通费','旧单 | 行程：A → B',3,CURDATE(),'active'),
       ('B',8,'差旅交通费','差旅交通费','住宿起止：A 至 B',4,CURDATE(),'active'),
       ('C',8,'劳保费','劳保费','劳保',5,CURDATE(),'active'),
       ('D',8,'机票','机票','旧票',6,CURDATE(),'active')`)
    const legacy = await summary(8)
    assert.equal(legacy.flight_count, 3)
    assert.equal(legacy.hotel_amount, 304.12)
    assert.equal(legacy.labor_amount, 5)
    assert.equal(legacy.total_used, 818.36)
    console.log('PASS: validation, single and batch approvals, yearly totals, personnel list, rollback, legacy costs')
  } finally {
    if (db) await db.default.end()
    if (created) await root.query('DROP DATABASE ' + schema)
    await root.end()
  }
}
main().catch(err => { console.error(err); process.exitCode = 1 })
