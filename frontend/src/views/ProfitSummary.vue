<template>
  <div class="profit-summary">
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
            <el-icon><Histogram /></el-icon>{{ $t('盈利图表') }}
          </button>
          <button
            type="button"
            role="tab"
            :aria-selected="activeView === 'charts'"
            class="view-switch-item"
            :class="{ active: activeView === 'charts' }"
            @click="activeView = 'charts'"
          >
            <el-icon><TrendCharts /></el-icon>{{ $t('盈利折线图') }}
          </button>
        </div>
      </div>
    </el-card>

    <el-card shadow="never" class="profit-report" v-loading="loading">
      <div class="report-band">
        <div class="report-title"><el-icon :size="17"><TrendCharts /></el-icon>{{ $t('盈利汇总') }}<span class="report-year">{{ year }}</span></div>
        <div class="report-meta">
          <span class="meta-chip" :title="scopeLabel">{{ scopeLabel }}</span>
          <span class="meta-note">{{ $t('盈利为收入减折旧分摊与直接支出') }}</span>
        </div>
      </div>
      <div class="kpi-band">
        <div
          v-for="k in kpiTiles"
          :key="k.key"
          class="kpi-tile" :class="k.key"
          :style="{ '--tc': k.color, '--tcs': k.soft }"
        >
          <div class="kpi-ico"><el-icon :size="16"><component :is="k.icon" /></el-icon></div>
          <div class="kpi-main">
            <div class="kpi-label">{{ k.label }}</div>
            <div class="kpi-num" :class="{ neg: k.neg }" :title="k.title">{{ k.text }}</div>
            <div class="kpi-sub">{{ k.sub }}</div>
            <div v-if="k.bar !== null" class="kpi-track"><i :style="{ width: k.bar + '%' }"></i></div>
          </div>
        </div>
      </div>
      <div v-show="activeView === 'table'" class="viz-grid">
        <!-- 月度盈亏全景：利润 diverging 柱（零轴上下红绿）/ 收支对比双柱可切；柱顶直标 + 悬停明细 + 点击下钻 -->
        <section class="viz-panel pnl-panel">
          <div class="panel-head">
            <span class="panel-title">{{ $t('月度盈亏全景') }}</span>
            <div class="mode-switch" role="tablist" :aria-label="$t('视图切换')">
              <button type="button" role="tab" :aria-selected="pnlMode === 'profit'" class="mode-item" :class="{ active: pnlMode === 'profit' }" @click="pnlMode = 'profit'">{{ $t('利润') }}</button>
              <button type="button" role="tab" :aria-selected="pnlMode === 'compare'" class="mode-item" :class="{ active: pnlMode === 'compare' }" @click="pnlMode = 'compare'">{{ $t('收支对比') }}</button>
            </div>
            <span v-if="pnlMode === 'profit'" class="legend"><i class="dot d-pos"></i>{{ $t('盈利') }}<i class="dot d-neg"></i>{{ $t('亏损') }}</span>
            <span v-else class="legend"><i class="dot d-inc"></i>{{ $t('收入') }}<i class="dot d-cost"></i>{{ $t('支出') }}</span>
            <span class="panel-hint">{{ $t('点击柱条查看当月明细') }}</span>
          </div>
          <div class="p-chart">
            <div class="m-grid">
              <div v-for="tk in pnlTicks" :key="tk.pct" class="grid-line" :class="{ 'zero-line': tk.value === 0 }" :style="{ bottom: tk.pct + '%' }"><span>{{ tk.label }}</span></div>
            </div>
            <div class="p-cols">
              <div
                v-for="b in pnlBars"
                :key="b.month"
                class="p-col"
                :data-month="b.month"
                tabindex="0"
                role="button"
                :aria-label="`${b.label} · ${$t('利润')} ${fmtRp(b.profit)}`"
                @click="openMonthDetail(b.month)"
                @keyup.enter="openMonthDetail(b.month)"
                @keydown.space.prevent="openMonthDetail(b.month)"
              >
                <div class="m-tip">
                  <b>{{ b.label }}</b>
                  <span><i class="dot d-inc"></i>{{ $t('收入') }}：{{ fmtRp(b.income) }}</span>
                  <span><i class="dot d-cost"></i>{{ $t('支出') }}：{{ fmtRp(b.cost) }}</span>
                  <span :class="{ 'tip-neg': b.profit < 0 }"><i class="dot" :class="b.profit < 0 ? 'd-neg' : 'd-pos'"></i>{{ $t('利润') }}：{{ fmtRp(b.profit) }}</span>
                </div>
                <div class="p-bars">
                  <template v-if="pnlMode === 'profit'">
                    <i v-if="b.profit" class="bar bar-profit" :class="{ 'is-neg': b.profit < 0 }" :style="b.barStyle"></i>
                    <span class="p-val" :class="{ 'neg-text': b.profit < 0, 'is-zero': !b.profit }" :style="b.valStyle">{{ fmtCompact(b.profit) }}</span>
                  </template>
                  <template v-else>
                    <i v-if="b.income" class="bar bar-inc" :style="b.incomeStyle"></i>
                    <i v-if="b.cost" class="bar bar-cost" :style="b.costStyle"></i>
                  </template>
                </div>
                <span class="m-label" :class="{ 'neg-text': pnlMode === 'profit' && b.profit < 0 }">{{ b.label }}</span>
              </div>
            </div>
          </div>
          <div class="cum-strip">
            <div class="cum-head">
              <span class="cum-title">{{ $t('累计利润走势') }}</span>
              <span class="cum-val" :class="{ 'neg-text': grandProfit < 0 }">{{ fmtRp(grandProfit) }}</span>
              <span class="cum-sub">{{ $t('单位：Rp') }}</span>
            </div>
            <svg class="cum-svg" viewBox="0 0 120 30" preserveAspectRatio="none" aria-hidden="true">
              <line x1="0" x2="120" :y1="cumZeroY" :y2="cumZeroY" class="cum-zero" />
              <path :d="cumProfitArea" class="cum-area" :class="{ 'is-neg': grandProfit < 0 }" />
              <path :d="cumProfitPath" class="cum-line" :class="{ 'is-neg': grandProfit < 0 }" />
            </svg>
          </div>
        </section>
        <!-- 资金口径：四指标栈 + 成本结构（折旧非现金 vs 直接支出） -->
        <aside class="viz-panel cash-panel">
          <div class="panel-head">
            <span class="panel-title">{{ $t('资金口径') }}</span>
            <span class="panel-hint">{{ $t('单位：Rp') }}</span>
          </div>
          <div class="stat-stack">
            <div v-for="s in cashStats" :key="s.key" class="cash-row" :style="{ '--tc': s.color, '--tcs': s.soft }">
              <div class="stat-ico"><el-icon :size="15"><component :is="s.icon" /></el-icon></div>
              <div class="stat-main">
                <span class="stat-label">{{ s.label }}</span>
                <span class="stat-sub">{{ s.sub }}</span>
              </div>
              <span class="stat-val" :class="{ neg: s.value < 0 }" :title="formatMoney(s.value)">{{ fmtRp(s.value) }}</span>
            </div>
          </div>
          <div class="group-head"><span>{{ $t('成本结构') }}</span><span class="group-n">{{ fmtCompact(grandCost) }}</span></div>
          <div class="cost-bar">
            <i class="seg-dep" :style="{ width: depPct + '%' }" :title="`${$t('折旧')} ${fmtRp(grandDepreciation)}`"></i>
            <i class="seg-direct" :style="{ width: directPct + '%' }" :title="`${$t('直接成本')} ${fmtRp(grandCost - grandDepreciation)}`"></i>
          </div>
          <div class="cost-legend">
            <span><i class="dot d-dep"></i>{{ $t('折旧') }} {{ depPct }}% <b>{{ fmtRp(grandDepreciation) }}</b></span>
            <span><i class="dot d-direct"></i>{{ $t('直接成本') }} {{ directPct }}% <b>{{ fmtRp(grandCost - grandDepreciation) }}</b></span>
          </div>
          <p class="cash-note">{{ $t('折旧为非现金支出') }}</p>
        </aside>
      </div>
      <div v-show="activeView === 'charts'" class="viz-panel chart-card">
        <div ref="chartRef" class="chart-box"></div>
      </div>
    </el-card>

    <!-- 下钻弹窗：利润月份格点击 → 该月全部设备收入/折旧/直接成本/盈利明细（数据已在矩阵行内，无需再请求） -->
    <el-dialog v-model="detailVisible" append-to-body class="profit-detail-dialog" :title="detailTitle" width="920px" top="6vh">
      <div class="detail-meta">
        <span>{{ $t('盈利为收入减折旧分摊与直接支出') }}</span>
        <span>{{ $t('收入') }}(Rp): <b>{{ formatMoney(detailTotals.income) }}</b></span>
        <span>{{ $t('支出') }}(Rp): <b>{{ formatMoney(detailTotals.cost) }}</b></span>
        <span>{{ $t('利润') }}(Rp): <b :class="{ 'neg-text': detailTotals.profit < 0 }">{{ formatMoney(detailTotals.profit) }}</b></span>
      </div>
      <AdaptiveTable stripe :data="detailRows" border size="small" max-height="460" show-summary :summary-method="getDetailSummaries" :empty-text="$t('暂无数据')">
        <el-table-column prop="code" :label="$t('设备')" width="120" fixed>
          <template #default="{ row }"><span class="eq-code" :title="`${row.code} ${row.name || ''}`">{{ row.code }}</span></template>
        </el-table-column>
        <el-table-column prop="type" :label="$t('设备类型')" width="110" fixed show-overflow-tooltip />
        <el-table-column prop="income" :label="`${$t('收入')}(Rp)`" min-width="120" align="right" header-align="center">
          <template #default="{ row }"><span :class="{ 'zero-text': !row.income }" class="num-cell" :title="formatMoney(row.income)">{{ row.income ? formatTotal(row.income) : '-' }}</span></template>
        </el-table-column>
        <el-table-column prop="depreciation" :label="`${$t('折旧')}(Rp)`" min-width="120" align="right" header-align="center">
          <template #default="{ row }"><span :class="{ 'zero-text': !row.depreciation }" class="num-cell" :title="formatMoney(row.depreciation)">{{ row.depreciation ? formatTotal(row.depreciation) : '-' }}</span></template>
        </el-table-column>
        <el-table-column prop="direct" :label="`${$t('直接成本')}(Rp)`" min-width="120" align="right" header-align="center">
          <template #default="{ row }"><span :class="{ 'zero-text': !row.direct }" class="num-cell" :title="formatMoney(row.direct)">{{ row.direct ? formatTotal(row.direct) : '-' }}</span></template>
        </el-table-column>
        <el-table-column prop="cost" :label="`${$t('总成本')}(Rp)`" min-width="120" align="right" header-align="center">
          <template #default="{ row }"><span :class="{ 'zero-text': !row.cost }" class="num-cell" :title="formatMoney(row.cost)">{{ row.cost ? formatTotal(row.cost) : '-' }}</span></template>
        </el-table-column>
        <el-table-column prop="profit" :label="`${$t('盈利')}(Rp)`" min-width="130" align="right" header-align="center">
          <template #default="{ row }">
            <span :class="{ 'zero-text': !row.profit, 'neg-text': row.profit < 0 }" class="num-cell" :title="formatMoney(row.profit)">{{ row.profit ? formatTotal(row.profit) : '-' }}</span>
          </template>
        </el-table-column>
      </AdaptiveTable>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import AdaptiveTable from '../components/AdaptiveTable.vue'
