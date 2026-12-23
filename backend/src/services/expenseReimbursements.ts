import { v4 as uuidv4 } from 'uuid';
import { getConnection, query } from '../config/database';
import { validateAmount } from '../utils/amount';

const TRAVEL = '差旅交通费';
export const travelCodes = { '住宿': 'travel_hotel', '机票': 'travel_flight', '其他': 'travel_other' } as const;
type TravelItem = { amount: number } & (
  { kind: '住宿'; start_date: string; end_date: string } |
  { kind: '机票'; departure: string; arrival: string } |
  { kind: '其他'; description: string }
);

export class ExpenseError extends Error {}
function list(value: unknown, field: string): any[] {
  let parsed = value;
  if (typeof value === 'string') {
    try { parsed = JSON.parse(value); } catch { throw new ExpenseError(field + '格式错误'); }
  }
  if (!Array.isArray(parsed) || !parsed.length) throw new ExpenseError(field + '不能为空');
  return parsed;
}

function dateOnly(value: unknown, label: string) {
  const date = String(value || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date)) ||
      new Date(date).toISOString().slice(0, 10) !== date) throw new ExpenseError(label + '无效');
  return date;
}

function positiveAmount(raw: unknown, label: string): number {
  if (typeof raw !== 'number' && typeof raw !== 'string') throw new ExpenseError(label + '无效');
  const checked = validateAmount(raw, label, { required: true, positive: true });
  if (!checked.ok) throw new ExpenseError(checked.error);
  const amount = Math.round(Number(checked.value) * 100) / 100;
  if (!(amount > 0)) throw new ExpenseError(label + '必须大于0');
  return amount;
}

export function parseTravel(value: unknown, prefix = ''): TravelItem[] {
  return list(value, prefix + '差旅事由').map((row, i) => {
    const label = prefix + `差旅事由第${i + 1}行：`;
    const amount = positiveAmount(row?.amount, label + '金额');
    const kind = row.kind;
    if (kind === '住宿') {
      const start_date = dateOnly(row.start_date, label + '住宿开始日期');
      const end_date = dateOnly(row.end_date, label + '住宿结束日期');
      if (end_date < start_date) throw new ExpenseError(label + '住宿结束日期不能早于开始日期');
      return { kind, start_date, end_date, amount };
    }
    if (kind === '机票') {
      const departure = typeof row.departure === 'string' ? row.departure.trim() : '';
      const arrival = typeof row.arrival === 'string' ? row.arrival.trim() : '';
      if (!departure || !arrival) throw new ExpenseError(label + '请填写出发和到达地点');
      return { kind, departure, arrival, amount };
    }
    if (kind === '其他') {
      const description = typeof row.description === 'string' ? row.description.trim() : '';
      if (!description) throw new ExpenseError(label + '请填写说明');
      return { kind, description, amount };
    }
    throw new ExpenseError(label + '请选择差旅类型');
  });
}

const travelTotal = (items: TravelItem[]) => items.reduce((sum, it) => sum + Math.round(it.amount * 100), 0) / 100;

// 提交和审批详情使用同一份明细。按分汇总，报销人员在提交时确定，避免审批期间账号绑定变化。
export async function prepareExpenseForm(form: any, batch: boolean, applicantId: number | null) {
  let fields = form;
  if (typeof form === 'string') {
    try { fields = JSON.parse(form); } catch { throw new ExpenseError('报销表单格式错误'); }
  }
  if (!fields || typeof fields !== 'object' || (Array.isArray(fields) && fields.some(f => !f?.field))) {
    throw new ExpenseError('报销表单格式错误');
  }
  const data = Array.isArray(fields) ? Object.fromEntries(fields.map(f => [f.field, f.value])) : fields;
  if (!batch && String(data?.expense_type || '').trim() !== TRAVEL) return form;
  const rows = batch ? list(data?.batch_items, '报销明细') : [data];
  if (rows.length > 500) throw new ExpenseError('单次批量报销不能超过500条');
  const cleaned = rows.map((row, i) => {
    const label = batch ? `第${i + 1}行：` : '';
    const expense_type = String(row?.expense_type || '').trim();
    const expense_category = String(row?.expense_category || '').trim();
    const project_id = Number(row?.project_id);
    if (!expense_category || !expense_type) throw new ExpenseError(label + '请选择支出类别和费用类型');
    if (!Number.isInteger(project_id) || project_id < 1) throw new ExpenseError(label + '请选择所属项目');
    const travel_items = expense_type === TRAVEL ? parseTravel(row.travel_items, label) : undefined;
    const needsPerson = travel_items?.some(it => it.kind !== '其他');
    const personnel_id = row.personnel_id ? Number(row.personnel_id) : (needsPerson ? applicantId : null);
    if ((needsPerson || row.personnel_id) && (!personnel_id || !Number.isInteger(personnel_id) || personnel_id < 1)) {
      throw new ExpenseError(label + '请选择报销人员');
    }
    const amount = positiveAmount(travel_items ? travelTotal(travel_items) : row.amount, label + '报销金额');
    return {
      expense_date: dateOnly(row.expense_date, label + '费用日期'), expense_category, expense_type,
      amount, project_id, personnel_id, description: String(row.description || '').trim() || null,
      ...(travel_items ? { travel_items } : {})
    };
  });
  const projects = [...new Set(cleaned.map(row => row.project_id))];
  const people = [...new Set(cleaned.map(row => row.personnel_id).filter(Boolean))];
  const projectRows: any = await query('SELECT id FROM projects WHERE id IN (?)', [projects]);
  const personRows: any = people.length ? await query('SELECT id, name FROM personnel WHERE id IN (?)', [people]) : [];
  const ids = new Set(projectRows.map((p: any) => p.id));
  const names = new Map<number, string>(personRows.map((p: any) => [p.id, p.name]));
  const items = cleaned.map((row, i) => {
    const label = batch ? `第${i + 1}行：` : '';
    if (!ids.has(row.project_id)) throw new ExpenseError(label + '所属项目不存在');
    if (row.personnel_id && !names.has(row.personnel_id)) throw new ExpenseError(label + '报销人员不存在');
    return { ...row, personnel_name: row.personnel_id ? names.get(row.personnel_id) : null };
  });
  const first = items[0];
  const updates: Record<string, any> = batch ? { batch_items: JSON.stringify(items) } : {
    amount: first.amount, personnel_id: first.personnel_id, expense_date: first.expense_date,
    expense_type: first.expense_type, expense_category: first.expense_category, project_id: first.project_id,
    ...(first.travel_items ? { travel_items: JSON.stringify(first.travel_items) } : {})
  };
  if (!Array.isArray(fields)) return { ...fields, ...updates };
  const result = fields.map(f => Object.prototype.hasOwnProperty.call(updates, f.field) ? { ...f, value: updates[f.field] } : f);
  if (!batch && !result.some(f => f.field === 'amount')) {
    result.push({ field: 'amount', label: '报销金额 (Rp)', value: first.amount });
  }
  if (!batch && first.personnel_id && !result.some(f => f.field === 'personnel_id')) {
    result.push({ field: 'personnel_id', label: '报销人员', value: first.personnel_id });
  }
  return result;
}

