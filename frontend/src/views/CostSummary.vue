<template>
  <div class="cost-summary">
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
            <el-icon><Histogram /></el-icon>{{ $t('支出图表') }}
          </button>
          <button
            type="button"
            role="tab"
            :aria-selected="activeView === 'charts'"
            class="view-switch-item"
            :class="{ active: activeView === 'charts' }"
            @click="activeView = 'charts'"
          >
            <el-icon><TrendCharts /></el-icon>{{ $t('支出折线图') }}
          </button>
        </div>
      </div>
    </el-card>

    <!-- 视图页：汇总表一整页 / 图表页（柱状图+折线图同屏）；头部隐藏，由筛选行切换器驱动 -->
    <el-tabs v-model="activeView" class="view-tabs view-tabs--headless">
      <el-tab-pane name="table">
        <!-- 支出汇总表：支出类别×消费类型×12 个月（与统计报表支出展开明细同款版式），全量一整页 -->
        <el-card
          ref="tableCardRef"
          shadow="never"
          class="table-card"
          :style="{ '--cell-pad': cellPad + 'px', '--cell-line': cellLine + 'px', '--num-font': numFont + 'px', '--num-ls': numFont <= 9 ? '-0.3px' : '0px', '--num-font-footer': footerFont + 'px', '--num-ls-footer': footerFont <= 9 ? '-0.4px' : '0px' }"
        >
      <el-table
        :data="allRows"
        v-loading="loading"
        border
        size="small"
        show-summary
        :summary-method="getSummaries"
        :span-method="spanMethod"
        :cell-class-name="cellClassName"
      >
        <el-table-column
          prop="category"
          :label="$t('支出类别')"
          width="80"
          fixed
          show-overflow-tooltip
          header-align="center"
        />
        <el-table-column
          prop="type"
          :label="$t('消费类型')"
          width="136"
          fixed
          header-align="center"
        >
          <template #default="{ row }">
            <div class="type-cell">
              <span class="num-cell" :title="row.type">{{ row.type }}</span>
              <el-link
                v-if="row._detailKind && (row._detailKind !== 'depreciation' || projectId)"
                type="primary"
                :underline="false"
                class="detail-link"
                @click="openDetail(row)"
              >({{ $t('查看明细') }})</el-link>
            </div>
          </template>
        </el-table-column>
        <el-table-column
          v-for="m in 12"
          :key="m"
          :prop="`m${m}`"
          :label="`${m}月(Rp)`"
          :min-width="monthMinWidth"
          align="right"
          header-align="center"
        >
          <template #default="{ row }">
            <span :class="{ 'zero-text': !(Number(row[`m${m}`]) || 0) }" class="num-cell" :title="formatMoney(row[`m${m}`])">{{ formatCell(row[`m${m}`]) }}</span>
          </template>
        </el-table-column>
        <el-table-column
          prop="total"
          :label="`${$t('总支出')}(Rp)`"
          width="100"
          align="right"
          fixed="right"
          show-overflow-tooltip
          header-align="center"
        >
          <template #default="{ row }">
            <span class="total-cell" :title="formatMoney(row.total)">{{ formatTotal(row.total) }}</span>
          </template>
        </el-table-column>
      </el-table>
        </el-card>
      </el-tab-pane>
      <el-tab-pane name="charts">
        <!-- 图表页：月度支出折线图 + 类别趋势折线图同屏并排（窄屏自动上下堆叠） -->
        <el-row :gutter="16">
          <el-col :xs="24" :lg="9">
            <el-card shadow="never" class="chart-card">
              <div class="chart-head">
                <span class="chart-title">{{ $t('月度支出') }}</span>
                <span class="chart-sub">{{ $t('总支出·折旧·直接成本逐月走势') }}</span>
              </div>
              <div ref="mainChartRef" class="chart-box chart-box--line"></div>
            </el-card>
          </el-col>
          <el-col :xs="24" :lg="15">
            <el-card shadow="never" class="chart-card">
              <div class="chart-head">
                <span class="chart-title">{{ $t('类别趋势') }}</span>
                <span class="chart-sub">{{ $t('年度合计前五类别逐月走势') }}</span>
              </div>
              <div ref="catChartRef" class="chart-box chart-box--line"></div>
            </el-card>
          </el-col>
        </el-row>
      </el-tab-pane>
    </el-tabs>

    <!-- 下钻弹窗：设备折旧 / 平台费用分摊 的原始记录明细 -->
    <el-dialog v-model="detailVisible" append-to-body :title="detailTitle" :width="detailKind === 'depreciation' ? '92%' : '860px'" top="6vh">
      <div class="detail-meta">
        <span>{{ $t('共 {n} 条', { n: detailList.length }) }}</span>
        <span>{{ $t('合计') }}(Rp): <b>{{ formatMoney(detailTotal) }}</b></span>
      </div>
      <el-table stripe v-if="detailKind === 'depreciation'" :data="detailList" v-loading="detailLoading" border size="small" max-height="420">
        <el-table-column :label="$t('设备编码')" width="110" fixed show-overflow-tooltip>
          <template #default="{ row }">{{ row.equipment_code || $t('未指定设备') }}</template>
        </el-table-column>
        <el-table-column :label="$t('设备类型')" width="110" fixed show-overflow-tooltip>
          <template #default="{ row }">{{ row.equipment_type ? t(row.equipment_type) : '-' }}</template>
        </el-table-column>
        <el-table-column v-for="m in 12" :key="m" :label="`${m}月(Rp)`" min-width="78" align="right" header-align="center">
          <template #default="{ row }">
            <span :class="{ 'zero-text': !(Number(row.monthly[m - 1]) || 0) }" class="num-cell">{{ formatCell(row.monthly[m - 1]) }}</span>
          </template>
        </el-table-column>
        <el-table-column :label="`${$t('合计')}(Rp)`" width="120" align="right" fixed="right">
          <template #default="{ row }"><span class="total-cell" :title="formatMoney(row.total)">{{ formatTotal(row.total) }}</span></template>
        </el-table-column>
      </el-table>
      <el-table stripe v-else :data="detailList" v-loading="detailLoading" border size="small" max-height="420">
        <el-table-column :label="$t('支出日期')" width="110">
          <template #default="{ row }">{{ String(row.cost_date).slice(0, 10) }}</template>
        </el-table-column>
        <el-table-column :label="$t('支出类别')" width="120">
          <template #default="{ row }">{{ t(row.expense_category) }}</template>
        </el-table-column>
        <el-table-column :label="$t('消费类型')" width="140">
          <template #default="{ row }">{{ t(row.expense_type) }}</template>
        </el-table-column>
        <el-table-column prop="payment_description" :label="$t('付款说明')" min-width="160" show-overflow-tooltip />
        <el-table-column :label="`${$t('金额')}(Rp)`" width="140" align="right">
          <template #default="{ row }">{{ formatMoney(row.amount) }}</template>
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
import { Refresh, Download, Histogram, TrendCharts } from '@element-plus/icons-vue'
import { reportApi, projectApi } from '../api'
import * as echarts from 'echarts'
import { areaGrad, baseLineOption, avgMarkLine, peakMarkPoints, lineSeries } from '../utils/chartTheme'

