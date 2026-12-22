/**
 * 出库单导出 Excel（回执版式，xlsx-js-style）
 * - 版式：标题 → 单头信息（每行两对 label/value，备注独占一行）→ 明细表 → 数量合计 → 签名区
 * - 内容由调用方组装（i18n 译文/格式化后的值），本模块只负责版式与主题样式，不含任何价格字段
 * - 样式沿用系统主题：标题/表头 #1677FF，标签底 #F4F7FB，斑马 #F4F7FB，黑色框线 #000000（打印清晰）
 * - buildOutboundSheet 返回 worksheet，便于脱离浏览器做单元格断言
 */
export interface OutboundSheetField {
  label: string
  value: string
}

export interface OutboundSheetItem {
  material_no: string
  material_name: string
  spec: string
  quantity: number
  unit: string
}

export interface OutboundSheetOptions {
  title: string
  /** 单头字段：偶数下标为左对（A 标签、B:C 合并值），奇数下标为右对（D 标签、E 值） */
  fields: OutboundSheetField[]
  remarkLabel: string
  remark: string
  /** 明细表头，固定 5 列：物料编号/物料名称/规格型号/数量/单位 */
  itemHeaders: string[]
  items: OutboundSheetItem[]
  totalLabel: string
  signatureText: string
  sheetName: string
  fileName: string
}

// 显示宽度：CJK/全角按 2 计，其余按 1 计
const dispLen = (s: any) =>
  [...String(s ?? '')].reduce((n, ch) => n + (/[\u2e80-\u9fff\uf900-\ufaff\uff00-\uffef]/.test(ch) ? 2 : 1), 0)

