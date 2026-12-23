export const travelExpense = '差旅交通费'
export const travelKinds = ['住宿', '机票', '其他'] as const

export function newTravelItem() {
  return {
    kind: '' as '' | typeof travelKinds[number],
    start_date: '', end_date: '', departure: '', arrival: '', description: '',
    amount: null as number | null
  }
}
export type TravelItem = ReturnType<typeof newTravelItem>

export function readTravelItems(raw: unknown): TravelItem[] {
  try {
    const rows = typeof raw === 'string' ? JSON.parse(raw) : raw
    return Array.isArray(rows) ? rows.map(r => ({ ...newTravelItem(), ...r })) : []
  } catch { return [] }
}

export function travelTotal(rows: TravelItem[]) {
  return rows.reduce((sum, item) => sum + Math.round((Number(item.amount) || 0) * 100), 0) / 100
}

export function travelText(item: TravelItem) {
  if (item.kind === '住宿') return `${item.start_date || '—'} ~ ${item.end_date || '—'}`
  if (item.kind === '机票') return `${item.departure || '—'} → ${item.arrival || '—'}`
  return item.description || '—'
}

export function travelError(rows: TravelItem[], t: (key: string, args?: any) => string) {
  if (!rows.length) return t('请至少添加一条差旅事由')
  for (const [idx, it] of rows.entries()) {
    const args = { n: idx + 1 }
    if (it.kind === '住宿') {
      if (!it.start_date || !it.end_date) return t('第{n}行请填写住宿起止日期', args)
      if (it.end_date < it.start_date) return t('住宿结束日期不能早于开始日期')
    } else if (it.kind === '机票') {
      if (!it.departure?.trim() || !it.arrival?.trim()) return t('第{n}行请填写出发/到达地点', args)
    } else if (it.kind === '其他') {
      if (!it.description?.trim()) return t('第{n}行请填写其他事由说明', args)
    } else return t('第{n}行请选择差旅类型', args)
    if (!Number.isFinite(it.amount) || Number(it.amount) <= 0) return t('第{n}行金额需大于0', args)
  }
  return ''
}