const route = useRoute()
// 嵌入模式：作为统计报表支出标签的弹窗内容复用，年份/项目由父组件传入，隐藏年份/项目筛选
const props = defineProps<{ embedded?: boolean; hideToolbar?: boolean; initialYear?: number; initialProjectId?: number }>()
const year = ref(props.initialYear || new Date().getFullYear())
const yearOptions = ref<number[]>([new Date().getFullYear()])
const projectId = ref(props.initialProjectId || 0) // 0 = 全部项目
const projectOptions = ref<any[]>([])
const loading = ref(false)

// 视图标签页：table=汇总表一整页；charts=两张折线图同屏
const activeView = ref<'table' | 'charts'>('table')

// 表格高度自适应：撑满到页面底部；行高按行数动态压缩，一屏展示全部行（无滚动条）
const tableCardRef = ref<any>()
const cellPad = ref(4) // 单元格上下内边距（行高 = 行高线 + 2×cellPad + 1 边框）
const cellLine = ref(23) // 单元格行高（行数多时压缩，保证一屏放下全部行）
// 月份列最小宽：按容器宽度动态均分，保证 12 个月 + 固定列总宽不超出容器（无横向滚动条）
const monthMinWidth = ref(78)
// 数值字号随列宽降档：完整千分位数字（含十亿级总计）在窄列内仍不截断
const numFont = ref(11)
// 总计行数字比表体再小一档（13~14 位十亿级），下限 8.5px 保证窄屏桌面仍完整可读
const footerFont = computed(() => Math.max(8.5, numFont.value - 1))

const updateTableHeight = () => {
  const el = tableCardRef.value?.$el as HTMLElement | undefined
  // 列宽自适应：卡片内容宽 - 类别/类型/总计固定列 - 边框余量，均分给 12 个月（隐藏态宽度为 0 时跳过）
  const cardW = el ? el.clientWidth - 24 : 0
  if (cardW > 200) {
    monthMinWidth.value = Math.max(62, Math.floor((cardW - 80 - 136 - 100 - 6) / 12))
    numFont.value = monthMinWidth.value >= 78 ? 11 : monthMinWidth.value >= 70 ? 10 : 9
  }
  // 表格可用总高：视口 - 卡片顶部 - 内边距/底部留白（全屏弹窗与页面同一公式，尺寸一致）
  const top = el ? el.getBoundingClientRect().top : 200
  const availTotal = window.innerHeight - top - 48
  // 按行数动态计算行高：可用高度（扣除表头/总计行）/ 行数 → 行高线 + 单元格内边距
  const rowCount = Math.max(1, allRows.value.length)
  const availH = Math.max(200, availTotal - 66) // 表头 ~32 + 总计行 ~32 + 边框
  const targetRowH = Math.min(48, availH / rowCount)
  cellLine.value = Math.min(23, Math.max(14, Math.floor(targetRowH) - 1))
  cellPad.value = Math.max(0, Math.min(12, Math.round(((targetRowH - cellLine.value - 1) / 2) * 10) / 10))
}