import { useI18n } from 'vue-i18n'
const { t, locale } = useI18n()
import { ref, computed, onMounted, onBeforeUnmount, nextTick, watch, h } from 'vue'
import { useRoute } from 'vue-router'
import { ElMessage } from 'element-plus'
import { Refresh, Download, Histogram, TrendCharts, Coin, Wallet, Odometer } from '@element-plus/icons-vue'
import { reportApi, projectApi } from '../api'
import * as echarts from 'echarts'
import { baseLineOption, peakMarkPoints, lineSeries, areaGrad, chartSnapshot, appendChartBlock, rpAxis } from '../utils/chartTheme'

const route = useRoute()
// 嵌入模式：作为收支汇总合并页的子视图复用，年份/项目由父组件传入，隐藏年份/项目筛选
const props = defineProps<{ embedded?: boolean; hideToolbar?: boolean; initialYear?: number; initialProjectId?: number }>()
const year = ref(props.initialYear || new Date().getFullYear())
const yearOptions = ref<number[]>([new Date().getFullYear()])
const projectId = ref(props.initialProjectId || 0) // 0 = 全部项目
const projectOptions = ref<any[]>([])
const loading = ref(false)

// 视图标签页：table=盈利看板；charts=月度与累计折线图
const activeView = ref<'table' | 'charts'>('table')

// 盈亏全景图模式：profit=利润 diverging 柱（零轴上下红绿）；compare=收入/支出对比双柱
const pnlMode = ref<'profit' | 'compare'>('profit')

// 导出工作表月份列填色色板（12 色）
const MONTH_COLORS = ['00B0A0', '92D050', 'FFFF00', 'F8CBAD', 'FF6600', 'EE82EE', 'B4C6E7', 'C6E0B4', 'A6A6A6', 'FFFF99', 'FF66FF', '00B0F0']

// 整数金额不带 .00（卢比无小数场景压缩列宽），有小数时保留两位
const formatMoney = (v: any) => {
  const n = Number(v) || 0
  return n.toLocaleString('zh-CN', { minimumFractionDigits: 0, maximumFractionDigits: 2 })
}
// 表格内一律完整千分位数字（不用 M/B 缩写）；小数取整显示，全精度由悬停 title 提供
const formatTotal = (v: any) => Math.round(Number(v) || 0).toLocaleString('zh-CN')
// 月度表金额带 Rp 前缀；负数前置 -Rp（红字由 neg-text 类控制）；零显示 '-'
const fmtRp = (v: any) => {
  const n = Number(v) || 0
  if (n === 0) return '-'
  return n < 0 ? `-Rp ${formatTotal(Math.abs(n))}` : `Rp ${formatTotal(n)}`
}

