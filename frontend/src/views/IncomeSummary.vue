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

    <!-- 视图页：汇总表 / 图表页（柱状图+折线图同屏）；头部隐藏，由筛选行切换器驱动 -->
    <el-tabs v-model="activeView" class="view-tabs view-tabs--headless">
      <el-tab-pane name="table">
        <!-- 收入汇总双表横排：左=设备名称/规格/数量；右=月份/总收入/回款/未回款 + 回款率 + 合计；无数据月份留空 -->
        <el-card ref="tableCardRef" shadow="never" class="table-card">
          <!-- 报告头：标题+年份+口径 chips；指标带：年度关键指标三卡（回款率带进度条） -->
          <div class="report-band">
            <div class="report-title"><span class="report-bar"></span>{{ $t('收入汇总') }}<span class="report-year">{{ year }}</span></div>
            <div class="report-meta">
              <span class="meta-chip">{{ scopeLabel }}</span>
              <span class="meta-note">{{ $t('收入为开票确认口径，回款为实际收款') }}</span>
            </div>
          </div>
          <div class="kpi-band">
            <div
              v-for="(k, i) in kpiTiles"
              :key="k.key"
              class="kpi-tile"
              :style="{ '--tc': k.color, '--tcs': k.soft, animationDelay: `${i * 70}ms` }"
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
          <div class="viz-grid" v-loading="loading">
            <!-- 月度收入节奏：总收入/回款双柱 + 月均虚线 + 悬停明细 + 点击下钻；底部累计走势 -->
            <section class="viz-panel month-panel">
              <div class="panel-head">
                <span class="panel-title">{{ $t('月度收入节奏') }}</span>
                <span class="legend"><i class="dot d-actual"></i>{{ $t('总收入') }}</span>
                <span class="legend"><i class="dot d-received"></i>{{ $t('回款') }}</span>
                <span class="panel-hint">{{ $t('点击柱条查看当月明细') }}</span>
              </div>
              <div class="m-chart">
                <div class="m-grid">
                  <div v-for="tk in axisTicks" :key="tk.pct" class="grid-line" :style="{ bottom: tk.pct + '%' }"><span>{{ tk.label }}</span></div>
                </div>
                <div v-if="chartMax > 0" class="avg-line" :style="{ bottom: avgPct + '%' }"><span>{{ $t('月均') }} {{ fmtCompact(grandActual / 12) }}</span></div>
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
                    <span class="m-label">{{ b.label }}</span>
                  </div>
                </div>
              </div>
              <div class="cum-strip">
                <div class="cum-head">
                  <span class="cum-title">{{ $t('累计回款走势') }}</span>
                  <span class="cum-val">{{ fmtRp(receivedTotal) }}</span>
                  <span class="cum-sub">{{ $t('总收入') }} {{ fmtRp(grandActual) }}</span>
                </div>
                <svg class="cum-svg" viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden="true">
                  <path :d="cumActualPath" class="cum-line-actual" />
                  <path :d="cumReceivedArea" class="cum-area" />
                  <path :d="cumReceivedPath" class="cum-line-received" />
                </svg>
              </div>
            </section>
            <!-- 设备构成：类型台数占比环图（悬停联动中心读数）+ 分组清单 -->
            <aside class="viz-panel mix-panel">
              <div class="panel-head">
                <span class="panel-title">{{ $t('设备构成') }}</span>
                <span class="panel-hint">{{ $t('按台数占比') }}</span>
              </div>
              <div class="donut-wrap">
                <svg viewBox="0 0 140 140" class="donut" aria-hidden="true">
                  <circle class="donut-track" cx="70" cy="70" r="54" />
                  <circle
                    v-for="s in donutSegs"
                    :key="s.key"
                    class="donut-seg"
                    :class="{ 'is-hot': hoverType === s.key }"
                    cx="70" cy="70" r="54"
                    :stroke="s.color"
                    :stroke-dasharray="s.dash"
                    :stroke-dashoffset="s.offset"
                    @mouseenter="hoverType = s.key"
                    @mouseleave="hoverType = ''"
                  />
                </svg>
                <div class="donut-center">
                  <template v-if="hoverMix">
                    <b :style="{ color: hoverMix.color }">{{ hoverMix.count }}{{ $t('台') }}</b>
                    <span>{{ hoverMix.label }} · {{ hoverMix.pct }}%</span>
                  </template>
                  <template v-else>
                    <b>{{ totalUnits }}{{ $t('台') }}</b>
                    <span>{{ $t('总台数') }}</span>
                  </template>
                </div>
              </div>
              <div class="mix-legend">
                <div
                  v-for="s in typeMix"
                  :key="s.key"
                  class="mix-row"
                  :class="{ 'is-hot': hoverType === s.key }"
                  @mouseenter="hoverType = s.key"
                  @mouseleave="hoverType = ''"
                >
                  <i class="dot" :style="{ background: s.color }"></i>
                  <span class="mix-name">{{ s.label }}</span>
                  <span class="mix-bar"><i :style="{ width: s.pct + '%', background: s.color }"></i></span>
                  <span class="mix-count">{{ s.count }}{{ $t('台') }}</span>
                  <span class="mix-pct">{{ s.pct }}%</span>
                </div>
              </div>
              <div class="group-head"><span>{{ $t('设备分组') }}</span><span class="group-n">{{ equipGroups.length }}</span></div>
              <div class="group-list">
                <div v-for="(g, i) in equipGroups" :key="i" class="group-row">
                  <span class="eq-name">{{ $t(g.type_name) }}</span>
                  <span class="spec-cell" :title="g.model || '-'">{{ g.model || '-' }}</span>
                  <span class="qty-cell">{{ g.count }}{{ $t('台') }}</span>
                </div>
                <div v-if="!equipGroups.length" class="empty-note">{{ $t('暂无数据') }}</div>
              </div>
            </aside>
          </div>
        </el-card>
      </el-tab-pane>
      <el-tab-pane name="charts">
        <!-- 图表页：月度收入折线图整行展示（总收入/回款双线 + 月均虚线 + 峰谷直标） -->
        <el-row :gutter="16">
          <el-col :span="24">
            <el-card shadow="never" class="chart-card">
              <div class="chart-head">
                <span class="chart-title">{{ $t('月度收入') }}</span>
                <span class="chart-sub">{{ $t('总收入与回款逐月走势') }}</span>
              </div>
              <div ref="chartRef" class="chart-box chart-box--line"></div>
            </el-card>
          </el-col>
        </el-row>
      </el-tab-pane>
    </el-tabs>

    <!-- 下钻弹窗：月份柱条点击 → 该月全部收入记录（确认收入/回款/未回款） -->
    <el-dialog v-model="monthVisible" append-to-body :title="monthTitle" width="860px" top="6vh">
      <div class="detail-meta">
        <span>{{ $t('收入为开票确认口径，回款为实际收款') }}</span>
        <span>{{ $t('共 {n} 条', { n: monthRows.length }) }}</span>
        <span>{{ $t('总收入') }}(Rp): <b>{{ formatMoney(monthTotal) }}</b></span>
        <span>{{ $t('回款') }}(Rp): <b>{{ formatMoney(monthReceivedTotal) }}</b></span>
      </div>
      <el-table stripe :data="monthRows" border size="small" max-height="460" show-summary :summary-method="getMonthSummaries" :empty-text="$t('暂无数据')">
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
      </el-table>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { useI18n } from 'vue-i18n'