function lines(row: any, expenseType: string) {
  const plain = [{ amount: Number(row.amount), code: expenseType, note: '' }];
  if (expenseType !== TRAVEL) return plain;
  if (!row.travel_items) {
    // 旧版只有单选字段，早期批量报销没有事由。
    if (row.travel_kind === '住宿') return [{ ...plain[0], code: travelCodes.住宿, note: `住宿起止：${row.hotel_start_date || '-'} 至 ${row.hotel_end_date || '-'}` }];
    if (row.travel_kind === '机票') return [{ ...plain[0], code: travelCodes.机票, note: `行程：${row.departure_place || '-'} → ${row.arrival_place || '-'}` }];
    return plain;
  }
  const items = parseTravel(row.travel_items);
  if (travelTotal(items) !== positiveAmount(row.amount, '报销金额')) throw new ExpenseError('差旅事由合计与报销金额不一致');
  return items.map(it => ({
    amount: it.amount, code: travelCodes[it.kind],
    note: it.kind === '住宿' ? `住宿起止：${it.start_date} 至 ${it.end_date}` :
      it.kind === '机票' ? `行程：${it.departure} → ${it.arrival}` : `其他：${it.description}`
  }));
}

// expense_type 仍按差旅交通费汇总，cost_type 记录事由，年度费用无需解析用户填写的文字。
export function expenseCosts(request: any, data: any, applicantId: number | null) {
  const batch = request.flow_type === 'batch_expense';
  const rows = batch ? list(data.batch_items, '报销明细') : [data];
  return rows.flatMap((row, index) => {
    const date = dateOnly(row.expense_date, '费用日期');
    const expenseType = String(row.expense_type || row.expense_category || '其他费用');
    const person = Number(row.personnel_id) || applicantId || null;
    const parts = lines(row, expenseType);
    return parts.map((part, i) => {
      if (!person && (part.code === travelCodes.住宿 || part.code === travelCodes.机票)) {
        throw new ExpenseError('住宿和机票必须关联报销人员');
      }
      const description = [row.description, part.note].filter(Boolean).join(' | ') || null;
      const source = batch ? `#${index + 1}${parts.length > 1 ? '.' + (i + 1) : ''}` : '';
      const extra = batch ? ` | 批量第${index + 1}行` : (row.currency ? ` | 币种：${row.currency}` : '');
      return [
        'COST-' + uuidv4().slice(0, 8).toUpperCase(), row.project_id || null, person,
        row.expense_category || '其他支出', expenseType, part.code, positiveAmount(part.amount, '金额'),
        description, date, date, 'paid', 'active', `审批单号 ${request.request_no}${extra}`,
        description, `审批同步:${request.request_no}${source}`
      ];
    });
  });
}

// 审批记录、申请状态和所有支出明细同一事务提交。条件更新阻止重复审批或并发撤回。
export async function processExpenseApproval(request: any, action: 'approve' | 'reject',
  recordSql: string, recordParams: any[], costs: any[][]) {
  const update = action === 'reject' ? "status = 'rejected', rejected_at = NOW()" :
    costs.length ? "status = 'approved', approved_at = NOW()" : 'current_level = current_level + 1';
  const conn = await getConnection();
  try {
    await conn.beginTransaction();
    const [result]: any = await conn.query(
      `UPDATE approval_requests SET ${update} WHERE id = ? AND status = 'pending' AND current_level = ?`,
      [request.id, request.current_level]);
    if (!result.affectedRows) throw new ExpenseError('申请状态已变化，请刷新后重试');
    await conn.query(recordSql, recordParams);
    if (costs.length) {
      const mark = '审批同步:' + request.request_no;
      const [duplicates]: any = await conn.query(
        'SELECT id FROM cost_records WHERE created_by = ? OR created_by LIKE ? LIMIT 1', [mark, mark + '#%']);
      if (duplicates.length) throw new ExpenseError('该报销单已生成支出明细，请核对');
      await conn.query(`INSERT INTO cost_records
        (cost_id, project_id, personnel_id, expense_category, expense_type, cost_type, amount,
         payment_description, payment_date, cost_date, payment_status, status, notes, description, created_by)
        VALUES ?`, [costs]);
    }
    await conn.commit();
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }
}
