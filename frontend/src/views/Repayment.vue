<template>
  <div class="repayment-page">
    <!-- 顶部统计卡片 -->
    <div class="stat-cards">
      <div class="stat-card" v-for="card in statCards" :key="card.label" :style="{ '--card-color': card.color }">
        <div class="stat-card-bar"></div>
        <div class="stat-icon-wrap" :style="{ background: card.gradient }">
          <el-icon><component :is="card.icon" /></el-icon>
        </div>
        <div class="stat-info">
          <div class="stat-value" :style="{ color: card.color }">Rp {{ formatMoneyShort(card.value) }}</div>
          <div class="stat-label" :title="$t(card.label)">{{ $t(card.label) }}</div>
        </div>
      </div>
    </div>

    <!-- 筛选栏 -->
    <el-card class="filter-card" shadow="hover">
      <el-form :inline="true" class="filter-form">
        <el-form-item :label="$t('年月区间')">
          <el-date-picker
            v-model="monthRange"
            type="monthrange"
            value-format="YYYY-MM"
            :clearable="false"
            range-separator="~"
            :start-placeholder="$t('起始年月')"
            :end-placeholder="$t('结束年月')"
            style="width: 250px"
          />
        </el-form-item>

        <el-form-item :label="$t('采购合同')">
          <el-select v-model="contractFilter" :placeholder="$t('全部')" clearable filterable style="width: 200px">
            <el-option
              v-for="c in contractOptions"
              :key="c.id"
              :label="`${c.contract_no}（${c.customer_name}）`"
              :value="c.contract_no"
            />
          </el-select>
        </el-form-item>

        <el-form-item :label="$t('设备类型')">
          <el-select v-model="typeFilter" :placeholder="$t('全部')" clearable filterable style="width: 140px">
            <el-option
              v-for="tp in equipmentTypes"
              :key="tp.id"
              :label="dictText(tp.type_name)"
              :value="tp.id"
            />
          </el-select>
        </el-form-item>

        <el-form-item :label="$t('还款状态')">
          <el-select v-model="statusFilter" style="width: 130px">
            <el-option :label="$t('全部')" value="all" />
            <el-option :label="$t('未结清')" value="unsettled" />
            <el-option :label="$t('已结清')" value="settled" />
          </el-select>
        </el-form-item>

        <el-form-item :label="$t('设备编码')">
          <el-input
            v-model="equipmentIdFilter"
            :placeholder="$t('输入设备编码查询')"
            clearable
            style="width: 160px"
            @keyup.enter="handleSearch"
          />
        </el-form-item>

        <el-form-item class="button-group">
          <el-button type="primary" @click="handleSearch" :loading="loading" :icon="Search">{{ $t('搜索') }}</el-button>
          <el-button @click="resetFilters" :icon="Refresh">{{ $t('重置') }}</el-button>
        </el-form-item>
      </el-form>
    </el-card>

    <!-- 数据表格 -->
    <el-card class="table-card" shadow="hover">
      <AdaptiveTable
        :data="list"
        stripe
        v-loading="loading"
        style="width: 100%"
        :row-key="row => row.id"
        :header-cell-style="{ background: '#f5f7fa', color: '#606266', fontWeight: '600' }"
        :cell-style="monthCellStyle"
        @scroll="hidePeriodTip"
        border
        height="100%"
      >
        <el-table-column prop="equipment_id" :label="$t('设备编码')" min-width="96" show-overflow-tooltip>
          <template #default="{ row }">
            <el-link type="primary" :underline="false" class="eq-link" @click="detailDialogRef?.open(row.id)">{{ row.equipment_id }}</el-link>
          </template>
        </el-table-column>
        <el-table-column prop="equipment_type_name" :label="$t('设备类型')" min-width="84" show-overflow-tooltip :formatter="dictCell" />
        <el-table-column prop="purchase_contract_no" :label="$t('采购合同')" min-width="92" show-overflow-tooltip>
          <template #default="{ row }">{{ row.purchase_contract_no || '-' }}</template>
        </el-table-column>
        <el-table-column
          v-for="(col, i) in monthColumns"
          :key="col.idx"
          :label="col.label"
          :min-width="isMultiYear ? 74 : 62"
          align="right"
        >
          <template #default="{ row }">
            <span
              v-if="row.months[i] > 0"
              class="due-amount"
              @mouseenter="schedulePeriodTip($event, row, i)"
              @mouseleave="hidePeriodTip"
            >{{ formatMoneyShort(row.months[i]) }}</span>
            <span v-else class="no-due">0</span>
          </template>
        </el-table-column>
        <el-table-column :label="$t('还款进度')" column-key="paymentProgress" class-name="progress-col" width="93" align="center">
          <template #default="{ row }">{{ getPaymentProgress(row).text }}</template>
        </el-table-column>
        <!-- 金额三列：总宽与原两列（84×2=168）一致，每列 56 -->
        <el-table-column :label="$t('总价')" min-width="56" align="right" class-name="money-col" label-class-name="money-col">
          <template #default="{ row }">
            <el-tooltip placement="top" :content="'Rp ' + formatMoneyFull(row.total_price)">
              <span class="total-price">{{ row.total_price > 0 ? formatMoneyShort(row.total_price) : '-' }}</span>
            </el-tooltip>
          </template>
        </el-table-column>
        <el-table-column :label="$t('已还金额')" min-width="56" align="right" class-name="money-col" label-class-name="money-col">
          <template #default="{ row }">
            <el-tooltip v-if="row.total_paid > 0" placement="top" :content="'Rp ' + formatMoneyFull(row.total_paid)">
              <span class="paid-amount">{{ formatMoneyShort(row.total_paid) }}</span>
            </el-tooltip>
            <span v-else class="no-due">-</span>
          </template>
        </el-table-column>
        <el-table-column :label="$t('待还金额')" min-width="56" align="right" class-name="money-col" label-class-name="money-col">
          <template #default="{ row }">
            <el-tooltip v-if="row.owed > 0" placement="top" :content="'Rp ' + formatMoneyFull(row.owed)">
              <span class="owed-amount">{{ formatMoneyShort(row.owed) }}</span>
            </el-tooltip>
            <span v-else class="no-due">-</span>
          </template>
        </el-table-column>
      </AdaptiveTable>

      <el-tooltip
        v-if="periodTip"
        virtual-triggering
        :virtual-ref="periodTip.target"
        :visible="true"
        placement="top"
      >
        <template #content>
          {{ $t('{y}年{m}月', { y: periodTip.year, m: periodTip.month }) }}
          {{ periodTip.total
            ? $t('第 {n}/{total} 期', { n: periodTip.period, total: periodTip.total })
            : $t('第 {n} 期', { n: periodTip.period }) }}<br />
          Rp {{ formatMoneyFull(periodTip.amount) }}<br />
          <span v-if="periodTip.state === 'paid'">✅ {{ $t('已还') }}</span>
          <span v-else-if="periodTip.state === 'overdue'">⚠️ {{ $t('到期未还') }}</span>
          <span v-else>{{ $t('待还') }}</span>
        </template>
      </el-tooltip>

      <!-- 分页器 -->
      <div class="pagination-container">
        <el-pagination
          v-model:current-page="currentPage"
          v-model:page-size="pageSize"
          :page-sizes="[20, 25, 50, 100]"
          layout="sizes, prev, pager, next, total, jumper"
          :total="total"
          @size-change="handleSizeChange"
          @current-change="loadData"
          background
          small
        />
      </div>
    </el-card>

    <!-- 设备详情弹窗 -->
    <EquipmentDetailDialog ref="detailDialogRef" />
  </div>
