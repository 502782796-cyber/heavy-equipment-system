<template>
  <div class="income-summary">
    <!-- 筛选栏：年份 + 项目（全部项目=所有子项目汇总）；视图切换器与筛选同行 -->
    <el-card v-if="!hideToolbar" class="filter-card" shadow="never">
      <div class="filter-row">
        <el-form :inline="true" class="filter-form">
          <el-form-item v-if="!embedded" :label="$t('年份')">
            <el-select v-model="year" style="width: 110px" @change="loadData">
              <el-option v-for="y in yearOptions" :key="y" :label="`${y}年`" :value="y" />
            </el-select>
          </el-form-item>
          <el-form-item v-if="!embedded" :label="$t('项目')">
            <el-select v-model="projectId" style="width: 220px" filterable @change="loadData">
              <el-option :label="$t('全部项目')" :value="0" />
              <el-option v-for="p in projectOptions" :key="p.id" :label="p.project_name" :value="p.id" />
            </el-select>
          </el-form-item>
          <el-form-item>
            <el-button @click="loadData"><el-icon><Refresh /></el-icon>{{ $t('刷新') }}</el-button>
            <el-button type="success" plain @click="handleExport" :loading="exporting" :icon="Download" :title="activeView === 'charts' ? $t('导出当前图表与数据') : undefined">{{ $t('导出 Excel') }}</el-button>
          </el-form-item>
        </el-form>
        <!-- 视图切换器：滑块在图表/折线图两档间滑动，切换下方视图 -->
        <div class="view-switch" role="tablist" :aria-label="$t('视图切换')">
          <span class="view-switch-thumb" :class="{ 'is-charts': activeView === 'charts' }"></span>
          <button
            type="button"
            role="tab"
            :aria-selected="activeView === 'table'"
            class="view-switch-item"
            :class="{ active: activeView === 'table' }"
            @click="activeView = 'table'"
          >
            <el-icon><Histogram /></el-icon>{{ $t('收入图表') }}
          </button>
          <button
            type="button"
            role="tab"
            :aria-selected="activeView === 'charts'"
            class="view-switch-item"
            :class="{ active: activeView === 'charts' }"
            @click="activeView = 'charts'"
          >
            <el-icon><TrendCharts /></el-icon>{{ $t('收入折线图') }}
          </button>
        </div>
      </div>
    </el-card>

    <el-card v-show="activeView === 'table'" shadow="never" class="income-board" :class="{ translated: locale !== 'zh-CN' }" v-loading="loading">
      <div class="report-band">
        <div class="report-title"><el-icon :size="17"><Histogram /></el-icon>{{ $t('收入汇总') }}<span class="report-year">{{ year }}</span></div>
        <div class="report-meta">
          <span class="meta-chip" :title="scopeLabel">{{ scopeLabel }}</span>
          <span class="meta-note">{{ $t('收入为开票确认口径，回款为实际收款') }}</span>
        </div>
      </div>
      <div v-show="!expanded" class="kpi-band">
        <div
          v-for="k in kpiTiles"
          :key="k.key"
          class="kpi-tile" :class="k.key"
          :style="{ '--tc': k.color, '--tcs': k.soft }"
        >
          <div class="kpi-ico"><el-icon :size="16"><component :is="k.icon" /></el-icon></div>
          <div class="kpi-main">
            <div class="kpi-label">
              <el-tooltip v-if="k.tip" :content="k.tip" placement="top" :show-after="120">
                <span class="kpi-label-txt">{{ k.label }}<i class="kpi-info">i</i></span>
              </el-tooltip>
              <template v-else>{{ k.label }}</template>
            </div>
            <div class="kpi-num" :class="{ neg: k.neg }" :title="k.title">{{ k.text }}</div>
            <div class="kpi-sub">{{ k.sub }}</div>
            <div v-if="k.bar !== null" class="kpi-track"><i :style="{ width: k.bar + '%' }"></i></div>
          </div>
        </div>
      </div>
      <div class="viz-grid" :class="{ 'groups-only': expanded }">
        <!-- 月度收入节奏：总收入/回款双柱 + 月均虚线 + 悬停明细 + 点击下钻；底部累计走势 -->
        <section v-show="!expanded" class="viz-panel month-panel">
          <div class="panel-head">
            <span class="panel-title">{{ $t('月度收入节奏') }}</span>
            <span class="legend"><i class="dot d-actual"></i>{{ $t('总收入') }}</span>
            <span class="legend"><i class="dot d-received"></i>{{ $t('回款') }}</span>
            <span v-if="chartMax > 0" class="legend avg-key">{{ $t('月均') }} {{ fmtCompact(grandActual / 12) }}</span>
            <span class="panel-hint">{{ $t('点击柱条查看当月明细') }}</span>
          </div>
          <div class="m-chart">
            <div class="m-grid">
              <div v-for="tk in axisTicks" :key="tk.pct" class="grid-line" :style="{ bottom: tk.pct + '%' }"><span>{{ tk.label }}</span></div>
            </div>
            <div v-if="chartMax > 0" class="avg-line" :style="{ bottom: avgPct + '%' }"></div>
            <div class="m-cols">
              <div
                v-for="b in monthBars"
                :key="b.month"
                class="m-col"
                :class="{ 'is-drill': b.drill, 'is-now': b.now }"
                :data-month="b.month"
                :tabindex="b.drill ? 0 : -1"
                :role="b.drill ? 'button' : undefined"
                :aria-label="`${b.label} · ${$t('总收入')} ${fmtRp(b.actual)} · ${$t('回款')} ${fmtRp(b.received)}`"
                @click="b.drill && openMonthDetail(b.month)"
                @keyup.enter="b.drill && openMonthDetail(b.month)"
                @keydown.space.prevent="b.drill && openMonthDetail(b.month)"
              >
                <div class="m-tip">
                  <b>{{ b.label }}</b>
                  <span><i class="dot d-actual"></i>{{ $t('总收入') }}：{{ b.actual ? fmtRp(b.actual) : '-' }}</span>
                  <span><i class="dot d-received"></i>{{ $t('回款') }}：{{ b.received ? fmtRp(b.received) : '-' }}</span>
                  <span class="tip-gap">{{ $t('未回款') }}：{{ fmtRp(b.actual - b.received) }}</span>
                </div>
                <div class="m-bars">
                  <i v-if="b.actual" class="bar bar-actual" :class="{ 'is-neg': b.actual < 0 }" :style="{ height: b.aPct + '%' }"></i>
                  <i v-if="b.received" class="bar bar-received" :class="{ 'is-neg': b.received < 0 }" :style="{ height: b.rPct + '%' }"></i>
                </div>
                <span class="m-label">{{ locale === 'en' ? b.label.slice(0, 3) : b.label }}</span>
              </div>
            </div>
          </div>
          <div class="cum-strip">
            <div class="cum-head">
              <span class="cum-title">{{ $t('累计回款走势') }}</span>
              <span class="cum-val">{{ fmtRp(receivedTotal) }}</span>
              <span class="cum-sub">{{ $t('总收入') }} {{ fmtRp(grandActual) }}</span>
            </div>
            <svg class="cum-svg" viewBox="0 0 120 30" preserveAspectRatio="none" aria-hidden="true">
              <path :d="cumActualPath" class="cum-line-actual" />
              <path :d="cumReceivedArea" class="cum-area" />
              <path :d="cumReceivedPath" class="cum-line-received" />
            </svg>
          </div>
        </section>
        <section v-show="!expanded" class="viz-panel mix-panel">
          <div class="panel-head">
            <span class="panel-title">{{ $t('设备构成') }}</span>
            <span v-if="typeMix.length" class="panel-hint">{{ $t('点击类型筛选设备分组') }}</span>
            <el-pagination
              v-model:current-page="mixPage" layout="prev, slot, next" size="small" hide-on-single-page
              :total="typeMix.length" :page-size="mixSize"
            >
              <span class="mix-page">{{ mixPage }} / {{ Math.ceil(typeMix.length / mixSize) }}</span>
            </el-pagination>
          </div>
          <div class="mix-body">
            <div class="donut-wrap">
              <svg viewBox="0 0 140 140" class="donut" aria-hidden="true">
                <circle class="donut-track" cx="70" cy="70" r="54" />
                <circle
                  v-for="s in donutSegs" :key="s.key"
                  class="donut-seg" :class="{ 'is-hot': (hoverType || selectedType) === s.key }"
                  cx="70" cy="70" r="54"
                  :stroke="s.color" :stroke-dasharray="s.dash" :stroke-dashoffset="s.offset"
                  @mouseenter="hoverType = s.key" @mouseleave="hoverType = ''" @click="selectType(s.key)"
                ><title>{{ s.label }} · {{ s.count }} {{ $t('台') }} · {{ s.pct }}%</title></circle>
              </svg>
              <div class="donut-center">
                <b>{{ hoverMix ? hoverMix.count : totalUnits }}</b>
                <span>{{ hoverMix ? hoverMix.pct + '%' : $t('总台数') }}</span>
              </div>
            </div>
            <div ref="mixLegend" class="mix-legend" :style="{ '--columns': mixColumns }">
              <button
                v-for="s in visibleTypes" :key="s.key"
                type="button" class="mix-row" :title="s.label" :aria-pressed="selectedType === s.key"
                :class="{ 'is-hot': hoverType === s.key }"
                @mouseenter="hoverType = s.key" @mouseleave="hoverType = ''"
                @click="selectType(s.key)"
              >
                <i class="dot" :style="{ background: s.color }"></i>
                <span class="mix-name">{{ s.label }}</span>
                <b>{{ s.count }} {{ $t('台') }}</b>
                <span class="mix-pct">{{ s.pct }}%</span>
              </button>
              <span v-if="!typeMix.length" class="panel-hint">{{ $t('暂无数据') }}</span>
            </div>
          </div>
        </section>

        <IncomeEquipmentGroups
          :key="year + '-' + projectId"
          v-model:expanded="expanded"
          v-model:selected-type="selectedType"
          :groups="groupRows"
        />
      </div>
    </el-card>

    <el-card v-show="activeView === 'charts'" shadow="never" class="chart-card">
      <div class="chart-head">
        <span class="chart-title">{{ $t('月度收入') }}</span>
        <span class="chart-sub">{{ $t('总收入与回款逐月走势') }}</span>
      </div>
      <div ref="chartRef" class="chart-box chart-box--line"></div>
    </el-card>

    <!-- 下钻弹窗：月份柱条点击 → 该月全部收入记录（确认收入/回款/未回款） -->
    <el-dialog v-model="monthVisible" append-to-body :title="monthTitle" width="860px" top="6vh">
      <div class="detail-meta">
        <span>{{ $t('收入为开票确认口径，回款为实际收款') }}</span>
        <span>{{ $t('共 {n} 条', { n: monthRows.length }) }}</span>
        <span>{{ $t('总收入') }}(Rp): <b>{{ formatMoney(monthTotal) }}</b></span>
        <span>{{ $t('回款') }}(Rp): <b>{{ formatMoney(monthReceivedTotal) }}</b></span>
      </div>
      <AdaptiveTable stripe :data="monthRows" border size="small" max-height="460" show-summary :summary-method="getMonthSummaries" :empty-text="$t('暂无数据')">
        <el-table-column prop="project_name" :label="$t('项目')" min-width="160" show-overflow-tooltip />
        <el-table-column prop="income_id" :label="$t('收入编号')" width="150" show-overflow-tooltip />
        <el-table-column prop="income_date" :label="$t('收入日期')" width="110" header-align="center" />
        <el-table-column prop="amount" :label="`${$t('总收入')}(Rp)`" min-width="130" align="right" header-align="center">
          <template #default="{ row }"><span :class="{ 'zero-text': !row.amount }" class="num-cell" :title="formatMoney(row.amount)">{{ row.amount ? formatTotal(row.amount) : '-' }}</span></template>
        </el-table-column>
        <el-table-column prop="payment_amount" :label="`${$t('回款')}(Rp)`" min-width="130" align="right" header-align="center">
          <template #default="{ row }"><span :class="{ 'zero-text': !row.payment_amount }" class="num-cell" :title="formatMoney(row.payment_amount)">{{ row.payment_amount ? formatTotal(row.payment_amount) : '-' }}</span></template>
        </el-table-column>
        <el-table-column prop="gap" :label="`${$t('未回款')}(Rp)`" min-width="120" align="right" header-align="center">
          <template #default="{ row }"><span :class="{ 'zero-text': !row.gap, 'gap-warn': row.gap > 0 }" class="num-cell" :title="formatMoney(row.gap)">{{ row.gap ? formatTotal(row.gap) : '-' }}</span></template>
        </el-table-column>
      </AdaptiveTable>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import IncomeEquipmentGroups from '../components/IncomeEquipmentGroups.vue'