export async function buildOutboundSheet(opts: OutboundSheetOptions): Promise<any> {
  const mod: any = await import('xlsx-js-style')
  const XLSX = mod.default ?? mod
  const { fields, items, itemHeaders } = opts

  const aoa: any[][] = []
  const merges: any[] = []
  const rowCfg: any[] = []
  const pushRow = (cells: any[], hpt: number, merge?: [number, number]) => {
    const r = aoa.length
    aoa.push(cells)
    rowCfg.push({ hpt })
    if (merge) merges.push({ s: { r, c: merge[0] }, e: { r, c: merge[1] } })
    return r
  }

  // 标题
  pushRow([opts.title, '', '', '', ''], 30, [0, 4])
  // 单头信息：每行两对
  const infoStart = aoa.length
  for (let i = 0; i < fields.length; i += 2) {
    const left = fields[i] || { label: '', value: '' }
    const right = fields[i + 1] || { label: '', value: '' }
    pushRow([left.label, left.value, '', right.label, right.value], 22, [1, 2])
  }
  const infoEnd = aoa.length - 1
  // 备注独占一行
  const remarkRow = pushRow([`${opts.remarkLabel}: ${opts.remark || '-'}`, '', '', '', ''], 22, [0, 4])
  // 空行分隔
  pushRow([], 8)
  // 明细表头 + 数据行
  const headRow = pushRow([...itemHeaders], 24)
  const itemStart = aoa.length
  for (const it of items) {
    pushRow([it.material_no, it.material_name, it.spec, it.quantity, it.unit], 20)
  }
  const itemEnd = aoa.length - 1
  // 数量合计（不含金额）
  const totalQty = Number(items.reduce((s, it) => s + (Number(it.quantity) || 0), 0).toFixed(2))
  const totalRow = pushRow([opts.totalLabel, '', '', totalQty, ''], 22, [0, 2])
  // 空行 + 签名区（加高留白供手签）
  pushRow([], 12)
  const sigRow = pushRow([opts.signatureText, '', '', '', ''], 42, [0, 4])

  const ws = XLSX.utils.aoa_to_sheet(aoa)
  ws['!merges'] = merges
  ws['!rows'] = rowCfg

  // 列宽自适应：明细内容 + 单头左对标签（A 列）/右对标签（D 列）与值（E 列），钳制 10~50
  const wch = (vals: any[]) => Math.min(Math.max(Math.max(...vals.map(dispLen)) + 3, 10), 50)
  const leftLabels = fields.filter((_, i) => i % 2 === 0).map(f => f.label)
  const rightLabels = fields.filter((_, i) => i % 2 === 1).map(f => f.label)
  const rightValues = fields.filter((_, i) => i % 2 === 1).map(f => f.value)
  ws['!cols'] = [
    { wch: wch([itemHeaders[0], ...items.map(i => i.material_no), ...leftLabels]) },
    { wch: wch([itemHeaders[1], ...items.map(i => i.material_name)]) },
    { wch: wch([itemHeaders[2], ...items.map(i => i.spec)]) },
    { wch: wch([itemHeaders[3], ...items.map(i => i.quantity), ...rightLabels]) },
    { wch: wch([itemHeaders[4], ...items.map(i => i.unit), ...rightValues]) }
  ]

  const border = {
    top: { style: 'thin', color: { rgb: '000000' } },
    bottom: { style: 'thin', color: { rgb: '000000' } },
    left: { style: 'thin', color: { rgb: '000000' } },
    right: { style: 'thin', color: { rgb: '000000' } }
  }
  const setCell = (r: number, c: number, s: any) => {
    const ref = XLSX.utils.encode_cell({ r, c })
    if (!ws[ref]) ws[ref] = { t: 's', v: '' }
    ws[ref].s = s
  }

  // 标题：主题蓝大号加粗居中
  for (let c = 0; c < 5; c++) {
    setCell(0, c, {
      font: { bold: true, sz: 16, color: { rgb: '1677FF' } },
      alignment: { horizontal: 'center', vertical: 'center' }
    })
  }
  // 单头信息：标签浅底加粗，值常规（合并占位格补边框保证框线完整）
  for (let r = infoStart; r <= infoEnd; r++) {
    for (let c = 0; c < 5; c++) {
      const isLabel = c === 0 || c === 3
      setCell(r, c, {
        font: isLabel ? { bold: true, sz: 10, color: { rgb: '606266' } } : { sz: 10, color: { rgb: '12294A' } },
        fill: isLabel ? { patternType: 'solid', fgColor: { rgb: 'F4F7FB' } } : undefined,
        alignment: { horizontal: 'left', vertical: 'center', wrapText: !isLabel },
        border
      })
    }
  }
  // 备注行
  for (let c = 0; c < 5; c++) {
    setCell(remarkRow, c, {
      font: { sz: 10, color: { rgb: '12294A' } },
      alignment: { horizontal: 'left', vertical: 'center', wrapText: true },
      border
    })
  }
  // 明细表头：主题蓝底白字
  for (let c = 0; c < 5; c++) {
    setCell(headRow, c, {
      font: { bold: true, sz: 11, color: { rgb: 'FFFFFF' } },
      fill: { patternType: 'solid', fgColor: { rgb: '1677FF' } },
      alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
      border
    })
  }
  // 明细数据行：斑马纹，数量居中
  for (let r = itemStart; r <= itemEnd; r++) {
    for (let c = 0; c < 5; c++) {
      const s: any = {
        font: { sz: 10, color: { rgb: '12294A' } },
        alignment: { horizontal: c === 3 ? 'center' : 'left', vertical: 'center' },
        border
      }
      if ((r - itemStart) % 2 === 1) s.fill = { patternType: 'solid', fgColor: { rgb: 'F4F7FB' } }
      setCell(r, c, s)
    }
  }
  // 合计行：加粗浅蓝底
  for (let c = 0; c < 5; c++) {
    setCell(totalRow, c, {
      font: { bold: true, sz: 10, color: { rgb: '12294A' } },
      fill: { patternType: 'solid', fgColor: { rgb: 'EAF0F7' } },
      alignment: { horizontal: c === 3 ? 'center' : 'left', vertical: 'center' },
      border
    })
  }
  // 签名区：左对齐加高，供领用人手签
  for (let c = 0; c < 5; c++) {
    setCell(sigRow, c, {
      font: { sz: 11, color: { rgb: '12294A' } },
      alignment: { horizontal: 'left', vertical: 'center' },
      border
    })
  }

  return ws
}

export async function exportOutboundExcel(opts: OutboundSheetOptions): Promise<void> {
  const mod: any = await import('xlsx-js-style')
  const XLSX = mod.default ?? mod
  const ws = await buildOutboundSheet(opts)
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, opts.sheetName)
  XLSX.writeFile(wb, opts.fileName)
}