// 后端返回的设备×月收入矩阵行
const rawRows = ref<any[]>([])

// 全量展示行：翻译类型显示名 + 展开 m1..m12（图表/下钻/导出图表数据源）
const allRows = computed(() => {
  return rawRows.value.map(r => {
    const item: any = {
      type: t(r.type_name || '未分类'),
      _typeKey: r.type_name || '未分类',
      code: r.equipment_code,
      name: r.equipment_name,
      model: r.model,
      total: Number(r.total) || 0,
      _raw: r
    }
    for (let m = 1; m <= 12; m++) item[`m${m}`] = Number(r.monthly?.[m - 1]) || 0
    return item
  })
})

// 实际已收款（后端 income_records 回款金额合计，归属月份口径）
const receivedTotal = ref(0)

// 月度聚合：收入/支出/利润/折旧（与图表、API totals 同口径）
const monthSums = computed(() => {
  const sum = (key: string) => Array.from({ length: 12 }, (_, i) => rawRows.value.reduce((acc, r) => acc + (Number(r[key]?.[i]) || 0), 0))
  const income = sum('monthly_income')
  const cost = sum('monthly_cost')
  const depreciation = sum('monthly_depreciation')
  return { income, cost, depreciation, profit: income.map((v, i) => v - cost[i]) }
})
const grandIncome = computed(() => monthSums.value.income.reduce((a, b) => a + b, 0))
const grandCost = computed(() => monthSums.value.cost.reduce((a, b) => a + b, 0))
const grandProfit = computed(() => grandIncome.value - grandCost.value)
const grandDepreciation = computed(() => monthSums.value.depreciation.reduce((a, b) => a + b, 0))
// 浮动盈亏 = 实际已收款 - 实际支出；浮动盈亏(不含设备折旧) = 利润 + 折旧（折旧为非现金支出）
const floatProfit = computed(() => receivedTotal.value - grandCost.value)
const floatExDep = computed(() => grandProfit.value + grandDepreciation.value)

// 报告头 scope chip 与指标带：年度关键指标四卡（金额卡带月均副行，利润率卡带进度条）
const scopeLabel = computed(() => projectId.value
  ? (projectOptions.value.find(p => p.id === projectId.value)?.project_name || `#${projectId.value}`)
  : t('全部项目'))
const marginText = computed(() => grandIncome.value > 0 ? `${Math.round((grandProfit.value / grandIncome.value) * 100)}%` : '-')
const marginPct = computed(() => grandIncome.value > 0 ? Math.max(0, Math.min(100, Math.round((grandProfit.value / grandIncome.value) * 100))) : 0)
const kpiTiles = computed(() => [
  { key: 'income', label: t('总收入'), text: fmtRp(grandIncome.value), title: formatMoney(grandIncome.value), neg: grandIncome.value < 0, sub: `${t('月均')} ${fmtRp(grandIncome.value / 12)}`, bar: null, color: '#416EBA', soft: '#EFF4FF', icon: Coin },
  { key: 'cost', label: t('总支出'), text: fmtRp(grandCost.value), title: formatMoney(grandCost.value), neg: false, sub: `${t('月均')} ${fmtRp(grandCost.value / 12)}`, bar: null, color: '#AD7029', soft: '#FCF2E3', icon: Wallet },
  { key: 'profit', label: t('利润'), text: fmtRp(grandProfit.value), title: formatMoney(grandProfit.value), neg: grandProfit.value < 0, sub: `${t('月均')} ${fmtRp(grandProfit.value / 12)}`, bar: null, color: grandProfit.value < 0 ? '#C65454' : '#118675', soft: grandProfit.value < 0 ? '#FFF1F2' : '#E4F5F0', icon: TrendCharts },
  { key: 'margin', label: t('利润率'), text: marginText.value, title: `${formatMoney(grandProfit.value)} / ${formatMoney(grandIncome.value)}`, neg: grandProfit.value < 0, sub: `${t('利润')} / ${t('收入')}`, bar: marginPct.value, color: '#536CB0', soft: '#EAF0FD', icon: Odometer }
])

// 导出工作表右栏指标栈（原版式保留：每块合并 2 行，值/标签交替）
const kpiBlocks = computed(() => [
  { type: 'value', value: receivedTotal.value },
  { type: 'label', label: t('实际支出') },
  { type: 'value', value: grandCost.value },
  { type: 'label', label: t('浮动盈亏') },
  { type: 'value', value: floatProfit.value },
  { type: 'label', label: t('浮动盈亏(不含设备折旧)') }
])

// 月度数据行（导出成功消息计数用）
const monthRows = computed(() => Array.from({ length: 12 }, (_, i) => ({
  month: i + 1,
  income: monthSums.value.income[i],
  cost: monthSums.value.cost[i],
  profit: monthSums.value.profit[i]
})))

// ---------- 盈利看板：月度盈亏全景 + 累计利润走势 + 资金口径 ----------
// 轴刻度/柱顶直标金额缩略：十亿 B / 百万 M / 千 K（悬停明细卡仍给完整千分位）
const fmtCompact = (v: any) => {
  const n = Number(v) || 0
  const a = Math.abs(n)
  const s = n < 0 ? '-' : ''
  if (a >= 1e9) return `${s}${(a / 1e9).toFixed(1)}B`
  if (a >= 1e6) return `${s}${Number((a / 1e6).toFixed(a < 1e7 ? 1 : 0))}M`
  if (a >= 1e3) return `${s}${Number((a / 1e3).toFixed(a < 1e4 ? 1 : 0))}K`
  return `${s}${Number(a.toFixed(2))}`
}

// 两种柱图共用刻度。零线、金额和柱端都以同一绘图区为基准。
const pnlScale = computed(() => {
  const { profit, income, cost } = monthSums.value
  const values = pnlMode.value === 'profit' ? profit : [...income, ...cost]
  const low = Math.min(0, ...values)
  const high = Math.max(0, ...values)
  const rough = (high - low) / 4 || 1
  const unit = 10 ** Math.floor(Math.log10(rough))
  const step = ([1, 2, 2.5, 5, 10].find(n => n * unit >= rough) || 10) * unit
  const first = Math.floor(low / step)
  const last = high === low ? 1 : Math.ceil(high / step)
  const pct = (value: number) => (value / step - first) * 100 / (last - first)
  return { first, last, step, pct }
})
const pnlTicks = computed(() => {
  const { first, last, step, pct } = pnlScale.value
  return Array.from({ length: last - first + 1 }, (_, i) => {
    const value = (first + i) * step
    return { value, pct: pct(value), label: fmtCompact(value) }
  })
})
const pnlBars = computed(() => {
  const { pct } = pnlScale.value
  const bar = (value: number) => ({
    bottom: `${pct(Math.min(0, value))}%`,
    height: `${Math.abs(pct(value) - pct(0))}%`
  })
  return monthRows.value.map(row => ({
    ...row,
    label: t(`${row.month}月`),
    barStyle: bar(row.profit),
    valStyle: { bottom: `${pct(row.profit)}%` },
    incomeStyle: bar(row.income),
    costStyle: bar(row.cost)
  }))
})