import AdaptiveTable from '../components/AdaptiveTable.vue'
import { useI18n } from 'vue-i18n'
const { t, locale } = useI18n()
import { ref, computed, onMounted, onBeforeUnmount, nextTick, watch, h } from 'vue'
import { useRoute } from 'vue-router'
import { ElMessage } from 'element-plus'
import { Refresh, Download, Histogram, TrendCharts, Coin, Wallet, Odometer } from '@element-plus/icons-vue'
import { reportApi, projectApi } from '../api'
import * as echarts from 'echarts'
import { areaGrad, baseLineOption, avgMarkLine, peakMarkPoints, lineSeries, chartSnapshot, appendChartBlock, rpAxis } from '../utils/chartTheme'

const route = useRoute()
// 嵌入模式：作为收支汇总合并页的子视图复用，年份/项目由父组件传入，隐藏年份/项目筛选
const props = defineProps<{ embedded?: boolean; hideToolbar?: boolean; initialYear?: number; initialProjectId?: number }>()
const year = ref(props.initialYear || new Date().getFullYear())
const yearOptions = ref<number[]>([new Date().getFullYear()])
const projectId = ref(props.initialProjectId || 0) // 0 = 全部项目
const projectOptions = ref<any[]>([])
const loading = ref(false)

// 视图标签页：table=收入看板；charts=收入折线图
const activeView = ref<'table' | 'charts'>('table')

// 环图与分组表共用设备类型颜色。
const TYPE_CHART_COLORS = ['#5082ce', '#30a896', '#e2a256', '#8e79cb', '#55a7c8', '#d67a77', '#91af61', '#577396', '#ad7b55', '#537e72', '#9774a6', '#8497ae']
const MONTH_COLORS = ['00B0A0', '92D050', 'FFFF00', 'F8CBAD', 'FF6600', 'EE82EE', 'B4C6E7', 'C6E0B4', 'A6A6A6', 'FFFF99', 'FF66FF', '00B0F0']
// 类型 → 色板序号（按后端设备分组顺序，即 type_name 排序）
const typeIndexMap = computed(() => {
  const map = new Map<string, number>()
  for (const g of equipGroups.value) {
    const key = g.type_name || '未分类'
    if (!map.has(key)) map.set(key, map.size)
  }
  return map
})
const typeColor = (key: string) => TYPE_CHART_COLORS[(typeIndexMap.value.get(key) ?? 0) % TYPE_CHART_COLORS.length]