</template>

<script setup lang="ts">
import AdaptiveTable from '../components/AdaptiveTable.vue'
import { progressCellStyle, type TableCellContext } from '../utils/table'
import { useI18n } from 'vue-i18n'
const { t } = useI18n()
import { ref, shallowRef, computed, watch, onMounted, onBeforeUnmount } from 'vue'
import { ElMessage } from 'element-plus'
import { Refresh, Search } from '@element-plus/icons-vue'
import { repaymentApi, contractApi, equipmentApi } from '../api'
import { formatMoneyShort, formatMoneyFull } from '../utils/money'
import EquipmentDetailDialog from '../components/EquipmentDetailDialog.vue'
import { dictText } from '../utils/dictText'

// 表格直出字段的字典多语言格式化（设备类型等）
const dictCell = (_row: any, _col: any, value: any) => dictText(value)

const nowYear = new Date().getFullYear()
const detailDialogRef = ref<InstanceType<typeof EquipmentDetailDialog> | null>(null)

// 年月区间（起止年月），默认当前年 1～12 月
const monthRange = ref<[string, string]>([`${nowYear}-01`, `${nowYear}-12`])
const contractFilter = ref('')
const typeFilter = ref<number | ''>('')
const statusFilter = ref('all')
const equipmentIdFilter = ref('')

