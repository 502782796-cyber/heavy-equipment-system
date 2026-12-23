<template>
  <div class="report">
    <!-- 筛选栏 -->
    <el-card class="filter-card" shadow="never">
      <el-form :inline="true">
        <el-form-item :label="$t('年份')">
          <el-select v-model="year" style="width: 110px" @change="loadData">
            <el-option v-for="y in yearOptions" :key="y" :label="`${y}年`" :value="y" />
          </el-select>
        </el-form-item>
        <el-form-item>
          <el-button @click="loadData"><el-icon><Refresh /></el-icon>{{ $t('刷新') }}</el-button>
        </el-form-item>
        <el-form-item v-if="hasAlloc">
          <el-popover placement="bottom-start" trigger="hover" :width="330">
            <template #reference>
              <el-icon class="alloc-help"><QuestionFilled /></el-icon>
            </template>
            <div style="font-size: 12px; line-height: 18px; color: #606266">
              <div style="font-weight: 600; margin-bottom: 4px">{{ $t('分摊说明') }}</div>
              <div>{{ $t('平台收入/支出已按当月各项目设备折旧占比分摊，悬浮单元格可查看「实际项目金额 / 分摊平台金额」明细') }}</div>
            </div>
          </el-popover>
        </el-form-item>
      </el-form>
    </el-card>

    <!-- 年度汇总卡片 -->
    <div class="summary-row">
      <div class="summary-card income">
        <div class="card-icon"><el-icon :size="24"><TrendCharts /></el-icon></div>
        <div class="card-body">
          <div class="summary-label">{{ $t('{year}年 收入合计 (Rp)', { year }) }}</div>
          <div class="summary-value">Rp {{ formatMoney(totals.income) }}</div>
        </div>
      </div>
      <div class="summary-card cost">
        <div class="card-icon"><el-icon :size="24"><Money /></el-icon></div>
        <div class="card-body">
          <div class="summary-label">{{ $t('{year}年 支出合计 (Rp)', { year }) }}</div>
          <div class="summary-value">Rp {{ formatMoney(totals.cost) }}</div>
        </div>
      </div>
      <div class="summary-card" :class="totals.profit >= 0 ? 'profit' : 'loss'">
        <div class="card-icon"><el-icon :size="24"><Coin /></el-icon></div>
        <div class="card-body">
          <div class="summary-label">{{ $t('{year}年 盈利合计 (Rp)', { year }) }}</div>
          <div class="summary-value">Rp {{ formatMoney(totals.profit) }}</div>
        </div>
      </div>
      <div class="summary-card payment">
        <div class="card-icon"><el-icon :size="24"><CreditCard /></el-icon></div>
        <div class="card-body">
          <div class="summary-label">{{ $t('{year}年 回款合计 (Rp)', { year }) }}</div>
          <div class="summary-value">Rp {{ formatMoney(totals.payment) }}</div>
        </div>
      </div>
      <div class="summary-card unpaid">
        <div class="card-icon"><el-icon :size="24"><Wallet /></el-icon></div>
        <div class="card-body">
          <div class="summary-label">{{ $t('{year}年 未回款合计 (Rp)', { year }) }}</div>
          <div class="summary-value">Rp {{ formatMoney(totals.income - totals.payment) }}</div>
        </div>
      </div>
    </div>

    <!-- Excel 式明细表：收入 / 支出 / 盈利（标签页切换） -->
    <el-card
      ref="tableCardRef"
      shadow="never"
      class="table-card"
      :class="{ 'fullscreen-card': isFullscreen }"
      :style="{ '--cell-pad': cellPad + 'px' }"
    >
      <el-button
        class="fullscreen-btn"
        circle
        size="small"
        :title="isFullscreen ? $t('退出全屏') : $t('全屏展示')"
        @click="toggleFullscreen"
      >
        <el-icon><component :is="isFullscreen ? Aim : FullScreenIcon" /></el-icon>
      </el-button>
      <el-tabs v-model="activeTab" class="metric-tabs">
        <el-tab-pane v-for="t in tables" :key="t.key" :label="t.title" :name="t.key">
          <!-- 逐日视图提示条：返回月度视图 -->
          <div v-if="dayMode.active" class="daymode-bar">
            <span class="daymode-title">{{ dayMode.month }}月{{ $t('每日明细') }}</span>
            <span class="daily-hint">{{ $t('每日明细为直接归属该项目的记录，不含平台费用分摊') }}</span>
            <el-button link type="primary" @click="closeDayMode">{{ $t('返回月度视图') }}</el-button>
          </div>
          <AdaptiveTable
            class="project-report-table"
            :data="displayRowsMap[t.key]"
            v-loading="loading || dayMode.loading"
            border
            size="small"
            :max-height="tableMaxH"
            show-summary
            :row-class-name="rowClassName"
            :summary-method="summaryMethods[t.key]"
            :span-method="spanMethods[t.key]"
          >
            <el-table-column
              prop="parent_name"
              :label="firstColLabel(t.key)"
              width="176"
              fixed
              show-overflow-tooltip
              header-align="center"
            >
              <template #default="{ row }">
                <!-- 设备明细行：借用母项目列显示设备编码；支出类别行：显示支出类别（同类合并）；加载中/无数据提示行横跨整表 -->
                <span v-if="row._eq">{{ row._eqCode || '-' }}</span>
                <span v-else-if="row._eqNote" class="zero-text">{{ row._eqNote }}</span>
                <span v-else-if="row._cat">{{ row._category }}</span>
                <span
                  v-else
                  class="parent-name"
                  :class="{ 'zero-text': !row.parent_name }"
                  :style="{ '--parent-span': row._parentSpan || 1 }"
                  :title="row.parent_name"
                >{{ row.parent_name || '-' }}</span>
              </template>
            </el-table-column>
            <el-table-column
              prop="project_name"
              :label="secondColLabel(t.key)"
              width="176"
              fixed
              show-overflow-tooltip
              header-align="center"
            >
              <template #default="{ row }">
                <!-- 设备明细行：借用项目列显示设备名称；支出类别行：显示消费类型 -->
                <span v-if="row._eq">{{ row._eqName || '-' }}</span>
                <span v-else-if="row._eqNote"></span>
                <span v-else-if="row._cat">{{ row._type }}</span>
                <div v-else class="proj-cell">
                  <!-- 明细下拉箭头：仅收入→设备明细；支出标签改为子项目名超链接跳转支出汇总 -->
                  <el-button
                    v-if="row.project_id != null && t.key === 'income'"
                    class="proj-drill"
                    :class="{ 'is-open': isEqExpanded(t.key, row) }"
                    link
                    size="small"
                    :title="$t('设备明细')"
                    @click.stop="toggleEquip(t.key, row)"
                  >
                    <el-icon><ArrowDown /></el-icon>
                  </el-button>
                  <span v-else-if="t.key !== 'cost'" class="proj-drill-placeholder"></span>
                  <el-link
                    v-if="t.key === 'cost' && row.project_id != null"
                    type="primary"
                    class="proj-link"
                    :title="`${row.project_name} · ${$t('弹出支出汇总')}`"
                    @click="goCostSummary(row)"
                  >{{ row.project_name }}</el-link>
                  <span v-else :class="{ 'zero-text': !row.hasData }" :title="row.project_name">{{ row.project_name }}</span>
                </div>
              </template>
            </el-table-column>
            <!-- 月度视图：12 个月份列（表头带向左下钻箭头，点击进入当月逐日视图） -->
            <el-table-column
              v-for="m in (dayMode.active ? 0 : 12)"
              :key="m"
              :prop="`m${m}`"
              min-width="80"
              align="right"
              header-align="center"
              class-name="pay-col"
            >
              <template #header>
                <div class="mhead" :class="{ 'has-drill': t.key === 'income' }">
                  <span :title="`${m}月(Rp)`">{{ m }}月<span class="month-unit">(Rp)</span></span>
                  <!-- 每日明细下钻箭头：仅收入标签页提供 -->
                  <el-button
                    v-if="t.key === 'income'"
                    class="mhead-drill"
                    link
                    size="small"
                    :title="$t('每日明细')"
                    @click.stop="openDayMode(m)"
                  >
                    <el-icon><ArrowLeft /></el-icon>
                  </el-button>
                </div>
              </template>
              <template #default="{ row }">
                <!-- 设备/支出类别明细行：直接显示当月数值（无背景色/悬浮/下钻） -->
                <span v-if="row._eq || row._cat" :class="[cellClass(row[`m${m}`], t.key), 'num-cell']">{{ formatCell(row[`m${m}`]) }}</span>
                <div v-else class="mcell">
                  <!-- 收入表：整格背景色标示回款情况（全部回款绿色 / 回款率<30% 红色 / 其他浅蓝色）+ 悬浮仅显示回款率 -->
                  <!-- 悬浮提示统一由页面共享的 HoverTip 显示，不再每格挂一个 el-tooltip -->
                  <div
                    v-if="t.key === 'income' && (Number(row[`m${m}`]) || 0) > 0"
                    class="pay-cell"
                    :class="payCellClass(row, m)"
                    @mouseenter="showTip($event, () => payTooltip(row, m))"
                    @mouseleave="hideTip"
                  >
                    <span class="pay-text">{{ formatCell(row[`m${m}`]) }}</span>
                  </div>
                  <!-- 支出/盈利表：含平台分摊时悬浮显示明细（收入表月列仅显示实际收入，分摊另见平台收入列） -->
                  <span
                    v-else-if="t.key !== 'income' && (Number(row[`a${m}`]) || 0) !== 0"
                    :class="[cellClass(row[`m${m}`], t.key), 'alloc-cell', 'num-cell']"
                    @mouseenter="showTip($event, () => metricTooltipLines(row, m, t.key))"
                    @mouseleave="hideTip"
                  >{{ formatCell(row[`m${m}`]) }}</span>
                  <span v-else :class="[cellClass(row[`m${m}`], t.key), 'num-cell']">{{ formatCell(row[`m${m}`]) }}</span>
                </div>
              </template>
            </el-table-column>
            <!-- 逐日视图：隐藏月份列，按当月天数展开（30 天 = 30 列）；仅项目直接归属记录，不含平台分摊 -->
            <el-table-column
              v-for="d in (dayMode.active ? dayMode.dim : 0)"
              :key="'d' + d"
              :prop="`day${d}`"
              :label="`${d}日`"
              label-class-name="day-heading"
              min-width="72"
              align="right"
              header-align="center"
              class-name="pay-col"
            >
              <template #default="{ row }">
                <!-- 逐日列：仅显示当日数值（无回款背景色/悬浮），项目行为当日收入总额 -->
                <span v-if="row._eqNote" class="zero-text">-</span>
                <span v-else :class="[cellClass(row[`day${d}`], t.key), 'num-cell']">{{ formatCell(row[`day${d}`]) }}</span>
              </template>
            </el-table-column>
            <el-table-column v-if="!dayMode.active" prop="total" :label="totalLabel(t.key)" width="120" align="right" fixed="right" show-overflow-tooltip header-align="center">
              <template #default="{ row }">
                <span :class="['total-cell', cellClass(row.total, t.key)]">{{ formatMoney(row.total) }}</span>
              </template>
            </el-table-column>
            <el-table-column
              v-if="t.key === 'income' && !dayMode.active"
              prop="totalPay"
              :label="$t('已回款(Rp)')"
              width="100"
              align="right"
              fixed="right"
              show-overflow-tooltip
              header-align="center"
            >
              <template #default="{ row }">
                <span v-if="row._eq" class="zero-text">-</span>
                <span v-else-if="row._eqNote"></span>
                <span v-else class="total-cell">{{ formatMoney(row.totalPay) }}</span>
              </template>
            </el-table-column>
            <el-table-column
              v-if="t.key === 'income' && !dayMode.active"
              prop="unpaid"
              :label="$t('未回款(Rp)')"
              width="100"
              align="right"
              fixed="right"
              show-overflow-tooltip
              header-align="center"
            >
              <template #default="{ row }">
                <span v-if="row._eq" class="zero-text">-</span>
                <span v-else-if="row._eqNote"></span>
                <span v-else class="total-cell">{{ formatMoney(row.unpaid) }}</span>
              </template>
            </el-table-column>
            <!-- 收入表最后一列：平台收入 = 全年 12 个月分摊平台收入合计（月列仅显示项目实际收入） -->
            <el-table-column
              v-if="t.key === 'income' && !dayMode.active"
              prop="platformTotal"
              :label="$t('平台收入(Rp)')"
              width="100"
              align="right"
              fixed="right"
              show-overflow-tooltip
              header-align="center"
            >
              <template #default="{ row }">
                <span v-if="row._eq" class="zero-text">-</span>
                <span v-else-if="row._eqNote"></span>
                <span v-else class="total-cell">{{ formatMoney(row.platformTotal) }}</span>
              </template>
            </el-table-column>
          </AdaptiveTable>
        </el-tab-pane>
      </el-tabs>
    </el-card>

    <!-- 全页共享的单元格悬浮提示（回款率 / 分摊明细） -->
    <HoverTip ref="hoverTipRef" :delay="TIP_DELAY" />

    <!-- 支出汇总弹窗：支出标签子项目超链接点击弹出（不跳页），全屏尺寸与支出汇总页面一致 -->
    <el-dialog
      v-model="costPopupVisible"
      :title="costPopupTitle"
      fullscreen
      class="cost-popup"
      destroy-on-close
    >
      <CostSummary v-if="costPopupVisible" embedded :initial-year="year" :initial-project-id="costPopupRow?.project_id" />
    </el-dialog>

    <!-- 每日明细：改为表内逐日列视图（月份表头向左箭头下钻），不再使用弹窗 -->
  </div>