// 整数金额不带 .00（卢比无小数场景压缩列宽），有小数时保留两位
const formatMoney = (v: any) => {
  const n = Number(v) || 0
  return n.toLocaleString('zh-CN', { minimumFractionDigits: 0, maximumFractionDigits: 2 })
}
const formatTotal = (v: any) => Math.round(Number(v) || 0).toLocaleString('zh-CN')
// Rp 前缀格式：零显示 '-'、负数 -Rp（与盈利汇总一致）
const fmtRp = (v: any) => {
  const n = Number(v) || 0
  if (n === 0) return '-'
  return n < 0 ? `-Rp ${formatTotal(Math.abs(n))}` : `Rp ${formatTotal(n)}`
}
// 看板紧凑刻度：百万/十亿缩写（仅轴刻度与柱顶直标，明细仍完整千分位）
const fmtCompact = (v: any) => {
  const n = Number(v) || 0
  const a = Math.abs(n)
  const s = n < 0 ? '-' : ''
  if (a >= 1e9) return `${s}${(a / 1e9).toFixed(1)}B`
  if (a >= 1e6) return `${s}${Math.round(a / 1e6)}M`
  if (a >= 1e3) return `${s}${Math.round(a / 1e3)}K`
  return `${s}${Math.round(a)}`
}

// 设备分组与月度收款使用不同的统计范围，分组筛选只影响清单。
const equipGroups = ref<{ type_name: string; model: string; count: number }[]>([])
const monthlyActual = ref<number[]>(new Array(12).fill(0))
const monthlyReceived = ref<number[]>(new Array(12).fill(0))
const recordsByMonth = ref<any[][]>(Array.from({ length: 12 }, () => []))
const receivedTotal = ref(0)

const grandActual = computed(() => monthlyActual.value.reduce((a, b) => a + (Number(b) || 0), 0))
// 回款率 = 实际收款 / 总收入；总收入为 0 时显示 '-'
const rateText = computed(() => grandActual.value > 0 ? `${Math.round((receivedTotal.value / grandActual.value) * 100)}%` : '-')
const ratePct = computed(() => grandActual.value > 0 ? Math.max(0, Math.min(100, Math.round((receivedTotal.value / grandActual.value) * 100))) : 0)
// 当前范围和年度收款指标
const scopeLabel = computed(() => projectId.value
  ? (projectOptions.value.find(p => p.id === projectId.value)?.project_name || `#${projectId.value}`)
  : t('全部项目'))
const maxReceived = computed(() => Math.max(0, ...monthlyReceived.value.map(v => Math.abs(Number(v) || 0))))
const maxActual = computed(() => Math.max(0, ...monthlyActual.value.map(v => Math.abs(Number(v) || 0))))
// 单元格量级条：占该列年度峰值的百分比（最小 2% 保证可见）
const barPct = (v: number, max: number) => (max > 0 ? Math.max(2, Math.round((Math.abs(Number(v) || 0) / max) * 100)) : 0)
const kpiTiles = computed(() => [
  { key: 'actual', label: t('总收入'), text: fmtRp(grandActual.value), title: formatMoney(grandActual.value), neg: grandActual.value < 0, sub: `${t('月均')} ${fmtRp(grandActual.value / 12)}`, bar: null, color: '#2563EB', soft: '#EFF4FF', icon: Coin, tip: t('开票审批确认的收入金额，按归属月份归集') },
  { key: 'received', label: t('实际收款'), text: fmtRp(receivedTotal.value), title: formatMoney(receivedTotal.value), neg: receivedTotal.value < 0, sub: `${t('未回款')} ${fmtRp(grandActual.value - receivedTotal.value)}`, bar: null, color: '#118675', soft: '#E4F5F0', icon: Wallet, tip: t('回款为收入明细的实际收款金额，按归属月份归集') },
  { key: 'rate', label: t('回款率'), text: rateText.value, title: `${formatMoney(receivedTotal.value)} / ${formatMoney(grandActual.value)}`, neg: false, sub: `${t('实际收款')} / ${t('总收入')}`, bar: ratePct.value, color: '#636DB4', soft: '#EDEFFC', icon: Odometer }
])
// 右表行：12 个月行 + 回款率行 + 合计行（导出 Excel 版式数据源，页面已改看板）
const rightRows = computed(() => {
  const list: any[] = Array.from({ length: 12 }, (_, i) => ({
    kind: 'month',
    month: i + 1,
    label: t(`${i + 1}月`),
    actual: Number(monthlyActual.value[i]) || 0,
    received: Number(monthlyReceived.value[i]) || 0,
    gap: (Number(monthlyActual.value[i]) || 0) - (Number(monthlyReceived.value[i]) || 0)
  }))
  list.push({ kind: 'rate' })
  list.push({ kind: 'total' })
  return list
})

// ---------- 看板：月度双柱图 / 累计走势 / 设备构成环图 ----------
// 双柱共用刻度：取总收入与回款两列峰值的较大者
const chartMax = computed(() => Math.max(maxReceived.value, maxActual.value, 0))
const axisTicks = computed(() => (chartMax.value ? [100, 75, 50, 25, 0] : [0]).map(p => ({ pct: p, label: fmtCompact(chartMax.value * p / 100) })))
const avgPct = computed(() => (chartMax.value > 0 ? Math.min(100, (grandActual.value / 12 / chartMax.value) * 100) : 0))
const nowMonth = new Date().getMonth() + 1
const monthBars = computed(() => Array.from({ length: 12 }, (_, i) => {
  const actual = Number(monthlyActual.value[i]) || 0
  const received = Number(monthlyReceived.value[i]) || 0
  return {
    month: i + 1,
    label: t(`${i + 1}月`),
    actual,
    received,
    aPct: barPct(actual, chartMax.value),
    rPct: barPct(received, chartMax.value),
    drill: (recordsByMonth.value[i] || []).length > 0,
    now: year.value === new Date().getFullYear() && i + 1 === nowMonth
  }
}))
// 累计走势 SVG 路径：x 均布 12 点，y 按累计峰值归一（viewBox 120×30，点与当月柱条对齐）
const cumSeries = computed(() => {
  const run = (arr: number[]) => { let s = 0; return arr.map(v => (s += Number(v) || 0)) }
  const cr = run(monthlyReceived.value)
  const ca = run(monthlyActual.value)
  const max = Math.max(cr[11] || 0, ca[11] || 0, 1)
  const pt = (arr: number[]) => arr.map((v, i) => `${i * 10 + 5},${(29 - (v / max) * 27).toFixed(2)}`)
  const line = (arr: number[]) => `M${pt(arr).join(' L')}`
  return {
    receivedPath: line(cr),
    receivedArea: `${line(cr)} L115,30 L5,30 Z`,
    actualPath: line(ca)
  }
})
const cumReceivedPath = computed(() => cumSeries.value.receivedPath)
const cumReceivedArea = computed(() => cumSeries.value.receivedArea)
const cumActualPath = computed(() => cumSeries.value.actualPath)
// 设备构成：按类型聚合台数（色板与图表视图同序号），占比降序展示
const totalUnits = computed(() => equipGroups.value.reduce((a, g) => a + (Number(g.count) || 0), 0))
const typeMix = computed(() => {
  const map = new Map<string, number>()
  for (const g of equipGroups.value) {
    const k = g.type_name || '未分类'
    map.set(k, (map.get(k) || 0) + (Number(g.count) || 0))
  }
  const total = totalUnits.value || 1
  return Array.from(map.entries())
    .map(([key, count]) => ({ key, label: t(key), count, pct: Math.round((count / total) * 100), color: typeColor(key) }))
    .sort((a, b) => b.count - a.count)
})
const expanded = ref(false)
const selectedType = ref('')
const groupRows = computed(() => equipGroups.value.map(g => {
  const type = g.type_name || '未分类'
  return { type, label: t(type), color: typeColor(type), model: g.model || '', count: Number(g.count) || 0 }
}))
const mixLegend = ref<HTMLElement>()
const mixPage = ref(1)
const mixColumns = ref(2)
const mixSize = ref(6)
const visibleTypes = computed(() => typeMix.value.slice((mixPage.value - 1) * mixSize.value, mixPage.value * mixSize.value))
const hoverType = ref('')
function selectType(key: string) {
  selectedType.value = selectedType.value === key ? '' : key
}
watch([year, projectId], () => {
  selectedType.value = ''
  mixPage.value = 1
})
watch(equipGroups, () => {
  if (!typeIndexMap.value.has(selectedType.value)) selectedType.value = ''
  hoverType.value = ''
  mixPage.value = 1
})

