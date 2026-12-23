<template>
  <div class="summary-page" :class="{ 'show-report': domain === 'profit' || (domain === 'income' && activeView === 'table') }">
    <!-- 共享筛选栏：年份 + 项目 + 刷新/导出 + 域切换 + 视图切换 全部单行；对三个域同时生效 -->
    <el-card class="filter-card" shadow="never">
      <div class="filter-row">
        <el-form :inline="true" class="filter-form">
          <el-form-item class="fi-year" :label="$t('年份')">
            <el-select v-model="year" @change="onFilterChange">
              <el-option v-for="y in yearOptions" :key="y" :label="`${y}年`" :value="y" />
            </el-select>
          </el-form-item>
          <el-form-item class="fi-project" :label="$t('项目')">
            <el-select v-model="projectId" filterable @change="onFilterChange">
              <el-option :label="$t('全部项目')" :value="0" />
              <el-option v-for="p in projectOptions" :key="p.id" :label="p.project_name" :value="p.id" />
            </el-select>
          </el-form-item>
        </el-form>
        <!-- 操作按钮：委托当前域子组件的刷新/导出 -->
        <div class="toolbar-actions">
          <el-button @click="refreshActive"><el-icon><Refresh /></el-icon>{{ $t('刷新') }}</el-button>
          <el-button type="success" plain @click="exportActive" :loading="exportingActive" :icon="Download" :title="activeView === 'charts' ? $t('导出当前图表与数据') : undefined">{{ $t('导出 Excel') }}</el-button>
        </div>
        <div class="toolbar-switches">
          <!-- 域切换器：滑块在 支出汇总/收入汇总/盈利汇总 三档间滑动 -->
          <div class="domain-switch" role="tablist" :aria-label="$t('收支汇总')">
            <span class="domain-switch-thumb" :class="`is-${domain}`"></span>
            <button
              v-for="d in domains"
              :key="d.key"
              type="button"
              role="tab"
              :aria-selected="domain === d.key"
              class="domain-switch-item"
              :class="{ active: domain === d.key }"
              @click="switchDomain(d.key)"
            >
              <el-icon><component :is="d.icon" /></el-icon>{{ $t(d.label) }}
            </button>
          </div>
          <!-- 视图切换器：图表看板/折线图两档，委托当前域子组件的 activeView（各域独立保活） -->
          <div class="view-switch" role="tablist" :aria-label="$t('视图切换')">
            <span class="view-switch-thumb" :class="{ 'is-charts': activeView === 'charts' }"></span>
            <button type="button" role="tab" :aria-selected="activeView === 'table'" class="view-switch-item" :class="{ active: activeView === 'table' }" @click="activeView = 'table'">
              <el-icon><Histogram /></el-icon>{{ $t(tableLabel) }}
            </button>
            <button type="button" role="tab" :aria-selected="activeView === 'charts'" class="view-switch-item" :class="{ active: activeView === 'charts' }" @click="activeView = 'charts'">
              <el-icon><TrendCharts /></el-icon>{{ $t(chartsLabel) }}
            </button>
          </div>
        </div>
      </div>
    </el-card>

    <!-- 三域保活：v-show 保留各自视图/下钻状态；隐藏→可见时子组件 ResizeObserver 自动重算列宽与图表尺寸 -->
    <CostSummary ref="costRef" v-show="domain === 'cost'" embedded hide-toolbar :initial-year="year" :initial-project-id="projectId" />
    <IncomeSummary ref="incomeRef" v-show="domain === 'income'" embedded hide-toolbar :initial-year="year" :initial-project-id="projectId" />
    <ProfitSummary ref="profitRef" v-show="domain === 'profit'" embedded hide-toolbar :initial-year="year" :initial-project-id="projectId" />
  </div>
</template>

