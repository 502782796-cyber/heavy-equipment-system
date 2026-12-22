/**
 * 汇总三域（收入/支出/盈利）图表视图共享视觉语言：
 * 深墨蓝悬停明细卡 + 十字准星（域主色标签）+ 发丝虚线网格 + 平滑折线 + 均值虚线/峰谷直标。
 * 配置对象不依赖 echarts 实例，三组件 renderCharts 复用保证同构；
 * 另供离屏快照（chartSnapshot）与 Excel 图块占位（appendChartBlock）供导出内嵌看板/折线图。
 */
import * as echarts from 'echarts'

// 完整千分位 Rp（tooltip 用）
export const rpFmt = (v: any) => `Rp ${(Number(v) || 0).toLocaleString('zh-CN')}`
export const rpAxis = (v: number) => (v === 0 ? 'Rp-' : `Rp${v.toLocaleString('zh-CN')}`)
// 窄容器刻度压缩为百万/十亿级，避免完整千分位刻度挤占绘图区
export const rpAxisCompact = (v: number) => {
  if (v === 0) return 'Rp-'
  if (Math.abs(v) >= 1e9) return `Rp${(v / 1e9).toFixed(1)}B`
  if (Math.abs(v) >= 1e6) return `Rp${Math.round(v / 1e6)}M`
  return `Rp${v.toLocaleString('zh-CN')}`
}

// 折线主系列面积渐变：域主色 20% → 透明（8 位 hex alpha）
export const areaGrad = (hex: string) => ({
  type: 'linear', x: 0, y: 0, x2: 0, y2: 1,
  colorStops: [
    { offset: 0, color: `${hex}33` },
    { offset: 1, color: `${hex}00` }
  ]
})

// 折线图基础配置：tooltip/legend/grid/双轴/动画；secondAxis 供盈利累计副线
export const baseLineOption = (months: string[], accent: string, narrow: boolean, opts: { right?: number; secondAxis?: boolean } = {}) => {
  const mainAxis = {
    type: 'value',
    axisLabel: { formatter: narrow ? rpAxisCompact : rpAxis, color: '#8A94A6', fontSize: 10.5 },
    splitLine: { lineStyle: { color: '#E4E9F2', type: 'dashed' } },
    axisLine: { show: false },
    axisTick: { show: false }
  }
  return {
    tooltip: {
      trigger: 'axis',
      confine: true,
      backgroundColor: '#0F2440',
      borderWidth: 0,
      padding: [8, 12],
      textStyle: { color: '#ffffff', fontSize: 12 },
      axisPointer: {
        type: 'cross',
        label: { backgroundColor: accent, fontSize: 10 },
        crossStyle: { color: '#94A3B8', type: 'dashed' }
      },
      valueFormatter: rpFmt,
      extraCssText: 'box-shadow:0 6px 18px rgba(15,36,64,.28);border-radius:8px;'
    },
    legend: {
      top: 0, right: 10, type: 'scroll',
      icon: 'roundRect', itemWidth: 14, itemHeight: 4, itemGap: 14,
      textStyle: { fontSize: 12, color: '#5A6A85' }
    },
    grid: { left: narrow ? 64 : 110, right: opts.right ?? 28, top: 44, bottom: 34 },
    xAxis: {
      type: 'category',
      boundaryGap: false,
      data: months,
      axisLine: { lineStyle: { color: '#D7E0EA' } },
      axisTick: { show: false },
      axisLabel: { color: '#64748B', fontSize: 11, interval: narrow ? 'auto' : 0 }
    },
    yAxis: opts.secondAxis
      ? [mainAxis, {
          type: 'value',
          position: 'right',
          axisLabel: { formatter: rpAxisCompact, color: '#8A94A6', fontSize: 10 },
          splitLine: { show: false },
          axisLine: { show: false },
          axisTick: { show: false }
        }]
      : mainAxis,
    animationDuration: 800,
    animationEasing: 'cubicOut'
  }
}

// 均值虚线：静默、端点内上标签（月均 RpXM）；白底胶囊保证压线时仍可读
export const avgMarkLine = (value: number, color: string, label: string) => ({
  silent: true,
  symbol: 'none',
  data: [{ yAxis: value }],
  lineStyle: { color, type: 'dashed', width: 1.2, opacity: 0.7 },
  label: {
    show: true, position: 'insideEndTop', formatter: `${label} ${rpAxisCompact(value)}`,
    color, fontSize: 10, fontWeight: 700,
    backgroundColor: 'rgba(255,255,255,0.92)', padding: [2, 4], borderRadius: 3
  }
})

// 峰谷直标：白描边圆点 + 缩略金额白底胶囊（谷值标签置下防压线）
export const peakMarkPoints = () => ({
  symbol: 'circle',
  symbolSize: 9,
  itemStyle: { borderColor: '#ffffff', borderWidth: 1.5 },
  label: {
    show: true, position: 'top', formatter: (p: any) => rpAxisCompact(p.value),
    color: '#0F2440', fontSize: 10, fontWeight: 700,
    backgroundColor: 'rgba(255,255,255,0.92)', padding: [2, 4], borderRadius: 3
  },
  data: [
    { type: 'max', name: '峰值' },
    { type: 'min', name: '谷值', label: { position: 'bottom' } }
  ]
})

// 折线系列公共形态：平滑 + 白描边圆点 + 系列聚焦
export const lineSeries = (name: string, color: string, data: number[], extra: Record<string, any> = {}) => ({
  name,
  type: 'line',
  smooth: 0.35,
  symbol: 'circle',
  symbolSize: 5,
  lineStyle: { width: 2.5, color },
  itemStyle: { color, borderColor: '#ffffff', borderWidth: 1.5 },
  emphasis: { focus: 'series' },
  data,
  ...extra
})

// 离屏快照：隐藏容器临时挂载渲染取 PNG（导出内嵌看板/折线图），关闭动画保证静态完整帧
export const chartSnapshot = (option: Record<string, any>, width = 1200, height = 360): string => {
  const el = document.createElement('div')
  el.style.cssText = `position:fixed;left:-10000px;top:0;width:${width}px;height:${height}px;pointer-events:none;`
  document.body.appendChild(el)
  const inst = echarts.init(el)
  inst.setOption({ animation: false, ...option })
  const url = inst.getDataURL({ type: 'png', pixelRatio: 2, backgroundColor: '#ffffff' })
  inst.dispose()
  el.remove()
  return url
}

// Excel 图块：标题行 + 图片占位行（15pt≈20px 与图高对齐），返回下一块起始行号
export const appendChartBlock = (wb: any, ws: any, row: number, title: string, cols: number, url: string, width: number, height: number) => {
  ws.mergeCells(row, 1, row, cols)
  const tc = ws.getCell(row, 1)
  tc.value = title
  tc.font = { bold: true, size: 12, color: { argb: 'FF0958D9' } }
  tc.alignment = { vertical: 'middle' }
  ws.getRow(row).height = 22
  const imgId = wb.addImage({ base64: url, extension: 'png' })
  const occupied = Math.ceil(height / 20)
  ws.addImage(imgId, { tl: { col: 0, row }, ext: { width, height } })
  for (let r = row + 1; r <= row + occupied; r++) ws.getRow(r).height = 15
  return row + occupied + 2
}