const hoverMix = computed(() => typeMix.value.find(s => s.key === hoverType.value) || null)
// 环图分段：stroke-dasharray 按占比切圆周，dashoffset 累加起点（-90° 起绘）
const DONUT_C = 2 * Math.PI * 54
const donutSegs = computed(() => {
  const total = totalUnits.value || 1
  let start = 0
  return typeMix.value.map(s => {
    const len = (s.count / total) * DONUT_C
    const seg = { ...s, dash: `${len.toFixed(2)} ${(DONUT_C - len).toFixed(2)}`, offset: (-start).toFixed(2) }
    start += len
    return seg
  })
})

// ---------- 下钻：月份柱条 → 该月全部收入记录（确认收入/回款/未回款） ----------
const monthVisible = ref(false)
const monthDetailMonth = ref(1)
const monthTitle = computed(() => `${t('月度收入明细')} · ${t('{y}年{m}月', { y: year.value, m: monthDetailMonth.value })}`)
const monthRows = computed(() => (recordsByMonth.value[monthDetailMonth.value - 1] || []).map((r: any) => ({
  ...r,
  gap: Math.round(((Number(r.amount) || 0) - (Number(r.payment_amount) || 0)) * 100) / 100
})))
const monthTotal = computed(() => monthRows.value.reduce((a, r) => a + (Number(r.amount) || 0), 0))
const monthReceivedTotal = computed(() => monthRows.value.reduce((a, r) => a + (Number(r.payment_amount) || 0), 0))
const getMonthSummaries = ({ columns }: any) => columns.map((col: any, idx: number) => {
  if (idx === 0) return t('合计')
  const prop = col.property
  if (prop !== 'amount' && prop !== 'payment_amount' && prop !== 'gap') return ''
  const sum = monthRows.value.reduce((a, r) => a + (Number(r[prop]) || 0), 0)
  return h('span', { title: formatMoney(sum) }, formatTotal(sum))
})
const openMonthDetail = (m: number) => { monthDetailMonth.value = m; monthVisible.value = true }

// 加载收入汇总：单项目/全部项目（全部=所有子项目，排除母项目/平台，逐项目套计价公式）
const loadData = async () => {
  loading.value = true
  try {
    const params: any = { year: year.value }
    if (projectId.value) params.project_id = projectId.value
    const res: any = await reportApi.getIncomeSummary(params)
    equipGroups.value = res.data?.equipment_groups || []
    monthlyActual.value = res.data?.totals?.monthly_actual || new Array(12).fill(0)
    monthlyReceived.value = res.data?.totals?.monthly_received || new Array(12).fill(0)
    recordsByMonth.value = res.data?.records_by_month || Array.from({ length: 12 }, () => [])
    receivedTotal.value = Number(res.data?.totals?.received) || 0
  } catch (e) {
    console.error('加载收入汇总失败', e)
    ElMessage.error(t('加载失败'))
  } finally {
    loading.value = false
  }
}

// 初始选中：路由 query 携带年份/项目（与支出汇总页同规则）
const applyRouteQuery = () => {
  if (props.embedded) return
  const qy = parseInt(String(route.query.year ?? ''), 10)
  if (!isNaN(qy) && qy > 0) {
    year.value = qy
    if (!yearOptions.value.includes(year.value)) yearOptions.value = [...yearOptions.value, year.value].sort((a, b) => b - a)
  }
  const qp = parseInt(String(route.query.project_id ?? ''), 10)
  if (!isNaN(qp) && qp > 0) {
    projectId.value = qp
    // 历史项目不在当前项目列表时补一个占位选项，保证下拉显示而非裸 id
    if (!projectOptions.value.some((p: any) => p.id === projectId.value)) {
      projectOptions.value = [{ id: projectId.value, project_name: `#${projectId.value}` }, ...projectOptions.value]
    }
  }
}

// 初始化：拉全部月份数据推导可选年份 + 项目列表（与报表同口径：排除母项目/平台）
const init = async () => {
  try {
    const [allRes, projRes] = await Promise.all([
      reportApi.getProjectProfit({ granularity: 'month' }),
      projectApi.getList({ page_size: 500 })
    ])
    const years = new Set<number>([new Date().getFullYear()])
    for (const r of (allRes as any).data?.rows || []) {
      const y = parseInt(String(r.period).slice(0, 4), 10)
      if (!isNaN(y)) years.add(y)
    }
    yearOptions.value = Array.from(years).sort((a, b) => b - a)
    projectOptions.value = ((projRes as any).data || []).filter(
      (p: any) => p.project_type !== 'parent' && p.project_type !== 'platform'
    )
    applyRouteQuery()
  } catch (e) {
    console.error('初始化收入汇总失败', e)
  }
  await loadData()
}

// ---------- 导出 Excel（与页面同款版式：逐列填色 + 类型合并 + 底部总计行） ----------
const exporting = ref(false)

