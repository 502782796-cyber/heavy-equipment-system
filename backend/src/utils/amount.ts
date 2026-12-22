// 金额字段校验（P5）：拒绝负数/非数字/超出 DB decimal 范围的值，
// 避免非法输入直达数据库产生 500 并泄漏 DB 错误详情。

export type AmountCheck =
  | { ok: true; value: number | null }
  | { ok: false; error: string };

/**
 * 校验金额字段
 * @param v        原始值（undefined/null/'' 视为未提供）
 * @param label    字段中文名（用于错误提示，如「金额」「回款金额」）
 * @param opts.required  未提供时是否报错（默认 false：未提供返回 value=null）
 * @param opts.positive  是否要求 > 0（默认 false：允许 0）
 */
export function validateAmount(
  v: any,
  label: string,
  opts: { required?: boolean; positive?: boolean } = {}
): AmountCheck {
  if (v === undefined || v === null || v === '') {
    if (opts.required) return { ok: false, error: `${label}无效` };
    return { ok: true, value: null };
  }
  const n = typeof v === 'number' ? v : Number(String(v).replace(/,/g, '').trim());
  if (!Number.isFinite(n)) return { ok: false, error: `${label}无效` };
  if (n < 0) return { ok: false, error: `${label}无效` };
  if (opts.positive && n <= 0) return { ok: false, error: `${label}无效` };
  // income/cost 的 amount 列为 decimal(15,2)，equipment 相关为 decimal(12,2)，取更严格上限
  if (n >= 1e13) return { ok: false, error: `${label}超出范围` };
  return { ok: true, value: n };
}
