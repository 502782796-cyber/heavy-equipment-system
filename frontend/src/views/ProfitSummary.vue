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

    <!-- 视图页：汇总表 / 图表页（柱状图+折线图同屏）；头部隐藏，由筛选行切换器驱动 -->
    <el-tabs v-model="activeView" class="view-tabs view-tabs--headless">
      <el-tab-pane name="table">
        <!-- 盈利看板：月度盈亏全景（利润 diverging 柱/收支对比双柱）+ 累计利润走势 + 资金口径指标栈/成本结构 -->
        <el-card ref="tableCardRef" shadow="never" class="table-card">
          <!-- 报告头：标题+年份+口径 chips；指标带：年度关键指标四卡（利润率带进度条） -->
          <div class="report-band">
            <div class="report-title"><span class="report-bar"></span>{{ $t('盈利汇总') }}<span class="report-year">{{ year }}</span></div>
            <div class="report-meta">
              <span class="meta-chip">{{ scopeLabel }}</span>
              <span class="meta-note">{{ $t('盈利为收入减折旧分摊与直接支出') }}</span>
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
                <div class="kpi-label">{{ k.label }}</div>
                <div class="kpi-num" :class="{ neg: k.neg }" :title="k.title">{{ k.text }}</div>
                <div class="kpi-sub">{{ k.sub }}</div>
                <div v-if="k.bar !== null" class="kpi-track"><i :style="{ width: k.bar + '%' }"></i></div>
              </div>
            </div>
          </div>
          <div class="viz-grid" v-loading="loading">
            <!-- 月度盈亏全景：利润 diverging 柱（零轴上下红绿）/ 收支对比双柱可切；柱顶直标 + 悬停明细 + 点击下钻 -->
            <section class="viz-panel pnl-panel">
              <div class="panel-head">
                <span class="panel-title">{{ $t('月度盈亏全景') }}</span>
                <div class="mode-switch" role="tablist" :aria-label="$t('视图切换')">
                  <span class="mode-thumb" :class="{ 'is-compare': pnlMode === 'compare' }"></span>
                  <button type="button" role="tab" :aria-selected="pnlMode === 'profit'" class="mode-item" :class="{ active: pnlMode === 'profit' }" @click="pnlMode = 'profit'">{{ $t('利润') }}</button>
                  <button type="button" role="tab" :aria-selected="pnlMode === 'compare'" class="mode-item" :class="{ active: pnlMode === 'compare' }" @click="pnlMode = 'compare'">{{ $t('收支对比') }}</button>
                </div>
                <span v-if="pnlMode === 'profit'" class="legend"><i class="dot d-pos"></i>{{ $t('盈利') }}<i class="dot d-neg"></i>{{ $t('亏损') }}</span>
                <span v-else class="legend"><i class="dot d-inc"></i>{{ $t('收入') }}<i class="dot d-cost"></i>{{ $t('支出') }}</span>
                <span class="panel-hint">{{ $t('点击柱条查看当月明细') }}</span>
              </div>
              <div class="p-chart">
                <div class="m-grid">
                  <div v-for="tk in pnlTicks" :key="tk.pct" class="grid-line" :style="{ bottom: tk.pct + '%' }"><span>{{ tk.label }}</span></div>
                </div>
                <div v-if="pnlMode === 'profit'" class="zero-line" :style="{ bottom: zeroPct + '%' }"><span>0</span></div>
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
                        <span class="p-val" :class="{ 'neg-text': b.profit < 0, 'is-inside': b.valInside }" :style="b.valStyle">{{ fmtCompact(b.profit) }}</span>
                      </template>
                      <template v-else>
                        <i v-if="b.income" class="bar bar-inc" :style="{ height: b.iPct + '%' }"></i>
                        <i v-if="b.cost" class="bar bar-cost" :style="{ height: b.cPct + '%' }"></i>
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
                  <span class="cum-sub">{{ $t('收入') }} {{ fmtRp(grandIncome) }} · {{ $t('支出') }} {{ fmtRp(grandCost) }}</span>
                </div>
                <svg class="cum-svg" viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden="true">
                  <line x1="0" x2="100" :y1="cumZeroY" :y2="cumZeroY" class="cum-zero" />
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
                <div v-for="s in cashStats" :key="s.key" class="stat-row" :style="{ '--tc': s.color, '--tcs': s.soft }">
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
                <i class="seg-direct" :style="{ width: (100 - depPct) + '%' }" :title="`${$t('直接成本')} ${fmtRp(grandCost - grandDepreciation)}`"></i>
              </div>
              <div class="cost-legend">
                <span><i class="dot d-dep"></i>{{ $t('折旧') }} {{ depPct }}% · {{ fmtRp(grandDepreciation) }}</span>
                <span><i class="dot d-direct"></i>{{ $t('直接成本') }} {{ 100 - depPct }}% · {{ fmtRp(grandCost - grandDepreciation) }}</span>
              </div>
              <p class="cash-note">{{ $t('折旧为非现金支出') }}</p>
            </aside>
          </div>
        </el-card>
      </el-tab-pane>
      <el-tab-pane name="charts">
        <!-- 图表页：月度盈利折线图整行展示（利润零轴红绿分色 + 累计利润副轴虚线） -->
        <el-row :gutter="16">
          <el-col :span="24">
            <el-card shadow="never" class="chart-card">
              <div class="chart-head">
                <span class="chart-title">{{ $t('月度盈利') }}</span>
                <span class="chart-sub">{{ $t('零轴红绿分色与累计利润走势') }}</span>
              </div>
              <div ref="chartRef" class="chart-box chart-box--line"></div>
            </el-card>
          </el-col>
        </el-row>
      </el-tab-pane>
    </el-tabs>

    <!-- 下钻弹窗：利润月份格点击 → 该月全部设备收入/折旧/直接成本/盈利明细（数据已在矩阵行内，无需再请求） -->
    <el-dialog v-model="detailVisible" append-to-body class="profit-detail-dialog" :title="detailTitle" width="920px" top="6vh">
      <div class="detail-meta">
        <span>{{ $t('盈利为收入减折旧分摊与直接支出') }}</span>
        <span>{{ $t('收入') }}(Rp): <b>{{ formatMoney(detailTotals.income) }}</b></span>
        <span>{{ $t('支出') }}(Rp): <b>{{ formatMoney(detailTotals.cost) }}</b></span>
        <span>{{ $t('利润') }}(Rp): <b :class="{ 'neg-text': detailTotals.profit < 0 }">{{ formatMoney(detailTotals.profit) }}</b></span>
      </div>
      <el-table stripe :data="detailRows" border size="small" max-height="460" show-summary :summary-method="getDetailSummaries" :empty-text="$t('暂无数据')">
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
import { baseLineOption, peakMarkPoints, lineSeries, areaGrad, chartSnapshot, appendChartBlock, rpAxis } from '../utils/chartTheme'