async function handleExport() {
  if (!equipGroups.value.length && !grandActual.value) { ElMessage.warning(t('暂无可导出的数据')); return }
  exporting.value = true
  try {
    // 导出跟随当前档：折线图档导出折线快照+数据，图表档（看板）导出看板图快照+同款版式矩阵
    if (activeView.value === 'charts') {
      await exportChartsExcel()
      return
    }
    const mod: any = await import('xlsx-js-style')
    const XLSX = mod.default ?? mod
    // 与页面同款横排：左表 A-C（设备清单），右表 E-H（月度收入），D 为间隔列；无数据月份留空
    const groups = equipGroups.value
    const G = groups.length
    const R = Math.max(G, 14)
    const headers = [t('设备名称'), t('规格'), t('数量'), '', t('月份'), t('总收入'), t('回款'), t('未回款')]
    const aoa: any[][] = [headers]
    for (let i = 0; i < R; i++) {
      const g = groups[i]
      const left = g ? [t(g.type_name), g.model || '-', `${g.count}${t('台')}`] : ['', '', '']
      let right: any[] = ['', '', '', '']
      if (i < 12) {
        const av = Math.round(Number(monthlyActual.value[i]) || 0)
        const rv = Math.round(Number(monthlyReceived.value[i]) || 0)
        right = [rightRows.value[i].label, av || '', rv || '', (av - rv) || '']
      } else if (i === 12) right = ['', '', t('回款率'), rateText.value]
      else if (i === 13) right = [t('合计'), Math.round(grandActual.value), Math.round(receivedTotal.value), Math.round(grandActual.value - receivedTotal.value)]
      aoa.push([...left, '', ...right])
    }
    const ws = XLSX.utils.aoa_to_sheet(aoa)
    ws['!cols'] = [{ wch: 12 }, { wch: 36 }, { wch: 8 }, { wch: 3 }, { wch: 12 }, { wch: 18 }, { wch: 18 }, { wch: 18 }]
    const border = {
      top: { style: 'thin', color: { rgb: '808080' } },
      bottom: { style: 'thin', color: { rgb: '808080' } },
      left: { style: 'thin', color: { rgb: '808080' } },
      right: { style: 'thin', color: { rgb: '808080' } }
    }
    const rpNum = '"Rp" #,##0;[Red]-"Rp" #,##0;"-"'
    for (let r = 0; r <= R; r++) {
      for (let c = 0; c < 8; c++) {
        if (c === 3) continue // 间隔列不留样式
        const ref = XLSX.utils.encode_cell({ r, c })
        if (!ws[ref]) ws[ref] = { t: 's', v: '' }
        const cell = ws[ref]
        if (r === 0) {
          cell.s = { font: { bold: true, sz: 11, color: { rgb: 'FFFFFF' } }, fill: { patternType: 'solid', fgColor: { rgb: '7B86E8' } }, alignment: { horizontal: 'center', vertical: 'center' }, border }
        } else if (c <= 2) {
          cell.s = {
            font: { sz: 10, color: { rgb: '000000' } },
            fill: { patternType: 'solid', fgColor: { rgb: 'FFFFFF' } },
            alignment: { horizontal: c === 2 ? 'center' : 'left', vertical: 'center', wrapText: c === 1 },
            border
          }
        } else {
          const i = r - 1
          if (i === 12 && c >= 6) {
            cell.s = { font: { bold: true, sz: 11, color: { rgb: 'C00000' } }, fill: { patternType: 'solid', fgColor: { rgb: 'EE82EE' } }, alignment: { horizontal: 'center', vertical: 'center' }, border }
          } else if (i === 13) {
            cell.s = { font: { bold: true, sz: 11, color: { rgb: '000000' } }, fill: { patternType: 'solid', fgColor: { rgb: 'FFFFFF' } }, alignment: { horizontal: c === 4 ? 'center' : 'right', vertical: 'center' }, border }
            if (c >= 5) cell.z = rpNum
          } else {
            cell.s = { font: { sz: 10, color: { rgb: '000000' } }, fill: { patternType: 'solid', fgColor: { rgb: 'FFFFFF' } }, alignment: { horizontal: c === 4 ? 'center' : 'right', vertical: 'center' }, border }
            if (c >= 5) cell.z = rpNum
          }
        }
      }
    }

    const projLabel = exportProjLabel()
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, t('收入汇总'))
    // 看板档导出＝同款版式数据表 + 三张看板图快照（xlsx-js-style 不支持图片，写完后 exceljs 回读追加图块）
    const xbuf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' })
    const ejMod: any = await import('exceljs')
    const ExcelJS = ejMod.default ?? ejMod
    const wb2 = new ExcelJS.Workbook()
    await wb2.xlsx.load(xbuf)
    const ws2 = wb2.worksheets[0]
    const monthNames = Array.from({ length: 12 }, (_, i) => t(`${i + 1}月`))
    const receivedSums = monthlyReceived.value.map(v => Number(v) || 0)
    const actualSums = monthlyActual.value.map(v => Number(v) || 0)
    const cumOf = (arr: number[]) => { let a = 0; return arr.map(v => (a += v)) }
    const axisBase = {
      axisLine: { show: false }, axisTick: { show: false },
      splitLine: { lineStyle: { color: '#E4E9F2', type: 'dashed' } },
      axisLabel: { formatter: rpAxis, color: '#8A94A6', fontSize: 10.5 }
    }
    let nr = R + 3 // 数据表末行 R+1，留一空行再起图块
    nr = appendChartBlock(wb2, ws2, nr, `${t('月度收入节奏')} · ${projLabel} · ${year.value}年`, 8, chartSnapshot({
      legend: { top: 0, right: 10, icon: 'roundRect', itemWidth: 14, itemHeight: 4, textStyle: { fontSize: 12, color: '#5A6A85' } },
      grid: { left: 110, right: 28, top: 44, bottom: 34 },
      xAxis: { type: 'category', boundaryGap: true, data: monthNames, axisLine: { lineStyle: { color: '#D7E0EA' } }, axisTick: { show: false }, axisLabel: { color: '#64748B', fontSize: 11 } },
      yAxis: { type: 'value', ...axisBase },
      series: [
        { name: t('总收入'), type: 'bar', barGap: '12%', barWidth: '30%', data: actualSums, itemStyle: { color: '#2563EB', borderRadius: [3, 3, 0, 0] }, markLine: avgMarkLine(grandActual.value / 12, '#2563EB', t('月均')) },
        { name: t('回款'), type: 'bar', barWidth: '30%', data: receivedSums, itemStyle: { color: '#16A34A', borderRadius: [3, 3, 0, 0] } }
      ]
    }, 1200, 360), 1200, 360)
    nr = appendChartBlock(wb2, ws2, nr, `${t('累计回款走势')} · ${projLabel} · ${year.value}年`, 8, chartSnapshot({
      ...baseLineOption(monthNames, '#16A34A', false),
      series: [
        lineSeries(t('回款'), '#16A34A', cumOf(receivedSums), { symbolSize: 6, lineStyle: { width: 3, color: '#16A34A' }, areaStyle: { color: areaGrad('#16A34A') } }),
        lineSeries(t('总收入'), '#2563EB', cumOf(actualSums))
      ]
    }, 1200, 300), 1200, 300)
    nr = appendChartBlock(wb2, ws2, nr, `${t('设备构成')} · ${totalUnits.value}${t('台')} · ${projLabel}`, 8, chartSnapshot({
      title: { text: `${totalUnits.value}${t('台')}`, subtext: t('总台数'), left: '36%', top: 'middle', textAlign: 'center', textStyle: { fontSize: 22, fontWeight: 700, color: '#0F2440' }, subtextStyle: { fontSize: 11, color: '#8A94A6' } },
      legend: { orient: 'vertical', right: 10, top: 16, bottom: 16, icon: 'circle', itemWidth: 10, itemHeight: 10, itemGap: 8, textStyle: { fontSize: 11, color: '#5A6A85' } },
      series: [{
        type: 'pie', radius: ['46%', '72%'], center: ['36%', '50%'],
        data: typeMix.value.map(m => ({ name: `${m.label} ${m.count}${t('台')}`, value: m.count, itemStyle: { color: m.color } })),
        label: { show: false }, emphasis: { label: { show: false } },
        itemStyle: { borderColor: '#ffffff', borderWidth: 2 }
      }]
    }, 1200, 460), 1200, 460)
    const buf2 = await wb2.xlsx.writeBuffer()
    const blob = new Blob([buf2], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `${t('收入图表')}_${year.value}_${projLabel.replace(/[\\/:*?"<>|]/g, '_')}.xlsx`
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 10000)
    ElMessage.success(t('已导出 {n} 条数据', { n: 12 }))
  } catch (e: any) {
    ElMessage.error(t('导出 Excel 失败：') + (e?.message || e))
  } finally {
    exporting.value = false
  }
}

// ---------- 折线图档导出：Excel 内嵌月度折线图快照 + 总收入/回款/未回款×月数据表 ----------
const exportProjLabel = () => projectId.value
  ? (projectOptions.value.find(p => p.id === projectId.value)?.project_name || String(projectId.value))
  : t('全部项目')

