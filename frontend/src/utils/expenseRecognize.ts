// 费用报销「一键识别」引擎：从整段粘贴文本中抽取日期/金额/类别/类型/项目/说明。
// 纯函数、无框架依赖，便于单测与 SSR 断言。

export interface RecognizeCtx {
  typeOptions: string[]
  categoryOptions: string[]
  projects: { id: number | string; project_name: string }[]
  /** 字典 parent_value 构建的类型→类别归属映射（优先于内置兜底表） */
  typeCategoryMap?: Record<string, string>
}

export interface RecognizeResult {
  /** 仅包含识别成功的字段，可直接 Object.assign 到表单 */
  fields: Record<string, any>
  /** 每个命中字段的原文依据（截断展示） */
  hits: Record<string, string>
  /** 文本中出现多个不同金额时的全部候选（含已采用值） */
  multiAmounts: number[]
}

// 费用类型 → 支出类别归属兜底表（字典加载失败时使用；正常以字典 parent_value 为准）
export const EXPENSE_TYPE_CATEGORY: Record<string, string> = {
  配件工机具: '材料支出',
  油品采购: '材料支出',
  物流费: '材料支出',
  进口税和清关费: '材料支出',
  轮胎供应: '材料支出',
  '工资&补贴': '人员支出',
  膳食津贴: '人员支出',
  员工保险: '人员支出',
  差旅交通费: '人员支出',
  签证费: '人员支出',
  签证费体检费: '人员支出',
  福利: '人员支出',
  个人预支: '人员支出',
  SILO证办理: '其他支出',
  办公用品: '其他支出',
  设备租赁费: '其他支出',
  其他费用: '其他支出',
  房租水电费: '其他支出',
  '备用金/招待费': '其他支出',
  招待费: '其他支出',
  管理费用: '其他支出',
  税费: '其他支出',
  设备折旧: '设备车辆成本',
  '设备租赁/维修保养': '设备车辆成本'
}

// 费用类型关键词（中/英/印尼），命中计分，整词出现加权
const TYPE_KEYWORDS: Record<string, string[]> = {
  配件工机具: ['配件', '工具', '机具', '零件', '备件', '扳手', '钻头', 'sparepart', 'spare part', 'suku cadang', 'alat kerja', 'tools'],
  油品采购: ['油品', '柴油', '汽油', '机油', '润滑油', '燃油', 'solar', 'oli', 'bbm', 'pertalite', 'pertamax', 'dexlite', 'fuel', 'lubricant'],
  物流费: ['物流', '运费', '运输', '货运', '快递', '托运', 'freight', 'ongkir', 'pengiriman', 'ekspedisi', 'cargo', 'delivery'],
  '工资&补贴': ['工资', '薪酬', '补贴', '津贴', '奖金', '加班费', 'gaji', 'upah', 'salary', 'bonus', 'lembur', 'tunjangan', 'payroll'],
  膳食津贴: ['膳食', '餐费', '餐补', '伙食', '食堂', '餐饮', 'makan', 'konsumsi', 'meal', 'catering'],
  员工保险: ['保险', '社保', 'bpjs', 'asuransi', 'insurance', 'ketenagakerjaan'],
  差旅交通费: ['差旅', '出差', '机票', '车票', '火车票', '住宿', '酒店', '打车', '出租车', 'tiket', 'pesawat', 'hotel', 'taxi', 'grab', 'gojek', 'travel', 'transportasi'],
  福利: ['福利', '慰问', '抚恤', 'welfare', 'santunan', 'kesejahteraan'],
  个人预支: ['预支', '预借', '借款', 'kasbon', 'advance', 'pinjaman', 'uang muka'],
  房租水电费: ['房租', '水电', '电费', '水费', '物业', '宽带', '网费', 'sewa rumah', 'listrik', 'pdam', 'internet', 'rent', 'utility'],
  签证费: ['签证', '体检', 'visa', 'kitas', 'medical check'],
  '备用金/招待费': ['备用金', '招待', '接待', '礼品', '请客', '礼金', 'entertain', 'gift', 'kas kecil'],
  招待费: ['招待费', '接待费', 'entertainment', 'biaya entertain'],
  办公用品: ['办公', '文具', '打印', '纸张', '墨盒', '耗材', 'atk', 'alat tulis', 'stationery', 'printer', 'kertas'],
  SILO证办理: ['silo', '操作证', '上岗证', '证书办理', 'sertifikat'],
  设备租赁费: ['设备租赁', '租设备', '租赁费', 'rental alat', 'rental equipment', 'sewa alat', 'sewa peralatan'],
  管理费用: ['管理费', '行政开支', 'admin fee', 'administrasi', 'manajemen'],
  税费: ['税费', '税款', 'pph', 'ppn', 'pajak', 'tax'],
  进口税和清关费: ['进口税', '清关', '关税', '报关', 'customs', 'clearance', 'bea cukai', 'impor'],
  轮胎供应: ['轮胎', '外胎', '轮带', 'ban', 'tire', 'tyre'],
  设备折旧: ['折旧', '摊销', 'depreciation', 'penyusutan'],
  '设备租赁/维修保养': ['维修', '保养', '检修', 'servis', 'service', 'maintenance', 'perbaikan'],
  其他费用: ['其他费用', '其它费用', '其他开支', '杂费', 'lain-lain', 'biaya lainnya', 'miscellaneous']
}

