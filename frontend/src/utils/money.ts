// 金额展示格式化（印尼盾）：数额过大时用 M/B 缩写，避免换行挤占空间
// >= 1e9 → B（十亿），>= 1e6 → M（百万，保留2位小数去尾零），其余千分位原样
export function formatMoneyShort(v: any): string {
  const n = Number(v)
  if (!isFinite(n)) return '-'
  const abs = Math.abs(n)
  const trim = (x: number) => String(Math.round(x * 100) / 100)
  if (abs >= 1e9) return trim(n / 1e9) + 'B'
  if (abs >= 1e6) return trim(n / 1e6) + 'M'
  return n.toLocaleString('zh-CN', { maximumFractionDigits: 2 })
}

// 全精度（2位小数）版本：tooltip/对账等需要精确值的场景
export function formatMoneyFull(v: any): string {
  const n = Number(v)
  if (!isFinite(n)) return '-'
  return n.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}
