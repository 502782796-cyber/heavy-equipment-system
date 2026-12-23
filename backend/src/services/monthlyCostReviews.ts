import type { PoolConnection } from 'mysql2/promise';
import { getConnection, query } from '../config/database';

type CostKind = 'depreciation' | 'personnel_salary';
export interface CostLine {
  projectId: number;
  projectName: string;
  equipmentId?: number | null;
  equipmentCode?: string;
  equipmentName?: string;
  monthlyDepreciation?: number;
  assignedDays?: number;
  idle?: boolean;
  amount: number;
  details: string[];
  personnelId?: number;
  employeeCode?: string;
  employeeName?: string;
  monthlySalary?: number;
  deduction?: number;
  deductionDays?: number;
  noCalendar?: boolean;
  original?: { amount: number; monthlyAmount?: number; deduction?: number };
}
interface Snapshot {
  lines: CostLine[];
  calendarIds: number[];
  total: number;
}

async function transaction<T>(work: (db: PoolConnection) => Promise<T>): Promise<T> {
  const db = await getConnection();
  try {
    await db.beginTransaction();
    const result = await work(db);
    await db.commit();
    return result;
  } catch (e) {
    await db.rollback();
    throw e;
  } finally {
    db.release();
  }
}

export function validMonth(value: unknown): value is string {
  return typeof value === 'string' && /^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(value);
}

// 旧待办的项目归属保存在说明中。只解析发起时的记录，不用当前日历重算历史任务。
export function depreciationDetail(line: CostLine, month: string) {
  if (line.assignedDays != null) return line;
  const label = line.details[0]?.match(/^(.*)\(([^()]*)\): /);
  const idle = line.details[0]?.match(/: 闲置第\d+个月 Rp ([\d.]+)$/);
  const portions = line.details.map(text => text.match(/: Rp ([\d.]+) × (\d+)\/\d+ 天/));
  const [year, m] = month.split('-').map(Number);
  return {
    ...line, equipmentCode: label?.[2], equipmentName: label?.[1],
    idle: !!idle,
    monthlyDepreciation: idle ? Number(idle[1]) : portions[0] ? Number(portions[0][1]) : null,
    assignedDays: idle ? new Date(year, m, 0).getDate() : portions.every(Boolean)
      ? portions.reduce((n, match) => n + Number(match![2]), 0) : null
  };
}

function projectTotals(lines: CostLine[]) {
  const projects = new Map<number, {projectId: number; projectName: string; cents: number; details: string[]; personCount?: number}>();
  for (const line of lines) {
    const row = projects.get(line.projectId) || {
      projectId: line.projectId, projectName: line.projectName, cents: 0,
      personCount: 0, details: [] as string[]
    };
    if (line.personnelId != null) row.personCount = (row.personCount || 0) + 1;
    row.cents += Math.round(line.amount * 100);
    row.details.push(...line.details);
    projects.set(line.projectId, row);
  }
  return Array.from(projects.values(), ({cents, ...row}) => ({
    ...row, totalAmount: cents / 100, detailCount: row.details.length
  }));
}

function preview(taskId: number | null, yearMonth: string, snapshot: Snapshot, message: string) {
  return { taskId, yearMonth, message, allocatedCount: snapshot.lines.length, summary: projectTotals(snapshot.lines) };
}