// 类别列填色（参考 Excel 版式）：按原始类别值映射行类名
const CAT_CLASS: Record<string, string> = {
  '材料支出': 'material',
  '人员支出': 'personnel',
  '其他支出': 'other',
  '设备车辆成本': 'equipment',
  '平台分摊': 'platform'
}
// 按列索引打类名（合并行不渲染类别单元格，nth-child 会错位，故不能用位置选择器）
const cellClassName = ({ row, columnIndex }: any) => {
  if (columnIndex === 0) return `col-cat cat-${CAT_CLASS[row._catKey] || 'extra'}`
  if (columnIndex === 1) return 'col-type'
  if (columnIndex === 14) return 'col-total'
  return `col-m${columnIndex - 1}`
}

// 整数金额不带 .00（卢比无小数场景压缩列宽），有小数时保留两位
const formatMoney = (v: any) => {
  const n = Number(v) || 0
  return n.toLocaleString('zh-CN', { minimumFractionDigits: 0, maximumFractionDigits: 2 })
}
// 表格内一律完整千分位数字（不用 M/B 缩写）；小数取整显示，全精度由悬停 title 提供
const formatCell = (v: any) => {
  const n = Number(v) || 0
  if (n === 0) return '-'
  return Math.round(n).toLocaleString('zh-CN')
}
const formatTotal = (v: any) => Math.round(Number(v) || 0).toLocaleString('zh-CN')

// 后端返回的类别×类型明细行（全部项目 scope 已含平台分摊行）
const detailRows = ref<any[]>([])
// 单项目 scope：该项目当年平台分摊逐月金额（来自 project-profit 的 cost_alloc，与报表展开明细一致）
const allocMonthly = ref<number[]>(new Array(12).fill(0))

// 全量展示行：翻译类别/类型显示名 + 展开 m1..m12 + 同类别相邻行合并首列
const allRows = computed(() => {
  const list: any[] = detailRows.value.map(r => {
    const item: any = {
      category: t(r.category_label || r.category),
      type: t(r.type_label || r.type),
      _catKey: r.category,
      _detailKind: r.type === '设备折旧' ? 'depreciation' : r.type === '平台费用分摊' ? 'platform' : undefined,
      total: Number(r.total) || 0
    }
    for (let m = 1; m <= 12; m++) item[`m${m}`] = Number(r.monthly?.[m - 1]) || 0
    return item
  })
  // 单项目：补平台分摊行（全部项目 scope 由后端附带，不重复加）
  if (projectId.value && allocMonthly.value.some(v => v !== 0)) {
    const item: any = { category: t('平台分摊'), type: t('平台费用分摊'), _catKey: '平台分摊', _detailKind: 'platform', total: 0 }
    let total = 0
    for (let m = 1; m <= 12; m++) {
      const v = Number(allocMonthly.value[m - 1]) || 0
      item[`m${m}`] = v
      total += v
    }
    item.total = Number(total.toFixed(2))
    list.push(item)
  }
  // 同类别相邻行合并首列（支出类别列 rowspan）
  mergeCategorySpans(list)
  return list
})

function mergeCategorySpans(list: any[]) {
  let i = 0
  while (i < list.length) {
    const cn = list[i].category
    let j = i + 1
    while (j < list.length && list[j].category === cn) j++
    list[i]._span = j - i
    for (let k = i + 1; k < j; k++) list[k]._span = 0
    i = j
  }
}

const spanMethod = ({ row, columnIndex }: any) => {
  if (columnIndex === 0) {
    const span = Number(row._span ?? 1)
    return { rowspan: span, colspan: span > 0 ? 1 : 0 }
  }
}

const getSummaries = ({ columns }: any) => {
  return columns.map((col: any) => {
    if (col.property === 'category') return t('总计')
    const prop = col.property
    if (!prop || prop === 'type') return ''
    const sum = allRows.value.reduce((acc, r) => acc + (Number(r[prop]) || 0), 0)
    // 总计行同样完整千分位数字；悬停显示含小数的全精度
    return h('span', { title: formatMoney(sum) }, Math.round(sum).toLocaleString('zh-CN'))
  })
}