const route = useRoute()
// 嵌入模式：作为收支汇总合并页的子视图复用，年份/项目由父组件传入，隐藏年份/项目筛选
const props = defineProps<{ embedded?: boolean; hideToolbar?: boolean; initialYear?: number; initialProjectId?: number }>()
const year = ref(props.initialYear || new Date().getFullYear())
const yearOptions = ref<number[]>([new Date().getFullYear()])
const projectId = ref(props.initialProjectId || 0) // 0 = 全部项目
const projectOptions = ref<any[]>([])
const loading = ref(false)

// 视图标签页：table=盈利看板；charts=柱状图+折线图同屏
const activeView = ref<'table' | 'charts'>('table')

// 看板卡片引用：合并页域切换隐藏→可见时触发图表 resize
const tableCardRef = ref<any>()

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
  { key: 'income', label: t('总收入'), text: fmtRp(grandIncome.value), title: formatMoney(grandIncome.value), neg: grandIncome.value < 0, sub: `${t('月均')} ${fmtRp(grandIncome.value / 12)}`, bar: null, color: '#2563EB', soft: '#EFF4FF', icon: Coin },
  { key: 'cost', label: t('总支出'), text: fmtRp(grandCost.value), title: formatMoney(grandCost.value), neg: false, sub: `${t('月均')} ${fmtRp(grandCost.value / 12)}`, bar: null, color: '#D97706', soft: '#FFF7E6', icon: Wallet },
  { key: 'profit', label: t('利润'), text: fmtRp(grandProfit.value), title: formatMoney(grandProfit.value), neg: grandProfit.value < 0, sub: `${t('月均')} ${fmtRp(grandProfit.value / 12)}`, bar: null, color: grandProfit.value < 0 ? '#C00000' : '#16A34A', soft: grandProfit.value < 0 ? '#FFF1F2' : '#F0FDF4', icon: TrendCharts },
  { key: 'margin', label: t('利润率'), text: marginText.value, title: `${formatMoney(grandProfit.value)} / ${formatMoney(grandIncome.value)}`, neg: grandProfit.value < 0, sub: `${t('利润')} / ${t('收入')}`, bar: marginPct.value, color: '#92400E', soft: '#FFF7E6', icon: Odometer }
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
  if (a >= 1e6) return `${s}${Math.round(a / 1e6)}M`
  if (a >= 1e3) return `${s}${Math.round(a / 1e3)}K`
  return `${s}${Math.round(a)}`
}

