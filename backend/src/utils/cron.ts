/**
 * 轻量 cron 表达式解析（标准 5 段：分 时 日 月 周，按服务器本地时区计算）
 * 支持：*、数字、范围 a-b、列表 a,b、步长 *\/n 与 a-b/n；周取值 0-7（0 和 7 均为周日）
 * 日与周同时指定（均不以 * 开头）时按“或”匹配，与 Linux crontab 行为一致
 */

interface CronField {
  values: Set<number>;
  any: boolean; // 以 * 开头视为不限制（影响日/周的匹配语义）
}

export interface ParsedCron {
  minute: CronField;
  hour: CronField;
  dom: CronField;
  month: CronField;
  dow: CronField;
}

const FIELD_DEFS: { name: string; min: number; max: number }[] = [
  { name: '分钟', min: 0, max: 59 },
  { name: '小时', min: 0, max: 23 },
  { name: '日', min: 1, max: 31 },
  { name: '月', min: 1, max: 12 },
  { name: '周', min: 0, max: 7 },
];

function toInt(s: string, fieldName: string): number {
  if (!/^\d+$/.test(s)) throw new Error(`${fieldName}字段“${s}”不是有效数字`);
  return parseInt(s, 10);
}

function parseField(src: string, def: { name: string; min: number; max: number }): CronField {
  const values = new Set<number>();
  for (const part of src.split(',')) {
    if (!part) throw new Error(`${def.name}字段格式不正确`);
    const segs = part.split('/');
    if (segs.length > 2) throw new Error(`${def.name}字段“${part}”格式不正确`);
    const [rangePart, stepStr] = segs;
    const step = stepStr !== undefined ? toInt(stepStr, def.name) : 1;
    if (step <= 0) throw new Error(`${def.name}字段步长必须大于 0`);

    let lo: number;
    let hi: number;
    if (rangePart === '*') {
      lo = def.min;
      hi = def.max;
    } else if (rangePart.includes('-')) {
      const [a, b] = rangePart.split('-');
      lo = toInt(a, def.name);
      hi = toInt(b, def.name);
    } else {
      lo = toInt(rangePart, def.name);
      hi = stepStr !== undefined ? def.max : lo;
    }
    if (lo < def.min || hi > def.max || lo > hi) {
      throw new Error(`${def.name}字段“${part}”超出范围（${def.min}-${def.max}）`);
    }
    for (let v = lo; v <= hi; v += step) values.add(v);
  }
  return { values, any: src.startsWith('*') };
}

export function parseCron(expr: string): ParsedCron {
  const parts = String(expr || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length !== 5) throw new Error('cron 表达式须为 5 段：分 时 日 月 周');
  const [minute, hour, dom, month, dow] = parts.map((p, i) => parseField(p, FIELD_DEFS[i]));
  // 周日既可写 0 也可写 7
  if (dow.values.has(7)) {
    dow.values.delete(7);
    dow.values.add(0);
  }
  const parsed = { minute, hour, dom, month, dow };
  if (!nextRun(parsed)) throw new Error('该周期不存在可执行的时间（如 2 月 30 日）');
  return parsed;
}

export function validateCron(expr: string): string | null {
  try {
    parseCron(expr);
    return null;
  } catch (e: any) {
    return e.message;
  }
}

function matchDay(p: ParsedCron, d: Date): boolean {
  const domOk = p.dom.values.has(d.getDate());
  const dowOk = p.dow.values.has(d.getDay());
  return !p.dom.any && !p.dow.any ? domOk || dowOk : domOk && dowOk;
}

export function cronMatches(p: ParsedCron, d: Date): boolean {
  return p.month.values.has(d.getMonth() + 1)
    && matchDay(p, d)
    && p.hour.values.has(d.getHours())
    && p.minute.values.has(d.getMinutes());
}

const SEARCH_LIMIT_MS = 5 * 366 * 24 * 3600 * 1000;

/** 严格晚于 from 的下一次触发时间（找不到返回 null，如 2 月 30 日） */
export function nextRun(p: ParsedCron, from: Date = new Date()): Date | null {
  const d = new Date(from.getTime());
  d.setSeconds(0, 0);
  d.setMinutes(d.getMinutes() + 1);
  const limit = from.getTime() + SEARCH_LIMIT_MS;
  while (d.getTime() <= limit) {
    if (!p.month.values.has(d.getMonth() + 1)) {
      d.setMonth(d.getMonth() + 1, 1);
      d.setHours(0, 0, 0, 0);
    } else if (!matchDay(p, d)) {
      d.setDate(d.getDate() + 1);
      d.setHours(0, 0, 0, 0);
    } else if (!p.hour.values.has(d.getHours())) {
      d.setHours(d.getHours() + 1, 0, 0, 0);
    } else if (!p.minute.values.has(d.getMinutes())) {
      d.setMinutes(d.getMinutes() + 1, 0, 0);
    } else {
      return d;
    }
  }
  return null;
}

/** 不晚于 from 的最近一次应触发时间（用于判定是否漏执行） */
export function prevRun(p: ParsedCron, from: Date = new Date()): Date | null {
  const d = new Date(from.getTime());
  d.setSeconds(0, 0);
  const limit = from.getTime() - SEARCH_LIMIT_MS;
  while (d.getTime() >= limit) {
    if (!p.month.values.has(d.getMonth() + 1)) {
      d.setDate(1);
      d.setHours(0, 0, 0, 0);
      d.setTime(d.getTime() - 60000);
    } else if (!matchDay(p, d)) {
      d.setHours(0, 0, 0, 0);
      d.setTime(d.getTime() - 60000);
    } else if (!p.hour.values.has(d.getHours())) {
      d.setMinutes(0, 0, 0);
      d.setTime(d.getTime() - 60000);
    } else if (!p.minute.values.has(d.getMinutes())) {
      d.setTime(d.getTime() - 60000);
    } else {
      return d;
    }
  }
  return null;
}

/** 从 from 起的后续 n 次触发时间 */
export function nextRuns(p: ParsedCron, n: number, from: Date = new Date()): Date[] {
  const list: Date[] = [];
  let cur: Date | null = from;
  while (list.length < n && cur) {
    cur = nextRun(p, cur);
    if (cur) list.push(cur);
  }
  return list;
}