</template>

<script setup lang="ts">
import AdaptiveTable from '../components/AdaptiveTable.vue'
import { useI18n } from 'vue-i18n'
const { t } = useI18n()
import { ref, reactive, computed, onMounted, onBeforeUnmount, nextTick, watch, defineAsyncComponent } from 'vue'
import { ElMessage } from 'element-plus'
import { Refresh, TrendCharts, Money, Coin, CreditCard, Wallet, Aim, ArrowDown, ArrowLeft, QuestionFilled } from '@element-plus/icons-vue'
import { FullScreen as FullScreenIcon } from '@element-plus/icons-vue'
import { reportApi, projectApi } from '../api'
import { formatMoneyShort, formatMoneyFull } from '../utils/money'
import HoverTip from '../components/HoverTip.vue'

// 支出汇总弹窗内容：懒加载独立 chunk（含 echarts），点开弹窗才加载
const CostSummary = defineAsyncComponent(() => import('./CostSummary.vue'))

const year = ref(new Date().getFullYear())
const yearOptions = ref<number[]>([new Date().getFullYear()])
const loading = ref(false)

// 支出标签：子项目名超链接 → 弹出支出汇总窗口（不跳转），年份/项目自动传入
const costPopupVisible = ref(false)
const costPopupRow = ref<any>(null)
const costPopupTitle = computed(() => `${t('支出汇总')} · ${costPopupRow.value?.project_name || ''} · ${year.value}年`)
const goCostSummary = (row: any) => {
  costPopupRow.value = row
  costPopupVisible.value = true
}