// 加载明细：单项目额外拉 project-profit 取平台分摊逐月金额
const loadData = async () => {
  loading.value = true
  try {
    const params: any = { year: year.value }
    if (projectId.value) params.project_id = projectId.value
    const res: any = await reportApi.getProjectCostDetail(params)
    detailRows.value = res.data?.rows || []
    if (projectId.value) {
      const pr: any = await reportApi.getProjectProfit({ granularity: 'month', year: year.value, project_id: projectId.value })
      const monthly = new Array(12).fill(0)
      for (const r of pr.data?.rows || []) {
        const m = parseInt(String(r.period).slice(5, 7), 10)
        if (m >= 1 && m <= 12) monthly[m - 1] += Number(r.cost_alloc) || 0
      }
      allocMonthly.value = monthly.map(v => Math.round(v * 100) / 100)
    } else {
      allocMonthly.value = new Array(12).fill(0)
    }
  } catch (e) {
    console.error('加载支出汇总失败', e)
    ElMessage.error(t('加载失败'))
  } finally {
    loading.value = false
  }
}

// 初始选中：嵌入模式取父组件传入的年份/项目；页面模式取路由 query（统计报表超链接跳转携带）
const applyRouteQuery = () => {
  const qy = props.embedded ? props.initialYear : parseInt(String(route.query.year ?? ''), 10)
  if (!isNaN(Number(qy)) && Number(qy) > 0) {
    year.value = Number(qy)
    if (!yearOptions.value.includes(year.value)) yearOptions.value = [...yearOptions.value, year.value].sort((a, b) => b - a)
  }
  const qp = props.embedded ? props.initialProjectId : parseInt(String(route.query.project_id ?? ''), 10)
  if (!isNaN(Number(qp)) && Number(qp) > 0) {
    projectId.value = Number(qp)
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
    console.error('初始化支出汇总失败', e)
  }
  await loadData()
}

// ---------- 导出 Excel（与页面同款版式：逐列填色 + 类别合并 + 底部总计行） ----------
const exporting = ref(false)
const MONTH_COLORS = ['00B0A0', '92D050', 'FFFF00', 'F8CBAD', 'FF6600', 'EE82EE', 'B4C6E7', 'C6E0B4', 'A6A6A6', 'FFFF99', 'FF66FF', '00B0F0']
const CAT_COLORS: Record<string, string> = {
  '材料支出': 'D9D9D9',
  '人员支出': 'FFFF00',
  '其他支出': 'FFC000',
  '设备车辆成本': '9DC3E6',
  '平台分摊': 'E4DFEC'
}