// 支出类别关键词（类型未命中时的兜底）
const CATEGORY_KEYWORDS: Record<string, string[]> = {
  材料支出: ['材料', '配件', '油品', '物流', 'material'],
  人员支出: ['人员', '工资', '员工', '差旅', 'personnel', 'karyawan'],
  其他支出: ['办公', '招待', '房租', '备用金', 'other'],
  设备车辆成本: ['设备', '车辆', '机械', 'equipment', 'alat berat']
}

const MONTHS: Record<string, number> = {
  jan: 1, january: 1, januari: 1, feb: 2, february: 2, februari: 2, mar: 3, march: 3, maret: 3,
  apr: 4, april: 4, may: 5, mei: 5, jun: 6, june: 6, juni: 6, jul: 7, july: 7, juli: 7,
  aug: 8, august: 8, agustus: 8, sep: 9, sept: 9, september: 9, oct: 10, october: 10, oktober: 10,
  nov: 11, november: 11, dec: 12, december: 12, desember: 12
}

const pad = (n: number) => String(n).padStart(2, '0')

function validDate(y: number, m: number, d: number): string | null {
  if (m < 1 || m > 12 || d < 1 || d > 31 || y < 1970 || y > 2100) return null
  const dt = new Date(y, m - 1, d)
  if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) return null
  return `${y}-${pad(m)}-${pad(d)}`
}

/** 从文本抽取日期；labeled 优先，其次全文首个合法日期 */
function extractDate(text: string): { iso: string; source: string } | null {
  const labeled = /(?:费用日期|报销日期|消费日期|日期|时间|tanggal|date)\s*[:：=]?\s*([^\n,;，；]{4,40})/i.exec(text)
  const scopes = labeled ? [labeled[1], text] : [text]
  for (const scope of scopes) {
    // YYYY-MM-DD / YYYY/MM/DD / YYYY年M月D日
    let m = /(\d{4})[-/年.](\d{1,2})[-/月.](\d{1,2})日?/.exec(scope)
    if (m) {
      const iso = validDate(+m[1], +m[2], +m[3])
      if (iso) return { iso, source: m[0] }
    }
    // DD-MM-YYYY / DD/MM/YYYY（第二段>12 时必为 MM/DD，日月互换兜底）
    m = /(\d{1,2})[-/](\d{1,2})[-/](\d{4})/.exec(scope)
    if (m) {
      let d = +m[1], mo = +m[2]
      if (mo > 12 && d <= 12) { const t = d; d = mo; mo = t }
      const iso = validDate(+m[3], mo, d)
      if (iso) return { iso, source: m[0] }
    }
    // 24 November 2026 / 24 Nov 2026
    m = /(\d{1,2})\s+([A-Za-z]+)\.?,?\s+(\d{4})/.exec(scope)
    if (m) {
      const mo = MONTHS[m[2].toLowerCase()]
      if (mo) {
        const iso = validDate(+m[3], mo, +m[1])
        if (iso) return { iso, source: m[0] }
      }
    }
    // November 24, 2026
    m = /([A-Za-z]+)\.?\s+(\d{1,2}),?\s+(\d{4})/.exec(scope)
    if (m) {
      const mo = MONTHS[m[1].toLowerCase()]
      if (mo) {
        const iso = validDate(+m[3], mo, +m[2])
        if (iso) return { iso, source: m[0] }
      }
    }
  }
  return null
}