// 表格高度自适应：撑满到页面底部；全屏时按项目行数动态计算行高，一屏完整展示
const tableCardRef = ref<any>()
const tableMaxH = ref(480)
const isFullscreen = ref(false)
const cellPad = ref(4) // 单元格上下内边距（行高 = 23 行高 + 2×cellPad + 1 边框）

const updateTableHeight = () => {
  const el = tableCardRef.value?.$el as HTMLElement | undefined
  if (isFullscreen.value) {
    const vh = window.innerHeight
    // 全屏时：表格可用高度 = 视口 - 卡片内边距/标签头/留白
    tableMaxH.value = Math.max(300, vh - 100)
    // 按项目行数动态计算行高：可用高度（扣除表头/总计行）/ 行数 → 单元格内边距
    const rowCount = Math.max(1, (baseRowsMap.value[activeTab.value as TabKey] || []).length)
    const availH = tableMaxH.value - 66 // 表头 ~32 + 总计行 ~32 + 边框
    const targetRowH = Math.min(48, Math.max(24, availH / rowCount))
    cellPad.value = Math.max(0, Math.min(12, Math.round(((targetRowH - 24) / 2) * 10) / 10))
    return
  }
  cellPad.value = 4
  if (!el) return
  // 以可见表格的实际起点计算，包含标签栏和逐日视图提示栏的高度。
  const current = Array.from(el.querySelectorAll<HTMLElement>('.adaptive-table')).find(t => t.offsetWidth)
  const main = el.closest('.el-main')
  if (!current || !main) return
  const top = current.getBoundingClientRect().top + main.scrollTop
  const padding = parseFloat(getComputedStyle(main).paddingBottom) + parseFloat(getComputedStyle(current.closest('.el-card__body')!).paddingBottom)
  tableMaxH.value = Math.max(260, Math.floor(main.getBoundingClientRect().bottom - top - padding - 3))
}

// 全屏切换（CSS 覆盖层方式：保留悬浮 tooltip 可用，原生 Fullscreen API 会让 body 层 tooltip 不可见）
const toggleFullscreen = () => {
  isFullscreen.value = !isFullscreen.value
  nextTick(() => setTimeout(updateTableHeight, 50))
}

const onEscKey = (e: KeyboardEvent) => {
  if (e.key === 'Escape' && isFullscreen.value) toggleFullscreen()
}

const rows = ref<any[]>([])           // 后端返回的 项目×月份 明细
const projectOptions = ref<any[]>([]) // 全部项目（用于补零行）
const totals = ref({ income: 0, cost: 0, profit: 0, payment: 0 })
const hasAlloc = ref(false)           // 当年是否存在平台费用分摊

const tables = [
  { key: 'income', title: t('收入') },
  { key: 'cost', title: t('支出') },
  { key: 'profit', title: t('盈利') }
]
const activeTab = ref('income')

// 合计列表头：收入表显示 累计结算，支出/盈利表显示 总支出/总盈利
const totalLabel = (key: string) => {
  const name = key === 'income' ? t('累计结算') : key === 'cost' ? t('总支出') : t('总盈利')
  return `${name}(Rp)`
}