// 累计利润走势 SVG（每月居中对齐上方柱条）：含 0 归一，面积闭合回零线，正绿负红
const cumProfitSeries = computed(() => {
  let acc = 0
  const vals = monthSums.value.profit.map(v => (acc += Number(v) || 0))
  const min = Math.min(0, ...vals)
  const max = Math.max(0, ...vals)
  const span = max - min || 1
  const y = (v: number) => 29 - ((v - min) / span) * 27
  const pts = vals.map((v, i) => `${i * 10 + 5},${y(v).toFixed(2)}`)
  const zeroY = y(0)
  return {
    line: `M${pts.join(' L')}`,
    area: `M5,${zeroY.toFixed(2)} L${pts.join(' L')} L115,${zeroY.toFixed(2)} Z`,
    zeroY
  }
})
const cumProfitPath = computed(() => cumProfitSeries.value.line)
const cumProfitArea = computed(() => cumProfitSeries.value.area)
const cumZeroY = computed(() => cumProfitSeries.value.zeroY)

// 资金口径四指标栈：实际已收款/实际支出/浮动盈亏/浮动盈亏(不含设备折旧)
const incRatePct = computed(() => grandIncome.value > 0 ? Math.round((receivedTotal.value / grandIncome.value) * 100) : 0)
const depPct = computed(() => grandCost.value > 0 ? Math.round((grandDepreciation.value / grandCost.value) * 100) : 0)
const directPct = computed(() => grandCost.value > 0 ? 100 - depPct.value : 0)
const cashStats = computed(() => [
  { key: 'received', label: t('实际已收款'), sub: `${t('回款率')} ${incRatePct.value}%`, value: receivedTotal.value, color: '#118675', soft: '#E4F5F0', icon: Wallet },
  { key: 'spent', label: t('实际支出'), sub: `${t('折旧')} + ${t('直接成本')}`, value: grandCost.value, color: '#AD7029', soft: '#FCF2E3', icon: Coin },
  { key: 'float', label: t('浮动盈亏'), sub: `${t('实际已收款')} − ${t('实际支出')}`, value: floatProfit.value, color: floatProfit.value < 0 ? '#C65454' : '#118675', soft: floatProfit.value < 0 ? '#FFF1F2' : '#E4F5F0', icon: TrendCharts },
  { key: 'exdep', label: t('浮动盈亏(不含设备折旧)'), sub: `${t('利润')} + ${t('折旧')}`, value: floatExDep.value, color: floatExDep.value < 0 ? '#C65454' : '#536CB0', soft: floatExDep.value < 0 ? '#FFF1F2' : '#FCF2E3', icon: Odometer }
])

// 加载收入汇总：单项目/全部项目（全部=所有子项目，排除母项目/平台，逐项目套计价公式）
const loadData = async () => {
  loading.value = true
  try {
    const params: any = { year: year.value }
    if (projectId.value) params.project_id = projectId.value
    const res: any = await reportApi.getProfitSummary(params)
    rawRows.value = res.data?.rows || []
    receivedTotal.value = Number(res.data?.totals?.received) || 0
  } catch (e) {
    console.error('加载盈利汇总失败', e)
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
    console.error('初始化盈利汇总失败', e)
  }
  await loadData()
}

// ---------- 导出 Excel（与页面同款版式：月份行 + 右侧指标栈合并块 + 底部合计行） ----------
const exporting = ref(false)