const { t } = useI18n()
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

// 视图标签页：table=汇总表；charts=柱状图+折线图同屏
const activeView = ref<'table' | 'charts'>('table')

// 看板卡片 ref：合并页域切换隐藏→可见时供 ResizeObserver 触发图表 resize
const tableCardRef = ref<any>()

// 设备类型高饱和色板（12 色循环，看板设备构成环图/清单用）
const TYPE_CHART_COLORS = ['#7F8C9B', '#F2C230', '#F08C2E', '#4E96D9', '#9B7EDE', '#70AD47', '#ED7D31', '#5B9BD5', '#BF9000', '#4472C4', '#A9D18E', '#FF66CC']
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
const typeIdx = (key: string) => (typeIndexMap.value.get(key) ?? 0) % 12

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

// 左表设备分组（类型+规格计数）与右表指标
const equipGroups = ref<any[]>([])
const monthlyActual = ref<number[]>(new Array(12).fill(0))
const monthlyReceived = ref<number[]>(new Array(12).fill(0))
const recordsByMonth = ref<any[][]>(Array.from({ length: 12 }, () => []))
const receivedTotal = ref(0)

const grandActual = computed(() => monthlyActual.value.reduce((a, b) => a + (Number(b) || 0), 0))
// 回款率 = 实际收款 / 总收入；总收入为 0 时显示 '-'
const rateText = computed(() => grandActual.value > 0 ? `${Math.round((receivedTotal.value / grandActual.value) * 100)}%` : '-')
const ratePct = computed(() => grandActual.value > 0 ? Math.max(0, Math.min(100, Math.round((receivedTotal.value / grandActual.value) * 100))) : 0)
// 报告头 scope chip 与指标带：年度关键指标三卡（金额卡带月均副行，回款卡带进度条）
const scopeLabel = computed(() => projectId.value
  ? (projectOptions.value.find(p => p.id === projectId.value)?.project_name || `#${projectId.value}`)
  : t('全部项目'))