<script setup lang="ts">
import { useI18n } from 'vue-i18n'
const { t } = useI18n()
import { ref, computed, onMounted, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { PieChart, Histogram, Coin, Refresh, Download, TrendCharts } from '@element-plus/icons-vue'
import { reportApi, projectApi } from '../api'
import CostSummary from './CostSummary.vue'
import IncomeSummary from './IncomeSummary.vue'
import ProfitSummary from './ProfitSummary.vue'

const route = useRoute()
const router = useRouter()

// 三个域：支出汇总 / 收入汇总 / 盈利汇总（合并页顶层切换）
const domains = [
  { key: 'cost', label: '支出汇总', icon: PieChart },
  { key: 'income', label: '收入汇总', icon: Histogram },
  { key: 'profit', label: '盈利汇总', icon: Coin }
] as const
type DomainKey = typeof domains[number]['key']
const parseDomain = (v: any): DomainKey => (v === 'income' || v === 'profit' ? v : 'cost')
const domain = ref<DomainKey>(parseDomain(route.query.tab))

// 共享筛选：年份/项目（0 = 全部项目），变化时三个子视图同步重载
const year = ref(parseInt(String(route.query.year ?? ''), 10) || new Date().getFullYear())
const yearOptions = ref<number[]>([new Date().getFullYear()])
const projectId = ref(parseInt(String(route.query.project_id ?? ''), 10) || 0)
const projectOptions = ref<any[]>([])

const switchDomain = (k: DomainKey) => {
  domain.value = k
  router.replace({ query: { ...route.query, tab: k } })
}

// 单行工具栏委托：刷新/导出/视图切换 均作用于当前域子组件（expose），各域视图状态独立保活
const costRef = ref<any>()
const incomeRef = ref<any>()
const profitRef = ref<any>()
const activeChild = computed(() => (domain.value === 'cost' ? costRef.value : domain.value === 'income' ? incomeRef.value : profitRef.value))
const activeView = computed<'table' | 'charts'>({
  get: () => activeChild.value?.activeView || 'table',
  set: (v) => { if (activeChild.value) activeChild.value.activeView = v }
})
const exportingActive = computed(() => !!activeChild.value?.exporting)
const tableLabel = computed(() => ({ cost: '支出图表', income: '收入图表', profit: '盈利图表' } as const)[domain.value])
const chartsLabel = computed(() => ({ cost: '支出折线图', income: '收入折线图', profit: '盈利折线图' } as const)[domain.value])
const refreshActive = () => activeChild.value?.refresh()
const exportActive = () => activeChild.value?.exportExcel()
const onFilterChange = () => {
  const q: any = { ...route.query, year: year.value }
  if (projectId.value) q.project_id = projectId.value
  else delete q.project_id
  router.replace({ query: q })
}

// 浏览器前进/后退携带不同 tab/年份/项目时同步选中（子视图经 props watch 自行重载）
watch(() => route.query, (q) => {
  domain.value = parseDomain(q.tab)
  const qy = parseInt(String(q.year ?? ''), 10)
  if (!isNaN(qy) && qy > 0 && qy !== year.value) {
    year.value = qy
    if (!yearOptions.value.includes(qy)) yearOptions.value = [...yearOptions.value, qy].sort((a, b) => b - a)
  }
  const qp = parseInt(String(q.project_id ?? ''), 10)
  const np = !isNaN(qp) && qp > 0 ? qp : 0
  if (np !== projectId.value) projectId.value = np
})

// 可选年份/项目列表（与子视图同口径：排除母项目/平台）
onMounted(async () => {
  try {
    const [allRes, projRes] = await Promise.all([
      reportApi.getProjectProfit({ granularity: 'month' }),
      projectApi.getList({ page_size: 500 })
    ])
    const years = new Set<number>([new Date().getFullYear(), year.value])
    for (const r of (allRes as any).data?.rows || []) {
      const y = parseInt(String(r.period).slice(0, 4), 10)
      if (!isNaN(y)) years.add(y)
    }
    yearOptions.value = Array.from(years).sort((a, b) => b - a)
    projectOptions.value = ((projRes as any).data || []).filter(
      (p: any) => p.project_type !== 'parent' && p.project_type !== 'platform'
    )
    if (projectId.value && !projectOptions.value.some((p: any) => p.id === projectId.value)) {
      projectOptions.value = [{ id: projectId.value, project_name: `#${projectId.value}` }, ...projectOptions.value]
    }
  } catch (e) {
    console.error('初始化收支汇总失败', e)
  }
})
</script>

<style scoped>
.summary-page {
  padding: 0;
}

.summary-page.show-report {
  display: flex;
  flex-direction: column;
  min-height: 100%;
}

.show-report .income-summary,
.show-report .profit-summary {
  display: flex;
  flex: 1;
  min-width: 0;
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
  gap: 12px;
  flex-wrap: wrap;
}

.filter-form {
  flex: none;
  min-width: 0;
}

/* 主题全局规则将筛选内 select 宽度设为 100%!important，且 form-item 默认 flex:1 1 160px 会均分拉伸，
   故宽度挂在 form-item 上并锁定 flex:none，保证 1366 视口整行不溢出 */
.filter-form .fi-year {
  flex: none;
  width: 140px;
  min-width: 0;
  max-width: none;
}

.filter-form .fi-project {
  flex: none;
  width: 180px;
  min-width: 0;
  max-width: none;
}

.filter-form :deep(.el-form-item) {
  margin-bottom: 0;
  margin-right: 0;
}

/* 操作按钮组：刷新/导出，委托当前域子组件 */
.toolbar-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: none;
}

