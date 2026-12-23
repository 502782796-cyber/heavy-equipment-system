<template>
  <div class="output-cards">
    <button v-for="card in cards" :key="card.key" class="output-card" :style="{ '--accent': card.color }"
      :title="t('点击金额查看各项目收入明细')" aria-haspopup="dialog" @click="open(card)">
      <span class="period">
        <el-icon><component :is="card.icon" /></el-icon>
        <strong>{{ card.label }}</strong>
        <time :datetime="card.period">{{ card.period }}</time>
        <el-icon class="arrow"><ArrowRight /></el-icon>
      </span>
      <span class="amount" :style="{ '--digits': money(card.total).length }">
        <small>Rp</small>{{ money(card.total) }}
      </span>
    </button>
  </div>

  <dialog ref="dialog" class="output-dialog" aria-labelledby="output-title"
    @click.self="close" @cancel.prevent="backOrClose">
    <section v-if="active" :style="{ '--accent': active.color }">
      <header>
        <div class="caption">
          <button v-if="project" class="back" @click="back"><el-icon><ArrowLeft /></el-icon>{{ t('返回明细') }}</button>
          <span v-else class="calendar"><el-icon><component :is="active.icon" /></el-icon></span>
          <div class="heading">
            <h2 id="output-title" :title="project?.name">{{ project ? project.name : t('产值明细') }}</h2>
            <span v-if="project">{{ project.project_code }} · {{ t('产值趋势') }}</span>
            <span v-else>{{ active.period }} · {{ t('共 {n} 条', { n: rows.length }) }}</span>
          </div>
        </div>
        <div v-if="!project" class="total">
          <span>{{ active.label }}</span>
          <strong>Rp {{ money(total) }}</strong>
        </div>
        <button class="close" :aria-label="t('关闭')" @click="close"><el-icon><Close /></el-icon></button>
      </header>
      <div v-show="!project" class="details">
        <div class="tools">
          <div class="periods">
            <button v-for="card in cards" :key="card.key" :aria-pressed="card.key === active.key"
              @click="selectPeriod(card)">{{ card.label }}</button>
          </div>
          <label class="search">
            <el-icon><Search /></el-icon>
            <input type="search" v-model="keyword" :aria-label="t('搜索项目名称或编号')" :placeholder="t('搜索项目名称或编号')" />
          </label>
        </div>
        <div v-if="busy" class="notice" role="status">{{ t('加载中...') }}</div>
        <div v-else-if="failed" class="notice" role="alert">
          {{ t('加载失败') }} <button @click="selectPeriod(active)">{{ t('重试') }}</button>
        </div>
        <div v-else class="table-area" :style="{ '--row-count': visibleRows.length + 2 }">
          <table>
            <thead>
              <tr>
                <th class="code">{{ t('项目编号') }}</th>
                <th>{{ t('项目名称') }}</th>
                <th class="count">{{ t('记录数') }}</th>
                <th class="value">{{ t('收入金额 (Rp)') }}</th>
                <th class="action">{{ t('趋势图') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in visibleRows" :key="row.is_platform ? 'platform' : row.project_id">
                <td :title="row.project_code">{{ row.project_code }}</td>
                <td :title="row.name">{{ row.name }}</td>
                <td>{{ row.cnt }}</td>
                <td class="money" :class="{ zero: !Number(row.amount) }" :title="money(row.amount)">
                  <span v-if="row.amount > 0" class="bar" :style="{ width: (row.amount / largest * 100) + '%' }"></span>
                  <b>{{ money(row.amount) }}</b>
                </td>
                <td><button class="trend-link" @click="showTrend(row, $event)">
                  <el-icon><TrendCharts /></el-icon>{{ t('查看') }}
                </button></td>
              </tr>
              <tr v-if="!visibleRows.length"><td colspan="5" class="empty">{{ t('暂无数据') }}</td></tr>
            </tbody>
            <tfoot v-if="visibleRows.length">
              <tr>
                <td colspan="2">{{ t(keyword.trim() ? '筛选合计' : '合计') }}</td>
                <td>{{ recordCount }}</td><td>{{ money(subtotal) }}</td><td></td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>
      <OutputTrend v-if="project" :project="project" :mode="active.mode" :period="active.period" />
    </section>
  </dialog>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, shallowRef } from 'vue'
import { useI18n } from 'vue-i18n'
import { ArrowLeft, ArrowRight, Calendar, Clock, Close, DataAnalysis, Search, TrendCharts } from '@element-plus/icons-vue'
import { reportApi } from '../api'
import OutputTrend from './OutputTrend.vue'

const { t } = useI18n()
const props = defineProps<{ stats: Record<string, number | string> }>()
const formatter = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 })
const money = (value: number | string) => formatter.format(Number(value) || 0)
const cards = computed(() => [
  { key: 'yesterday', label: t('昨日总收入'), icon: Clock, mode: 'day', color: '#47e2c5', period: String(props.stats.yesterday_date ?? ''), total: props.stats.yesterday },
  { key: 'month', label: t('当月总收入'), icon: Calendar, mode: 'month', color: '#74b5ff', period: String(props.stats.cur_month ?? ''), total: props.stats.month },
  { key: 'year', label: t('当年总收入'), icon: DataAnalysis, mode: 'year', color: '#ffcb65', period: String(props.stats.cur_year ?? ''), total: props.stats.year }
] as const)
type Card = typeof cards.value[number]
interface Row {
  project_id: number | null
  project_code: string
  project_name: string
  is_platform: number
  amount: number
  cnt: number
}
const dialog = ref<HTMLDialogElement>()
const active = shallowRef<Card>()
const rows = ref<Row[]>([])
const total = ref(0)
const busy = ref(false)
const failed = ref(false)
const keyword = ref('')
const visibleRows = computed(() => {
  const search = keyword.value.toLowerCase().trim()
  return rows.value.map(row => ({ ...row, name: row.is_platform ? t('平台收入') : row.project_name }))
    .filter(row => (row.project_code + ' ' + row.name).toLowerCase().includes(search))
})
const largest = computed(() => rows.value.reduce((max, row) => Math.max(max, Number(row.amount)), 0))
const recordCount = computed(() => visibleRows.value.reduce((sum, row) => sum + Number(row.cnt), 0))
const subtotal = computed(() => keyword.value.trim()
  ? visibleRows.value.reduce((sum, row) => sum + Number(row.amount), 0) : total.value)