async function handleExport() {
  const rows = allRows.value
  if (!rows.length) { ElMessage.warning(t('暂无可导出的数据')); return }
  exporting.value = true
  try {
    // 导出跟随当前档：折线图档导出折线快照+数据，图表档（看板）导出看板图快照+同款版式月度表
    if (activeView.value === 'charts') {
      await exportChartsExcel()
      return
    }
    const mod: any = await import('xlsx-js-style')
    const XLSX = mod.default ?? mod
    const headers = [t('月份'), t('收入'), t('支出'), t('利润'), t('实际已收款')]
    const aoa: any[][] = [headers]
    const ms = monthSums.value
    for (let m = 0; m < 12; m++) {
      // 右侧指标栈：首行放值/标签，次行留空（与页面 rowspan=2 合并一致）
      const block = kpiBlocks.value[Math.floor(m / 2)]
      const kpiCell = m % 2 === 0 ? (block.type === 'label' ? block.label : Math.round(block.value)) : ''
      aoa.push([t(`${m + 1}月`), Math.round(ms.income[m]), Math.round(ms.cost[m]), Math.round(ms.profit[m]), kpiCell])
    }
    // 底部合计行（年度汇总口径）；右栏合计 = 浮动盈亏(不含设备折旧)
    aoa.push([t('合计'), Math.round(grandIncome.value), Math.round(grandCost.value), Math.round(grandProfit.value), Math.round(floatExDep.value)])
    const ws = XLSX.utils.aoa_to_sheet(aoa)

    // 右侧指标栈合并（每块 2 行，与页面一致）
    const merges: any[] = []
    for (let b = 0; b < 6; b++) merges.push({ s: { r: 1 + b * 2, c: 4 }, e: { r: 2 + b * 2, c: 4 } })
    ws['!merges'] = merges
    ws['!cols'] = [{ wch: 10 }, { wch: 20 }, { wch: 20 }, { wch: 20 }, { wch: 24 }]
    ws['!rows'] = [{ hpt: 22 }, ...Array.from({ length: 12 }, () => ({ hpt: 20 })), { hpt: 22 }]

    // 全边框：所有单元格四边黑色细边框（白色网格线在导出件中不可见）
    const border = {
      top: { style: 'thin', color: { rgb: '000000' } },
      bottom: { style: 'thin', color: { rgb: '000000' } },
      left: { style: 'thin', color: { rgb: '000000' } },
      right: { style: 'thin', color: { rgb: '000000' } }
    }
    const rpFmt = '"Rp" #,##0;[Red]-"Rp" #,##0;"-"'
    const last = aoa.length - 1
    for (let r = 0; r < aoa.length; r++) {
      for (let c = 0; c < headers.length; c++) {
        const ref = XLSX.utils.encode_cell({ r, c })
        if (!ws[ref]) ws[ref] = { t: 's', v: '' }
        const cell = ws[ref]
        if (r === 0) {
          cell.s = {
            font: { bold: true, sz: 11, color: { rgb: 'FFFFFF' } },
            fill: { patternType: 'solid', fgColor: { rgb: 'FFC000' } },
            alignment: { horizontal: 'center', vertical: 'center' },
            border
          }
        } else if (r === last) {
          cell.s = {
            font: { bold: true, sz: 10, color: { rgb: '0958D9' } },
            fill: { patternType: 'solid', fgColor: { rgb: 'E6F4FF' } },
            alignment: { horizontal: c === 0 ? 'center' : 'right', vertical: 'center' },
            border: { ...border, top: { style: 'medium', color: { rgb: '1677FF' } } }
          }
          if (c >= 1) cell.z = rpFmt
          if (c === 3 && grandProfit.value < 0) cell.s.font = { ...cell.s.font, color: { rgb: 'C00000' } }
          if (c === 4 && floatExDep.value < 0) cell.s.font = { ...cell.s.font, color: { rgb: 'C00000' } }
        } else {
          const block = kpiBlocks.value[Math.floor((r - 1) / 2)]
          const isKpiLabel = c === 4 && (r - 1) % 2 === 0 && block.type === 'label'
          const isKpiValue = c === 4 && (r - 1) % 2 === 0 && block.type === 'value'
          const neg = (c === 3 && ms.profit[r - 1] < 0) || (isKpiValue && Number(block.value) < 0)
          cell.s = {
            font: { sz: 10, color: { rgb: neg ? 'C00000' : '000000' }, bold: c === 0 || isKpiLabel || isKpiValue, italic: isKpiLabel },
            fill: { patternType: 'solid', fgColor: { rgb: isKpiLabel ? 'FFC000' : 'FFFFFF' } },
            alignment: { horizontal: c === 0 || isKpiLabel ? 'center' : 'right', vertical: 'center', wrapText: isKpiLabel },
            border
          }
          if (isKpiLabel) cell.s.font.color = { rgb: 'FFFFFF' }
          if ((c >= 1 && c <= 3) || isKpiValue) cell.z = rpFmt
        }
      }
    }

    const projLabel = exportProjLabel()
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, t('盈利汇总'))
    // 看板档导出＝同款版式月度表 + 两张看板图快照（xlsx-js-style 不支持图片，写完后 exceljs 回读追加图块）
    const xbuf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' })
    const ejMod: any = await import('exceljs')
    const ExcelJS = ejMod.default ?? ejMod
    const wb2 = new ExcelJS.Workbook()
    await wb2.xlsx.load(xbuf)
    const ws2 = wb2.worksheets[0]
    const monthNames = Array.from({ length: 12 }, (_, i) => t(`${i + 1}月`))
    const profits = monthSums.value.profit.map(v => Number(v) || 0)
    let run = 0
    const cum = profits.map(v => (run += v))
    let nr = 16 // 数据表 14 行（表头+12月+合计），留一空行再起图块
    nr = appendChartBlock(wb2, ws2, nr, `${t('月度盈亏全景')} · ${projLabel} · ${year.value}年`, 5, chartSnapshot({
      grid: { left: 110, right: 28, top: 44, bottom: 34 },
      xAxis: { type: 'category', data: monthNames, axisLine: { lineStyle: { color: '#D7E0EA' } }, axisTick: { show: false }, axisLabel: { color: '#64748B', fontSize: 11 } },
      yAxis: {
        type: 'value', axisLine: { show: false }, axisTick: { show: false },
        splitLine: { lineStyle: { color: '#E4E9F2', type: 'dashed' } },
        axisLabel: { formatter: rpAxis, color: '#8A94A6', fontSize: 10.5 }
      },
      series: [{
        name: t('利润'), type: 'bar', barWidth: '46%',
        data: profits.map(v => ({ value: v, itemStyle: { color: v < 0 ? '#C00000' : '#16A34A', borderRadius: v < 0 ? [0, 0, 3, 3] : [3, 3, 0, 0] } })),
        markLine: { silent: true, symbol: 'none', data: [{ yAxis: 0 }], lineStyle: { color: '#94A3B8', type: 'dashed', width: 1.2 }, label: { show: true, position: 'insideEndTop', formatter: '0', color: '#64748B', fontSize: 10 } },
        markPoint: { ...peakMarkPoints(), data: [{ type: 'max', name: '峰值' }, { type: 'min', name: '谷值', label: { position: 'top' } }] } // 谷值标签置柱尖上方，防压月份轴标签
      }]
    }, 1200, 360), 1200, 360)
    nr = appendChartBlock(wb2, ws2, nr, `${t('累计利润走势')} · ${projLabel} · ${year.value}年`, 5, chartSnapshot({
      ...baseLineOption(monthNames, '#2563EB', false),
      series: [lineSeries(t('累计利润'), '#2563EB', cum, { symbolSize: 6, lineStyle: { width: 3, color: '#2563EB' }, areaStyle: { color: areaGrad('#2563EB') } })]
    }, 1200, 300), 1200, 300)
    const buf2 = await wb2.xlsx.writeBuffer()
    const blob = new Blob([buf2], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `${t('盈利图表')}_${year.value}_${projLabel.replace(/[\\/:*?"<>|]/g, '_')}.xlsx`
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 10000)
    ElMessage.success(t('已导出 {n} 条数据', { n: monthRows.value.length }))
  } catch (e: any) {
    ElMessage.error(t('导出 Excel 失败：') + (e?.message || e))
  } finally {
    exporting.value = false
  }
}

// ---------- 折线图档导出：Excel 内嵌月度盈利折线图快照 + 月度收入/成本/盈利数据表 ----------
const exportProjLabel = () => projectId.value
  ? (projectOptions.value.find(p => p.id === projectId.value)?.project_name || String(projectId.value))
  : t('全部项目')

async function exportChartsExcel() {
  const rows = allRows.value
  if (!chart) { renderCharts(); await nextTick() }
  const chartEl = chartRef.value
  if (!chart || !chartEl) { ElMessage.warning(t('暂无可导出的数据')); return }
  const mod: any = await import('exceljs')
  const ExcelJS = mod.default ?? mod
  const wb = new ExcelJS.Workbook()
  const projLabel = exportProjLabel()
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
  const sumStyle = {
    font: { bold: true, size: 10, color: { argb: 'FF0958D9' } },
    fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE6F4FF' } },
    alignment: { horizontal: 'right', vertical: 'middle' },
    border: { ...border, top: { style: 'medium', color: { argb: 'FF1677FF' } } }
  }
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

  // sheet1 月度盈利：折线图快照 + 12 个月收入/成本/盈利数据（收入/成本供对照，与利润线同口径）
  const ws1 = wb.addWorksheet(t('月度盈利'))
  const start1 = addTitleAndChart(ws1, `${t('月度盈利')} · ${projLabel} · ${year.value}年`, 4, chart, chartEl)
  ws1.columns = [{ width: 12 }, { width: 18 }, { width: 18 }, { width: 18 }]
  const h1 = ws1.getRow(start1)
  h1.values = [t('月份'), `${t('收入')}(Rp)`, `${t('成本')}(Rp)`, `${t('盈利')}(Rp)`]
  h1.height = 22
  h1.eachCell((c: any) => paint(c, headerStyle))
  const mSums = (key: string) => Array.from({ length: 12 }, (_, m) => rows.reduce((acc, r) => acc + (Number(r._raw?.[key]?.[m]) || 0), 0))
  const incSums = mSums('monthly_income')
  const costSums = mSums('monthly_cost')
  const profitSums = Array.from({ length: 12 }, (_, m) => rows.reduce((acc, r) => acc + (Number(r[`m${m + 1}`]) || 0), 0))
  const sheetFills = ['FFFFFF', 'E2EFDA', 'FCE4D6', 'DDEBF7']
  for (let m = 0; m < 12; m++) {
    const row = ws1.getRow(start1 + 1 + m)
    row.values = [`${m + 1}月`, Math.round(incSums[m]), Math.round(costSums[m]), Math.round(profitSums[m])]
    row.height = 18
    row.eachCell((cell: any, col: number) => {
      paint(cell, col === 1
        ? { ...bodyStyle(MONTH_COLORS[m], true), alignment: { horizontal: 'left', vertical: 'middle' } }
        : bodyStyle(sheetFills[col - 1]))
      if (col >= 2) cell.numFmt = numFmt
    })
  }
  const tr1 = ws1.getRow(start1 + 13)
  tr1.values = [t('总计'), Math.round(incSums.reduce((a, b) => a + b, 0)), Math.round(costSums.reduce((a, b) => a + b, 0)), Math.round(profitSums.reduce((a, b) => a + b, 0))]
  tr1.height = 20
  tr1.eachCell((cell: any, col: number) => {
    paint(cell, col === 1 ? { ...sumStyle, alignment: { horizontal: 'left', vertical: 'middle' } } : sumStyle)
    if (col >= 2) cell.numFmt = numFmt
  })

  const buf = await wb.xlsx.writeBuffer()
  const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = `${t('盈利折线图')}_${year.value}_${projLabel.replace(/[\\/:*?"<>|]/g, '_')}.xlsx`
  a.click()
  // 延迟释放 blob：大文件下载读取需要时间，过早 revoke 会导致下载中断
  setTimeout(() => URL.revokeObjectURL(a.href), 10000)
  ElMessage.success(t('图表与数据已导出'))
}