async function handleExport() {
  const rows = allRows.value
  if (!rows.length) { ElMessage.warning(t('暂无可导出的数据')); return }
  exporting.value = true
  try {
    // 导出跟随当前视图：图表视图导出图表快照+数据，表格视图导出同款版式矩阵
    if (activeView.value === 'charts') {
      await exportChartsExcel()
      return
    }
    const mod: any = await import('xlsx-js-style')
    const XLSX = mod.default ?? mod
    const headers = [t('支出类别'), t('消费类型'), ...Array.from({ length: 12 }, (_, i) => `${i + 1}月(Rp)`), `${t('总支出')}(Rp)`]
    const aoa: any[][] = [headers]
    for (const r of rows) {
      aoa.push([r.category, r.type, ...Array.from({ length: 12 }, (_, i) => Number(r[`m${i + 1}`]) || 0), Number(r.total) || 0])
    }
    // 底部总计行（与页面 getSummaries 同口径）
    const sums = Array.from({ length: 12 }, (_, i) => rows.reduce((acc, r) => acc + (Number(r[`m${i + 1}`]) || 0), 0))
    const grand = rows.reduce((acc, r) => acc + (Number(r.total) || 0), 0)
    aoa.push([t('总计'), '', ...sums.map(v => Math.round(v * 100) / 100), Math.round(grand * 100) / 100])
    const ws = XLSX.utils.aoa_to_sheet(aoa)

    // 类别列合并（与页面 rowspan 一致）
    const merges: any[] = []
    rows.forEach((r, i) => {
      const span = Number(r._span ?? 1)
      if (span > 1) merges.push({ s: { r: i + 1, c: 0 }, e: { r: i + span, c: 0 } })
    })
    ws['!merges'] = merges
    ws['!cols'] = [{ wch: 12 }, { wch: 18 }, ...Array.from({ length: 12 }, () => ({ wch: 14 })), { wch: 16 }]
    ws['!rows'] = [{ hpt: 22 }, ...rows.map(() => ({ hpt: 18 })), { hpt: 20 }]

    // 全边框：所有单元格四边黑色细边框（白色网格线在导出件中不可见）
    const border = {
      top: { style: 'thin', color: { rgb: '000000' } },
      bottom: { style: 'thin', color: { rgb: '000000' } },
      left: { style: 'thin', color: { rgb: '000000' } },
      right: { style: 'thin', color: { rgb: '000000' } }
    }
    const last = aoa.length - 1
    for (let r = 0; r < aoa.length; r++) {
      for (let c = 0; c < headers.length; c++) {
        const ref = XLSX.utils.encode_cell({ r, c })
        if (!ws[ref]) ws[ref] = { t: 's', v: '' }
        const cell = ws[ref]
        if (r === 0) {
          cell.s = {
            font: { bold: true, sz: 11, color: { rgb: 'FFFFFF' } },
            fill: { patternType: 'solid', fgColor: { rgb: '10B5A5' } },
            alignment: { horizontal: 'center', vertical: 'center' },
            border
          }
        } else if (r === last) {
          cell.s = {
            font: { bold: true, sz: 10, color: { rgb: '0958D9' } },
            fill: { patternType: 'solid', fgColor: { rgb: 'E6F4FF' } },
            alignment: { horizontal: c >= 2 ? 'right' : 'left', vertical: 'center' },
            border: { ...border, top: { style: 'medium', color: { rgb: '1677FF' } } }
          }
          if (c >= 2) cell.z = '#,##0.00;-#,##0.00;"-"'
        } else {
          const fill = c === 0 ? (CAT_COLORS[rows[r - 1]._catKey] || 'F2F2F2') : c === 1 || c === 14 ? 'FFFFFF' : MONTH_COLORS[c - 2]
          cell.s = {
            font: { sz: 10, color: { rgb: '000000' }, bold: c === 0 },
            fill: { patternType: 'solid', fgColor: { rgb: fill } },
            alignment: { horizontal: c >= 2 ? 'right' : 'left', vertical: 'center' },
            border
          }
          if (c >= 2) cell.z = '#,##0.00;-#,##0.00;"-"'
        }
      }
    }

    const projLabel = exportProjLabel()
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, t('支出汇总'))
    XLSX.writeFile(wb, `${t('支出图表')}_${year.value}_${projLabel.replace(/[\\/:*?"<>|]/g, '_')}.xlsx`)
    ElMessage.success(t('已导出 {n} 条数据', { n: rows.length }))
  } catch (e: any) {
    ElMessage.error(t('导出 Excel 失败：') + (e?.message || e))
  } finally {
    exporting.value = false
  }
}

// ---------- 图表视图导出：Excel 内嵌两张图表快照 + 对应数据表（exceljs 支持图片） ----------
const exportProjLabel = () => projectId.value
  ? (projectOptions.value.find(p => p.id === projectId.value)?.project_name || String(projectId.value))
  : t('全部项目')