const project = ref<Row & { name: string }>()
let lastButton: HTMLElement | null = null
let request = 0

async function selectPeriod(card: Card) {
  // 只接受最后一次切换的结果，关闭后也不再写入。
  const id = ++request
  active.value = card
  keyword.value = ''
  rows.value = []
  total.value = Number(card.total || 0)
  busy.value = true
  failed.value = false
  try {
    const res = await reportApi.getBigscreenIncomeDetail(card.key)
    if (id !== request) return
    rows.value = res.data.rows || []
    total.value = Number(res.data.total || 0)
  } catch {
    if (id === request) failed.value = true
  } finally {
    if (id === request) busy.value = false
  }
}

function open(card: Card) {
  selectPeriod(card)
  nextTick(() => dialog.value?.showModal())
}
function showTrend(row: Row & { name: string }, event: MouseEvent) {
  lastButton = event.currentTarget as HTMLElement
  project.value = row
  nextTick(() => dialog.value?.querySelector<HTMLButtonElement>('.back')?.focus())
}
function back() {
  project.value = undefined
  nextTick(() => lastButton?.focus({ preventScroll: true }))
}
function close() {
  request++
  dialog.value?.close()
  project.value = undefined
  active.value = undefined
  lastButton = null
}
function backOrClose() {
  if (project.value) back()
  else close()
}
onBeforeUnmount(() => { request++ })
</script>