// ---------- 下钻弹窗：利润月份格点击 → 该月全部设备收入/折旧/直接成本/盈利明细（数据已在矩阵行内，无需再请求） ----------
const detailVisible = ref(false)
const detailMonth = ref(1)
const detailTitle = computed(() => `${t('月度盈利明细')} · ${year.value}年${t(`${detailMonth.value}月`)}`)

const detailRows = computed(() => {
  const i = detailMonth.value - 1
  return rawRows.value.map(r => ({
    code: r.equipment_code,
    name: r.equipment_name,
    type: t(r.type_name || '未分类'),
    income: Number(r.monthly_income?.[i]) || 0,
    depreciation: Number(r.monthly_depreciation?.[i]) || 0,
    direct: Number(r.monthly_direct?.[i]) || 0,
    cost: Number(r.monthly_cost?.[i]) || 0,
    profit: Number(r.monthly?.[i]) || 0
  }))
})
const detailTotals = computed(() => ({
  income: detailRows.value.reduce((a, r) => a + r.income, 0),
  cost: detailRows.value.reduce((a, r) => a + r.cost, 0),
  profit: detailRows.value.reduce((a, r) => a + r.profit, 0)
}))

const getDetailSummaries = ({ columns }: any) => {
  return columns.map((col: any, idx: number) => {
    if (idx === 0) return t('总计')
    const prop = col.property
    if (!['income', 'depreciation', 'direct', 'cost', 'profit'].includes(prop)) return ''
    const sum = detailRows.value.reduce((acc, r) => acc + (Number(r[prop]) || 0), 0)
    return h('span', { class: sum < 0 ? 'neg-text' : '', title: formatMoney(sum) }, Math.round(sum).toLocaleString('zh-CN'))
  })
}

const openMonthDetail = (month: number) => {
  detailMonth.value = month
  detailVisible.value = true
}

// 月度和累计使用同一月份刻度，分开绘制，防止两种量级共用双轴造成误读。
const chartRef = ref<HTMLElement>()
let chart: echarts.ECharts | null = null
let chartRo: ResizeObserver | undefined

function renderCharts() {
  const el = chartRef.value
  if (!el?.clientWidth || !el.clientHeight) return
  if (!chart) {
    chart = echarts.init(el)
    chart.on('click', 'series.line', ({ dataIndex }) => openMonthDetail(dataIndex + 1))
  } else if (chart.getWidth() !== el.clientWidth || chart.getHeight() !== el.clientHeight) {
    chart.resize()
  }
  const narrow = el.clientWidth < 600
  const months = monthRows.value.map(row => t(`${row.month}月`))
  const profits = months.map((_, i) => allRows.value.reduce((acc, row) => acc + row[`m${i + 1}`], 0))
  let sum = 0
  const cumulative = profits.map(v => (sum += v))
  const high = Math.max(...profits)
  const low = Math.min(...profits)
  const gain = '#118675'
  const loss = '#C65454'
  const blue = '#4878C9'
  const color = (v: number) => v < 0 ? loss : v > 0 ? gain : '#8398AF'
  // ECharts 的相对渐变以折线本身的包围盒为基准。
  const zero = high / (high - low || 1)
  const stroke = low === high ? color(low) : low >= 0 ? gain : high <= 0 ? loss :
    new echarts.graphic.LinearGradient(0, 0, 0, 1, [
      { offset: 0, color: gain }, { offset: zero, color: gain },
      { offset: zero, color: loss }, { offset: 1, color: loss }
    ])
  const split = Math.round(el.clientHeight * 0.56)
  const plots = [
    { name: t('月度盈利'), top: 0, bottom: split - 36, color: color(high || low) },
    { name: t('累计利润走势'), top: split, bottom: el.clientHeight - 26, color: blue }
  ]
  const point = (v: number) => ({
    value: v,
    itemStyle: { color: color(v) },
    label: {
      show: high !== low && v !== 0 && (v === high || v === low) && profits.indexOf(v) === profits.lastIndexOf(v),
      position: v === low ? 'bottom' : 'top',
      distance: 4, formatter: fmtCompact(v), fontWeight: 600, color: color(v),
      backgroundColor: '#fff', padding: [1, 3], borderRadius: 3
    }
  })
  chart.setOption({
    animationDuration: 360,
    grid: plots.map(p => ({
      left: narrow ? 44 : 60, right: narrow ? 20 : 32,
      top: p.top + 42, height: p.bottom - p.top - 42
    })),
    legend: plots.map(p => ({
      top: p.top, left: 0, data: [p.name], itemWidth: 22, itemHeight: 10,
      textStyle: { color: '#213953', fontSize: 14, fontWeight: 600 }
    })),
    title: plots.map(p => ({
      top: p.top + 1, right: 0, text: narrow ? 'Rp' : `${t('点击查看明细')}   ·   ${t('单位：Rp')}`,
      textStyle: { color: '#667B93', fontSize: 11, fontWeight: 400 }
    })),
    axisPointer: { link: [{ xAxisIndex: 'all' }] },
    tooltip: {
      trigger: 'axis', confine: true, backgroundColor: '#203750', borderWidth: 0,
      padding: [10, 14], textStyle: { color: '#fff', fontSize: 12, lineHeight: 21 },
      axisPointer: { type: 'line', lineStyle: { color: '#8FA9C3', type: 'dashed' } },
      formatter: (params: { dataIndex: number }[]) => {
        const i = params[0]?.dataIndex
        if (i == null) return ''
        const amount = (v: number) => v ? fmtRp(v) : 'Rp 0'
        return `<b>${months[i]}</b><br/>${t('利润')}　${amount(profits[i])}<br/>${t('累计利润')}　${amount(cumulative[i])}`
      }
    },
    xAxis: plots.map((_, gridIndex) => ({
      gridIndex, type: 'category', boundaryGap: true, data: months,
      axisLine: { onZero: false, lineStyle: { color: '#DCE5EF' } },
      axisTick: { show: false },
      axisLabel: { interval: narrow ? 1 : 0, color: '#5F748D', margin: 10, fontSize: 12 }
    })),
    yAxis: plots.map((_, gridIndex) => ({
      gridIndex, type: 'value', splitNumber: gridIndex === 0 ? 4 : 3,
      boundaryGap: gridIndex === 0 ? ['12%', '8%'] : [0, 0],
      axisLabel: { formatter: fmtCompact, color: '#667B93', fontSize: 11, hideOverlap: true },
      splitLine: { lineStyle: { color: '#E3EAF1', type: 'dashed' } }
    })),
    series: [
      {
        name: plots[0].name, type: 'line', data: profits.map(point), smooth: 0.2, smoothMonotone: 'x',
        symbol: 'circle', symbolSize: 8, showAllSymbol: true,
        itemStyle: { color: plots[0].color, borderWidth: 2, borderColor: '#fff' },
        lineStyle: { width: 2.8, color: stroke },
        markLine: {
          silent: true, symbol: 'none', data: [{ yAxis: 0 }], label: { show: false },
          lineStyle: { type: 'solid', color: '#A6B6C7', width: 1 }, z: 1
        }
      },
      {
        name: plots[1].name, type: 'line', xAxisIndex: 1, yAxisIndex: 1, data: cumulative,
        smooth: 0.2, smoothMonotone: 'x', symbol: 'circle', symbolSize: 7, showAllSymbol: true,
        itemStyle: { color: blue, borderWidth: 2, borderColor: '#fff' },
        lineStyle: { width: 2.5 }, areaStyle: { color: areaGrad(blue) }
      }
    ]
  }, true)
}