async function exportChartsExcel() {
  const rows = allRows.value
  if (!mainChart || !catChart) { renderCharts(); await nextTick() }
  const mainEl = mainChartRef.value
  const catEl = catChartRef.value
  if (!mainChart || !catChart || !mainEl || !catEl) { ElMessage.warning(t('暂无可导出的数据')); return }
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

  //  sheet1 月度支出：折线图快照 + 总支出/折旧/直接成本×12 月数据（与折线图同口径）
  const ws1 = wb.addWorksheet(t('月度支出'))
  const start1 = addTitleAndChart(ws1, `${t('月度支出')} · ${projLabel} · ${year.value}年`, 14, mainChart, mainEl)
  ws1.columns = [{ width: 16 }, ...Array.from({ length: 12 }, () => ({ width: 14 })), { width: 16 }]
  const h1 = ws1.getRow(start1)
  h1.values = [t('口径'), ...monthHeaders, `${t('合计')}(Rp)`]
  h1.height = 22
  h1.eachCell((c: any) => paint(c, headerStyle))
  const split = costSplit.value
  const metrics = [
    { label: t('总支出'), fill: 'FCE4D6', sums: split.total },
    { label: t('折旧'), fill: 'FFF2CC', sums: split.dep },
    { label: t('直接成本'), fill: 'DDEBF7', sums: split.direct }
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

  //  sheet2 类别趋势：折线图快照 + 前五类别×12 月数据（与类别趋势图同口径）
  const ws2 = wb.addWorksheet(t('类别趋势'))
  const start2 = addTitleAndChart(ws2, `${t('类别趋势')} · ${projLabel} · ${year.value}年`, 14, catChart, catEl)
  ws2.columns = [{ width: 16 }, ...Array.from({ length: 12 }, () => ({ width: 14 })), { width: 16 }]
  const h2 = ws2.getRow(start2)
  h2.values = [t('支出类别'), ...monthHeaders, `${t('合计')}(Rp)`]
  h2.height = 22
  h2.eachCell((c: any) => paint(c, headerStyle))
  topCats.value.forEach((c, i) => {
    const sums = Array.from({ length: 12 }, (_, m) => rows.filter(r => r._catKey === c).reduce((acc, r) => acc + (Number(r[`m${m + 1}`]) || 0), 0))
    const row = ws2.getRow(start2 + 1 + i)
    row.values = [t(c), ...sums.map(v => Math.round(v)), Math.round(sums.reduce((a, b) => a + b, 0))]
    row.height = 18
    row.eachCell((cell: any, col: number) => {
      paint(cell, col === 1
        ? { ...bodyStyle(CAT_COLORS[c] || 'F2F2F2', true), alignment: { horizontal: 'left', vertical: 'middle' } }
        : bodyStyle(MONTH_COLORS[col - 2] || 'FFFFFF'))
      if (col >= 2) cell.numFmt = numFmt
    })
  })

  const buf = await wb.xlsx.writeBuffer()
  const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = `${t('支出折线图')}_${year.value}_${projLabel.replace(/[\\/:*?"<>|]/g, '_')}.xlsx`
  a.click()
  // 延迟释放 blob：大文件下载读取需要时间，过早 revoke 会导致下载中断
  setTimeout(() => URL.revokeObjectURL(a.href), 10000)
  ElMessage.success(t('图表与数据已导出'))
}

// ---------- 下钻弹窗：设备折旧 / 平台费用分摊 明细 ----------
const detailVisible = ref(false)
const detailKind = ref<'depreciation' | 'platform'>('depreciation')
const detailList = ref<any[]>([])
const detailLoading = ref(false)
const detailTitle = computed(() => t(detailKind.value === 'depreciation' ? '设备折旧明细' : '平台费用分摊明细'))
const detailTotal = computed(() => detailList.value.reduce((acc, r) => acc + (Number(r.total ?? r.amount) || 0), 0))

const openDetail = async (row: any) => {
  detailKind.value = row._detailKind
  detailVisible.value = true
  detailLoading.value = true
  detailList.value = []
  try {
    const params: any = { year: year.value, kind: row._detailKind }
    if (projectId.value) params.project_id = projectId.value
    const res: any = await reportApi.getCostTypeDetail(params)
    detailList.value = res.data?.rows || []
  } catch (e) {
    console.error('加载费用明细失败', e)
    ElMessage.error(t('加载失败'))
  } finally {
    detailLoading.value = false
  }
}

// ---------- 图表：月度支出折线图（总支出/折旧/直接成本） + 类别趋势折线图（前五类别） ----------
const mainChartRef = ref<HTMLElement>()
const catChartRef = ref<HTMLElement>()
let mainChart: echarts.ECharts | null = null
let catChart: echarts.ECharts | null = null

// 类别趋势线色：与表格类别填色同色系但提高饱和度，保证白底上可分辨
const CHART_CAT_COLORS: Record<string, string> = {
  '材料支出': '#7F8C9B',
  '人员支出': '#F2C230',
  '其他支出': '#F08C2E',
  '设备车辆成本': '#4E96D9',
  '平台分摊': '#9B7EDE'
}

// 图表/导出共用口径：总支出=全部行逐月合计；折旧=设备折旧行；直接成本=总支出−折旧
const costSplit = computed(() => {
  const rows = allRows.value
  const total = Array.from({ length: 12 }, (_, m) => rows.reduce((acc, r) => acc + (Number(r[`m${m + 1}`]) || 0), 0))
  const dep = Array.from({ length: 12 }, (_, m) => rows.filter(r => r._detailKind === 'depreciation').reduce((acc, r) => acc + (Number(r[`m${m + 1}`]) || 0), 0))
  return { total, dep, direct: total.map((v, i) => v - dep[i]) }
})

// 类别趋势：按年度合计降序取前五类别（当前口径恰 5 类，超出时只画大头避免线条糊成一团）
const topCats = computed(() => {
  const map = new Map<string, number>()
  for (const r of allRows.value) map.set(r._catKey, (map.get(r._catKey) || 0) + (Number(r.total) || 0))
  return Array.from(map.entries()).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k]) => k)
})

