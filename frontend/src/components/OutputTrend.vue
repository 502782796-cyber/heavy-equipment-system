<template>
  <div class="trend">
    <div class="toolbar">
      <span class="mode">{{ t(mode === 'day' ? '按日' : mode === 'month' ? '按月' : '按年') }}</span>
      <div v-if="mode !== 'year'" class="nav">
        <button :disabled="busy || !min || cursor <= min" :aria-label="t(mode === 'day' ? '上一月' : '上一年')" @click="shift(-1)">
          <el-icon><ArrowLeft /></el-icon>
        </button>
        <b>{{ cursor }}</b>
        <button :disabled="busy || !max || cursor >= max" :aria-label="t(mode === 'day' ? '下一月' : '下一年')" @click="shift(1)">
          <el-icon><ArrowRight /></el-icon>
        </button>
      </div>
      <time v-if="range">{{ range }}</time>
    </div>
    <div class="metrics" role="group" :aria-label="t('切换图表指标')">
      <button v-for="metric in metrics" :key="metric.key" class="metric"
        :style="{ '--line': metric.color }" :aria-pressed="selected.includes(metric.key)"
        :disabled="selected.length === 1 && selected[0] === metric.key" @click="toggle(metric.key)">
        <span class="label"><span class="dot"></span>{{ t(metric.label) }}<el-icon><Check v-if="selected.includes(metric.key)" /></el-icon></span>
        <strong :class="{ negative: metric.key === 'profit' && Number(data?.profit_total) < 0 }">
          {{ data ? 'Rp ' + money(data[metric.total]) : '—' }}
        </strong>
      </button>
    </div>
    <div class="plot">
      <div ref="chartEl" class="chart"></div>
      <div v-if="busy" class="message" role="status">{{ t('加载中...') }}</div>
      <div v-else-if="failed" class="message" role="alert">{{ t('加载失败') }}<button @click="load">{{ t('重试') }}</button></div>
      <div v-else-if="empty" class="message"><el-icon><TrendCharts /></el-icon>{{ t('暂无收支数据') }}</div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, onBeforeUnmount, ref, shallowRef } from 'vue'
import { useI18n } from 'vue-i18n'
import { ArrowLeft, ArrowRight, Check, TrendCharts } from '@element-plus/icons-vue'
import dayjs from 'dayjs'
import * as echarts from 'echarts'
import { reportApi } from '../api'
import { formatMoneyShort } from '../utils/money'

const props = defineProps<{
  project: { project_id: number | null; is_platform: number }
  mode: 'day' | 'month' | 'year'
  period: string
}>()
const { t } = useI18n()
const metrics = [
  { key: 'profit', total: 'profit_total', label: '盈利', color: '#ffcb65' },
  { key: 'amount', total: 'total', label: '收入', color: '#47e2c5' },
  { key: 'cost', total: 'cost_total', label: '支出', color: '#ff7987' }
] as const
type Metric = typeof metrics[number]['key']
interface TrendData {
  total: number
  cost_total: number
  profit_total: number
  rows: Array<Record<Metric, number> & { date: string }>
  min_month?: string
  max_month?: string
  min_year?: number
  max_year?: number
  start?: string
  end?: string
  year?: number
}
const money = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 }).format
const selected = ref<Metric[]>(['profit'])
const chartEl = ref<HTMLElement>()
let chart: echarts.ECharts | undefined
let resize: ResizeObserver
const data = shallowRef<TrendData>()
const busy = ref(false)
const failed = ref(false)
const empty = computed(() => !data.value?.rows.some(r => Number(r.amount) || Number(r.cost)))
const byDay = props.mode === 'day'
const cursor = ref(props.period.slice(0, byDay ? 7 : 4) || dayjs().format(byDay ? 'YYYY-MM' : 'YYYY'))
const min = ref('')
const max = ref('')
const range = computed(() => {
  const rows = data.value?.rows
  if (!rows?.length) return ''
  return [data.value?.start || rows[0].date, data.value?.end || rows[rows.length - 1].date].join('  –  ')
})

function shift(delta: number) {
  cursor.value = byDay
    ? dayjs(cursor.value + '-01').add(delta, 'month').format('YYYY-MM')
    : String(Number(cursor.value) + delta)
  load()
}

function toggle(key: Metric) {
  const keys = selected.value
  selected.value = keys.includes(key) ? keys.filter(k => k !== key) : [...keys, key]
  draw()
}