<style scoped>
.output-cards {
  flex: 1;
  min-height: 0;
  container: output / size;
  display: grid;
  grid-template-rows: repeat(3, minmax(0, 1fr));
  gap: clamp(4px, 1.6cqh, 8px);
}
button, input { color: inherit; font: inherit; background: none; border: 0; }
button { cursor: pointer; }
button:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
.output-card {
  position: relative;
  isolation: isolate;
  overflow: hidden;
  display: flex;
  flex-direction: column;
  justify-content: center;
  padding: 0 12px;
  gap: clamp(3px, 3cqh, 12px);
  border-radius: 9px;
  background: linear-gradient(112deg, color-mix(in srgb, var(--accent) 11%, #101c2b), #111c2a 75%);
  border: 1px solid color-mix(in srgb, var(--accent) 20%, #1b2939);
  transition: border-color .18s, background-color .18s;
}
.output-card::before {
  content: "";
  position: absolute;
  z-index: -1;
  inset: 0;
  background: repeating-radial-gradient(ellipse 68% 155% at 112% 149%, transparent 0 7px, var(--accent) 8px, transparent 9px 13px);
  mask-image: linear-gradient(110deg, transparent 60%, black);
  opacity: .22;
}
.output-card:hover, .output-card:focus-visible { border-color: var(--accent); }
.period { display: flex; align-items: center; gap: 7px; width: 100%; font-size: 13px; color: var(--accent); }
.period strong { color: #e7eef7; font-weight: 550; white-space: nowrap; }
.period time { color: #a7bace; margin-left: auto; font-size: 11px; font-variant-numeric: tabular-nums; }
.period .arrow { font-size: 11px; transition: transform .18s; }
.output-card:hover .arrow { transform: translateX(2px); }
.amount {
  display: flex;
  gap: 6px;
  align-items: baseline;
  /* 给货币单位和内边距留空，长金额仍显示完整千分位及小数。 */
  font: 700 min(26px, 11cqh, calc((100cqw - 55px) / (var(--digits) * .67))) / 1.1 Arial, sans-serif;
  font-variant-numeric: tabular-nums;
  color: var(--accent);
  white-space: nowrap;
}
.amount small { font-size: 12px; font-weight: 500; }
@container output (max-height: 203px) or (max-width: 235px) {
  .output-card { padding-inline: 9px; gap: 3px; }
  .period { font-size: 11px; gap: 4px; }
  .period time { font-size: 10px; }
}
@container output (max-height: 165px) {
  .output-card { gap: 1px; border-radius: 6px; }
  .period { line-height: 14px; font-size: 10.5px; }
  .amount { font-size: min(16px, calc((100cqw - 48px) / (var(--digits) * .67))); }
}

.output-dialog {
  /* 过滤项目时固定搜索栏的位置，避免弹窗随结果条数上下跳动。 */
  margin: max(5vh, 50vh - 408px) auto auto;
  padding: 0;
  width: min(938px, 94vw);
  max-height: min(90vh, 816px);
  border: 1px solid #354760;
  border-radius: 16px;
  color: #eaf1f9;
  background: #101a28;
  box-shadow: 0 24px 90px #0009;
  font-size: 13px;
  font-variant-numeric: tabular-nums;
  color-scheme: dark;
}
.output-dialog::backdrop { background: #030b17a8; backdrop-filter: blur(5px); }
header, .caption, .tools, .periods, .search, .back, .trend-link, .close, .calendar {
  display: flex;
  align-items: center;
}
header {
  gap: 20px;
  padding: 18px 22px;
  background: linear-gradient(100deg, color-mix(in srgb, var(--accent) 10%, #142030), #142030 55%);
  border-bottom: 1px solid #26364b;
}
.caption { flex: 1; min-width: 0; gap: 14px; }
.calendar { flex: none; justify-content: center; width: 42px; height: 42px; border-radius: 12px; font-size: 21px; color: var(--accent); background: color-mix(in srgb, var(--accent) 12%, transparent); }
.heading { min-width: 0; }
.heading h2 { font-size: 18px; line-height: 1.4; font-weight: 650; margin-bottom: 3px; white-space: nowrap; text-overflow: ellipsis; overflow: hidden; }
.heading span, .total span { color: #a6b8cc; font-size: 12px; }
.total { text-align: right; }
.total strong { display: block; font-size: 21px; color: var(--accent); margin-top: 2px; }
.close, .back { flex: none; justify-content: center; gap: 4px; height: 32px; padding: 0 10px; border: 1px solid #35465c; border-radius: 8px; color: #c4d2e1; }
.close { width: 32px; font-size: 17px; padding: 0; }
.close:hover, .back:hover { background: #283951; color: white; }
.details { padding: 16px 22px 20px; }
.tools { justify-content: space-between; gap: 12px; margin-bottom: 14px; flex-wrap: wrap; }
.periods { padding: 3px; gap: 3px; border: 1px solid #29394c; border-radius: 9px; background: #091321; }
.periods button { font-size: 12px; padding: 7px 16px; border-radius: 6px; color: #abbcd0; }
.periods button:hover { color: white; }
.periods button[aria-pressed=true], .trend-link:hover {
  color: var(--accent);
  background: color-mix(in srgb, var(--accent) 15%, transparent);
}
.search { border: 1px solid #304158; border-radius: 8px; height: 36px; gap: 8px; padding: 0 11px; color: #96adc6; }
.search:focus-within { border-color: var(--accent); }
.search input { width: 204px; outline: none; color: white; font-size: 12px; }
.search input::placeholder { color: #91a6bc; }
.table-area { overflow: auto; max-height: min(62vh, 90vh - 190px, 620px); border-radius: 9px; border: 1px solid #314258; }
table { width: 100%; table-layout: fixed; border-collapse: separate; border-spacing: 0; text-align: center; }
th,td {
  height: clamp(25px, (min(62vh, 90vh - 190px, 620px) - 5px) / var(--row-count), 43px);
  padding: 0 8px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  border-bottom: 1px solid #28374a;
  border-right: 1px solid #28374a;
}
tr > :last-child { border-right: none; }
th, tfoot td { position: sticky; background: #1c2b3f; z-index: 1; font-weight: 600; }
th { top: 0; color: #b8c8da; font-size: 12px; }
tfoot td { bottom: 0; color: var(--accent); border-bottom: none; }
.code { width: 17%; }
.count { width: 12%; }
.value { width: 25%; }
.action { width: 15%; }
tbody tr:nth-child(even) { background: #152131; }
tbody tr:hover { background: #203146; }
tbody td:first-child { color: #a4b9d0; }
.money { position: relative; }
.money b { position: relative; font-weight: 550; }
.money.zero { color: #8296ad; }
.bar { position: absolute; inset: 16% auto 16% 0; background: var(--accent); opacity: .13; border-radius: 0 4px 4px 0; }
.trend-link { margin: auto; border-radius: 5px; color: var(--accent); font-size: 12px; gap: 6px; padding: 3px 8px; }
.trend-link .el-icon { font-size: 15px; }
.empty, .notice { height: 160px; color: #9dafc4; text-align: center; }
.notice { display: grid; place-content: center; gap: 12px; }
.notice button { color: var(--accent); }
@media (max-width: 780px) {
  header { padding: 12px; gap: 8px; }
  .details { padding: 12px; }
  .periods button { padding-inline: 8px; }
  .calendar { display: none; }
  .total strong { font-size: 15px; }
  table { font-size: 12px; min-width: 600px; }
}
</style>