function renderCharts() {
  const rows = allRows.value
  const monthNames = Array.from({ length: 12 }, (_, i) => t(`${i + 1}月`))
  if (mainChartRef.value) {
    mainChart = mainChart || echarts.init(mainChartRef.value)
    const narrow = mainChartRef.value.clientWidth < 480
    const { total, dep, direct } = costSplit.value
    mainChart.setOption({
      ...baseLineOption(monthNames, '#EA580C', narrow),
      series: [
        lineSeries(t('总支出'), '#EA580C', total, {
          symbolSize: 6,
          lineStyle: { width: 3, color: '#EA580C' },
          areaStyle: { color: areaGrad('#EA580C') },
          markLine: avgMarkLine(total.reduce((a, b) => a + b, 0) / 12, '#EA580C', t('月均')),
          markPoint: peakMarkPoints()
        }),
        lineSeries(t('折旧'), '#D97706', dep, { symbolSize: 4, lineStyle: { width: 2, color: '#D97706', type: [6, 4] } }),
        lineSeries(t('直接成本'), '#2563EB', direct, { symbolSize: 4, lineStyle: { width: 2, color: '#2563EB' } })
      ]
    }, true)
  }
  if (catChartRef.value) {
    catChart = catChart || echarts.init(catChartRef.value)
    const narrow = catChartRef.value.clientWidth < 560
    catChart.setOption({
      ...baseLineOption(monthNames, '#4E96D9', narrow),
      series: topCats.value.map(c => lineSeries(
        t(c),
        CHART_CAT_COLORS[c] || '#5B9BD5',
        Array.from({ length: 12 }, (_, m) => rows.filter(r => r._catKey === c).reduce((acc, r) => acc + (Number(r[`m${m + 1}`]) || 0), 0)),
        { symbolSize: 4, lineStyle: { width: 2, color: CHART_CAT_COLORS[c] || '#5B9BD5' } }
      ))
    }, true)
  }
}

let resizeTimer: ReturnType<typeof setTimeout> | null = null
const onResize = () => {
  if (resizeTimer) clearTimeout(resizeTimer)
  resizeTimer = setTimeout(() => {
    updateTableHeight()
    renderCharts()
    mainChart?.resize()
    catChart?.resize()
  }, 150)
}

onMounted(() => {
  init().then(() => nextTick(() => { updateTableHeight(); renderCharts(); observeCharts() }))
  window.addEventListener('resize', onResize)
})
onBeforeUnmount(() => {
  window.removeEventListener('resize', onResize)
  chartRo?.disconnect(); chartRo = null
  mainChart?.dispose(); mainChart = null
  catChart?.dispose(); catChart = null
})

// 行数变化（切换项目/年份）后重算行高；全量数据变化后重绘图表
watch(() => allRows.value.length, () => nextTick(updateTableHeight))
watch(() => allRows.value, () => nextTick(renderCharts))
// 同页路由 query 变化（浏览器前进/后退携带不同年份/项目）：重新选中并加载；嵌入模式不响应路由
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
// 切换视图标签：表格页重算行高；图表页首次挂载后初始化/重绘并 resize（隐藏容器尺寸为 0）
watch(activeView, () => nextTick(() => {
  updateTableHeight()
  if (activeView.value === 'charts') renderCharts()
  mainChart?.resize()
  catChart?.resize()
  // 弹窗/过渡动画等布局晚稳定时再补一次 resize，保证任何时机切到图表都有图
  requestAnimationFrame(() => { mainChart?.resize(); catChart?.resize() })
}))
// 图表容器尺寸监听：容器从隐藏到可见/视口变化时自动 resize，避免 0 尺寸实例留白
let chartRo: ResizeObserver | null = null
const observeCharts = () => {
  if (chartRo || typeof ResizeObserver === 'undefined') return
  chartRo = new ResizeObserver(() => { updateTableHeight(); mainChart?.resize(); catChart?.resize() })
  if (mainChartRef.value) chartRo.observe(mainChartRef.value)
  if (catChartRef.value) chartRo.observe(catChartRef.value)
  // 合并页域切换隐藏→可见时表格卡片尺寸 0→实际，需重算列宽/行高
  const cardEl = tableCardRef.value?.$el as HTMLElement | undefined
  if (cardEl) chartRo.observe(cardEl)
}

// 合并页模式：工具栏上移到父级 Summary 单行，暴露刷新/导出/视图状态供父级控件驱动
defineExpose({ refresh: loadData, exportExcel: handleExport, activeView, exporting })
</script>

<style scoped>
/* 数字专用窄体（DejaVu Sans Condensed Bold 子集，仅数字与千分位符号，3.7KB）：
   保证十亿级完整千分位数字在窄列内不截断，且任何环境字形宽度一致 */
@font-face {
  font-family: 'HE Num Condensed';
  src: url('../assets/fonts/num-condensed-bold.woff2') format('woff2');
  font-weight: 600 700;
  font-style: normal;
  font-display: swap;
}