function draw() {
  if (!chartEl.value || !data.value || empty.value) return
  chart ??= echarts.init(chartEl.value)
  const rows = data.value.rows
  const active = metrics.filter(m => selected.value.includes(m.key))
  chart.setOption({
    animationDuration: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 300,
    grid: { left: 12, right: 24, top: 25, bottom: 12, containLabel: true },
    tooltip: {
      trigger: 'axis', confine: true, renderMode: 'richText',
      backgroundColor: '#122033', borderColor: '#384c65', padding: 12,
      textStyle: { color: '#e6effc', fontSize: 12 },
      axisPointer: { lineStyle: { color: '#7690ac', type: 'dashed' } },
      valueFormatter: (value: number) => 'Rp ' + money(value)
    },
    xAxis: {
      type: 'category', data: rows.map(r => r.date), boundaryGap: true,
      axisLine: { lineStyle: { color: '#384b62' } }, axisTick: { show: false },
      axisLabel: { hideOverlap: true, color: '#9bb0cb', fontSize: 11, margin: 13,
        formatter: (date: string) => byDay ? date.slice(8) : props.mode === 'month' ? date.slice(5) : date }
    },
    yAxis: {
      type: 'value', splitNumber: 5,
      axisLabel: { color: '#9bb0cb', fontSize: 11, formatter: formatMoneyShort },
      splitLine: { lineStyle: { type: 'dashed', color: '#27394f' } }
    },
    series: active.map(m => ({
      name: t(m.label), type: 'line', data: rows.map(r => Number(r[m.key] || 0)),
      symbol: 'circle', symbolSize: rows.length > 16 ? 4 : 7,
      itemStyle: { color: m.color }, lineStyle: { width: 2.5 },
      areaStyle: active.length === 1 ? {
        origin: 'auto',
        color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
          { offset: 0, color: m.color + '55' }, { offset: 1, color: m.color + '04' }
        ])
      } : undefined
    }))
  }, true)
}

async function load() {
  busy.value = true
  failed.value = false
  data.value = undefined
  chart?.clear()
  const project = { project_id: props.project.project_id, is_platform: props.project.is_platform ? 1 : 0 }
  try {
    const response = props.mode === 'day'
      ? await reportApi.getBigscreenIncomeDaily({ ...project, month: cursor.value })
      : await reportApi.getBigscreenIncomeTrend({ ...project, granularity: props.mode, year: cursor.value })
    const result: TrendData = response.data
    if (!chartEl.value) return
    data.value = result
    min.value = String(result.min_month || result.min_year || '')
    max.value = String(result.max_month || result.max_year || '')
    if (props.mode === 'month' && result.year) cursor.value = String(result.year)
    draw()
  } catch {
    failed.value = true
  } finally {
    busy.value = false
  }
}

onMounted(() => {
  resize = new ResizeObserver(() => chart?.resize())
  resize.observe(chartEl.value!)
  load()
})
onBeforeUnmount(() => {
  resize.disconnect()
  chart?.dispose()
})
</script>

<style scoped>
.trend { padding: 17px 22px 20px; }
.toolbar, .nav, .label, .nav button, .label .el-icon { display: flex; align-items: center; }
.toolbar { gap: 12px; margin-bottom: 16px; }
.mode { font-weight: 600; color: #c7d8ea; }
.nav { background: #0b1522; border: 1px solid #304059; border-radius: 8px; }
.nav b { font-size: 14px; min-width: 88px; text-align: center; }
button { cursor: pointer; font: inherit; color: inherit; border: none; background: none; }
.nav button { justify-content: center; width: 32px; height: 30px; border-radius: 7px; }
.nav button:hover:not(:disabled) { color: var(--accent); background: #25364a; }
.nav button:disabled { cursor: default; opacity: .35; }
time { margin-left: auto; color: #a4b8cc; font-size: 12px; }
.metrics { display: grid; grid-template-columns: repeat(3,minmax(0,1fr)); gap: 12px; margin-bottom: 16px; }
.metric { text-align: left; padding: 13px 16px; background: #172435; border: 1px solid #2b3b50; border-radius: 10px; }
.metric:hover, .metric[aria-pressed=true] { border-color: var(--line); }
.metric[aria-pressed=true] { background: color-mix(in srgb, var(--line) 9%, #121e2e); }
.metric:disabled { cursor: default; }
.label { gap: 8px; color: #c0d1e6; }
.dot { width: 9px; height: 9px; background: var(--line); border-radius: 50%; }
.label .el-icon { margin-left: auto; border-radius: 4px; width: 16px; height: 16px; border: 1px solid #52637a; }
.metric[aria-pressed=true] .el-icon { background: var(--line); color: #071322; border-color: var(--line); }
.metric strong { display: block; margin-top: 7px; font-size: clamp(14px, 1.6vw, 20px); overflow-wrap: anywhere; }
.metric .negative { color: #ff8796; }
.plot { position: relative; height: clamp(200px, 84vh - 250px, 455px); background: #0d1725; border: 1px solid #28394d; border-radius: 10px; }
.chart, .message { position: absolute; inset: 0; }
.message { display: flex; flex-direction: column; justify-content: center; align-items: center; color: #9bb2ca; gap: 12px; }
.message .el-icon { font-size: 30px; }
.message button { color: var(--accent); }
@media(max-width: 780px) {
  .trend { padding: 12px; }
  .metrics { gap: 6px; }
  .metric { padding: 8px; }
  .toolbar { flex-wrap: wrap; }
}
</style>