/* 右侧切换器组：域三档 + 视图双档 同行紧邻 */
.toolbar-switches {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-left: auto;
  flex: none;
}

/* 域切换器：三档滑块（支出青绿 / 收入蓝 / 盈利金），与子视图双档切换器同设计语言 */
.domain-switch {
  position: relative;
  display: grid;
  grid-template-columns: 1fr 1fr 1fr;
  flex: none;
  padding: 3px;
  border: 1px solid #D7E0EA;
  border-radius: 10px;
  background: #EDF2F7;
  box-shadow: inset 0 1px 2px rgba(9, 30, 66, 0.06);
}

.toolbar-switches:has(.is-income) { max-width: 100%; }
.toolbar-switches:has(.is-income) :is(.domain-switch, .view-switch) {
  min-width: 0;
  flex-shrink: 1;
}

.domain-switch-thumb {
  position: absolute;
  top: 3px;
  bottom: 3px;
  left: 3px;
  width: calc((100% - 6px) / 3);
  border-radius: 8px;
  background: linear-gradient(135deg, #10B5A5, #0C8F84);
  box-shadow: 0 2px 6px rgba(16, 181, 165, 0.35);
  transition: transform 0.28s cubic-bezier(0.4, 0, 0.2, 1), background 0.28s, box-shadow 0.28s;
}

.domain-switch-thumb.is-income {
  transform: translateX(100%);
  background: linear-gradient(135deg, #1677FF, #0958D9);
  box-shadow: 0 2px 6px rgba(22, 119, 255, 0.35);
}

.domain-switch-thumb.is-profit {
  transform: translateX(200%);
  background: linear-gradient(135deg, #F2C230, #D9A400);
  box-shadow: 0 2px 6px rgba(217, 164, 0, 0.35);
}

.domain-switch-item {
  position: relative;
  z-index: 1;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 7px 8px;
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

.domain-switch-item:hover {
  color: #0958D9;
}

.domain-switch-item.active,
.domain-switch-item.active:hover {
  color: #ffffff;
}

.domain-switch-item:focus-visible {
  outline: 2px solid #1677FF;
  outline-offset: 2px;
}

.domain-switch-item .el-icon {
  font-size: 15px;
}

@media (max-width: 768px) {
  .filter-form {
    flex: 0 1 auto;
  }
  .toolbar-switches {
    width: 100%;
    flex-direction: column;
    align-items: stretch;
    gap: 10px;
    margin-left: 0;
  }
  .domain-switch {
    width: 100%;
  }
  .view-switch {
    width: 100%;
  }
  /* 窄屏三档标签单行：收紧内边距/字号，避免四字标签竖排堆叠 */
  .domain-switch-item {
    padding: 7px 4px;
    font-size: 12px;
    gap: 4px;
  }
  .domain-switch-item .el-icon {
    font-size: 14px;
  }
  .view-switch-item {
    padding: 7px 4px;
    font-size: 12px;
    gap: 4px;
  }
}

/* 视图切换器：与子视图同款双档滑块（图表青绿 / 折线图蓝），上移到合并页单行工具栏 */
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
  padding: 7px 8px;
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
</style>