.cost-summary {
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

/* 表格横向滚动条纳入主题色（青绿滑块 + hover 加深） */
.table-card :deep(.el-scrollbar__thumb) {
  background: #10B5A5;
  opacity: 0.5;
}

.table-card :deep(.el-scrollbar__thumb:hover) {
  opacity: 0.8;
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
  padding: 12px;
}

/* 表头：青绿底白字（参考图片） */
.table-card :deep(th.el-table__cell) {
  background: #10B5A5 !important;
  color: #fff !important;
  font-weight: 600;
}

.table-card :deep(th.el-table__cell .cell) {
  color: #fff;
}

/* 月份列逐列填色（参考图片：1月青绿 2月草绿 3月黄 4月桃 5月橙 6月粉 7月蓝灰 8月浅绿 9月灰 10月浅黄 11月品红 12月天蓝） */
.table-card :deep(td.col-m1) { background: #00B0A0; }
.table-card :deep(td.col-m2) { background: #92D050; }
.table-card :deep(td.col-m3) { background: #FFFF00; }
.table-card :deep(td.col-m4) { background: #F8CBAD; }
.table-card :deep(td.col-m5) { background: #FF6600; }
.table-card :deep(td.col-m6) { background: #EE82EE; }
.table-card :deep(td.col-m7) { background: #B4C6E7; }
.table-card :deep(td.col-m8) { background: #C6E0B4; }
.table-card :deep(td.col-m9) { background: #A6A6A6; }
.table-card :deep(td.col-m10) { background: #FFFF99; }
.table-card :deep(td.col-m11) { background: #FF66FF; }
.table-card :deep(td.col-m12) { background: #00B0F0; }

/* 固定列（消费类型/年度总计）白底不透明，避免横向滚动时彩色透出 */
.table-card :deep(td.col-type),
.table-card :deep(td.col-total) { background: #ffffff; }

/* 类别合并单元格填色（参考图片：材料灰 人员黄 其他橙 设备蓝） */
.table-card :deep(td.col-cat.cat-material) { background: #D9D9D9; font-weight: 600; }
.table-card :deep(td.col-cat.cat-personnel) { background: #FFFF00; font-weight: 600; }
.table-card :deep(td.col-cat.cat-other) { background: #FFC000; font-weight: 600; }
.table-card :deep(td.col-cat.cat-equipment) { background: #9DC3E6; font-weight: 600; }
.table-card :deep(td.col-cat.cat-platform) { background: #E4DFEC; font-weight: 600; }
.table-card :deep(td.col-cat.cat-extra) { background: #F2F2F2; font-weight: 600; }

/* 表格底部总计行：主题浅蓝填充 + 主题蓝加粗，与数据行区分 */
.table-card :deep(.el-table__footer td.el-table__cell) {
  background: #E6F4FF !important;
  border-top: 2px solid #1677FF;
}

.table-card :deep(.el-table__footer .cell) {
  color: #0958D9;
  font-weight: 700;
  font-size: var(--num-font-footer, 10px);
  letter-spacing: var(--num-ls-footer, 0px);
  font-family: 'HE Num Condensed', Arial, 'Liberation Sans', 'Helvetica Neue', sans-serif;
}

/* 消费类型单元格：名称 + 同行括号明细超链接 */
.type-cell {
  display: flex;
  justify-content: center;
  flex-direction: row;
  align-items: center;
  gap: 2px;
}

.type-cell .num-cell {
  flex: 0 1 auto;
  min-width: 0;
}

.detail-link {
  flex: none;
  font-size: 10px;
  height: auto;
  line-height: var(--cell-line, 23px);
}

.detail-meta {
  display: flex;
  justify-content: space-between;
  margin-bottom: 8px;
  color: var(--color-text-secondary, #5A6A85);
  font-size: 13px;
}

.zero-text {
  color: rgba(0, 0, 0, 0.65);
}

/* 数值单元格：单行不折行；纯黑加粗保证彩色底上清晰；字号随列宽降档保证完整千分位数字不截断 */
.num-cell {
  display: block;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  color: #000000;
  font-weight: 600;
  font-size: var(--num-font, 11px);
  letter-spacing: var(--num-ls, 0px);
  font-family: 'HE Num Condensed', Arial, 'Liberation Sans', 'Helvetica Neue', sans-serif;
}

.total-cell {
  font-weight: 700;
  font-size: var(--num-font, 11px);
  letter-spacing: var(--num-ls, 0px);
  font-family: 'HE Num Condensed', Arial, 'Liberation Sans', 'Helvetica Neue', sans-serif;
  color: #000000;
  display: block;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* 数据区文字统一纯黑（消费类型列等），避免默认灰字发浅 */
.table-card :deep(.el-table__body .cell) {
  color: #000000;
}

/* 表头/总计行单行不折行 */
.table-card :deep(.el-table th.el-table__cell .cell),
.table-card :deep(.el-table__footer .cell) {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* 行高动态控制：单元格上下内边距/行高线跟随 --cell-pad/--cell-line，一屏展示全部行 */
.table-card :deep(.el-table td.el-table__cell) {
  padding: var(--cell-pad, 4px) 0;
}

:deep(.el-table .cell) {
  padding: 0 2px;
  font-size: 12px;
  line-height: var(--cell-line, 23px);
  font-variant-numeric: tabular-nums;
}
</style>