// 筛选下拉选项：采购合同（合同档案）与设备类型
const contractOptions = ref<any[]>([])
const equipmentTypes = ref<any[]>([])
const loadFilterOptions = async () => {
  try {
    const [c, tp]: any[] = await Promise.all([contractApi.getOptions(), equipmentApi.getTypes()])
    contractOptions.value = c.data || []
    equipmentTypes.value = tp.data || []
  } catch (e) {
    console.error('加载筛选选项失败', e)
  }
}

const loading = ref(false)
const list = ref<any[]>([])
const currentPage = ref(1)
const pageSize = ref(20)
const total = ref(0)
const summary = ref<any>({
  total_amount: 0,
  total_paid: 0,
  total_owed: 0,
  total_overdue: 0,
  current_month_due: 0,
  next_month_due: 0,
  current_month: '',
  next_month: '',
  unsettled_count: 0,
  settled_count: 0
})

// 区间月列：同年只显「N月」，跨年显「YYYY-MM」；最长 36 个月（与后端截断口径一致）
const MAX_RANGE = 36
const monthIdxOf = (s: string) => {
  const [y, m] = s.split('-').map(Number)
  return y * 12 + (m - 1)
}
const fmtMonthIdx = (idx: number) => `${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, '0')}`
const monthColumns = computed(() => {
  const [s, e] = monthRange.value || []
  if (!s || !e) return []
  let a = monthIdxOf(s)
  let b = monthIdxOf(e)
  if (b < a) [a, b] = [b, a]
  if (b - a + 1 > MAX_RANGE) b = a + MAX_RANGE - 1
  const multi = Math.floor(a / 12) !== Math.floor(b / 12)
  const cols: { idx: number; y: number; m: number; label: string }[] = []
  for (let idx = a; idx <= b; idx++) {
    const y = Math.floor(idx / 12)
    const m = (idx % 12) + 1
    cols.push({ idx, y, m, label: multi ? fmtMonthIdx(idx) : t(`${m}月`) })
  }
  return cols
})
const isMultiYear = computed(() => {
  const c = monthColumns.value
  return c.length > 0 && c[0].y !== c[c.length - 1].y
})

// 全表共用一个提示，仅在同一金额上连续悬停 3 秒后挂载。
const periodTip = shallowRef<{
  target: HTMLElement
  year: number
  month: number
  period: number
  total: number
  amount: number
  state?: string
}>()
let periodTimer: number | undefined
const hidePeriodTip = () => {
  window.clearTimeout(periodTimer)
  periodTip.value = undefined
}
const schedulePeriodTip = (event: MouseEvent, row: any, index: number) => {
  hidePeriodTip()
  const target = event.currentTarget as HTMLElement
  periodTimer = window.setTimeout(() => {
    if (!target.matches(':hover')) return
    const col = monthColumns.value[index]
    periodTip.value = {
      target, year: col.y, month: col.m, period: row.periods[index],
      total: row.total_periods, amount: row.months[index], state: row.month_states?.[index]
    }
  }, 3000)
}
onBeforeUnmount(hidePeriodTip)