// 利润 diverging 柱量程：正向峰值 + 负向峰值，零轴位置 = 负向占比
const pnlRange = computed(() => {
  const profits = monthSums.value.profit.map(v => Number(v) || 0)
  const maxPos = Math.max(0, ...profits)
  const maxNeg = Math.max(0, ...profits.map(v => -v))
  return { maxPos, maxNeg, range: maxPos + maxNeg }
})
const zeroPct = computed(() => pnlRange.value.range > 0 ? (pnlRange.value.maxNeg / pnlRange.value.range) * 100 : 50)
// 收支对比模式共用刻度：收入/支出月度绝对值峰值
const compareMax = computed(() => Math.max(0, ...monthSums.value.income.map(v => Math.abs(Number(v) || 0)), ...monthSums.value.cost.map(v => Math.abs(Number(v) || 0))))

// 12 个月柱条：利润模式零轴上下定位（barStyle）+ 柱顶/柱底直标（valStyle）；对比模式双柱高度百分比
const pnlBars = computed(() => {
  const ms = monthSums.value
  const { range } = pnlRange.value
  const zero = zeroPct.value
  const maxIC = compareMax.value
  return Array.from({ length: 12 }, (_, i) => {
    const profit = Number(ms.profit[i]) || 0
    const income = Number(ms.income[i]) || 0
    const cost = Number(ms.cost[i]) || 0
    const hPct = profit !== 0 && range > 0 ? Math.max(1.5, (Math.abs(profit) / range) * 100) : 0
    const barStyle = profit >= 0
      ? { bottom: `${zero}%`, height: `${hPct}%` }
      : { bottom: `${zero - hPct}%`, height: `${hPct}%` }
    // 直标默认悬于柱端外侧；柱端贴近绘图区边缘（外侧放不下 15px 标签）时改置柱内胶囊，避免压月份标签/面板头
    const valInside = profit !== 0 && (profit >= 0 ? 100 - (zero + hPct) < 6.5 : zero - hPct < 6.5)
    const valStyle = profit >= 0
      ? { bottom: valInside ? `calc(${zero + hPct / 2}% - 7px)` : `calc(${zero + hPct}% + 3px)` }
      : { bottom: valInside ? `calc(${zero - hPct / 2}% - 7px)` : `calc(${zero - hPct}% - 15px)` }
    return {
      month: i + 1,
      label: t(`${i + 1}月`),
      income,
      cost,
      profit,
      barStyle,
      valStyle,
      valInside,
      iPct: income !== 0 && maxIC > 0 ? Math.max(2, (Math.abs(income) / maxIC) * 100) : 0,
      cPct: cost !== 0 && maxIC > 0 ? Math.max(2, (Math.abs(cost) / maxIC) * 100) : 0
    }
  })
})

