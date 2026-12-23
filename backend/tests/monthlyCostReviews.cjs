// Run from backend after building. Creates a disposable MySQL schema using only the source table definitions.
const assert = require('node:assert/strict')
const mysql = require('mysql2/promise')
const fs = require('node:fs')
const path = require('node:path')
const { randomUUID } = require('node:crypto')
require('dotenv').config()
const build = path.resolve(process.argv[2] || 'dist')
const schema = 'hes_monthly_test_' + randomUUID().replaceAll('-', '')
const source = process.env.DB_NAME
assert.match(source, /^\w+$/)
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
    assert.equal((await first('SELECT DATABASE() AS db')).db, schema)
    for (const table of ['task_flows','task_flow_steps','cost_records','equipment_daily_log','personnel_daily_log','leave_records']) {
      await q('CREATE TABLE ' + table + ' LIKE ' + source + '.' + table)
    }
    await q(fs.readFileSync('../sql/migration_monthly_cost_reviews_2026-12-23.sql', 'utf8'))
    await q("CREATE TABLE users AS SELECT 1 id, 'admin' username, 1 status, CAST(NULL AS SIGNED) personnel_id")
    await q("INSERT INTO users VALUES (2, 'other', 1, NULL)")
    await q("CREATE TABLE projects AS SELECT 7 id, '测试项目' project_name")
    await q("CREATE TABLE personnel AS SELECT 1 id,'P-1' employee_id, '测试员工' name, 'A' region, 7 project_id, 31000 basic_salary, 0 meal_allowance, 0 social_insurance, 0 housing_fund, 0 other_benefits, 1 status")
    await q("CREATE TABLE equipment AS SELECT 11 id, 'EQ-1' equipment_id, '测试设备' equipment_name, 1 equipment_type_id, 868000 total_price, DATE('2026-01-01') purchase_date, 7 current_project_id, 7 last_project_id, 'A' belonging_area, '使用中' status, NULL status_update_date")
    await q("INSERT INTO equipment_daily_log (equipment_id,log_date,project_id,project_name) VALUES (11,'2026-03-02',7,'测试项目')")
    await q("INSERT INTO cost_records (cost_id,cost_type,amount,cost_date) VALUES ('DEPR-2026-03-7-E11','depreciation',10,'2026-03-01'),('manual','depreciation',88,'2026-03-01')")
    const { allocateDepreciation } = require(build + '/routes/equipmentCalendar')
    const { allocatePersonnelCost } = require(build + '/routes/personnelCalendar')
    const { confirmMonthlyCosts,checkDueMonthlyCosts,depreciationDetail } = require(build + '/services/monthlyCostReviews')
    const router = require(build + '/routes/tasks').default
    // Invoke the authenticated route handlers with synthetic actors, never a live HTTP endpoint.
    async function invoke(method, route, id, user={id:1,user_type:'admin'}, query={}, routes=router, body={}) {
      const handler = routes.stack.find(l => l.route.path===route && l.route.methods[method]).route.stack.at(-1).handle
      const res = {code:200, status(n){this.code=n;return this},json(body){this.body=body}}
      await handler({params:{id},user,query,body},res)
      return res
    }
    const month = '2026-03'
    const dep = await allocateDepreciation(month)
    const sal = await allocatePersonnelCost(month)
    const initial = await first('SELECT due_at FROM monthly_cost_reviews WHERE task_id=?',[dep.taskId])
    const again = await allocateDepreciation(month)
    assert.deepEqual(await first('SELECT due_at FROM monthly_cost_reviews WHERE task_id=?',[dep.taskId]),initial)
    assert.equal(again.taskId,dep.taskId)
    assert.equal(dep.summary[0].totalAmount,1000)
    assert.equal(sal.summary[0].totalAmount,31000)
    const amounts = async () => (await q('SELECT amount FROM cost_records ORDER BY amount')).map(r=>Number(r.amount))
    const applied = async () => (await first('SELECT depreciation_applied AS flag FROM equipment_daily_log')).flag
    assert.deepEqual(await amounts(),[10,88])
    assert.equal(await applied(),0)
    assert.equal((await first('SELECT TIMESTAMPDIFF(SECOND,t.created_at,r.due_at) AS seconds FROM monthly_cost_reviews r JOIN task_flows t ON t.id=r.task_id')).seconds,72*3600)
    const list = (await invoke('get','/',null,undefined,{scope:'pending'})).body
    assert.equal(list.total,2)
    assert.equal(list.pending_count,2)
    assert.ok(list.data.every(r=>r.can_act))
    assert.equal((await invoke('get','/inbox',null,undefined,{since:0})).body.data.length,2)
    const detail = (await invoke('get','/:id',dep.taskId)).body
    assert.equal(detail.data.review.total,1000)
    assert.equal(detail.data.permissions.can_confirm_cost,true)
    assert.equal(detail.data.permissions.can_finish,false)
    if (process.env.REVIEW_FIXTURE) fs.writeFileSync(process.env.REVIEW_FIXTURE,JSON.stringify({list,detail}))
    for(const user of [{id:1,user_type:'personnel'},{id:2,user_type:'admin'}]) {
      assert.equal((await invoke('get','/',null,user)).body.total,0)
      assert.equal((await invoke('get','/:id',dep.taskId,user)).code,403)
      assert.equal((await invoke('post','/:id/confirm-cost',dep.taskId,user)).code,403)
    }
    for (const action of ['finish','transfer']) assert.equal((await invoke('post','/:id/'+action,dep.taskId)).code,403)
    assert.equal(await confirmMonthlyCosts(dep.taskId,'auto'),'early')
    await checkDueMonthlyCosts()
    assert.deepEqual(await amounts(),[10,88])
    await q('UPDATE equipment SET total_price=1000')
    await q("CREATE TRIGGER test_failure BEFORE INSERT ON cost_records FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='test rollback'")
    await assert.rejects(confirmMonthlyCosts(dep.taskId,1,[{index:0,amount:777.88}]), /test rollback/)
    assert.equal((await invoke('get','/:id',dep.taskId)).body.data.review.total,1000)
    assert.deepEqual(await amounts(),[10,88])
    assert.equal(await applied(),0)
    await q('DROP TRIGGER test_failure')
    const replies = await Promise.all([1,2].map(()=>invoke('post','/:id/confirm-cost',dep.taskId)))
    assert.deepEqual(replies.map(r=>r.code).sort(),[200,409])
    assert.deepEqual(await amounts(),[88,1000])
    assert.equal(await applied(),1)
    await q('UPDATE monthly_cost_reviews SET due_at=NOW()-INTERVAL 1 SECOND WHERE task_id=?',[sal.taskId])
    await checkDueMonthlyCosts()
    await checkDueMonthlyCosts()
    assert.deepEqual(await amounts(),[88,1000,31000])
    assert.deepEqual((await q('SELECT confirmed_by FROM monthly_cost_reviews ORDER BY task_id')).map(r=>r.confirmed_by),['admin','系统自动确认'])
    assert.equal((await invoke('get','/')).body.pending_count,0)
    assert.equal((await first("SELECT COUNT(*) AS n FROM task_flow_steps WHERE action='finish'")).n,2)
    await q("INSERT INTO task_flows(title,creator_type,creator_name,current_personnel_id,current_personnel_name) VALUES ('普通任务','admin','other',1,'测试员工')")
    const staff = {id:1,user_type:'personnel'}
    const ordinary = (await invoke('get','/',null,staff,{scope:'pending'})).body
    assert.equal(ordinary.pending_count,1)
    assert.equal(ordinary.total,1)
    assert.equal(ordinary.data[0].can_act,true)
    assert.equal((await invoke('get','/:id',ordinary.data[0].id,staff)).body.data.permissions.can_transfer,true)
    const rerun = await allocateDepreciation(month)
    assert.notEqual(rerun.taskId,dep.taskId)
    assert.deepEqual(await amounts(),[88,1000,31000])
    await q('UPDATE monthly_cost_reviews SET due_at=NOW()-INTERVAL 1 SECOND WHERE task_id=?',[rerun.taskId])
    await Promise.all([checkDueMonthlyCosts(),confirmMonthlyCosts(rerun.taskId,1)])
    assert.equal((await first("SELECT COUNT(*) AS n FROM cost_records WHERE cost_id LIKE 'DEPR-%'")).n,1)
    assert.equal((await first("SELECT COUNT(*) AS n FROM task_flow_steps WHERE action='finish' AND task_id=?",[rerun.taskId])).n,1)
    // 两台设备归属同一项目，其中一台跨项目。汇总只按项目入账，报表仍能展开设备。
    await q("CREATE TABLE equipment_types AS SELECT 1 id, '装载机' type_name")
    await q("UPDATE equipment SET total_price=868000")
    await q("INSERT INTO equipment VALUES (12,'EQ-2','设备乙',1,1736000,'2026-01-01',7,7,'A','使用中',NULL)")
    const days = []
    for (let day=1; day<=31; day++) {
      const date = '2026-05-' + String(day).padStart(2,'0')
      days.push([11,date,day<=10?7:8,day<=10?'测试项目':'二期项目'],[12,date,7,'测试项目'])
    }
    await q('INSERT INTO equipment_daily_log (equipment_id, log_date, project_id, project_name) VALUES ?', [days])
    const may = await allocateDepreciation('2026-05')
    const mayDetail = (await invoke('get','/:id',may.taskId)).body
    assert.equal(mayDetail.data.review.total,93000)
    assert.deepEqual(mayDetail.data.review.lines.map(l=>[l.equipmentCode,l.projectId,l.monthlyDepreciation,l.assignedDays,l.amount]).sort(),
      [['EQ-1',7,31000,10,10000],['EQ-1',8,31000,21,21000],['EQ-2',7,62000,31,62000]])
    if (process.env.REVIEW_FIXTURE) fs.writeFileSync(process.env.REVIEW_FIXTURE,JSON.stringify({
      list:(await invoke('get','/',null,undefined,{scope:'pending'})).body,detail:mayDetail
    }))
    const posted = () => q("SELECT id,project_id,equipment_id,amount FROM cost_records WHERE cost_id LIKE 'DEPR-2026-05-%' ORDER BY project_id")
    assert.deepEqual(await posted(),[])
    const confirmEdits = (id, edits) => invoke('post','/:id/confirm-cost',id,undefined,{},router,{edits})
    const ix = mayDetail.data.review.lines.findIndex(l=>l.equipmentId===11 && l.projectId===7)
    for(const edits of [
      [{index:ix,amount:-2}], [{index:ix,amount:1.001}], [{index:ix,amount:null}], [{index:ix,amount:1e13}],
      [{index:ix,amount:1,projectId:9}], [{index:30,amount:100}], [{index:ix,amount:1},{index:ix,amount:2}],
      [{index:ix,amount:3,monthlyAmount:1000}], [{index:ix,amount:1,deduction:10}]
    ]) {
      assert.equal((await confirmEdits(may.taskId,edits)).code,400)
      assert.deepEqual(await posted(),[])
    }
    assert.equal((await confirmEdits(may.taskId,[{index:ix,amount:9876.54}])).code,200)
    const postedDetail = (await invoke('get','/:id',may.taskId)).body.data.review
    assert.equal(postedDetail.lines[ix].original.amount,10000)
    assert.equal(postedDetail.total,92876.54)
    assert.equal((await confirmEdits(may.taskId,[{index:ix,amount:1}])).code,409)
    const firstPost = await posted()
    assert.deepEqual(firstPost.map(x=>[x.project_id,x.equipment_id,Number(x.amount)]),[[7,null,71876.54],[8,null,21000]])
    const report = require(build + '/routes/report').default
    const drill = async () => (await invoke('get','/cost-type-detail',null,undefined,{project_id:'7',year:'2026',kind:'depreciation'},report)).body.data.rows
    assert.deepEqual((await drill()).map(r=>[r.equipment_code,r.monthly[4]]),[['EQ-1',9876.54],['EQ-2',62000]])
    await q("UPDATE equipment_daily_log SET project_id=7, project_name='测试项目' WHERE project_id=8")
    const revised = await allocateDepreciation('2026-05')
    assert.deepEqual(await posted(),firstPost)
    await q('UPDATE monthly_cost_reviews SET due_at=NOW()-INTERVAL 1 SECOND WHERE task_id=?',[revised.taskId])
    await checkDueMonthlyCosts()
    assert.deepEqual((await posted()).map(r=>[r.id,r.project_id,Number(r.amount)]),[[firstPost[0].id,7,93000]])
    assert.deepEqual((await drill()).map(r=>[r.equipment_code,r.monthly[4]]),[['EQ-1',31000],['EQ-2',62000]])
    assert.equal((await invoke('get','/:id',may.taskId)).body.data.review.lines.length,3)
    const legacy = depreciationDetail({equipmentId:11,details:['测试设备(EQ-1): Rp 31000 × 10/31 天 = Rp 10000']},'2026-05')
    assert.equal(legacy.assignedDays,10)
    assert.equal(legacy.monthlyDepreciation,31000)
    assert.equal(legacy.equipmentCode,'EQ-1')
    await q('ALTER TABLE equipment MODIFY current_project_id INT NULL, MODIFY belonging_area VARCHAR(100), MODIFY status_update_date DATE')
    await q("UPDATE equipment SET status='闲置中', current_project_id=NULL, belonging_area='测试项目', status_update_date='2026-05-01' WHERE id=11")
    const idle = await allocateDepreciation('2026-06')
    const idleDetail = (await invoke('get','/:id',idle.taskId)).body.data.review
    assert.equal(idleDetail.lines[0].assignedDays,30)
    assert.equal(idleDetail.lines[0].idle,true)
    assert.equal(idleDetail.total,31000)
    // 月末请假和跨项目员工，另一名员工无日历时全月归属默认项目。
    await q("INSERT INTO personnel VALUES (2,'P-2','员工二','A',7,62000,0,0,0,0,1)")
    await q("INSERT INTO personnel_daily_log (personnel_id,log_date,project_id,project_name) VALUES ?",
      [days.filter(d=>d[0]===11).map(d=>[1,...d.slice(1)])])
    await q("INSERT INTO leave_records(request_id,personnel_id,leave_type,start_date,end_date,days,salary_deduct_percent,status) VALUES (1,1,'事假','2026-05-31','2026-05-31',1,50,'approved')")
    const wages = await allocatePersonnelCost('2026-05')
    const wageDetail = (await invoke('get','/:id',wages.taskId)).body
    assert.deepEqual(wageDetail.data.review.lines.map(l=>[l.employeeCode,l.projectId,l.assignedDays,l.deduction,l.amount]).sort(),
      [['P-1',7,10,0,10000],['P-1',8,21,500,20500],['P-2',7,31,0,62000]])
    assert.equal(wageDetail.data.review.total,92500)
    if (process.env.REVIEW_SALARY_FIXTURE) fs.writeFileSync(process.env.REVIEW_SALARY_FIXTURE,JSON.stringify({
      list:(await invoke('get','/',null,undefined,{scope:'pending'})).body,detail:wageDetail
    }))
    const payroll = () => q("SELECT id,project_id,amount FROM cost_records WHERE cost_id LIKE 'SALARY-2026-05-%' ORDER BY project_id")
    const salaryEdits = wageDetail.data.review.lines.flatMap((l,index)=>l.personnelId!==1?[]:
      [{index,monthlyAmount:62000,deduction:l.projectId===7?0:1000,amount:l.projectId===7?20000:41000.75}])
    assert.deepEqual(await payroll(),[])
    assert.equal((await confirmEdits(wages.taskId,salaryEdits)).code,200)
    const statements = await payroll()
    assert.deepEqual(statements.map(r=>[r.project_id,Number(r.amount)]),[[7,82000],[8,41000.75]])
    const finalWages = (await invoke('get','/:id',wages.taskId)).body.data.review
    assert.equal(finalWages.total,123000.75)
    assert.equal(finalWages.lines.find(l=>l.personnelId===1).monthlySalary,62000)
    assert.equal(finalWages.lines.find(l=>l.projectId===8).original.deduction,500)
    const againWages = await allocatePersonnelCost('2026-05')
    await q('UPDATE monthly_cost_reviews SET due_at=NOW()-INTERVAL 1 SECOND WHERE task_id=?',[againWages.taskId])
    assert.equal((await confirmEdits(againWages.taskId,salaryEdits)).code,409)
    await checkDueMonthlyCosts()
    const afterWages = await payroll()
    assert.deepEqual(afterWages.map(r=>r.id),statements.map(r=>r.id))
    assert.deepEqual(afterWages.map(r=>Number(r.amount)),[72000,20500])
    console.log('PASS: edited amounts, deductions, no calendar, month end leave, invalid edits, audit values and salary overwrite')
    console.log('PASS: split across projects, one post per month/project, update in place, old project removed, drilldown intact')
    console.log('PASS: staged depreciation and salary, admin inbox, preview, concurrency, rollback, manual and overdue confirmation')
  } finally {
    if (db) await db.default.end()
    if (created) await root.query('DROP DATABASE ' + schema)
    await root.end()
  }
}
main().catch(e=>{console.error(e);process.exitCode=1})