/** 解析金额字符串：兼容 1.500.000 / 1,500,000 / 1500000,50 / 1.5 juta / 50万 等写法 */
export function parseMoney(raw: string, unit?: string): number | null {
  let s = String(raw || '').replace(/\s/g, '')
  if (!/^\d/.test(s)) return null
  const lastDot = s.lastIndexOf('.')
  const lastComma = s.lastIndexOf(',')
  let dec = -1
  if (lastDot > lastComma && /\.\d{1,2}$/.test(s) && !/^\d{1,3}(\.\d{3})+$/.test(s)) dec = lastDot
  else if (lastComma > lastDot && /,\d{1,2}$/.test(s) && !/^\d{1,3}(,\d{3})+$/.test(s)) dec = lastComma
  let value: number
  if (dec >= 0) {
    const intPart = s.slice(0, dec).replace(/[.,]/g, '')
    value = Number(intPart + '.' + s.slice(dec + 1))
  } else {
    value = Number(s.replace(/[.,]/g, ''))
  }
  if (!isFinite(value)) return null
  const u = (unit || '').toLowerCase()
  if (u === '万') value *= 10000
  else if (u === 'juta' || u === '百万') value *= 1000000
  else if (u === 'ribu' || u === 'k') value *= 1000
  return Math.round(value * 100) / 100
}

interface AmountCandidate { value: number; source: string; priority: number }

function extractAmount(text: string): { value: number; source: string; multi: number[] } | null {
  const candidates: AmountCandidate[] = []
  const push = (raw: string, unit: string | undefined, source: string, priority: number) => {
    const v = parseMoney(raw, unit)
    if (v !== null && v > 0) candidates.push({ value: v, source: source.trim(), priority })
  }
  // 1) 标签金额（合计/总计优先）
  const labelRe = /(报销金额|金额|合计|总计|总额|总价|amount|total|jumlah|nominal|biaya|harga)\s*(?:\((?:Rp|IDR)\))?\s*[:：=]?\s*(?:Rp\.?\s*|IDR\s*)?(\d[\d.,]*)\s*(万|juta|ribu|k|百万)?/gi
  let m: RegExpExecArray | null
  while ((m = labelRe.exec(text))) {
    const isTotal = /合计|总计|总额|total/i.test(m[1])
    push(m[2], m[3], m[0], isTotal ? 0 : 1)
  }
  // 2) Rp / IDR 前缀金额
  const rpRe = /(?:Rp\.?|IDR)\s*(\d[\d.,]*)\s*(万|juta|ribu|k|百万)?/gi
  while ((m = rpRe.exec(text))) push(m[1], m[2], m[0], 2)
  // 3) 千分位裸数字
  const bareRe = /\b(\d{1,3}(?:[.,]\d{3})+(?:[.,]\d{1,2})?)\b/g
  while ((m = bareRe.exec(text))) push(m[1], undefined, m[0], 3)
  if (!candidates.length) return null
  candidates.sort((a, b) => a.priority - b.priority || b.value - a.value)
  const best = candidates[0]
  const distinct = [...new Set(candidates.map(c => c.value))]
  return { value: best.value, source: best.source, multi: distinct.length > 1 ? distinct : [] }
}

const norm = (s: string) => String(s || '').toLowerCase().replace(/[\s\-_/·．.，,（）()【】\[\]]/g, '')