// 网格刻度：利润模式标正/负峰值（零线单独渲染）；对比模式 0/25/50/75/100 缩略刻度
const pnlTicks = computed(() => {
  if (pnlMode.value === 'compare') {
    return [100, 75, 50, 25, 0].map(p => ({ pct: p, label: fmtCompact(compareMax.value * p / 100) }))
  }
  const { maxPos, maxNeg, range } = pnlRange.value
  if (range <= 0) return [{ pct: 50, label: '0' }]
  const ticks = [{ pct: 100, label: fmtCompact(maxPos) }]
  if (maxNeg > 0) ticks.push({ pct: 0, label: fmtCompact(-maxNeg) })
  return ticks
})

// 累计利润走势 SVG（viewBox 100×30）：含 0 归一，面积闭合回零线，正绿负红
const cumProfitSeries = computed(() => {
  let acc = 0
  const vals = monthSums.value.profit.map(v => (acc += Number(v) || 0))
  const min = Math.min(0, ...vals)
  const max = Math.max(0, ...vals)
  const span = max - min || 1
  const y = (v: number) => 29 - ((v - min) / span) * 27
  const pts = vals.map((v, i) => `${((i / 11) * 100).toFixed(2)},${y(v).toFixed(2)}`)
  const zeroY = y(0)
  return {
    line: `M${pts.join(' L')}`,
    area: `M0,${zeroY.toFixed(2)} L${pts.join(' L')} L100,${zeroY.toFixed(2)} Z`,
    zeroY
  }
})
const cumProfitPath = computed(() => cumProfitSeries.value.line)
const cumProfitArea = computed(() => cumProfitSeries.value.area)
const cumZeroY = computed(() => cumProfitSeries.value.zeroY)