async function exportChartsExcel() {
  if (!chart) { renderCharts(); await nextTick() }
  const chartEl = chartRef.value
  if (!chart || !chartEl) { ElMessage.warning(t('暂无可导出的数据')); return }
  const mod: any = await import('exceljs')
  const ExcelJS = mod.default ?? mod
  const wb = new ExcelJS.Workbook()
  const projLabel = exportProjLabel()
  const monthHeaders = Array.from({ length: 12 }, (_, i) => `${i + 1}月(Rp)`)
  const border = {
    top: { style: 'thin', color: { argb: 'FF000000' } },
    bottom: { style: 'thin', color: { argb: 'FF000000' } },
    left: { style: 'thin', color: { argb: 'FF000000' } },
    right: { style: 'thin', color: { argb: 'FF000000' } }
  }
  const paint = (cell: any, s: any) => { cell.font = s.font; cell.fill = s.fill; cell.alignment = s.alignment; cell.border = s.border }
  const headerStyle = {
    font: { bold: true, size: 11, color: { argb: 'FFFFFFFF' } },
    fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF10B5A5' } },
    alignment: { horizontal: 'center', vertical: 'middle' }, border
  }
  const bodyStyle = (fill: string, bold = false) => ({
    font: { size: 10, color: { argb: 'FF000000' }, bold },
    fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF' + fill } },
    alignment: { horizontal: 'right', vertical: 'middle' }, border
  })
  const numFmt = '#,##0;-#,##0;"-"'
  // 标题行 + 图表快照：图片占用行按默认行高 20px 折算，返回数据起始行号
  const addTitleAndChart = (ws: any, title: string, cols: number, chart: echarts.ECharts, el: HTMLElement) => {
    ws.mergeCells(1, 1, 1, cols)
    const tc = ws.getCell(1, 1)
    tc.value = title
    tc.font = { bold: true, size: 14, color: { argb: 'FF0958D9' } }
    tc.alignment = { vertical: 'middle' }
    ws.getRow(1).height = 26
    const url = chart.getDataURL({ type: 'png', pixelRatio: 2, backgroundColor: '#ffffff' })
    const imgId = wb.addImage({ base64: url, extension: 'png' })
    const occupied = Math.ceil(el.clientHeight / 20)
    ws.addImage(imgId, { tl: { col: 0, row: 1 }, ext: { width: el.clientWidth, height: el.clientHeight } })
    for (let r = 2; r <= 1 + occupied; r++) ws.getRow(r).height = 15 // 15pt ≈ 20px，与图片占位对齐
    return 3 + occupied // 图片后留一空行再放数据表
  }

  // sheet1 月度收入：折线图快照 + 总收入/回款/未回款×12 月数据（与折线图同口径）
  const ws1 = wb.addWorksheet(t('月度收入'))
  const start1 = addTitleAndChart(ws1, `${t('月度收入')} · ${projLabel} · ${year.value}年`, 14, chart, chartEl)
  ws1.columns = [{ width: 16 }, ...Array.from({ length: 12 }, () => ({ width: 14 })), { width: 16 }]
  const h1 = ws1.getRow(start1)
  h1.values = [t('口径'), ...monthHeaders, `${t('合计')}(Rp)`]
  h1.height = 22
  h1.eachCell((c: any) => paint(c, headerStyle))
  const actualSums = monthlyActual.value.map(v => Number(v) || 0)
  const receivedSums = monthlyReceived.value.map(v => Number(v) || 0)
  const metrics = [
    { label: t('总收入'), fill: 'DDEBF7', sums: actualSums },
    { label: t('回款'), fill: 'E2EFDA', sums: receivedSums },
    { label: t('未回款'), fill: 'FFF2CC', sums: actualSums.map((v, i) => v - receivedSums[i]) }
  ]
  metrics.forEach((m, i) => {
    const row = ws1.getRow(start1 + 1 + i)
    row.values = [m.label, ...m.sums.map(v => Math.round(v)), Math.round(m.sums.reduce((a, b) => a + b, 0))]
    row.height = 18
    row.eachCell((cell: any, col: number) => {
      paint(cell, col === 1
        ? { ...bodyStyle(m.fill, true), alignment: { horizontal: 'left', vertical: 'middle' } }
        : bodyStyle(MONTH_COLORS[col - 2] || 'FFFFFF'))
      if (col >= 2) cell.numFmt = numFmt
    })
  })

  const buf = await wb.xlsx.writeBuffer()
  const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = `${t('收入折线图')}_${year.value}_${projLabel.replace(/[\\/:*?"<>|]/g, '_')}.xlsx`
  a.click()
  // 延迟释放 blob：大文件下载读取需要时间，过早 revoke 会导致下载中断
  setTimeout(() => URL.revokeObjectURL(a.href), 10000)
  ElMessage.success(t('图表与数据已导出'))
}

// ---------- 图表：月度收入折线图（总收入/回款双线 + 月均虚线 + 峰谷直标，整行单图） ----------
const chartRef = ref<HTMLElement>()
let chart: echarts.ECharts | null = null

function renderCharts() {
  const monthNames = Array.from({ length: 12 }, (_, i) => t(`${i + 1}月`))
  if (chartRef.value?.clientWidth && chartRef.value.clientHeight) {
    if (!chart) chart = echarts.init(chartRef.value)
    else if (chart.getWidth() !== chartRef.value.clientWidth || chart.getHeight() !== chartRef.value.clientHeight) chart.resize()
    const narrow = chartRef.value.clientWidth < 480
    chart.setOption({
      ...baseLineOption(monthNames, '#2563EB', narrow),
      series: [
        lineSeries(t('总收入'), '#2563EB', monthlyActual.value.map(Number), {
          symbolSize: 6,
          lineStyle: { width: 3, color: '#2563EB' },
          areaStyle: { color: areaGrad('#2563EB') },
          markLine: avgMarkLine(grandActual.value / 12, '#2563EB', t('月均')),
          markPoint: peakMarkPoints()
        }),
        lineSeries(t('回款'), '#16A34A', monthlyReceived.value.map(Number))
      ]
    }, true)
  }
}

onMounted(() => {
  init()
  observeCharts()
})
onBeforeUnmount(() => {
  chartRo?.disconnect()
  chart?.dispose()
  chart = null
})

watch([monthlyActual, monthlyReceived, locale], renderCharts, { flush: 'post' })
// 同页路由 query 变化（浏览器前进/后退携带不同年份/项目）：重新选中并加载
watch(() => route.query, () => {
  if (props.embedded) return
  applyRouteQuery()
  loadData()
})
// 嵌入模式：父组件共享筛选（年份/项目）变化时同步重载（收支汇总合并页）
watch(() => [props.initialYear, props.initialProjectId] as const, ([y, p]) => {
  if (!props.embedded) return
  if (y && y !== year.value) {
    year.value = y
    if (!yearOptions.value.includes(y)) yearOptions.value = [...yearOptions.value, y].sort((a, b) => b - a)
  }
  const np = p || 0
  if (np !== projectId.value) projectId.value = np
  loadData()
})
// 图表容器尺寸监听：容器从隐藏到可见/视口变化时自动 resize，避免 0 尺寸实例留白
let chartRo: ResizeObserver | null = null
const observeCharts = () => {
  if (chartRo || typeof ResizeObserver === 'undefined') return
  chartRo = new ResizeObserver(entries => {
    for (const entry of entries) {
      const { width, height } = entry.contentRect
      if (!width || !height) continue
      if (entry.target === mixLegend.value) {
        // 图例在环图旁按可用宽高排整行，剩余类型可以翻页查看。
        mixColumns.value = width >= 350 ? 2 : 1
        mixSize.value = mixColumns.value * Math.max(1, Math.floor(height / 29))
      } else {
        renderCharts()
      }
    }
  })
  if (chartRef.value) chartRo.observe(chartRef.value)
  if (mixLegend.value) chartRo.observe(mixLegend.value)
}

// 合并页模式：工具栏上移到父级 Summary 单行，暴露刷新/导出/视图状态供父级控件驱动
defineExpose({ refresh: loadData, exportExcel: handleExport, activeView, exporting })
</script>

<style scoped>
/* 数字专用窄体（DejaVu Sans Condensed Bold 子集，仅数字与千分位符号，3.7KB）：
   保证完整千分位数字在窄列内不截断，且任何环境字形宽度一致 */
@font-face {
  font-family: 'HE Num Condensed';
  src: url('../assets/fonts/num-condensed-bold.woff2') format('woff2');
  font-weight: 600 700;
  font-style: normal;
  font-display: swap;
}

.income-summary {
  flex-direction: column;
  padding: 0;
}

.filter-card {
  margin-bottom: 16px;
}

.filter-card :deep(.el-card__body) {
  padding: 14px 16px;
}

.filter-row {
  display: flex;
  align-items: center;
  gap: 16px;
  flex-wrap: wrap;
}

.filter-form {
  flex: 1;
  min-width: 0;
}

.filter-form :deep(.el-form-item) {
  margin-bottom: 0;
}