const formatMoney = (v: any) => {
  const n = Number(v) || 0
  return n.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

const formatCell = (v: any) => {
  const n = Number(v) || 0
  if (n === 0) return '-'
  return n.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

const cellClass = (v: any, key: string) => {
  const n = Number(v) || 0
  if (n === 0) return 'zero-text'
  if (key === 'profit') return n >= 0 ? 'profit-text' : 'loss-text'
  return ''
}

// ===== 收入表：整格背景色标示回款情况 =====
// 回款率（0~100）= 当月实际回款 / 当月实际收入（收入表月列仅含实际部分）
const payPercent = (row: any, m: number) => {
  const income = Number(row[`d${m}`]) || 0
  if (income <= 0) return 0
  const payment = Number(row[`pd${m}`]) || 0
  return Math.min(100, Math.round((payment / income) * 1000) / 10)
}

// 全部回款(100%)绿色；回款率<30%红色；其他浅蓝色
const payCellClass = (row: any, m: number) => {
  const pct = payPercent(row, m)
  if (pct >= 100) return 'cell-paid'
  if (pct < 30) return 'cell-low'
  return 'cell-mid'
}

const payTooltip = (row: any, m: number) => {
  const income = Number(row[`d${m}`]) || 0
  const payment = Number(row[`pd${m}`]) || 0
  return t('回款率 {pct}%（回款 Rp {pay} / 收入 Rp {inc}）', { pct: payPercent(row, m).toFixed(1), pay: formatMoneyFull(payment), inc: formatMoneyFull(income) })
}

// 单元格悬浮提示：全页共用一个 tooltip，悬停 TIP_DELAY 毫秒后显示（快速划过不弹出）
const TIP_DELAY = 300
const hoverTipRef = ref<InstanceType<typeof HoverTip>>()
const showTip = (e: MouseEvent, content: () => string | string[]) => {
  hoverTipRef.value?.show(e.currentTarget as HTMLElement, content)
}
const hideTip = () => hoverTipRef.value?.hide()

// 收入单元格悬浮：仅显示回款率（平台分摊金额见行尾平台收入列）
// 支出/盈利单元格悬浮明细：实际项目金额 + 分摊平台金额
const metricTooltipLines = (row: any, m: number, key: string) => {
  const label = key === 'cost' ? t('支出') : t('盈利')
  return [
    t('实际项目{l} Rp {v}', { l: label, v: formatMoneyFull(row[`d${m}`]) }),
    t('分摊平台{l} Rp {v}', { l: label, v: formatMoneyFull(row[`a${m}`]) }),
    t('合计 Rp {v}', { v: formatMoneyFull(row[`m${m}`]) })
  ]
}

// 透视：行=项目，列 m1..m12 + total（key: income|cost|profit）；逐日视图时额外注入 day1..dayN
const buildRows = (key: 'income' | 'cost' | 'profit') => {
  const map = new Map<string, any>()
  // 先放全部项目（补零）
  for (const p of projectOptions.value) {
    map.set(String(p.id), { project_id: p.id, project_name: p.project_name, parent_name: p.parent_project_name || '', hasData: false })
  }
  // 填充后端数据（含 projects 表里不存在的历史项目）
  for (const r of rows.value) {
    const pkey = r.project_id == null ? 'null' : String(r.project_id)
    if (!map.has(pkey)) {
      map.set(pkey, { project_id: r.project_id, project_name: r.project_name, parent_name: r.parent_name || '', hasData: false })
    }
    const row = map.get(pkey)!
    if (r.parent_name) row.parent_name = r.parent_name
    row.hasData = true
    const m = parseInt(String(r.period).slice(5, 7), 10)
    if (m >= 1 && m <= 12) {
      row[`v${m}`] = Number(r[key]) || 0
      if (key === 'income') {
        row[`p${m}`] = Number(r.payment) || 0
        row[`pd${m}`] = Number(r.payment_direct) || 0
        row[`d${m}`] = Number(r.income_direct) || 0
        row[`a${m}`] = Number(r.income_alloc) || 0
      } else if (key === 'cost') {
        row[`d${m}`] = Number(r.cost_direct) || 0
        row[`a${m}`] = Number(r.cost_alloc) || 0
      } else {
        // 盈利：实际盈利 = 实际收入 - 实际支出；分摊盈利 = 分摊收入 - 分摊支出
        row[`d${m}`] = (Number(r.income_direct) || 0) - (Number(r.cost_direct) || 0)
        row[`a${m}`] = (Number(r.income_alloc) || 0) - (Number(r.cost_alloc) || 0)
      }
    }
  }
  // 展开成数值列（携带每月回款金额 p1..p12、实际金额 d1..d12、分摊金额 a1..a12）
  const out: any[] = []
  for (const row of map.values()) {
    const item: any = { project_id: row.project_id, project_name: row.project_name, parent_name: row.parent_name || '', hasData: row.hasData }
    const isIncome = key === 'income'
    let total = 0
    for (let m = 1; m <= 12; m++) {
      const v = Number(row[`v${m}`]) || 0
      const direct = Number(row[`d${m}`]) || 0
      // 收入表月列仅显示项目实际收入（不含平台分摊，分摊金额单独展示在平台收入列）；支出/盈利表仍为含分摊合计
      item[`m${m}`] = isIncome ? direct : v
      item[`p${m}`] = Number(row[`p${m}`]) || 0
      item[`pd${m}`] = Number(row[`pd${m}`]) || 0
      item[`d${m}`] = direct
      item[`a${m}`] = Number(row[`a${m}`]) || 0
      // 累计结算：收入表只算项目直接收入（与前方月列合计一致，不含平台分摊）；支出/盈利表为含分摊合计
      total += isIncome ? direct : v
    }
    item.total = Number(total.toFixed(2))
    // 已回款：收入表取项目直接回款（不含平台分摊回款）；未回款 = 累计结算 - 已回款
    let totalPay = 0
    for (let m = 1; m <= 12; m++) totalPay += Number(isIncome ? row[`pd${m}`] : row[`p${m}`]) || 0
    item.totalPay = Number(totalPay.toFixed(2))
    item.unpaid = Number((item.total - item.totalPay).toFixed(2))
    // 平台收入 = 全年平台分摊收入合计（a1..a12）；1-12 月各列仅含项目实际收入，平台部分单独在此列展示（仅收入表使用）
    let platformTotal = 0
    for (let m = 1; m <= 12; m++) platformTotal += Number(row[`a${m}`]) || 0
    item.platformTotal = Number(platformTotal.toFixed(2))
    // 逐日视图：从当月矩阵数据注入 day1..dayN（项目行=当日收入/支出/盈利总额；设备行在 displayRows 单独注入）
    if (dayMode.active) {
      const mx = dayMode.rows.get(item.project_id == null ? 'null' : String(item.project_id))
      const metric = key === 'income' ? 'income' : key === 'cost' ? 'cost' : 'profit'
      for (let d = 1; d <= dayMode.dim; d++) {
        item[`day${d}`] = mx ? (Number((mx as any)[metric][d - 1]) || 0) : 0
      }
    }
    out.push(item)
  }
  // 有数据的项目在前；同组内按 母项目名 + 项目名 排序
  out.sort((a, b) => {
    if (a.hasData !== b.hasData) return a.hasData ? -1 : 1
    const pa = String(a.parent_name || '').localeCompare(String(b.parent_name || ''), 'zh-CN')
    if (pa !== 0) return pa
    return String(a.project_name).localeCompare(String(b.project_name), 'zh-CN')
  })
  // 计算母项目列合并信息：相邻行母项目相同时合并为一个单元格（无母项目的不合并）
  let i = 0
  while (i < out.length) {
    const pn = String(out[i].parent_name || '')
    let j = i + 1
    if (pn) {
      while (j < out.length && String(out[j].parent_name || '') === pn) j++
    }
    out[i]._parentSpan = pn ? j - i : 1
    for (let k = i + 1; k < j; k++) out[k]._parentSpan = 0
    i = j
  }
  return out
}

const getSummaries = ({ columns }: any, key: TabKey) => {
  const data = baseRowsMap.value[key]
  return columns.map((col: any) => {
    if (col.type === 'expand') return ''
    if (col.property === 'parent_name') return t('总计')
    const prop = col.property
    if (!prop || prop === 'project_name') return ''
    const sum = data.reduce((acc, r) => acc + (Number(r[prop]) || 0), 0)
    return formatMoney(sum)
  })
}

// ===== 下钻：项目→明细（向下箭头，展开为插入的明细行；收入=设备明细，支出=支出类别明细） =====
// 已展开项目（按 tab 分开记录）
const expandedKeys = reactive<Record<string, Set<string>>>({ income: new Set(), cost: new Set(), profit: new Set() })
const isEqExpanded = (tabKey: string, row: any) => expandedKeys[tabKey]?.has(String(row.project_id)) ?? false
// 当前 tab 是否有展开的项目（有则前两列表头切换：收入→设备编码/设备名称；支出→支出类别/消费类型）
const isEquipMode = (tabKey: string) => (expandedKeys[tabKey]?.size || 0) > 0
const firstColLabel = (tabKey: string) => {
  if (!isEquipMode(tabKey)) return t('母项目')
  return tabKey === 'cost' ? t('支出类别') : t('设备编码')
}
const secondColLabel = (tabKey: string) => {
  if (!isEquipMode(tabKey)) return t('项目')
  return tabKey === 'cost' ? t('消费类型') : t('设备名称')
}

const toggleEquip = (tabKey: string, row: any) => {
  const set = expandedKeys[tabKey]
  if (!set) return
  const key = String(row.project_id)
  if (set.has(key)) {
    set.delete(key)
  } else {
    set.add(key)
    if (tabKey === 'cost') loadCostDetail(row)
    else loadEquipDetail(row)
  }
}

// 展示行：在已展开项目行后插入明细行（借用列结构 + 逐月数值）
// 收入/盈利：设备明细来自 project-equipment-detail 接口的 monthly 字段（收入=结算收入；支出=折旧+直接支出；盈利=收入-支出）
// 支出：类别明细来自 project-cost-detail 接口（支出类别×消费类型×12 月；折旧已聚合为全部设备一条）
const eqMetricKey: Record<string, 'income' | 'cost' | 'profit'> = { income: 'income', cost: 'cost', profit: 'profit' }
const buildDisplayRows = (tabKey: TabKey) => {
  const list = baseRowsMap.value[tabKey]
  const expanded = expandedKeys[tabKey]
  const out: any[] = []
  for (const r of list) {
    out.push(r)
    if (expanded?.has(String(r.project_id))) {
      if (tabKey === 'cost') {
        // 支出类别明细行：前两列显示 支出类别/消费类型，后续列为该类型逐月支出
        const detail = costDetails[eqKey(r)]
        if (!detail || detail.loading) {
          out.push({ _eqNote: t('加载中...'), _parentSpan: 1 })
        } else {
          const catRows: any[] = []
          for (const cr of detail.rows) {
            const catRow: any = {
              _cat: true,
              _category: t(cr.category_label || cr.category),
              _type: t(cr.type_label || cr.type),
              project_id: null,
              parent_name: '',
              project_name: ''
            }
            let total = 0
            for (let m = 1; m <= 12; m++) {
              const v = Number(cr.monthly?.[m - 1]) || 0
              catRow[`m${m}`] = v
              total += v
            }
            catRow.total = Number(total.toFixed(2))
            catRows.push(catRow)
          }
          // 平台分摊行：项目行月值含平台分摊，补一行保证展开明细合计与项目行一致
          let allocTotal = 0
          const allocRow: any = { _cat: true, _category: t('平台分摊'), _type: t('平台费用分摊'), project_id: null, parent_name: '', project_name: '' }
          for (let m = 1; m <= 12; m++) {
            const v = Number(r[`a${m}`]) || 0
            allocRow[`m${m}`] = v
            allocTotal += v
          }
          if (allocTotal !== 0) {
            allocRow.total = Number(allocTotal.toFixed(2))
            catRows.push(allocRow)
          }
          if (!catRows.length) {
            out.push({ _eqNote: t('暂无支出明细数据'), _parentSpan: 1 })
          } else {
            // 同类别相邻行合并首列（支出类别列 rowspan）
            let i = 0
            while (i < catRows.length) {
              const cn = catRows[i]._category
              let j = i + 1
              while (j < catRows.length && catRows[j]._category === cn) j++
              catRows[i]._parentSpan = j - i
              for (let k = i + 1; k < j; k++) catRows[k]._parentSpan = 0
              i = j
            }
            out.push(...catRows)
          }
        }
        continue
      }
      const detail = eqDetails[eqKey(r)]
      if (!detail || detail.loading) {
        out.push({ _eqNote: t('加载中...'), _parentSpan: 1 })
      } else if (!detail.rows.length) {
        out.push({ _eqNote: t('暂无设备明细数据'), _parentSpan: 1 })
      } else {
        const mk = eqMetricKey[tabKey] || 'income'
        for (const eq of detail.rows) {
          const vals: number[] = eq.monthly?.[mk] || []
          const eqRow: any = {
            _eq: true,
            _eqCode: eq.equipment_code,
            _eqName: eq.equipment_name,
            project_id: null,
            parent_name: '',
            project_name: eq.equipment_name,
            _parentSpan: 1
          }
          let total = 0
          for (let m = 1; m <= 12; m++) {
            const v = Number(vals[m - 1]) || 0
            eqRow[`m${m}`] = v
            total += v
          }
          // 逐日视图：注入单台设备逐日数值（结算收入/折旧+直接支出/盈利）
          if (dayMode.active) {
            const emx = dayMode.equipRows.get(`${r.project_id}:${eq.equipment_id}`)
            const evals: number[] = emx ? (emx as any)[mk] || [] : []
            for (let d = 1; d <= dayMode.dim; d++) {
              eqRow[`day${d}`] = Number(evals[d - 1]) || 0
            }
          }
          eqRow.total = Number(total.toFixed(2))
          eqRow.totalPay = 0
          eqRow.unpaid = 0
          eqRow.platformTotal = 0
          out.push(eqRow)
        }
      }
    }
  }
  // 重算母项目列合并：设备行/类别行/提示行打断合并组（避免 rowspan 跨过明细行；类别行保留预算的同类合并 span）
  let i = 0
  while (i < out.length) {
    if (out[i]._eq || out[i]._eqNote) { out[i]._parentSpan = 1; i++; continue }
    if (out[i]._cat) { i++; continue }
    const pn = String(out[i].parent_name || '')
    let j = i + 1
    if (pn) {
      while (j < out.length && !out[j]._eq && !out[j]._eqNote && !out[j]._cat && String(out[j].parent_name || '') === pn) j++
    }
    out[i]._parentSpan = pn ? j - i : 1
    for (let k = i + 1; k < j; k++) out[k]._parentSpan = 0
    i = j
  }
  return out
}

// 透视结果缓存：仅在数据/展开/逐日视图变化时重算（模板里直接调用函数会导致每次渲染三张表全量重算、整表重绘）
type TabKey = 'income' | 'cost' | 'profit'
const baseRowsMap = computed<Record<TabKey, any[]>>(() => ({
  income: buildRows('income'),
  cost: buildRows('cost'),
  profit: buildRows('profit')
}))
const displayRowsMap = computed<Record<TabKey, any[]>>(() => ({
  income: buildDisplayRows('income'),
  cost: buildDisplayRows('cost'),
  profit: buildDisplayRows('profit')
}))

// 表格回调保持固定引用（内联箭头函数每次渲染都是新对象，会让 el-table 认为配置变化而重绘）
const rowClassName = ({ row }: any) => (row._eq || row._cat ? 'detail-row' : row._eqNote ? 'note-row' : '')
const summaryMethods: Record<string, (p: any) => any[]> = {
  income: (p: any) => getSummaries(p, 'income'),
  cost: (p: any) => getSummaries(p, 'cost'),
  profit: (p: any) => getSummaries(p, 'profit')
}
const spanMethods: Record<string, (args: any) => any> = {
  income: (args: any) => spanMethod(args, 'income'),
  cost: (args: any) => spanMethod(args, 'cost'),
  profit: (args: any) => spanMethod(args, 'profit')
}

// 总列数：月度视图=母项目+项目+12个月+合计列(+收入表平台收入/已回款/未回款)；逐日视图=母项目+项目+当月天数
const totalColCount = (tabKey: string) => {
  if (dayMode.active) return 2 + dayMode.dim
  return tabKey === 'income' ? 18 : 15
}

// 合并单元格：提示行首格横跨整行；设备行不参与合并；普通行按母项目合并
const spanMethod = ({ row, columnIndex }: any, tabKey: string) => {
  if (row._eqNote) {
    if (columnIndex === 0) return { rowspan: 1, colspan: totalColCount(tabKey) }
    return { rowspan: 0, colspan: 0 }
  }
  if (columnIndex === 0) {
    const span = Number(row._parentSpan ?? 1)
    return { rowspan: span, colspan: span > 0 ? 1 : 0 }
  }
}

// 设备明细缓存（年份变化时清空）
type EqDetail = { loading: boolean; rows: any[]; totals: any }
const eqDetails = reactive<Record<string, EqDetail>>({})
const eqKey = (row: any) => `${year.value}:${row.project_id}`

const loadEquipDetail = async (row: any) => {
  const key = eqKey(row)
  if (eqDetails[key]) return
  eqDetails[key] = { loading: true, rows: [], totals: null }
  try {
    const res: any = await reportApi.getProjectEquipmentDetail({ project_id: row.project_id, year: year.value })
    eqDetails[key].rows = res.data?.rows || []
    eqDetails[key].totals = res.data?.totals || null
  } catch (e) {
    console.error('加载设备明细失败', e)
    ElMessage.error(t('加载失败'))
    delete eqDetails[key]
  } finally {
    if (eqDetails[key]) eqDetails[key].loading = false
  }
}

// 支出类别明细缓存（年份变化时清空）
type CostDetail = { loading: boolean; rows: any[] }
const costDetails = reactive<Record<string, CostDetail>>({})

const loadCostDetail = async (row: any) => {
  const key = eqKey(row)
  if (costDetails[key]) return
  costDetails[key] = { loading: true, rows: [] }
  try {
    const res: any = await reportApi.getProjectCostDetail({ project_id: row.project_id, year: year.value })
    costDetails[key].rows = res.data?.rows || []
  } catch (e) {
    console.error('加载支出类别明细失败', e)
    ElMessage.error(t('加载失败'))
    delete costDetails[key]
  } finally {
    if (costDetails[key]) costDetails[key].loading = false
  }
}

// ===== 下钻：月份表头→当月逐日视图（收缩隐藏月列/合计列，按当月天数展开 day1..dayN） =====
type DayMatrixRow = { project_id: number | null; income: number[]; payment: number[]; cost: number[]; profit: number[] }
type DayEqMatrixRow = { project_id: number; equipment_id: number; income: number[]; cost: number[]; profit: number[] }
const dayMode = reactive<{
  active: boolean; month: number; dim: number; loading: boolean;
  rows: Map<string, DayMatrixRow>;
  equipRows: Map<string, DayEqMatrixRow>
}>({ active: false, month: 0, dim: 0, loading: false, rows: new Map(), equipRows: new Map() })

const openDayMode = async (m: number) => {
  dayMode.loading = true
  try {
    const res: any = await reportApi.getProjectDailyMatrix({ year: year.value, month: m })
    const data = res.data || {}
    dayMode.rows = new Map(
      (data.rows || []).map((r: any) => [r.project_id == null ? 'null' : String(r.project_id), r])
    )
    dayMode.equipRows = new Map(
      (data.equip_rows || []).map((r: any) => [`${r.project_id}:${r.equipment_id}`, r])
    )
    dayMode.dim = Number(data.dim) || new Date(year.value, m, 0).getDate()
    dayMode.month = m
    dayMode.active = true
    nextTick(updateTableHeight)
  } catch (e) {
    console.error('加载每日明细失败', e)
    ElMessage.error(t('加载失败'))
  } finally {
    dayMode.loading = false
  }
}

const closeDayMode = () => {
  dayMode.active = false
  dayMode.rows = new Map()
  dayMode.equipRows = new Map()
  dayMode.dim = 0
  nextTick(updateTableHeight)
}

// 逐日视图：仅展示当日数值（无回款背景色/悬浮回款率）

// 加载某年数据
const loadData = async () => {
  loading.value = true
  try {
    const res: any = await reportApi.getProjectProfit({ granularity: 'month', year: year.value })
    rows.value = res.data?.rows || []
    totals.value = res.data?.totals || { income: 0, cost: 0, profit: 0, payment: 0 }
    const months = res.data?.platform_allocation?.months || []
    hasAlloc.value = months.some((mth: any) => mth.platform_income !== 0 || mth.platform_cost !== 0)
  } catch (e) {
    console.error('加载项目盈亏统计失败', e)
  } finally {
    loading.value = false
  }
}

// 年份切换：清空设备/支出类别明细缓存 + 收起展开行 + 退出逐日视图
watch(year, () => {
  for (const k of Object.keys(eqDetails)) delete eqDetails[k]
  for (const k of Object.keys(costDetails)) delete costDetails[k]
  for (const k of Object.keys(expandedKeys)) expandedKeys[k].clear()
  if (dayMode.active) closeDayMode()
})

// 初始化：拉全部月份数据推导可选年份 + 项目列表（报表以子项目为维度：排除母项目；平台支出不单独统计，已按折旧比例平摊到其他项目）
const init = async () => {
  try {
    const [allRes, projRes] = await Promise.all([
      reportApi.getProjectProfit({ granularity: 'month' }),
      projectApi.getList({ page_size: 500 })
    ])
    const allRows = (allRes as any).data?.rows || []
    const years = new Set<number>([new Date().getFullYear()])
    for (const r of allRows) {
      const y = parseInt(String(r.period).slice(0, 4), 10)
      if (!isNaN(y)) years.add(y)
    }
    yearOptions.value = Array.from(years).sort((a, b) => b - a)
    projectOptions.value = ((projRes as any).data || []).filter(
      (p: any) => p.project_type !== 'parent' && p.project_type !== 'platform'
    )
  } catch (e) {
    console.error('初始化报表失败', e)
  }
  await loadData()
}

onMounted(() => {
  init().then(() => nextTick(updateTableHeight))
  window.addEventListener('resize', updateTableHeight)
  window.addEventListener('keydown', onEscKey)
})

onBeforeUnmount(() => {
  window.removeEventListener('resize', updateTableHeight)
  window.removeEventListener('keydown', onEscKey)
})

// 切换标签页：逐日视图仅收入表提供，切 tab 时退出逐日视图并收起非当前 tab 的展开行；全屏行高重算（行数可能不同）
watch(activeTab, (tab) => {
  hideTip()
  if (dayMode.active) closeDayMode()
  if (tab !== 'income') expandedKeys.income.clear()
  if (tab !== 'cost') expandedKeys.cost.clear()
  nextTick(updateTableHeight)
})
</script>

<style scoped>
.report {
  padding: 0;
}

.filter-card {
  margin-bottom: 16px;
}

.filter-card :deep(.el-card__body) {
  padding: 14px 16px 0;
}

.summary-row {
  display: flex;
  gap: 16px;
  margin-bottom: 16px;
}

.summary-row .summary-card {
  flex: 1;
  min-width: 0;
}

.summary-card {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 16px 18px;
  border-radius: 10px;
  border: 1px solid #ebeef5;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.04);
  transition: transform 0.2s, box-shadow 0.2s;
}

.summary-card:hover {
  transform: translateY(-2px);
  box-shadow: 0 6px 16px rgba(0, 0, 0, 0.08);
}

.card-icon {
  flex-shrink: 0;
  width: 48px;
  height: 48px;
  border-radius: 12px;
  display: flex;
  align-items: center;
  justify-content: center;
  color: #fff;
}

.card-body {
  min-width: 0;
}

/* 收入：绿色渐变 */
.summary-card.income {
  background: linear-gradient(135deg, #f0f9eb 0%, #ffffff 65%);
  border-left: 4px solid #67c23a;
}
.summary-card.income .card-icon {
  background: linear-gradient(135deg, #85ce61, #67c23a);
}

/* 支出：红色渐变 */
.summary-card.cost {
  background: linear-gradient(135deg, #fef0f0 0%, #ffffff 65%);
  border-left: 4px solid #f56c6c;
}
.summary-card.cost .card-icon {
  background: linear-gradient(135deg, #f78989, #f56c6c);
}

/* 盈利：蓝色渐变 */
.summary-card.profit {
  background: linear-gradient(135deg, #ecf5ff 0%, #ffffff 65%);
  border-left: 4px solid #409eff;
}
.summary-card.profit .card-icon {
  background: linear-gradient(135deg, #66b1ff, #409eff);
}

/* 亏损：橙色渐变 */
.summary-card.loss {
  background: linear-gradient(135deg, #fdf6ec 0%, #ffffff 65%);
  border-left: 4px solid #e6a23c;
}
.summary-card.loss .card-icon {
  background: linear-gradient(135deg, #ebb563, #e6a23c);
}

/* 回款：青灰色渐变 */
.summary-card.payment {
  background: linear-gradient(135deg, #f4f4f5 0%, #ffffff 65%);
  border-left: 4px solid #909399;
}
.summary-card.payment .card-icon {
  background: linear-gradient(135deg, #a6a9ad, #909399);
}

/* 未回款：紫蓝色渐变 */
.summary-card.unpaid {
  background: linear-gradient(135deg, #f0f0ff 0%, #ffffff 65%);
  border-left: 4px solid #7b7fd4;
}
.summary-card.unpaid .card-icon {
  background: linear-gradient(135deg, #9a9de0, #7b7fd4);
}

.summary-label {
  font-size: 13px;
  color: #909399;
  margin-bottom: 6px;
}

.summary-value {
  font-size: 18px;
  font-weight: 600;
  color: #303133;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.table-card {
  position: relative;
}

/* 全屏按钮：卡片右上角 */
.fullscreen-btn {
  position: absolute;
  top: 14px;
  right: 14px;
  z-index: 5;
}

/* 全屏模式：固定覆盖层（z-index 低于 Element Plus 弹层 2000，tooltip 仍可用） */
.fullscreen-card {
  position: fixed !important;
  inset: 0;
  z-index: 1000;
  margin: 0 !important;
  border-radius: 0;
  background: #fff;
  overflow: auto;
}

.metric-tabs :deep(.el-tabs__header) {
  margin-bottom: 12px;
}

.zero-text {
  color: #c0c4cc;
}

.alloc-help {
  font-size: 16px;
  color: #909399;
  cursor: help;
  vertical-align: middle;
}

.alloc-help:hover {
  color: #409eff;
}

.alloc-cell {
  border-bottom: 1px dashed #909399;
  cursor: help;
}

/* 月份列：允许单元格溢出（.cell 默认 overflow:hidden 会把负边距背景裁掉，
   导致 td 上下 4px 内边距露白），配合 pay-cell 负边距填满整格 */
:deep(td.pay-col .cell) {
  overflow: visible;
}

/* 收入单元格：整格背景色标示回款情况（负边距抵消 td 内边距 + cell 左右 6px，背景填满整格；
   --cell-pad 由全屏模式动态计算，行高随项目数自适应） */
.pay-cell {
  position: relative;
  margin: calc(-1 * var(--cell-pad, 4px)) -6px;
  padding: var(--cell-pad, 4px) 6px;
  line-height: 23px;
  overflow: hidden;
  cursor: default;
}

/* 行高动态控制：单元格上下内边距跟随 --cell-pad */
.table-card :deep(.el-table td.el-table__cell) {
  padding: var(--cell-pad, 4px) 0;
}

/* 表头单元格：单行不折行，宽度不够时省略号（用户要求表头不分行） */
.table-card :deep(.el-table th.el-table__cell .cell) {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* 总计行（footer）：数据单行显示，宽度不够时用省略号 */
.table-card :deep(.el-table__footer .cell) {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.pay-cell.cell-paid {
  background: #b9e6b0; /* 全部回款：绿色 */
}

.pay-cell.cell-low {
  background: #f7b1ab; /* 回款率 <30%：红色 */
}

.pay-cell.cell-mid {
  background: #b3d8ff; /* 其他：浅蓝色 */
}

.pay-text {
  position: relative;
  z-index: 1;
  display: block;
  text-align: center;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.profit-text { color: #67c23a; }
.loss-text { color: #f56c6c; }

/* 数值单元格：单行显示不折行，宽度不够时省略号（用户要求不分行） */
.num-cell {
  display: block;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.total-cell {
  font-weight: 600;
}

/* 月份表头：标题 + 向左下钻箭头（常驻显示，点击进入当月逐日视图）；
   箭头绝对定位不占布局宽度，标题单行不折行 */
.table-card :deep([data-dense] .mhead .month-unit) { display: none; }
.table-card :deep([data-dense] th.el-table__cell .cell) {
  font-size: 11px;
  padding-inline: 0 !important;
}
.table-card :deep([data-dense] .mhead-drill) { right: 0; }
@media (max-width: 1440px) {
  .table-card :deep([data-dense] th.day-heading .cell) {
    font-size: 10px;
    font-weight: 500;
  }
}
.table-card :deep([data-dense] :is(.pay-text, .num-cell, .total-cell)) {
  font-family: Arial, sans-serif;
  font-size: 11px;
}
@media (max-height: 820px) {
  .report .summary-row { margin-bottom: 8px; gap: 8px; }
  .report .summary-card { padding: 5px 8px; gap: 6px; }
  .report .card-icon { width: 32px; height: 32px; }
  .report .summary-label { margin-bottom: 2px; font-size: 12px; }
  .report .summary-value { font-size: 15px; }
  .report .metric-tabs :deep(.el-tabs__item) { height: 30px; }
  .report .metric-tabs :deep(.el-tabs__header) { margin-bottom: 6px; }
}
.mhead {
  position: relative;
  white-space: nowrap;
}
/* 常驻箭头在右侧预留位置，避免压住标题文字 */
.mhead.has-drill {
  padding-right: 12px;
}
.mhead-drill {
  position: absolute;
  right: -2px;
  top: 50%;
  transform: translateY(-50%);
  padding: 0 1px !important;
  height: 16px;
  min-height: 16px;
  font-size: 14px;
  /* 通过按钮变量着色（el-button link 自带的颜色规则优先级更高，直接写 color 会被覆盖）：常态黑色，悬浮蓝色 */
  --el-button-text-color: #000;
  --el-button-hover-link-text-color: #409eff;
  --el-button-active-color: #337ecc;
  border-radius: 3px;
  transition: color 0.15s;
}
/* 图标为填充式 SVG，叠加同色描边实现加粗 */
.mhead-drill :deep(svg path) {
  stroke: currentColor;
  stroke-width: 60;
}

/* 逐日视图提示条 */
.daymode-bar {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 8px;
  font-size: 12px;
}
.daymode-title {
  font-weight: 600;
  color: #303133;
}

/* 支出汇总弹窗：全屏尺寸等同页面，内边距与页面 .cost-summary 保持一致 */
.cost-popup :deep(.el-dialog__header) {
  padding: 14px 20px;
  margin-right: 0;
  border-bottom: 1px solid #ebeef5;
}
.cost-popup :deep(.el-dialog__body) {
  padding: 20px;
}

/* 母项目可利用合并行的高度换行，避免把其他行撑高。 */
.parent-name {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: calc(var(--parent-span) * var(--parent-lines, 1));
  line-height: 14px;
  white-space: normal;
  overflow-wrap: anywhere;
  text-wrap: balance;
  overflow: hidden;
}

/* 项目列：下钻箭头 + 名称 */
.proj-cell {
  display: flex;
  justify-content: center;
  align-items: center;
  gap: 2px;
  min-width: 0;
}
.proj-cell > span:last-child {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* 支出标签：子项目名超链接（点击跳转支出汇总），长名称省略号 + 原生 title 提示 */
.proj-link {
  min-width: 0;
  font-size: 12px;
  font-weight: 500;
}
.proj-link :deep(.el-link__inner) {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.proj-drill {
  flex-shrink: 0;
  padding: 0 !important;
  height: 16px;
  min-height: 16px;
  color: #909399;
}
.proj-drill:hover { color: #409eff; }
.proj-drill .el-icon { transition: transform 0.2s; }
.proj-drill.is-open .el-icon { transform: rotate(180deg); color: #409eff; }
.proj-drill-placeholder {
  display: inline-block;
  width: 16px;
  flex-shrink: 0;
}

/* 月列：值 + 悬浮显示的向左下钻按钮（已改为月份表头下钻，保留样式备用） */
.mcell {
  position: relative;
}

/* 设备明细行：浅灰底（普通行结构，fixed 列正常 sticky） */
.table-card :deep(.el-table tr.detail-row > td.el-table__cell) {
  background: #fafcff !important;
}
/* 加载中/无数据提示行：首格横跨整表，取消固定列 sticky 让内容随表体自然滚动 */
.table-card :deep(.el-table tr.note-row > td.el-table__cell) {
  background: #fafcff !important;
  padding: 0 !important;
  border-bottom: 1px solid #ebeef5;
  position: static !important;
}
.table-card :deep(.el-table tr.note-row > td.el-table__cell .cell) {
  padding: 4px 6px;
  overflow: visible;
}

.daily-hint {
  font-size: 12px;
  color: #909399;
  margin-bottom: 8px;
}

:deep(.el-table .cell) {
  padding: 0 6px;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}

.table-card :deep(.el-card__body) {
  padding: 8px 12px 12px;
}
</style>