const statCards = computed(() => [
  { label: '设备总额', value: summary.value.total_amount, color: '#1677FF', gradient: 'linear-gradient(135deg,#1677FF,#4096FF)', icon: 'Setting' },
  { label: '已还款额', value: summary.value.total_paid, color: '#22C55E', gradient: 'linear-gradient(135deg,#22C55E,#4ADE80)', icon: 'CircleCheck' },
  { label: '总欠款额', value: summary.value.total_owed, color: '#F56C6C', gradient: 'linear-gradient(135deg,#F56C6C,#F89898)', icon: 'Warning' },
  { label: '当前逾期', value: summary.value.total_overdue, color: '#D92D20', gradient: 'linear-gradient(135deg,#D92D20,#F97066)', icon: 'AlarmClock' },
  { label: '当月待还', value: summary.value.current_month_due, color: '#E6A23C', gradient: 'linear-gradient(135deg,#E6A23C,#F5C77E)', icon: 'Calendar' },
  { label: '下月待还', value: summary.value.next_month_due, color: '#7262FD', gradient: 'linear-gradient(135deg,#7262FD,#9C8FFF)', icon: 'Clock' }
])

const loadData = async () => {
  hidePeriodTip()
  loading.value = true
  try {
    const res: any = await repaymentApi.getOverview({
      start_month: monthRange.value?.[0],
      end_month: monthRange.value?.[1],
      purchase_contract_no: contractFilter.value || undefined,
      equipment_type_id: typeFilter.value || undefined,
      status: statusFilter.value,
      equipment_id: equipmentIdFilter.value || undefined,
      page: currentPage.value,
      page_size: pageSize.value
    })
    list.value = res.data || []
    total.value = res.total || 0
    summary.value = res.summary || summary.value
  } catch (e) {
    console.error('加载设备还款数据失败:', e)
    ElMessage.error(t('加载失败'))
  } finally {
    loading.value = false
  }
}

const handleSearch = () => {
  currentPage.value = 1
  loadData()
}

// 月份格底色直接涂在 td 上（整格填满、无留白）：已还→浅绿，到期未还→浅红
const monthCellStyle = ({ row, column, columnIndex }: TableCellContext) => {
  if (column.columnKey === 'paymentProgress') return progressCellStyle(getPaymentProgress(row))
  const n = monthColumns.value.length
  if (columnIndex < 3 || columnIndex >= 3 + n) return {}
  const st = row.month_states ? row.month_states[columnIndex - 3] : null
  if (st === 'paid') return { background: '#b9e6b0', color: '#3d7a35', fontWeight: '600' }
  if (st === 'overdue') return { background: '#f7b1ab', color: '#b03a30', fontWeight: '600' }
  return {}
}

// 还款进度：与设备档案还款进度列同口径同视觉（百分比 + 语义色底）；
// 结清绿 / 逾期红 / 在还琥珀 / 无计划灰，逾期判定复用日历同源的 overdue_amount
const getPaymentProgress = (row: any) => {
  const totalPrice = Number(row.total_price) || 0
  const totalPaid = Number(row.total_paid) || 0
  if (!totalPrice) return { percent: 0, color: '#909399', text: '-' }
  const percent = Math.min(Math.round((totalPaid / totalPrice) * 100), 100)
  if (row.settled || totalPaid >= totalPrice) return { percent: 100, color: '#67C23A', text: '100%' }
  if (!row.has_plan) return { percent, color: '#909399', text: `${percent}%` }
  if (Number(row.overdue_amount) > 0) return { percent, color: '#F56C6C', text: `${percent}%` }
  return { percent, color: '#E6A23C', text: `${percent}%` }
}

const handleSizeChange = () => {
  currentPage.value = 1
  loadData()
}

const resetFilters = () => {
  monthRange.value = [`${nowYear}-01`, `${nowYear}-12`]
  contractFilter.value = ''
  typeFilter.value = ''
  statusFilter.value = 'all'
  equipmentIdFilter.value = ''
  handleSearch()
}