const maxReceived = computed(() => Math.max(0, ...monthlyReceived.value.map(v => Math.abs(Number(v) || 0))))
const maxActual = computed(() => Math.max(0, ...monthlyActual.value.map(v => Math.abs(Number(v) || 0))))
// 单元格量级条：占该列年度峰值的百分比（最小 2% 保证可见）
const barPct = (v: number, max: number) => (max > 0 ? Math.max(2, Math.round((Math.abs(Number(v) || 0) / max) * 100)) : 0)
const kpiTiles = computed(() => [
  { key: 'actual', label: t('总收入'), text: fmtRp(grandActual.value), title: formatMoney(grandActual.value), neg: grandActual.value < 0, sub: `${t('月均')} ${fmtRp(grandActual.value / 12)}`, bar: null, color: '#2563EB', soft: '#EFF4FF', icon: Coin, tip: t('开票审批确认的收入金额，按归属月份归集') },
  { key: 'received', label: t('实际收款'), text: fmtRp(receivedTotal.value), title: formatMoney(receivedTotal.value), neg: receivedTotal.value < 0, sub: `${t('回款率')} ${rateText.value}`, bar: ratePct.value, color: '#16A34A', soft: '#F0FDF4', icon: Wallet, tip: t('回款为收入明细的实际收款金额，按归属月份归集') },
  { key: 'rate', label: t('回款率'), text: rateText.value, title: `${formatMoney(receivedTotal.value)} / ${formatMoney(grandActual.value)}`, neg: false, sub: `${t('实际收款')} / ${t('总收入')}`, bar: ratePct.value, color: '#BE123C', soft: '#FFF1F2', icon: Odometer }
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
const axisTicks = computed(() => [100, 75, 50, 25, 0].map(p => ({ pct: p, label: fmtCompact(chartMax.value * p / 100) })))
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
// 累计走势 SVG 路径：x 均布 12 点，y 按累计峰值归一（viewBox 100×30）
const cumSeries = computed(() => {
  const run = (arr: number[]) => { let s = 0; return arr.map(v => (s += Number(v) || 0)) }
  const cr = run(monthlyReceived.value)
  const ca = run(monthlyActual.value)
  const max = Math.max(cr[11] || 0, ca[11] || 0, 1)
  const pt = (arr: number[]) => arr.map((v, i) => `${(i / 11 * 100).toFixed(2)},${(29 - (v / max) * 27).toFixed(2)}`)
  const line = (arr: number[]) => `M${pt(arr).join(' L')}`
  return {
    receivedPath: line(cr),
    receivedArea: `${line(cr)} L100,30 L0,30 Z`,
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
    .map(([key, count]) => ({ key, label: t(key), count, pct: Math.round((count / total) * 100), color: TYPE_CHART_COLORS[typeIdx(key)] }))
    .sort((a, b) => b.count - a.count)
})
const hoverType = ref('')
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
  if (chartRef.value) {
    chart = chart || echarts.init(chartRef.value)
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

let resizeTimer: ReturnType<typeof setTimeout> | null = null
const onResize = () => {
  if (resizeTimer) clearTimeout(resizeTimer)
  resizeTimer = setTimeout(() => {
    renderCharts()
    chart?.resize()
  }, 150)
}

onMounted(() => {
  init().then(() => nextTick(() => { renderCharts(); observeCharts() }))
  window.addEventListener('resize', onResize)
})
onBeforeUnmount(() => {
  window.removeEventListener('resize', onResize)
  chartRo?.disconnect(); chartRo = null
  chart?.dispose(); chart = null
})

// 全量数据变化后重绘图表
watch([monthlyActual, monthlyReceived], () => nextTick(renderCharts))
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
// 切换视图标签：图表页首次挂载后初始化/重绘并 resize（隐藏容器尺寸为 0）
watch(activeView, () => nextTick(() => {
  if (activeView.value === 'charts') renderCharts()
  chart?.resize()
  // 过渡动画等布局晚稳定时再补一次 resize，保证任何时机切到图表都有图
  requestAnimationFrame(() => { chart?.resize() })
}))
// 图表容器尺寸监听：容器从隐藏到可见/视口变化时自动 resize，避免 0 尺寸实例留白
let chartRo: ResizeObserver | null = null
const observeCharts = () => {
  if (chartRo || typeof ResizeObserver === 'undefined') return
  chartRo = new ResizeObserver(() => { chart?.resize() })
  if (chartRef.value) chartRo.observe(chartRef.value)
  // 合并页域切换隐藏→可见时看板卡片尺寸 0→实际，触发图表 resize
  const cardEl = tableCardRef.value?.$el as HTMLElement | undefined
  if (cardEl) chartRo.observe(cardEl)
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

/* 视图页头部隐藏：切换由筛选行切换器驱动，保留 pane 懒挂载/保活生命周期 */
.view-tabs--headless :deep(.el-tabs__header) {
  display: none;
}

/* 看板卡片内边距 */
.table-card :deep(.el-card__body) {
  padding: 16px;
}

.table-card {
  position: relative;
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

/* ===== 收入看板：月度节奏双柱图 + 累计走势 + 设备构成环图 ===== */
.viz-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 330px;
  gap: 12px;
  align-items: stretch;
}

.viz-panel {
  display: flex;
  flex-direction: column;
  min-width: 0;
  padding: 14px 16px;
  border: 1px solid #E4E9F2;
  border-radius: 12px;
  background: linear-gradient(170deg, #ffffff 60%, #F7FAFF);
  box-shadow: 0 1px 2px rgba(15, 36, 64, 0.04);
}

.panel-head {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
  margin-bottom: 10px;
}

.panel-title {
  padding-left: 8px;
  border-left: 3px solid #2563EB;
  font-size: 13px;
  font-weight: 700;
  line-height: 1.2;
  color: #0F2440;
  letter-spacing: 0.01em;
}

.legend {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 11px;
  font-weight: 600;
  color: #64748B;
}

.dot {
  display: inline-block;
  flex: none;
  width: 8px;
  height: 8px;
  border-radius: 3px;
}

.d-received { background: #16A34A; }
.d-actual { background: #2563EB; }

.panel-hint {
  margin-left: auto;
  padding: 2px 8px;
  border: 1px dashed #DCE5F5;
  border-radius: 999px;
  background: #F8FAFC;
  font-size: 10.5px;
  color: #8A94A6;
}

/* 月度双柱图：共用刻度网格 + 月均虚线 + 悬停明细卡；绘图区底部留月份标签带 */
.m-chart {
  position: relative;
  height: 252px;
  margin: 6px 4px 0 40px;
}

.m-grid,
.avg-line,
.m-cols {
  position: absolute;
  left: 0;
  right: 0;
  top: 0;
  bottom: 22px;
}

.grid-line {
  position: absolute;
  left: 0;
  right: 0;
  border-top: 1px dashed #E4E9F2;
}

.grid-line span {
  position: absolute;
  left: -40px;
  top: -7px;
  width: 34px;
  text-align: right;
  font-size: 9.5px;
  color: #8A94A6;
  font-family: 'HE Num Condensed', Arial, sans-serif;
}

.avg-line {
  border-top: 2px dashed rgba(37, 99, 235, 0.4);
  z-index: 2;
  pointer-events: none;
}

.avg-line span {
  position: absolute;
  right: 0;
  top: -19px;
  padding: 1px 6px;
  border: 1px solid #DCE5F5;
  border-radius: 999px;
  background: #EFF4FF;
  font-size: 9.5px;
  font-weight: 700;
  color: #1E40AF;
  font-family: 'HE Num Condensed', Arial, sans-serif;
}

.m-cols {
  display: grid;
  /* minmax(0,1fr)：禁止柱条 min-content 撑宽网格导致窄屏末月溢出面板 */
  grid-template-columns: repeat(12, minmax(0, 1fr));
  gap: 4px;
}

.m-col {
  position: relative;
  border-radius: 8px 8px 0 0;
  outline: none;
  transition: background 0.15s;
}

.m-col.is-drill { cursor: pointer; }

.m-col:hover,
.m-col:focus-visible { background: rgba(37, 99, 235, 0.06); }

.m-col.is-now .m-label { color: #1E40AF; }

.m-col.is-now .m-label::after {
  content: '';
  display: block;
  width: 4px;
  height: 4px;
  border-radius: 50%;
  background: #2563EB;
  margin: 1px auto 0;
}

.m-bars {
  height: 100%;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  gap: 3px;
}

.bar {
  width: 13px;
  max-width: 38%;
  border-radius: 4px 4px 0 0;
  transition: height 0.6s cubic-bezier(0.2, 0.7, 0.3, 1), filter 0.15s;
}

.bar-actual { background: linear-gradient(180deg, #60A5FA, #2563EB); }
.bar-actual.is-neg { background: linear-gradient(180deg, #F87171, #C00000); }
.bar-received { background: linear-gradient(180deg, #4ADE80, #16A34A); }
.bar-received.is-neg { background: linear-gradient(180deg, #F87171, #C00000); }
.m-col:hover .bar { filter: brightness(1.08); }

.m-label {
  position: absolute;
  top: 100%;
  left: 0;
  right: 0;
  margin-top: 6px;
  text-align: center;
  font-size: 10.5px;
  font-weight: 600;
  color: #64748B;
  font-family: 'HE Num Condensed', Arial, sans-serif;
}

/* 悬停明细卡：深墨蓝底白字，边缘列自动收边防溢出 */
.m-tip {
  position: absolute;
  bottom: calc(100% + 6px);
  left: 50%;
  transform: translateX(-50%) translateY(4px);
  z-index: 6;
  display: flex;
  flex-direction: column;
  gap: 3px;
  width: max-content;
  max-width: 220px;
  padding: 8px 10px;
  border-radius: 8px;
  background: #0F2440;
  box-shadow: 0 8px 20px rgba(15, 36, 64, 0.28);
  font-size: 10.5px;
  color: #E2E8F0;
  opacity: 0;
  visibility: hidden;
  pointer-events: none;
  transition: opacity 0.15s, transform 0.15s, visibility 0.15s;
}

.m-tip b { font-size: 11px; color: #ffffff; }
.m-tip span { display: flex; align-items: center; gap: 6px; white-space: nowrap; }
.m-tip .tip-gap { padding-top: 3px; border-top: 1px dashed rgba(226, 232, 240, 0.3); color: #93C5FD; }

.m-col:hover .m-tip,
.m-col:focus-visible .m-tip {
  opacity: 1;
  visibility: visible;
  transform: translateX(-50%) translateY(0);
}

.m-col:nth-child(-n+2) .m-tip { left: 0; transform: translateY(4px); }
.m-col:nth-child(-n+2):hover .m-tip,
.m-col:nth-child(-n+2):focus-visible .m-tip { transform: translateY(0); }
.m-col:nth-child(n+11) .m-tip { left: auto; right: 0; transform: translateY(4px); }
.m-col:nth-child(n+11):hover .m-tip,
.m-col:nth-child(n+11):focus-visible .m-tip { transform: translateY(0); }

/* 累计走势带：已结算面积 + 总收入虚线对照 */
.cum-strip {
  margin-top: 14px;
  padding-top: 10px;
  border-top: 1px solid #E4E9F2;
}

.cum-head {
  display: flex;
  align-items: baseline;
  gap: 10px;
  margin-bottom: 4px;
}

.cum-title { font-size: 11px; font-weight: 700; color: #33415C; }
.cum-val { font-size: 14px; font-weight: 700; color: #0D9488; font-family: 'HE Num Condensed', Arial, sans-serif; }
.cum-sub { margin-left: auto; font-size: 10.5px; color: #8A94A6; font-family: 'HE Num Condensed', Arial, sans-serif; }

.cum-svg { display: block; width: 100%; height: 56px; }
.cum-area { fill: rgba(22, 163, 74, 0.14); }
.cum-line-received { fill: none; stroke: #16A34A; stroke-width: 1.6; vector-effect: non-scaling-stroke; }
.cum-line-actual { fill: none; stroke: #2563EB; stroke-width: 1.2; stroke-dasharray: 4 3; opacity: 0.75; vector-effect: non-scaling-stroke; }

@media (max-width: 1100px) {
  .viz-grid { grid-template-columns: 1fr; }
}

@media (max-width: 640px) {
  .m-chart { height: 210px; margin-left: 30px; }
  .grid-line span { left: -30px; width: 26px; font-size: 8.5px; }
  .bar { width: 6px; }
  .m-bars { gap: 2px; }
  /* 窄屏列宽 ~19px：月份标签缩字号禁换行；累计头改换行布局防竖排单字 */
  .m-label { font-size: 8px; white-space: nowrap; }
  /* 窄屏隔月标轴（偶数月可见）：12 个标签在 ~19px 列宽下必然粘连 */
  .m-col:nth-child(odd) .m-label { visibility: hidden; }
  .cum-head { flex-wrap: wrap; row-gap: 2px; }
  .cum-title,
  .cum-val { flex: none; }
  .cum-sub { margin-left: 0; flex-basis: 100%; }
  .m-tip { display: none; }
  .panel-hint { display: none; }
}

/* ===== 报告头 + 指标带：年度财报版式，蓝色主调 ===== */
.report-band {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  margin-bottom: 12px;
}

.report-title {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: 15px;
  font-weight: 700;
  color: #0F2440;
  letter-spacing: 0.01em;
}

.report-bar {
  width: 4px;
  height: 16px;
  border-radius: 2px;
  background: linear-gradient(180deg, #2563EB, #0D9488);
}

.report-year {
  padding: 1px 8px;
  border-radius: 999px;
  background: #EFF4FF;
  color: #1E40AF;
  font-size: 11px;
  font-weight: 700;
  font-family: 'HE Num Condensed', Arial, sans-serif;
}

.report-meta {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.meta-chip {
  padding: 2px 10px;
  border: 1px solid #DCE5F5;
  border-radius: 999px;
  background: #F8FAFC;
  color: #33415C;
  font-size: 11px;
  font-weight: 600;
}

.meta-note {
  color: #8A94A6;
  font-size: 11px;
}

.kpi-band {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 12px;
  margin-bottom: 14px;
}

.kpi-tile {
  display: flex;
  gap: 10px;
  align-items: flex-start;
  padding: 12px 14px;
  border: 1px solid #E4E9F2;
  border-radius: 12px;
  background: linear-gradient(160deg, #ffffff 55%, var(--tcs));
  box-shadow: 0 1px 2px rgba(15, 36, 64, 0.04);
  transition: transform 0.2s, box-shadow 0.2s, border-color 0.2s;
  animation: kpiIn 0.45s cubic-bezier(0.2, 0.7, 0.3, 1) both;
}

.kpi-tile:hover {
  transform: translateY(-2px);
  border-color: var(--tc);
  box-shadow: 0 8px 20px rgba(15, 36, 64, 0.1);
}

@keyframes kpiIn {
  from { opacity: 0; transform: translateY(8px); }
  to { opacity: 1; transform: translateY(0); }
}

.kpi-ico {
  flex: none;
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  border-radius: 9px;
  background: var(--tcs);
  color: var(--tc);
}

.kpi-main {
  flex: 1;
  min-width: 0;
}

.kpi-label {
  font-size: 11px;
  font-weight: 600;
  color: #64748B;
  letter-spacing: 0.02em;
}

.kpi-num {
  margin-top: 2px;
  font-size: 19px;
  font-weight: 700;
  line-height: 1.15;
  color: #0F2440;
  font-family: 'HE Num Condensed', Arial, 'Liberation Sans', 'Helvetica Neue', sans-serif;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.kpi-num.neg {
  color: #C00000;
}

.kpi-sub {
  margin-top: 2px;
  font-size: 10.5px;
  color: #8A94A6;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.kpi-label-txt {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  cursor: help;
}

.kpi-info {
  display: inline-grid;
  place-items: center;
  width: 12px;
  height: 12px;
  border-radius: 50%;
  border: 1px solid currentColor;
  font-size: 9px;
  font-style: normal;
  line-height: 1;
  opacity: 0.7;
}

.kpi-track {
  margin-top: 6px;
  height: 4px;
  border-radius: 2px;
  background: #EDF1F7;
  overflow: hidden;
}

.kpi-track i {
  display: block;
  height: 100%;
  border-radius: 2px;
  background: var(--tc);
  transition: width 0.6s cubic-bezier(0.2, 0.7, 0.3, 1);
}

@media (max-width: 1100px) {
  .kpi-band { grid-template-columns: repeat(3, 1fr); }
}

/* 窄屏单列：必须置于 1100 双列规则之后，否则同优先级被覆盖导致第二列裁切 */
@media (max-width: 640px) {
  .kpi-band { grid-template-columns: 1fr; }
}

/* ===== 设备构成环图：悬停分段加粗 + 中心读数联动 ===== */
.donut-wrap {
  position: relative;
  width: 150px;
  margin: 2px auto 8px;
}

.donut {
  display: block;
  width: 150px;
  height: 150px;
  transform: rotate(-90deg);
}

.donut-track { fill: none; stroke: #EDF1F7; stroke-width: 16; }

.donut-seg {
  fill: none;
  stroke-width: 16;
  cursor: pointer;
  transition: stroke-width 0.2s, opacity 0.2s;
}

.donut-seg.is-hot { stroke-width: 21; }
.donut:hover .donut-seg:not(.is-hot) { opacity: 0.45; }

.donut-center {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
  padding: 0 26px;
  text-align: center;
  pointer-events: none;
}

.donut-center b {
  font-size: 19px;
  font-weight: 700;
  line-height: 1.1;
  color: #0F2440;
  font-family: 'HE Num Condensed', Arial, sans-serif;
}

.donut-center span { font-size: 10px; line-height: 1.3; color: #8A94A6; }

/* 类型图例：色点 + 名称 + 占比条 + 台数 + 百分比，与环图悬停联动 */
.mix-legend {
  display: flex;
  flex-direction: column;
  gap: 4px;
  max-height: 132px;
  overflow-y: auto;
  padding-right: 4px;
}

.mix-row {
  display: grid;
  grid-template-columns: 10px minmax(0, 1fr) 56px 40px 34px;
  align-items: center;
  gap: 6px;
  padding: 3px 6px;
  border-radius: 6px;
  font-size: 11px;
  transition: background 0.15s;
}

.mix-row.is-hot,
.mix-row:hover { background: #EFF4FF; }

.mix-name {
  color: #33415C;
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.mix-bar { height: 4px; border-radius: 2px; background: #EDF1F7; overflow: hidden; }
.mix-bar i { display: block; height: 100%; border-radius: 2px; transition: width 0.6s cubic-bezier(0.2, 0.7, 0.3, 1); }
.mix-count { text-align: right; color: #0F2440; font-weight: 700; font-family: 'HE Num Condensed', Arial, sans-serif; }
.mix-pct { text-align: right; color: #8A94A6; font-family: 'HE Num Condensed', Arial, sans-serif; }

/* 设备分组清单：名称/规格/数量胶囊，窄列 ellipsis + title 全量 */
.group-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin: 12px 0 6px;
  padding-top: 10px;
  border-top: 1px solid #E4E9F2;
  font-size: 11.5px;
  font-weight: 700;
  color: #33415C;
}

.group-n {
  padding: 0 8px;
  border-radius: 999px;
  background: #EFF4FF;
  color: #1E40AF;
  font-size: 10.5px;
  font-weight: 700;
  line-height: 16px;
  font-family: 'HE Num Condensed', Arial, sans-serif;
}

.group-list {
  flex: 1;
  min-height: 120px;
  max-height: 220px;
  overflow-y: auto;
}

.group-row {
  display: grid;
  grid-template-columns: 82px minmax(0, 1fr) 52px;
  text-align: center;
  border: 1px solid var(--table-grid-color);
  transition: background 0.15s;
}
.group-row + .group-row { border-top: none; }
.group-row:nth-child(even) { background: #fafafa; }
.group-row > span { line-height: 20px; padding: 4px; }
.group-row > span + span { border-left: 1px solid var(--table-grid-color); }

.group-row:hover { background: #F1F5FD; }

.empty-note { padding: 16px; text-align: center; color: #8A94A6; font-size: 11px; }

/* 分组清单三列：名称加粗墨蓝 / 规格灰字 / 数量蓝字 */
.eq-name {
  font-size: 11px;
  font-weight: 600;
  color: #0F2440;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.spec-cell {
  font-size: 10px;
  color: #64748B;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.qty-cell {
  background: #EFF4FF;
  color: #1E40AF;
  font-size: 10px;
  font-weight: 700;
  line-height: 15px;
  font-family: 'HE Num Condensed', Arial, sans-serif;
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

/* 月份格链接：点状下划线提示可点击；hover 实线下划线 + 主色透底反馈 */
.cell-link {
  display: block;
  color: inherit;
  text-decoration: underline dotted rgba(37, 99, 235, 0.45);
  text-underline-offset: 3px;
  cursor: pointer;
  border-radius: 3px;
  transition: background 0.15s;
}

.cell-link:hover {
  text-decoration: underline solid rgba(30, 64, 175, 0.85);
  background: rgba(37, 99, 235, 0.08);
}

.cell-link:focus-visible {
  outline: 2px solid #0958D9;
  outline-offset: -2px;
}

.eq-code {
  font-size: 10px;
  font-weight: 600;
  line-height: 1.3;
  color: #000000;
  word-break: break-word;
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

/* 看板滚动区纳入自身视觉语言：蓝色圆角滑块 + 浅轨 + hover 加深 */
.mix-legend,
.group-list {
  scrollbar-width: thin;
  scrollbar-color: rgba(37, 99, 235, 0.45) #EDF1F7;
}

.mix-legend::-webkit-scrollbar,
.group-list::-webkit-scrollbar { width: 6px; }

.mix-legend::-webkit-scrollbar-track,
.group-list::-webkit-scrollbar-track { background: #EDF1F7; border-radius: 3px; }

.mix-legend::-webkit-scrollbar-thumb,
.group-list::-webkit-scrollbar-thumb { background: rgba(37, 99, 235, 0.45); border-radius: 3px; }

.mix-legend::-webkit-scrollbar-thumb:hover,
.group-list::-webkit-scrollbar-thumb:hover { background: rgba(37, 99, 235, 0.75); }
</style>