onMounted(() => {
  init()
  // 包括由父页切换收支域、侧栏收起和视图切换引起的尺寸变化。
  chartRo = new ResizeObserver(renderCharts)
  if (chartRef.value) chartRo.observe(chartRef.value)
})
onBeforeUnmount(() => {
  chartRo?.disconnect()
  chart?.dispose()
  chart = null
})
watch([monthSums, locale], renderCharts, { flush: 'post' })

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

.profit-summary {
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

.profit-report {
  --ink: #1b334d;
  --muted: #647991;
  --rule: #e1e9f1;
  --gain: #118675;
  --loss: #c65454;
  --blue: #4878c9;
  --amber: #d49a54;
  --gutter: clamp(12px, 1.1vw, 22px);
  color: var(--ink);
  font-variant-numeric: tabular-nums;
  container-type: inline-size;
  display: flex;
  flex-direction: column;
  flex: 1;
}
.profit-report :deep(.el-card__body) {
  display: flex;
  flex-direction: column;
  gap: 12px;
  flex: 1;
  padding: 12px var(--gutter);
  box-sizing: border-box;
}
.report-band, .report-title, .report-meta, .panel-head, .legend, .cum-head, .group-head {
  display: flex;
  align-items: center;
  gap: 10px;
}
.report-band { justify-content: space-between; flex-wrap: wrap; }
.report-title { font-size: 16px; font-weight: 700; gap: 7px; }
.report-title .el-icon, .report-year { color: var(--blue); }
.report-year { font-size: 13px; background: #edf3fd; padding: 2px 7px; border-radius: 5px; }
.report-meta, .panel-hint, .cum-sub, .cash-note { color: var(--muted); font-size: 12px; }
.meta-chip {
  max-width: 34cqw;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  padding-right: 10px;
  border-right: 1px solid #ccd7e3;
  font-weight: 600;
  color: var(--ink);
}

/* 同一指标带用于两种视图，给三个金额列留出更宽的空间。 */
.kpi-band {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr)) minmax(0, .68fr);
  padding: clamp(10px, 1.6vh, 20px) 0;
  border: 1px solid var(--rule);
  border-radius: 10px;
  background: #f6f9fc;
}
.kpi-tile {
  position: relative;
  padding: 0 clamp(10px, 1.55cqw, 28px);
}
.kpi-tile + .kpi-tile { border-left: 1px solid #dbe5ef; }
.kpi-ico, .stat-ico {
  display: grid;
  place-items: center;
  color: var(--tc);
  background: var(--tcs);
  width: 28px;
  height: 28px;
  border-radius: 8px;
}
.kpi-ico { position: absolute; top: -2px; right: var(--gutter); }
.kpi-label, .stat-label { color: #435b74; font-size: 13px; font-weight: 600; }
.kpi-num {
  font: 700 clamp(16px, 1.85cqw, 26px)/1.35 Arial, sans-serif;
  margin: 4px 0 2px;
  overflow-wrap: anywhere;
}
.profit .kpi-num, .margin .kpi-num { color: var(--gain); }
.profit-report .neg, .profit-report .neg-text { color: var(--loss); }
.kpi-sub, .stat-sub { font-size: 12px; color: var(--muted); }
.kpi-track { height: 4px; background: #dce5ef; border-radius: 6px; margin-top: 3px; }
.kpi-track i { display: block; background: var(--gain); height: 100%; border-radius: inherit; }

.viz-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr) clamp(332px, 33%, 500px);
  gap: 12px;
  flex: 1;
}
.viz-panel {
  display: flex;
  flex-direction: column;
  min-width: 0;
  border: 1px solid var(--rule);
  border-radius: 10px;
  padding: var(--gutter);
}
.chart-card { flex: 1; position: relative; min-height: 370px; }
.chart-box { position: absolute; inset: 10px var(--gutter); }
.panel-head { flex-wrap: wrap; gap: 8px 16px; }
.panel-title, .cum-title, .group-head { font-size: 14px; font-weight: 700; }
.panel-hint, .cum-sub, .group-n { margin-left: auto; }
.mode-switch { display: flex; border-radius: 7px; background: #eef3f8; padding: 3px; }
.mode-item {
  border: 0;
  border-radius: 5px;
  background: transparent;
  color: #526983;
  padding: 5px 14px;
  font-size: 12px; font-weight: 600; line-height: 1.3;
  cursor: pointer;
}
.mode-item.active { color: #1e599b; background: white; box-shadow: 0 1px 4px #163a6526; }
.legend { gap: 5px; color: #526983; font-size: 12px; margin-left: auto; }
.legend .dot + .dot { margin-left: 8px; }
.dot { display: inline-block; width: 9px; height: 9px; border-radius: 3px; }
.d-pos { background: var(--gain); }
.d-neg { background: var(--loss); }
.d-inc, .d-direct, .seg-direct { background: var(--blue); }
.d-cost, .d-dep, .seg-dep { background: var(--amber); }

/* 标签留在绘图区外的上下边距内，零轴随刻度一起定位。 */
.p-chart {
  position: relative;
  flex: 1;
  min-height: 155px;
  margin: 35px 0 52px 46px;
  container-type: inline-size;
}
.m-grid, .p-cols, .p-bars { position: absolute; inset: 0; }
.grid-line { position: absolute; inset-inline: 0; border-top: 1px dashed var(--rule); }
.grid-line span {
  position: absolute;
  top: -8px;
  left: -46px;
  width: 38px;
  text-align: right;
  font: 11px/16px Arial, sans-serif;
  color: var(--muted);
}
.zero-line { border-top: 1px solid #9dadbe; }
.p-cols { display: grid; grid-template-columns: repeat(12, minmax(0, 1fr)); }
.p-col { position: relative; cursor: pointer; border-radius: 6px; }
.p-col:hover, .p-col:focus-visible { background: #4479bb0d; }
.bar {
  position: absolute;
  width: min(28%, 25px);
  border-radius: 4px 4px 0 0;
}
.bar-profit {
  width: min(48%, 40px);
  left: 50%;
  transform: translateX(-50%);
  background: linear-gradient(#39b39d, #209780);
}
.bar-profit.is-neg { border-radius: 0 0 4px 4px; background: linear-gradient(#ce6363, #e68b82); }
.bar-inc { right: calc(50% + 1px); background: #608bd3; }
.bar-cost { left: calc(50% + 1px); background: #e2ab67; }
.p-val, .m-label {
  position: absolute;
  left: 50%;
  transform: translateX(-50%);
  white-space: nowrap;
  font-size: clamp(10px, 1.85cqw, 13px);
  line-height: 16px;
  color: #536c84;
}
.p-val { font-family: Arial, sans-serif; margin-bottom: 4px; font-weight: 600; color: #087866; }
.p-val.neg-text { margin-bottom: -20px; }
.p-val.is-zero { color: #8597ac; font-weight: 400; }
.m-label { bottom: -43px; }
.m-tip {
  position: absolute;
  bottom: calc(100% + 24px);
  left: 50%;
  transform: translateX(-50%);
  z-index: 3;
  display: none;
  flex-direction: column;
  gap: 5px;
  width: max-content;
  padding: 10px 14px;
  border-radius: 8px;
  background: #203750;
  box-shadow: 0 6px 18px #172e4726;
  color: #fff;
  font-size: 12px;
  pointer-events: none;
}
.m-tip span { display: flex; align-items: center; gap: 6px; }
.tip-neg { color: #ffbcb8; }
.p-col:hover .m-tip, .p-col:focus-visible .m-tip { display: flex; }
.p-col:nth-child(-n+3) .m-tip { left: 0; transform: none; }
.p-col:nth-child(n+10) .m-tip { left: auto; right: 0; transform: none; }

.cum-strip { padding-top: 12px; border-top: 1px solid var(--rule); }
.cum-val { color: var(--blue); font: 700 15px Arial, sans-serif; }
.cum-svg { display: block; width: calc(100% - 46px); height: clamp(52px, 8vh, 120px); margin: 10px 0 0 46px; }
.cum-line, .cum-zero { vector-effect: non-scaling-stroke; fill: none; }
.cum-line { stroke: var(--blue); stroke-width: 2; stroke-linejoin: round; }
.cum-zero { stroke: #b8c7d8; stroke-dasharray: 4 4; }
.cum-area { fill: #4878c91a; }
.cum-line.is-neg { stroke: var(--loss); }
.cum-area.is-neg { fill: #c654541a; }

/* 资金口径的说明行独占一行，金额始终靠右对齐。 */
.stat-stack { display: grid; flex: 1; grid-template-rows: repeat(4,auto); }
.cash-row {
  display: grid;
  grid-template-columns: auto 1fr auto;
  align-content: center;
  align-items: center;
  gap: 3px 8px;
  padding: 8px 0;
  border-bottom: 1px solid #eaf0f5;
}
.stat-ico { grid-row: 1 / 3; }
.stat-main { display: contents; }
.stat-sub { grid-column: 2 / -1; grid-row: 2; }
.stat-val { font: 700 clamp(13px, 1.25cqw, 18px) Arial, sans-serif; white-space: nowrap; }
.group-head { margin: 14px 0 10px; }
.group-n { color: var(--muted); font-size: 12px; }
.cost-bar { height: 9px; border-radius: 6px; background: var(--rule); display: flex; overflow: hidden; }
.cost-legend { display: grid; gap: 7px; margin: 12px 0; }
.cost-legend span { display: flex; align-items: center; gap: 7px; font-size: 12px; color: #526983; }
.cost-legend b { margin-left: auto; color: var(--ink); font-family: Arial, sans-serif; }
.cash-note { margin: 0; line-height: 1.5; }

@media (max-height: 800px) {
  .profit-report :deep(.el-card__body) { gap: 9px; padding-block: 9px; }
  .kpi-band { padding-block: 8px; }
  .viz-panel { padding-block: 12px; }
  .cash-row { padding-block: 6px; }
  .chart-card { min-height: 320px; }
  .p-chart { min-height: 130px; margin-block: 28px 46px; }
  .cum-strip { padding-top: 8px; }
  .cum-svg { height: 46px; margin-top: 6px; }
  .group-head { margin: 9px 0 7px; }
  .cost-legend { margin: 8px 0; }
  .cash-note { font-size: 11px; }
}
@container (max-width: 1160px) {
  .stat-ico { display: none; }
  .cash-row { grid-template-columns: 1fr auto; }
  .stat-sub { grid-column: 1 / -1; }
}
@container (max-width: 1000px) {
  .pnl-panel .panel-hint { display: none; }
}
@container (max-width: 980px) {
  .viz-grid { grid-template-columns: minmax(0, 1fr) 295px; }
  .kpi-ico { display: none; }
  .kpi-num { font-size: 1.93cqw; }
  .kpi-sub, .stat-sub, .cash-note { font-size: 11px; }
  .stat-label { font-size: 12px; }
  .pnl-panel .panel-head { gap: 8px; }
  .mode-item { padding-inline: 9px; }
  .stat-val { font-size: 12px; }
}
@container (max-width: 730px) {
  .viz-grid { grid-template-columns: 1fr; }
  .stat-stack { grid-template-rows: auto; }
}
@container (max-width: 740px) {
  .kpi-band { grid-template-columns: repeat(2, minmax(0,1fr)); row-gap: 12px; }
  .kpi-num { font-size: clamp(13px, 3.2cqw, 18px); }
  .kpi-ico, .meta-note, .cum-sub { display: none; }
  .meta-chip { border: 0; }
  .panel-head, .cum-head { flex-wrap: wrap; gap: 8px; }
}
@container (max-width: 450px) {
  .p-val { font: 600 9px/15px 'HE Num Condensed', Arial, sans-serif; }
}
@container (max-width: 328px) {
  .p-val, .p-col:nth-child(odd) .m-label { display: none; }
  .m-tip { font-size: 10px; padding: 6px; }
}
/* 设备编码（下钻弹窗）：完整展示，长编码自动换行零截断 */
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

/* 负盈利红字 */
.neg-text,
.num-cell.neg-text {
  color: #C00000;
}

/* 数值单元格（下钻弹窗）：单行不折行；墨蓝加粗窄体；完整千分位数字不截断 */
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
</style>