/* 视图切换器：与筛选同行的双档滑块，滑动 + 换色反馈当前视图 */
.view-switch {
  position: relative;
  display: grid;
  grid-template-columns: 1fr 1fr;
  flex: none;
  padding: 3px;
  border: 1px solid #D7E0EA;
  border-radius: 10px;
  background: #EDF2F7;
  box-shadow: inset 0 1px 2px rgba(9, 30, 66, 0.06);
}

.view-switch-thumb {
  position: absolute;
  top: 3px;
  bottom: 3px;
  left: 3px;
  width: calc(50% - 3px);
  border-radius: 8px;
  background: linear-gradient(135deg, #10B5A5, #0C8F84);
  box-shadow: 0 2px 6px rgba(16, 181, 165, 0.35);
  transition: transform 0.28s cubic-bezier(0.4, 0, 0.2, 1), background 0.28s, box-shadow 0.28s;
}

.view-switch-thumb.is-charts {
  transform: translateX(100%);
  background: linear-gradient(135deg, #1677FF, #0958D9);
  box-shadow: 0 2px 6px rgba(22, 119, 255, 0.35);
}

.view-switch-item {
  position: relative;
  z-index: 1;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 7px 18px;
  border: 0;
  background: transparent;
  border-radius: 8px;
  font-family: inherit;
  font-size: 13px;
  font-weight: 600;
  color: #5A6A85;
  cursor: pointer;
  transition: color 0.2s;
}

.view-switch-item:hover {
  color: #0958D9;
}

.view-switch-item.active,
.view-switch-item.active:hover {
  color: #ffffff;
}

.view-switch-item:focus-visible {
  outline: 2px solid #1677FF;
  outline-offset: 2px;
}

.view-switch-item .el-icon {
  font-size: 15px;
}

@media (max-width: 768px) {
  .view-switch {
    width: 100%;
  }
}

.chart-card {
  margin-bottom: 16px;
}

.chart-card :deep(.el-card__body) {
  padding: 12px 16px 8px;
}

.chart-head {
  display: flex;
  align-items: baseline;
  gap: 10px;
  margin-bottom: 4px;
}

.chart-title {
  font-size: 15px;
  font-weight: 700;
  color: #0958D9;
  border-left: 3px solid #10B5A5;
  padding-left: 8px;
}

.chart-sub {
  font-size: 12px;
  color: var(--color-text-secondary, #5A6A85);
}

.chart-box {
  width: 100%;
}

/* 折线图容器：桌面 430px，窄屏压缩高度避免单图占满整屏 */
.chart-box--line {
  height: 430px;
}

@media (max-width: 640px) {
  .chart-box--line {
    height: 320px;
  }
}

.income-board {
  --ink: #1b334d;
  --muted: #60768e;
  --rule: #dfe8f1;
  --blue: #4a7bc9;
  --teal: #209780;
  --gap: clamp(9px, 1.25vh, 16px);
  --pad: clamp(12px, 1.1vw, 22px);
  display: flex;
  flex-direction: column;
  flex: 1;
  container-type: inline-size;
  color: var(--ink);
  font-variant-numeric: tabular-nums;
}
.income-board :deep(.el-card__body) {
  display: flex;
  flex-direction: column;
  gap: var(--gap);
  flex: 1;
  padding: var(--gap) var(--pad);
}
.report-band, .report-title, .report-meta, .panel-head, .legend, .cum-head {
  display: flex;
  align-items: center;
  gap: 10px;
}
.report-band { justify-content: space-between; flex-wrap: wrap; }
.report-title { gap: 7px; font-size: 16px; font-weight: 700; }
.report-title .el-icon, .report-year { color: var(--blue); }
.report-year { font-size: 13px; background: #edf3fd; padding: 2px 7px; border-radius: 5px; }
.report-meta, .panel-hint, .cum-sub { font-size: 12px; color: var(--muted); }
.meta-chip {
  max-width: 32cqw;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  color: var(--ink);
  font-weight: 600;
  border-right: 1px solid #ccd7e3;
  padding-right: 10px;
}

.kpi-band {
  display: grid;
  grid-template-columns: 1fr 1fr .76fr;
  background: #f6f9fc;
  border: 1px solid var(--rule);
  border-radius: 10px;
  padding-block: var(--gap);
}
.kpi-tile {
  display: flex;
  align-items: center;
  gap: 14px;
  padding-inline: clamp(12px, 2cqw, 32px);
  min-width: 0;
}
.kpi-tile + .kpi-tile { border-left: 1px solid #dbe5ef; }
.kpi-ico {
  display: grid;
  place-items: center;
  background: var(--tcs);
  color: var(--tc);
  width: 34px;
  height: 34px;
  flex: none;
  border-radius: 10px;
}
.kpi-main { flex: 1; min-width: 0; }
.kpi-label { color: #435b74; font-size: 13px; line-height: 18px; font-weight: 600; }
.kpi-info {
  display: inline-block;
  width: 12px;
  margin-left: 5px;
  border: 1px solid #97a9bc;
  border-radius: 50%;
  text-align: center;
  font: 11px/12px Arial, sans-serif;
  color: var(--muted);
  cursor: help;
}
.kpi-num {
  font: 700 clamp(18px, 1.95cqw, 27px)/1.34 Arial, sans-serif;
  color: var(--ink);
  overflow-wrap: anywhere;
  margin: 2px 0;
}
.received .kpi-num { color: #118675; }
.kpi-num.neg { color: #c65454; }
.kpi-sub { font-size: 12px; line-height: 17px; color: var(--muted); }
.rate .kpi-main { display: grid; grid-template-columns: auto 1fr; column-gap: 14px; align-items: center; }
.rate .kpi-label, .rate .kpi-sub { grid-column: 1 / -1; }
.kpi-track { grid-area: 2 / 2; height: 7px; border-radius: 5px; background: #dee7f3; }
.kpi-track i { display: block; height: 100%; background: var(--teal); border-radius: inherit; }

/* 设备分组独占右栏，月度图和设备构成共用左栏。 */
.viz-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 45%;
  grid-template-rows: minmax(218px, 1fr) clamp(146px, 21vh, 255px);
  gap: var(--gap) 12px;
  flex: 1;
}
.group-panel { grid-column: 2; grid-row: 1 / 3; }
.viz-grid.groups-only { grid-template: 1fr / 1fr; }
.groups-only .group-panel { grid-area: 1 / 1; }
.viz-panel {
  min-width: 0;
  display: flex;
  flex-direction: column;
  border: 1px solid var(--rule);
  border-radius: 10px;
  padding: 12px var(--pad);
  container-type: inline-size;
}
.panel-head { flex-wrap: wrap; gap: 5px 14px; min-height: 24px; }
.panel-title { font-size: 15px; font-weight: 700; }
.panel-hint { margin-left: auto; }
.legend { gap: 5px; color: #526983; font-size: 12px; }
.dot { flex: none; width: 9px; height: 9px; border-radius: 3px; }
.d-actual { background: var(--blue); }
.d-received { background: var(--teal); }
.avg-key::before { content: ''; width: 15px; border-top: 1px dashed #6684ab; }

/* 月均线与柱条共用零点，月份标签放在绘图区外。 */
.m-chart {
  position: relative;
  margin: clamp(14px, 2vh, 26px) 0 30px 45px;
  flex: 1;
  min-height: 88px;
}
.m-grid, .m-cols { position: absolute; inset: 0; }
.grid-line, .avg-line {
  position: absolute;
  inset-inline: 0;
  border-top: 1px dashed var(--rule);
}
.grid-line:last-child { border-top-style: solid; border-color: #c5d3e0; }
.grid-line span {
  position: absolute;
  left: -45px;
  width: 37px;
  top: -8px;
  text-align: right;
  font: 11px/16px Arial, sans-serif;
  color: var(--muted);
}
.avg-line { border-color: #6684ab; z-index: 1; pointer-events: none; }
.m-cols { display: grid; grid-template-columns: repeat(12, minmax(0, 1fr)); }
.m-col { position: relative; border-radius: 5px; }
.m-col.is-drill { cursor: pointer; }
.m-col:hover, .m-col:focus-visible { background: #4479bb0d; }
.m-bars { height: 100%; display: flex; align-items: flex-end; justify-content: center; gap: 2px; }
.bar { width: min(31%, 24px); border-radius: 3px 3px 0 0; }
.bar-actual { background: linear-gradient(#6695db, var(--blue)); }
.bar-received { background: linear-gradient(#43b7a3, var(--teal)); }
.bar.is-neg { background: #d16a6a; }
.m-label {
  position: absolute;
  top: calc(100% + 5px);
  inset-inline: 0;
  text-align: center;
  font-size: 12px;
  line-height: 17px;
  white-space: nowrap;
  color: #536c84;
}
.m-col.is-now .m-label { font-weight: 700; color: #275fa8; }
.m-tip {
  display: none;
  position: absolute;
  left: 50%;
  bottom: calc(100% + 8px);
  transform: translateX(-50%);
  z-index: 3;
  flex-direction: column;
  gap: 5px;
  width: max-content;
  padding: 10px 14px;
  border-radius: 8px;
  color: white;
  background: #203750;
  box-shadow: 0 6px 18px #172e4726;
  font-size: 12px;
  pointer-events: none;
}
.m-tip span { display: flex; align-items: center; gap: 6px; }
.tip-gap { color: #cbdef4; }
.m-col:hover .m-tip, .m-col:focus-visible .m-tip { display: flex; }
.m-col:nth-child(-n+4) .m-tip { left: 0; transform: none; }
.m-col:nth-child(n+9) .m-tip { left: auto; right: 0; transform: none; }
.cum-strip { border-top: 1px solid var(--rule); padding-top: 8px; }
.cum-head { flex-wrap: wrap; gap: 4px 10px; font-size: 13px; font-weight: 600; }
.cum-val { color: #118675; font: 700 14px Arial, sans-serif; }
.cum-sub { margin-left: auto; font-weight: 400; }
.cum-svg {
  display: block;
  width: calc(100% - 45px);
  margin: 4px 0 0 45px;
  height: clamp(34px, 5vh, 80px);
}
.cum-area { fill: #2197801a; }
.cum-line-received, .cum-line-actual { fill: none; stroke-width: 2; vector-effect: non-scaling-stroke; }
.cum-line-received { stroke: var(--teal); }
.cum-line-actual { stroke: var(--blue); stroke-dasharray: 4 3; stroke-width: 1.5; }

/* 环图保留全部类型，右侧图例分页联动设备清单。 */
.mix-panel { padding-block: 8px; }
.mix-panel .panel-hint { margin-left: 0; }
.mix-panel .el-pagination { margin-left: auto; }
.mix-page { font: 12px Arial, sans-serif; color: var(--muted); }
.mix-body { display: flex; align-items: center; gap: 3%; min-height: 0; flex: 1; }
.donut-wrap { position: relative; height: 100%; aspect-ratio: 1; max-width: 35%; }
.donut { width: 100%; height: 100%; display: block; transform: rotate(-90deg); }
.donut-track, .donut-seg { fill: none; stroke-width: 16; }
.donut-track { stroke: #edf1f7; }
.donut-seg { cursor: pointer; transition: stroke-width .15s; }
.donut-seg.is-hot { stroke-width: 22; }
.donut-center {
  position: absolute;
  inset: 0;
  display: flex;
  gap: 2px;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  pointer-events: none;
  font-size: 11px;
  color: var(--muted);
}
.donut-center b { font: 700 clamp(17px, 2.3vh, 26px) Arial, sans-serif; color: var(--ink); }
.mix-legend {
  display: grid;
  flex: 1;
  min-width: 0;
  height: 100%;
  grid-template-columns: repeat(var(--columns), minmax(0, 1fr));
  column-gap: 10px;
  grid-auto-rows: minmax(29px, 36px);
  align-content: center;
  contain: size;
}
.mix-row {
  display: flex;
  align-items: center;
  gap: 6px;
  border: none;
  background: none;
  border-radius: 6px;
  color: #37526d;
  padding: 0 6px;
  font-size: 13px;
  cursor: pointer;
}
.mix-name { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; margin-right: auto; }
.mix-row b { white-space: nowrap; color: var(--ink); }
.mix-pct { min-width: 32px; text-align: right; font-size: 12px; color: var(--muted); }
.mix-row:hover, .mix-row.is-hot, .mix-row[aria-pressed="true"] { background: #eaf3fe; color: #295cac; }

@media (max-height: 750px) {
  .income-board { --gap: 7px; }
  .month-panel { padding-block: 8px; }
  .m-chart { min-height: 80px; margin-block: 12px 26px; }
  .viz-grid { grid-template-rows: minmax(208px, 1fr) 140px; }
  .cum-strip { padding-top: 5px; }
}
@container (max-width: 1100px) {
  .translated .rate .kpi-ico, .translated .meta-note { display: none; }
  .translated .meta-chip { padding-right: 0; border: 0; }
  .translated .rate .kpi-sub { font-size: 11px; }
}
@container (max-width: 570px) {
  .translated .cum-sub, .translated .month-panel .panel-hint { display: none; }
}
@container (max-width: 1000px) {
  .kpi-ico { display: none; }
  .viz-panel { padding-inline: 10px; }
  .viz-grid { grid-template-columns: minmax(0, 1fr) 46%; }
  .kpi-num { font-size: 2.1cqw; }
}
@container (max-width: 800px) {
  .translated .rate .kpi-sub, .translated .cum-val { display: none; }
  .translated .month-panel { padding-block: 8px; }
  .translated .m-chart { margin-block: 10px 26px; min-height: 76px; }
  .translated .mix-panel { padding-block: 5px; }
}
@container (max-width: 730px) {
  .viz-grid { grid-template-columns: 1fr; grid-template-rows: auto minmax(270px, 1fr) 165px; }
  .group-panel { grid-area: 1 / 1; min-height: 390px; }
  .group-panel.expanded { min-height: 65vh; }
  .meta-note, .kpi-ico { display: none; }
  .meta-chip { padding-right: 0; border: 0; }
  .kpi-band { grid-template-columns: 1fr 1fr; row-gap: 10px; }
  .kpi-num { font-size: clamp(14px, 3cqw, 18px); }
  .kpi-tile.rate { grid-column: 1 / -1; border-left: none; }
  .rate .kpi-main { grid-template-columns: auto auto 1fr; }
  .rate .kpi-label, .rate .kpi-track { grid-area: auto; }
  .rate .kpi-sub { display: none; }
}
@container (max-width: 480px) {
  .month-panel .panel-hint, .cum-sub { display: none; }
  .legend { font-size: 11px; }
  .panel-head { column-gap: 8px; }
  .m-label { font-size: 10px; }
  .mix-panel .panel-hint { display: none; }
}
@container (max-width: 325px) {
  .m-col:nth-child(odd) .m-label, .avg-key { display: none; }
  .m-tip { padding: 6px; font-size: 10px; }
}
/* 下钻弹窗数值格：单行不折行；墨蓝加粗窄体；完整千分位数字不截断 */
.num-cell {
  display: block;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  color: #0F2440;
  font-weight: 600;
  font-size: 11px;
  font-family: 'HE Num Condensed', Arial, 'Liberation Sans', 'Helvetica Neue', sans-serif;
}

.detail-meta {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  margin-bottom: 8px;
  color: var(--color-text-secondary, #5A6A85);
  font-size: 13px;
}

.zero-text {
  color: rgba(0, 0, 0, 0.65);
}

.gap-warn {
  color: #B45309;
  font-weight: 600;
}

</style>