function extractType(text: string, typeOptions: string[]): { type: string; source: string } | null {
  const lower = text.toLowerCase()
  let best: { type: string; score: number; source: string } | null = null
  for (const value of typeOptions) {
    // 旧字典或历史票据中的异体写法只作为识别依据，回填统一费用类型。
    const opt = value === '其它费用' ? '其他费用' : value
    let score = 0
    let source = ''
    if (lower.includes(opt.toLowerCase())) { score += 5; source = opt }
    else if (opt === '其他费用' && lower.includes('其它费用')) { score += 5; source = '其它费用' }
    for (const kw of TYPE_KEYWORDS[opt] || []) {
      if (lower.includes(kw.toLowerCase())) { score += 1; if (!source) source = kw }
    }
    if (score > 0 && (!best || score > best.score)) best = { type: opt, score, source }
  }
  return best ? { type: best.type, source: best.source } : null
}

function extractCategory(text: string, categoryOptions: string[]): string | null {
  const lower = text.toLowerCase()
  for (const opt of categoryOptions) {
    if (lower.includes(opt.toLowerCase())) return opt
    if ((CATEGORY_KEYWORDS[opt] || []).some(kw => lower.includes(kw.toLowerCase()))) return opt
  }
  return null
}

function extractProject(text: string, projects: { id: number | string; project_name: string }[]): { id: number | string; source: string } | null {
  const nt = norm(text)
  let best: { id: number | string; name: string } | null = null
  for (const p of projects || []) {
    const name = p.project_name || ''
    if (name.length < 2) continue
    const nn = norm(name)
    if (nn && nt.includes(nn) && (!best || name.length > best.name.length)) best = { id: p.id, name }
  }
  if (best) return { id: best.id, source: best.name }
  // 标签「项目：X」→ 与项目名双向模糊包含
  const labeled = /(?:所属项目|项目|project|proyek)\s*[:：=]\s*([^\n,;，；]{2,60})/i.exec(text)
  if (labeled) {
    const nl = norm(labeled[1])
    for (const p of projects || []) {
      const nn = norm(p.project_name || '')
      if (nn.length >= 2 && (nl.includes(nn) || nn.includes(nl))) return { id: p.id, source: labeled[0].trim() }
    }
  }
  return null
}

function extractDescription(text: string): string {
  const labeled = /(?:费用说明|费用描述|说明|事由|用途|备注|keterangan|deskripsi|reason|description)\s*[:：=]\s*([^\n]+)/i.exec(text)
  if (labeled && labeled[1].trim()) return labeled[1].trim().slice(0, 500)
  return text.replace(/\s+/g, ' ').trim().slice(0, 500)
}

/** 主识别入口：返回可直接填充表单的字段与原文依据 */
export function recognizeExpense(text: string, ctx: RecognizeCtx): RecognizeResult {
  const fields: Record<string, any> = {}
  const hits: Record<string, string> = {}
  const raw = String(text || '').trim()
  if (!raw) return { fields, hits, multiAmounts: [] }

  const date = extractDate(raw)
  if (date) { fields.expense_date = date.iso; hits.expense_date = date.source }

  const amount = extractAmount(raw)
  if (amount) { fields.amount = amount.value; hits.amount = amount.source }

  const type = extractType(raw, ctx.typeOptions || [])
  if (type) {
    fields.expense_type = type.type
    hits.expense_type = type.source
    // 归属类别：优先字典 parent_value 映射，字典缺失时用内置兜底表
    const catMap = ctx.typeCategoryMap && Object.keys(ctx.typeCategoryMap).length ? ctx.typeCategoryMap : EXPENSE_TYPE_CATEGORY
    const cat = catMap[type.type]
    if (cat && (ctx.categoryOptions || []).includes(cat)) {
      fields.expense_category = cat
      hits.expense_category = type.type
    }
  }
  if (!fields.expense_category) {
    const cat = extractCategory(raw, ctx.categoryOptions || [])
    if (cat) { fields.expense_category = cat; hits.expense_category = cat }
  }

  const project = extractProject(raw, ctx.projects || [])
  if (project) { fields.project_id = project.id; hits.project_id = project.source }

  const desc = extractDescription(raw)
  if (desc) { fields.description = desc; hits.description = desc.slice(0, 60) }

  return { fields, hits, multiAmounts: amount ? amount.multi : [] }
}
