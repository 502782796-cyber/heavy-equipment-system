import type { TableColumnCtx } from 'element-plus'

export interface TableCellContext {
  row: Record<string, any>
  column: TableColumnCtx<any>
  columnIndex: number
}

// 进度条覆盖整个单元格，前景色加深，保持百分比在两种底色上清晰可读。
export function progressCellStyle({ percent, color }: { percent: number; color: string }) {
  if (!Number.isFinite(percent)) return
  const width = Math.max(0, Math.min(100, percent))
  return {
    backgroundImage: `linear-gradient(to right, ${color}59 ${width}%, transparent ${width}%)`,
    color: `color-mix(in srgb, ${color} 56%, black)`,
    fontWeight: 600
  }
}