// 资金口径四指标栈：实际已收款/实际支出/浮动盈亏/浮动盈亏(不含设备折旧)
const incRatePct = computed(() => grandIncome.value > 0 ? Math.round((receivedTotal.value / grandIncome.value) * 100) : 0)
const depPct = computed(() => grandCost.value > 0 ? Math.round((grandDepreciation.value / grandCost.value) * 100) : 0)
const cashStats = computed(() => [
  { key: 'received', label: t('实际已收款'), sub: `${t('回款率')} ${incRatePct.value}%`, value: receivedTotal.value, color: '#16A34A', soft: '#F0FDF4', icon: Wallet },
  { key: 'spent', label: t('实际支出'), sub: `${t('折旧')} + ${t('直接成本')}`, value: grandCost.value, color: '#D97706', soft: '#FFF7E6', icon: Coin },
  { key: 'float', label: t('浮动盈亏'), sub: `${t('实际已收款')} − ${t('实际支出')}`, value: floatProfit.value, color: floatProfit.value < 0 ? '#C00000' : '#16A34A', soft: floatProfit.value < 0 ? '#FFF1F2' : '#F0FDF4', icon: TrendCharts },
  { key: 'exdep', label: t('浮动盈亏(不含设备折旧)'), sub: `${t('利润')} + ${t('折旧')}`, value: floatExDep.value, color: floatExDep.value < 0 ? '#C00000' : '#92400E', soft: floatExDep.value < 0 ? '#FFF1F2' : '#FFF7E6', icon: Odometer }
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

// ---------- 图表：月度盈利折线图（利润零轴红绿分色 + 峰谷直标 + 累计利润副轴虚线，整行单图） ----------
const chartRef = ref<HTMLElement>()
let chart: echarts.ECharts | null = null

function renderCharts() {
  const rows = allRows.value
  const monthNames = Array.from({ length: 12 }, (_, i) => t(`${i + 1}月`))
  if (chartRef.value) {
    chart = chart || echarts.init(chartRef.value)
    const narrow = chartRef.value.clientWidth < 480
    const profits = Array.from({ length: 12 }, (_, i) => rows.reduce((acc, r) => acc + (Number(r[`m${i + 1}`]) || 0), 0))
    let run = 0
    const cum = profits.map(v => (run += v))
    const maxV = Math.max(...profits)
    const minV = Math.min(...profits)
    // 零轴分色不用 visualMap（其分段渐变在退化数据范围下会触发 ECharts 内部 coord 异常）：
    // 逐点按符号着色 + 线条纵向渐变（零轴下红/上绿，偏移按真实轴范围折算）
    const span = maxV - minV
    const zeroOffset = span > 0 ? Math.min(1, Math.max(0, maxV / span)) : 1
    const lineColor = minV >= 0 ? '#16A34A' : maxV < 0 ? '#C00000' : {
      type: 'linear', x: 0, y: 0, x2: 0, y2: 1,
      colorStops: [
        { offset: 0, color: '#16A34A' },
        { offset: zeroOffset, color: '#16A34A' },
        { offset: zeroOffset, color: '#C00000' },
        { offset: 1, color: '#C00000' }
      ],
      global: false
    }
    chart.setOption({
      ...baseLineOption(monthNames, '#D97706', narrow, { right: narrow ? 46 : 64, secondAxis: true }),
      series: [
        lineSeries(t('利润'), maxV < 0 ? '#C00000' : '#16A34A', profits.map(v => ({ value: v, itemStyle: { color: v < 0 ? '#C00000' : '#16A34A' } })), {
          symbolSize: 6,
          // 可为负的指标不用面积填充（零轴下会形成大块遮挡），改柔光投影提升主线存在感
          lineStyle: { width: 3, color: lineColor, shadowBlur: 10, shadowColor: 'rgba(15,36,64,0.18)', shadowOffsetY: 6 },
          markLine: {
            silent: true, symbol: 'none', data: [{ yAxis: 0 }],
            lineStyle: { color: '#94A3B8', type: 'dashed', width: 1.2 },
            label: { show: true, position: 'insideEndTop', formatter: '0', color: '#64748B', fontSize: 10 }
          },
          markPoint: {
            ...peakMarkPoints(),
            data: [
              { type: 'max', name: '峰值', itemStyle: { color: maxV < 0 ? '#C00000' : '#16A34A' } },
              { type: 'min', name: '谷值', label: { position: 'top' }, itemStyle: { color: minV < 0 ? '#C00000' : '#16A34A' } } // 谷值贴近轴下限时下标会压月份标签，折线谷点上方为空腔改上标
            ]
          }
        }),
        {
          name: t('累计利润'), type: 'line', yAxisIndex: 1,
          smooth: 0.35, symbol: 'none',
          lineStyle: { width: 1.8, color: '#2563EB', type: [4, 4] },
          itemStyle: { color: '#2563EB' },
          emphasis: { focus: 'series' },
          data: cum
        }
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
watch(() => allRows.value, () => nextTick(renderCharts))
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

/* 视图页头部隐藏：切换由筛选行切换器驱动，保留 pane 懒挂载/保活生命周期 */
.view-tabs--headless :deep(.el-tabs__header) {
  display: none;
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

.table-card :deep(.el-card__body) {
  padding: 16px;
}

/* ===== 报告头 + 指标带：年度财报版式，琥珀主调（与收入汇总同构） ===== */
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
  background: linear-gradient(180deg, #D97706, #B45309);
}

.report-year {
  padding: 1px 8px;
  border-radius: 999px;
  background: #FFF7E6;
  color: #92400E;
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
  border: 1px solid #EAD9BE;
  border-radius: 999px;
  background: #FDFAF3;
  color: #7A5A2E;
  font-size: 11px;
  font-weight: 600;
}

.meta-note {
  color: #8A94A6;
  font-size: 11px;
}

.kpi-band {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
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

/* 指标卡标签限定在 .kpi-tile 内，避免与表体指标栈 .kpi-label 同名串扰 */
.kpi-tile .kpi-label {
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
  .kpi-band { grid-template-columns: repeat(2, 1fr); }
}

/* ===== 盈利看板：月度盈亏全景 + 累计利润走势 + 资金口径，琥珀主调（与收入看板同构） ===== */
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
  background: linear-gradient(170deg, #ffffff 60%, #FFFBF4);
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
  border-left: 3px solid #D97706;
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

.legend .dot:not(:first-child) { margin-left: 6px; }

.d-pos { background: #16A34A; }
.d-neg { background: #C00000; }
.d-inc { background: #0D9488; }
.d-cost { background: #D97706; }
.d-dep { background: #D97706; }
.d-direct { background: #2563EB; }

.panel-hint {
  margin-left: auto;
  padding: 2px 8px;
  border: 1px dashed #EAD9BE;
  border-radius: 999px;
  background: #FDFAF3;
  font-size: 10.5px;
  color: #8A94A6;
}

/* 盈亏模式切换：琥珀滑块双档（利润 / 收支对比） */
.mode-switch {
  position: relative;
  display: grid;
  grid-template-columns: 1fr 1fr;
  flex: none;
  padding: 2px;
  border: 1px solid #EAD9BE;
  border-radius: 8px;
  background: #FFF7E6;
}

.mode-thumb {
  position: absolute;
  top: 2px;
  bottom: 2px;
  left: 2px;
  width: calc(50% - 2px);
  border-radius: 6px;
  background: linear-gradient(135deg, #D97706, #B45309);
  box-shadow: 0 2px 5px rgba(217, 119, 6, 0.35);
  transition: transform 0.25s cubic-bezier(0.4, 0, 0.2, 1);
}

.mode-thumb.is-compare { transform: translateX(100%); }

.mode-item {
  position: relative;
  z-index: 1;
  padding: 4px 14px;
  border: 0;
  background: transparent;
  border-radius: 6px;
  font-family: inherit;
  font-size: 11.5px;
  font-weight: 600;
  color: #92400E;
  cursor: pointer;
  transition: color 0.2s;
}

.mode-item:hover { color: #B45309; }

.mode-item.active,
.mode-item.active:hover { color: #ffffff; }

.mode-item:focus-visible {
  outline: 2px solid #D97706;
  outline-offset: 1px;
}

/* 盈亏绘图区：底部留月份标签带；利润模式零轴虚线跨柱 */
.p-chart {
  position: relative;
  height: 264px;
  margin: 6px 4px 0 40px;
}

.m-grid,
.zero-line,
.p-cols {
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

.zero-line {
  border-top: 2px dashed #94A3B8;
  z-index: 2;
  pointer-events: none;
}

.zero-line span {
  position: absolute;
  left: -40px;
  top: -8px;
  width: 34px;
  text-align: right;
  font-size: 9.5px;
  font-weight: 700;
  color: #64748B;
  font-family: 'HE Num Condensed', Arial, sans-serif;
}

.p-cols {
  display: grid;
  /* minmax(0,1fr)：与收入看板同构，防窄屏网格被 min-content 撑宽 */
  grid-template-columns: repeat(12, minmax(0, 1fr));
  gap: 4px;
}

.p-col {
  position: relative;
  border-radius: 8px 8px 0 0;
  cursor: pointer;
  outline: none;
  transition: background 0.15s;
}

.p-col:hover,
.p-col:focus-visible { background: rgba(217, 119, 6, 0.07); }

.p-bars {
  position: relative;
  height: 100%;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  gap: 3px;
}

.bar {
  border-radius: 4px 4px 0 0;
  transition: height 0.6s cubic-bezier(0.2, 0.7, 0.3, 1), bottom 0.6s cubic-bezier(0.2, 0.7, 0.3, 1), filter 0.15s;
}

/* 利润 diverging 柱：绝对定位跨零轴，正绿负红 */
.bar-profit {
  position: absolute;
  left: 50%;
  transform: translateX(-50%);
  width: 16px;
  max-width: 56%;
  border-radius: 4px;
  background: linear-gradient(180deg, #34D399, #16A34A);
}

.bar-profit.is-neg { background: linear-gradient(0deg, #F87171, #C00000); }

.bar-inc { width: 13px; max-width: 38%; background: linear-gradient(180deg, #2DD4BF, #0D9488); }
.bar-cost { width: 13px; max-width: 38%; background: linear-gradient(180deg, #FBBF24, #D97706); }
.p-col:hover .bar { filter: brightness(1.08); }

/* 柱顶/柱底直标：缩略金额，负值红字 */
.p-val {
  position: absolute;
  left: 50%;
  transform: translateX(-50%);
  font-size: 9.5px;
  font-weight: 700;
  color: #15803D;
  white-space: nowrap;
  pointer-events: none;
  font-family: 'HE Num Condensed', Arial, sans-serif;
}

.p-val.neg-text { color: #C00000; }

/* 柱内胶囊直标：柱端贴边时外侧标签会压月份标签，改实心胶囊置柱内保证可读 */
.p-val.is-inside {
  padding: 1px 4px;
  border-radius: 5px;
  background: #16A34A;
  color: #ffffff;
  box-shadow: 0 1px 3px rgba(15, 36, 64, 0.25);
}

.p-val.is-inside.neg-text {
  background: #C00000;
  color: #ffffff;
}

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

.m-label.neg-text { color: #C00000; }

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
.m-tip .tip-neg { color: #FCA5A5; }

.p-col:hover .m-tip,
.p-col:focus-visible .m-tip {
  opacity: 1;
  visibility: visible;
  transform: translateX(-50%) translateY(0);
}

.p-col:nth-child(-n+2) .m-tip { left: 0; transform: translateY(4px); }
.p-col:nth-child(-n+2):hover .m-tip,
.p-col:nth-child(-n+2):focus-visible .m-tip { transform: translateY(0); }
.p-col:nth-child(n+11) .m-tip { left: auto; right: 0; transform: translateY(4px); }
.p-col:nth-child(n+11):hover .m-tip,
.p-col:nth-child(n+11):focus-visible .m-tip { transform: translateY(0); }

/* 累计利润走势带：含零线，正绿负红 */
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
.cum-val { font-size: 14px; font-weight: 700; color: #16A34A; font-family: 'HE Num Condensed', Arial, sans-serif; }
.cum-val.neg-text { color: #C00000; }
.cum-sub { margin-left: auto; font-size: 10.5px; color: #8A94A6; font-family: 'HE Num Condensed', Arial, sans-serif; }

.cum-svg { display: block; width: 100%; height: 56px; }
.cum-zero { stroke: #94A3B8; stroke-width: 1; stroke-dasharray: 3 3; vector-effect: non-scaling-stroke; }
.cum-area { fill: rgba(22, 163, 74, 0.14); }
.cum-area.is-neg { fill: rgba(192, 0, 0, 0.12); }
.cum-line { fill: none; stroke: #16A34A; stroke-width: 1.6; vector-effect: non-scaling-stroke; }
.cum-line.is-neg { stroke: #C00000; }

/* ===== 资金口径面板：四指标栈 + 成本结构堆叠条 ===== */
.stat-stack {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.stat-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 9px 12px;
  border: 1px solid #E4E9F2;
  border-radius: 10px;
  background: linear-gradient(160deg, #ffffff 55%, var(--tcs));
  transition: transform 0.2s, border-color 0.2s, box-shadow 0.2s;
}

.stat-row:hover {
  transform: translateY(-1px);
  border-color: var(--tc);
  box-shadow: 0 6px 16px rgba(15, 36, 64, 0.08);
}

.stat-ico {
  flex: none;
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  border-radius: 8px;
  background: var(--tcs);
  color: var(--tc);
}

.stat-main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.stat-label {
  font-size: 11.5px;
  font-weight: 700;
  line-height: 1.3;
  color: #33415C;
}

.stat-sub {
  font-size: 10px;
  line-height: 1.35;
  color: #8A94A6;
}

.stat-val {
  flex: none;
  font-size: 15px;
  font-weight: 700;
  color: #0F2440;
  white-space: nowrap;
  font-family: 'HE Num Condensed', Arial, 'Liberation Sans', 'Helvetica Neue', sans-serif;
}

.stat-val.neg { color: #C00000; }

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
  background: #FFF7E6;
  color: #92400E;
  font-size: 10.5px;
  font-weight: 700;
  line-height: 16px;
  font-family: 'HE Num Condensed', Arial, sans-serif;
}

.cost-bar {
  display: flex;
  height: 14px;
  border-radius: 7px;
  overflow: hidden;
  background: #EDF1F7;
}

.cost-bar i {
  display: block;
  height: 100%;
  transition: width 0.6s cubic-bezier(0.2, 0.7, 0.3, 1);
}

.seg-dep { background: linear-gradient(90deg, #F59E0B, #D97706); }
.seg-direct { background: linear-gradient(90deg, #60A5FA, #2563EB); }

.cost-legend {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin-top: 8px;
  font-size: 10.5px;
  color: #64748B;
}

.cost-legend span { display: flex; align-items: center; gap: 6px; }

.cash-note {
  margin: 10px 0 0;
  padding: 8px 10px;
  border: 1px dashed #EAD9BE;
  border-radius: 8px;
  background: #FDFAF3;
  font-size: 10.5px;
  line-height: 1.5;
  color: #92400E;
}

@media (max-width: 1100px) {
  .viz-grid { grid-template-columns: 1fr; }
}

@media (max-width: 640px) {
  .kpi-band { grid-template-columns: 1fr; }
  .p-chart { height: 210px; margin-left: 30px; }
  .grid-line span { left: -30px; width: 26px; font-size: 8.5px; }
  .zero-line span { left: -30px; width: 26px; font-size: 8.5px; }
  .bar-profit { width: 10px; }
  .bar-inc,
  .bar-cost { width: 8px; }
  .p-val { font-size: 8px; }
  /* 窄屏列宽仅 ~19px，相邻月直标横向粘连：偶数月直标垂直错行避让（负值下移/正值上移，柱内胶囊不受影响） */
  .p-col:nth-child(even) .p-val.neg-text:not(.is-inside) { transform: translateX(-50%) translateY(11px); }
  .p-col:nth-child(even) .p-val:not(.neg-text):not(.is-inside) { transform: translateX(-50%) translateY(-11px); }
  /* 窄屏列宽 ~19px：月份标签缩字号禁换行；累计头/资金行改换行布局防竖排单字 */
  .m-label { font-size: 8px; white-space: nowrap; }
  /* 窄屏隔月标轴（偶数月可见）：与收入看板同策略 */
  .p-col:nth-child(odd) .m-label { visibility: hidden; }
  .cum-head { flex-wrap: wrap; row-gap: 2px; }
  .cum-title,
  .cum-val { flex: none; }
  .cum-sub { margin-left: 0; flex-basis: 100%; }
  .stat-row { flex-wrap: wrap; row-gap: 4px; }
  .stat-val { flex-basis: 100%; text-align: right; }
  .m-tip { display: none; }
  .panel-hint { display: none; }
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