// 区间超 36 个月时就地截断并提示（重赋值会再次触发本 watch 完成搜索）
watch(monthRange, (v) => {
  if (!v || !v[0] || !v[1]) return
  const a = monthIdxOf(v[0])
  const b = monthIdxOf(v[1])
  if (b - a + 1 > MAX_RANGE) {
    monthRange.value = [v[0], fmtMonthIdx(a + MAX_RANGE - 1)]
    ElMessage.warning(t('年月区间最长支持 36 个月'))
    return
  }
  handleSearch()
})
watch([statusFilter, contractFilter, typeFilter], () => handleSearch())

onMounted(() => {
  loadData()
  loadFilterOptions()
})
</script>

<style scoped>
.repayment-page {
  /* 抵消 Layout el-main 的 20px padding，让渐变背景铺满且不产生外层滚动条 */
  margin: -20px;
  padding: 12px 16px;
  background: linear-gradient(135deg, #f5f7fa 0%, #c3cfe2 100%);
  height: calc(100% + 40px);
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

/* ===================== 统计卡片 ===================== */
.stat-cards {
  display: flex;
  gap: 10px;
  margin-bottom: 10px;
  flex-shrink: 0;
}

.stat-card {
  position: relative;
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 10px;
  background: #fff;
  border-radius: 12px;
  padding: 8px 12px 8px 14px;
  box-shadow: var(--shadow-card);
  overflow: hidden;
  transition: box-shadow 0.2s, transform 0.2s;
  border: 1px solid var(--color-border);
}

.stat-card:hover {
  box-shadow: 0 6px 24px rgba(10, 22, 40, 0.12);
  transform: translateY(-1px);
}

.stat-card-bar {
  position: absolute;
  left: 0; top: 0; bottom: 0;
  width: 4px;
  background: var(--card-color);
}

.stat-icon-wrap {
  width: 30px;
  height: 30px;
  border-radius: 9px;
  display: flex;
  align-items: center;
  justify-content: center;
  color: #fff;
  font-size: 16px;
  flex-shrink: 0;
  box-shadow: 0 4px 12px rgba(0,0,0,0.15);
}

.stat-info { flex: 1; min-width: 0; }

.stat-value {
  font-size: 15px;
  font-weight: 700;
  line-height: 1.2;
  margin-bottom: 1px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.stat-label {
  color: var(--color-text-secondary);
  font-size: 12px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* ===================== 筛选/表格 ===================== */
.filter-card {
  margin-bottom: 10px;
  border-radius: 12px;
  flex-shrink: 0;
}

.filter-card :deep(.el-card__body) {
  padding: 10px 16px 0;
}

.filter-form .el-form-item {
  margin-bottom: 10px;
}

.button-group {
  display: inline-flex;
  gap: 8px;
  margin-left: 4px;
}

.table-card {
  border-radius: 12px;
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
}

.table-card :deep(.el-card__body) {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  padding: 10px 12px;
}

.table-card :deep(.el-table) {
  flex: 1;
  min-height: 0;
}

/* 紧凑单元格，保证 15 列全部放下、无横向滚动条 */
.table-card :deep(.el-table .cell) {
  padding-left: 6px;
  padding-right: 6px;
}

.table-card :deep(.el-table th.el-table__cell) {
  padding: 4px 0;
}

.table-card :deep(.el-table td.el-table__cell) {
  padding: 3px 0;
}

.due-amount {
  color: inherit;
  font-weight: 600;
  cursor: default;
}

.eq-link {
  font-weight: 600;
}

.no-due {
  color: #c0c4cc;
}

.total-price {
  color: #303133;
  font-weight: 600;
}

.paid-amount {
  color: #67C23A;
  font-weight: 700;
}

/* 金额三列收窄内边距与表头字号，保证 56px 列宽下四字表头不折行 */
.table-card :deep(.el-table .money-col .cell) {
  padding-left: 2px;
  padding-right: 2px;
}

.table-card :deep(.el-table th.money-col .cell) {
  font-size: 12px;
}

.owed-amount {
  color: #f56c6c;
  font-weight: 700;
}

.pagination-container {
  margin-top: 8px;
  display: flex;
  justify-content: flex-end;
  flex-shrink: 0;
}
</style>
