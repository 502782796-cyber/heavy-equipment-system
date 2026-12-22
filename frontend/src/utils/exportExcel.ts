/**
 * 表格数据导出 Excel（xlsx-js-style）
 * - 列与页面表格一一对应，由调用方以 columns 声明（表头走 i18n）
 * - 列宽按内容自适应：CJK 字符按 2 个宽度单位计，含表头，左右留 3 单位余量，钳制 10~50
 * - 样式沿用系统主题：表头 #1677FF 白字加粗居中，数据行斑马纹 #F4F7FB + 黑色细边框 #000000
 * - color 钩子可按行给单元格着色（如还款进度/状态与列表同色）
 */
export interface ExportColumn {
  header: string
  value: (row: any) => string | number
  /** 返回十六进制色值（可带 #）时覆盖该列字体色并加粗 */
  color?: (row: any) => string | undefined
  align?: 'left' | 'center'
}

export interface ExportOptions {
  columns: ExportColumn[]
  rows: any[]
  sheetName: string
  fileName: string
}

// 显示宽度：CJK/全角按 2 计，其余按 1 计
const dispLen = (s: any) =>
  [...String(s ?? '')].reduce((n, ch) => n + (/[\u2e80-\u9fff\uf900-\ufaff\uff00-\uffef]/.test(ch) ? 2 : 1), 0)

export async function exportStyledExcel(opts: ExportOptions): Promise<void> {
  const mod: any = await import('xlsx-js-style')
  const XLSX = mod.default ?? mod
  const { columns, rows } = opts

  const aoa: any[][] = [
    columns.map(c => c.header),
    ...rows.map(row => columns.map(c => c.value(row)))
  ]
  const ws = XLSX.utils.aoa_to_sheet(aoa)

  // 内容自适应固定列宽
  ws['!cols'] = columns.map((c, i) => {
    let max = dispLen(c.header)
    for (const row of rows) max = Math.max(max, dispLen(c.value(row)))
    return { wch: Math.min(Math.max(max + 3, 10), 50) }
  })
  ws['!rows'] = [{ hpt: 24 }, ...rows.map(() => ({ hpt: 20 }))]

  const border = {
    top: { style: 'thin', color: { rgb: '000000' } },
    bottom: { style: 'thin', color: { rgb: '000000' } },
    left: { style: 'thin', color: { rgb: '000000' } },
    right: { style: 'thin', color: { rgb: '000000' } }
  }
  for (let r = 0; r < aoa.length; r++) {
    for (let c = 0; c < columns.length; c++) {
      const ref = XLSX.utils.encode_cell({ r, c })
      if (!ws[ref]) ws[ref] = { t: 's', v: '' }
      const cell = ws[ref]
      if (r === 0) {
        cell.s = {
          font: { bold: true, sz: 11, color: { rgb: 'FFFFFF' } },
          fill: { patternType: 'solid', fgColor: { rgb: '1677FF' } },
          alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
          border
        }
      } else {
        const row = rows[r - 1]
        const col = columns[c]
        const font: any = { sz: 10, color: { rgb: '12294A' } }
        const hex = col.color?.(row)
        if (hex) {
          font.color = { rgb: hex.replace('#', '').toUpperCase() }
          font.bold = true
        }
        const s: any = {
          font,
          alignment: { horizontal: col.align || 'left', vertical: 'center' },
          border
        }
        if (r % 2 === 0) s.fill = { patternType: 'solid', fgColor: { rgb: 'F4F7FB' } }
        cell.s = s
      }
    }
  }

  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, opts.sheetName)
  XLSX.writeFile(wb, opts.fileName)
}