// 待确认期间复用原单，金额与截止时间都不因重复调度而改变。
export async function submitMonthlyCosts(kind: CostKind, yearMonth: string, entries: CostLine[], calendarIds: number[] = []) {
  if (!validMonth(yearMonth)) throw new Error('结算月份不正确');
  // 先按项目判断是否有应付额，不能在逐人阶段丢弃平台扣款或全月请假行。
  const payable = projectTotals(entries).filter(p => p.totalAmount > 0);
  const ids = new Set(payable.map(p => p.projectId));
  const lines = entries.filter(e => kind === 'depreciation' ? e.amount > 0 : ids.has(e.projectId))
    .map(e => ({ ...e, amount: Math.round(e.amount * 100) / 100 }));
  const total = lines.reduce((sum, e) => sum + Math.round(e.amount * 100), 0) / 100;
  const label = kind === 'depreciation' ? '设备折旧月度结算' : '人员费用月度归属';
  return transaction(async db => {
    const [admins]: any = await db.query("SELECT id FROM users WHERE username = 'admin' AND status = 1 FOR UPDATE");
    if (!admins.length) throw new Error('未找到启用的 admin 账号，未生成支出');
    const [pending]: any = await db.query(
      'SELECT task_id, snapshot FROM monthly_cost_reviews WHERE cost_type = ? AND period_month = ? AND pending = 1 FOR UPDATE',
      [kind, yearMonth]
    );
    if (pending.length) {
      return preview(pending[0].task_id, yearMonth, pending[0].snapshot,
        yearMonth + ' 已有 admin 待确认任务，保留原明细和截止时间');
    }
    const snapshot: Snapshot = { lines, calendarIds, total };
    if (!lines.length) return preview(null, yearMonth, snapshot, yearMonth + ' 无可入账记录，未发起确认');
    const description = '共 ' + lines.length + ' 条，合计 Rp ' + total.toLocaleString('zh-CN', {maximumFractionDigits: 2})
      + '。发起满 72 小时未确认将自动入账。确认后替换该月同类系统生成记录。';
    const [task]: any = await db.query(
      `INSERT INTO task_flows (title, description, priority, due_date, creator_type, creator_name, current_personnel_name)
       VALUES (?, ?, 3, DATE(NOW() + INTERVAL 72 HOUR), 'system', '系统', 'admin')`,
      [yearMonth + ' ' + label, description]
    );
    const id = task.insertId;
    await db.query(`UPDATE task_flows SET task_no = CONCAT('TF',DATE_FORMAT(created_at,'%Y%m%d'),'-',?) WHERE id = ?`,
      [String(id).padStart(4,'0'), id]);
    await db.query(
      `INSERT INTO monthly_cost_reviews (task_id, admin_user_id, cost_type, period_month, snapshot, due_at)
       SELECT id, ?, ?, ?, ?, created_at + INTERVAL 72 HOUR FROM task_flows WHERE id = ?`,
      [admins[0].id, kind, yearMonth, JSON.stringify(snapshot), id]
    );
    await db.query(
      `INSERT INTO task_flow_steps (task_id, step_no, action, from_name, to_name, remark)
       VALUES (?, 1, 'assign', '系统', 'admin', '请核对本期金额，确认后写入支出明细')`, [id]
    );
    return preview(id, yearMonth, snapshot, yearMonth + ' 已提交 admin 确认，共 ' + lines.length + ' 条，暂未入账');
  });
}

export class ReviewInputError extends Error {}

const validMoney = (v: unknown): v is number =>
  typeof v === 'number' && v >= 0 && v < 1e13 && Math.round(v * 100) / 100 === v;

// 按不可变的快照顺序定位明细。客户端不能增加项目、替换人员或指定入账合计。
function applyEdits(snapshot: Snapshot, edits: unknown, dep: boolean) {
  if (!Array.isArray(edits) || edits.length > snapshot.lines.length) throw new ReviewInputError('明细修改格式不正确');
  if (!edits.length) return 0;
  const seen = new Set<number>();
  const monthly = new Map<number, number>();
  for (const edit of edits) {
    if (!edit || !Number.isInteger(edit.index) || !snapshot.lines[edit.index] || seen.has(edit.index)
      || Object.keys(edit).some(key => !['index','amount','monthlyAmount','deduction'].includes(key))) {
      throw new ReviewInputError('明细行无效或重复');
    }
    seen.add(edit.index);
    const line = snapshot.lines[edit.index];
    const basis = dep ? line.monthlyDepreciation : line.monthlySalary;
    const subject = dep ? line.equipmentId : line.personnelId;
    const deduction = edit.deduction === undefined ? line.deduction : edit.deduction;
    if (edit.deduction !== undefined && (dep || !validMoney(deduction))) throw new ReviewInputError('请假扣款不正确');
    // 无日历归属的请假可能产生单独的负向冲减，不允许把普通支出改为负数。
    const offset = !dep && line.amount < 0 && validMoney(deduction) && edit.amount === -deduction;
    if (!validMoney(edit.amount) && !offset) throw new ReviewInputError('归属金额不正确，请输入非负金额，最多两位小数');
    if (edit.monthlyAmount !== undefined) {
      if (subject == null || basis == null || !validMoney(edit.monthlyAmount)
        || (monthly.has(subject) && monthly.get(subject) !== edit.monthlyAmount)) {
        throw new ReviewInputError('月度金额不正确或同一对象金额不一致');
      }
      monthly.set(subject, edit.monthlyAmount);
    }
    line.original = { amount: line.amount, monthlyAmount: basis, deduction: line.deduction };
    line.amount = edit.amount;
    if (!dep) line.deduction = deduction;
  }
  let cents = 0;
  for (const [index, line] of snapshot.lines.entries()) {
    const id = dep ? line.equipmentId : line.personnelId;
    if (id != null && monthly.has(id)) {
      if (!seen.has(index)) throw new ReviewInputError('请同时提交该设备或员工的所有项目归属');
      if (dep) line.monthlyDepreciation = monthly.get(id);
      else line.monthlySalary = monthly.get(id);
    }
    cents += Math.round(line.amount * 100);
  }
  if (!Number.isSafeInteger(cents) || projectTotals(snapshot.lines).some(p => !validMoney(p.totalAmount))) {
    throw new ReviewInputError('项目合计为负数或超过入账范围');
  }
  snapshot.total = cents / 100;
  return seen.size;
}

// 人工、到期确认共用事务和行锁。仅替换本月本类型的系统记录，保留手工支出。
export async function confirmMonthlyCosts(taskId: number, adminId: number | 'auto', edits: unknown = []) {
  return transaction(async db => {
    const [rows]: any = await db.query(
      `SELECT r.*, r.due_at <= NOW() AS expired, t.status, t.step_count
       FROM monthly_cost_reviews r JOIN task_flows t ON t.id = r.task_id WHERE r.task_id = ? FOR UPDATE`, [taskId]
    );
    const r = rows[0];
    if (!r || (adminId !== 'auto' && adminId !== r.admin_user_id)) return 'forbidden';
    if (r.confirmed_at || r.status !== 'in_progress') return 'finished';
    if (adminId === 'auto' && !r.expired) return 'early';
    const snapshot: Snapshot = r.snapshot;
    const { lines, calendarIds } = snapshot;
    if (!lines.length) throw new Error('结算明细为空');
    const dep = r.cost_type === 'depreciation';
    if (r.expired && Array.isArray(edits) && edits.length) return 'expired';
    const changes = applyEdits(snapshot, edits, dep);
    const month = r.period_month;
    const date = month + '-01';
    const prefix = (dep ? 'DEPR-' : 'SALARY-') + month + '-';
    // 唯一费用编号按月份和项目生成。清掉旧逐台记录和本期已移除的项目，保留仍在归属的记录 ID。
    const costs = projectTotals(lines).map(({projectId, projectName, totalAmount}) => [
      prefix + projectId, projectId, null, dep ? '设备车辆成本' : '人员支出', dep ? '设备折旧' : '工资&补贴',
      r.cost_type, totalAmount, projectName + ' ' + (dep ? month + ' 设备折旧成本 Rp ' + totalAmount : Number(month.slice(5)) + '月人员工资'),
      date, 'paid', 'active', 'system'
    ]);
    await db.query(
      'DELETE FROM cost_records WHERE cost_type = ? AND cost_date = ? AND cost_id LIKE ? AND cost_id NOT IN (?)',
      [r.cost_type, date, prefix + '%', costs.map(c => c[0])]
    );
    await db.query(
      `INSERT INTO cost_records (cost_id, project_id, equipment_id, expense_category, expense_type, cost_type, amount,
        payment_description, cost_date, payment_status, status, created_by) VALUES ?
       ON DUPLICATE KEY UPDATE amount=VALUES(amount), payment_description=VALUES(payment_description),
         project_id=VALUES(project_id), equipment_id=NULL, personnel_id=NULL, cost_date=VALUES(cost_date), status='active'`, [costs]
    );
    if (dep && calendarIds.length) {
      await db.query('UPDATE equipment_daily_log SET depreciation_applied = 1 WHERE id IN (?)', [calendarIds]);
    }
    const by = r.expired ? '系统自动确认' : 'admin';
    const step = r.step_count + 1;
    if (changes) await db.query('UPDATE monthly_cost_reviews SET snapshot = ? WHERE task_id = ?', [JSON.stringify(snapshot), taskId]);
    const description = '已入账 ' + costs.length + ' 个项目，合计 Rp ' + snapshot.total.toLocaleString('zh-CN', { maximumFractionDigits: 2 })
      + (changes ? '，人工调整 ' + changes + ' 条明细' : '');
    await db.query('UPDATE monthly_cost_reviews SET confirmed_at = NOW(), confirmed_by = ? WHERE task_id = ?', [by, taskId]);
    await db.query("UPDATE task_flows SET status='finished', finished_at=NOW(), finished_by=?, step_count=?, description=? WHERE id=?", [by, step, description, taskId]);
    await db.query(
      `INSERT INTO task_flow_steps (task_id, step_no, action, from_name, remark) VALUES (?, ?, 'finish', ?, ?)`,
      [taskId, step, by, (r.expired ? '满 72 小时自动确认' : '人工确认') + '，' + description]
    );
    return 'posted';
  });
}

let checking = false;
export async function checkDueMonthlyCosts() {
  if (checking) return;
  checking = true;
  try {
    const rows: any = await query('SELECT task_id FROM monthly_cost_reviews WHERE pending = 1 AND due_at <= NOW() ORDER BY due_at');
    for (const row of rows) {
      try {
        await confirmMonthlyCosts(row.task_id, 'auto');
      } catch (error: any) {
        console.error('[月度支出] 自动确认失败，下次重试', row.task_id, error.code);
      }
    }
  } catch (error: any) {
    console.error('[月度支出] 到期检查失败', error.message);
  } finally {
    checking = false;
  }
}
