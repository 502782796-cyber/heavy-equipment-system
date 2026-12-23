<template>
  <div class="income-page">
    <!-- 筛选栏 -->
    <el-card class="filter-card" shadow="hover">
      <el-form :inline="true" :model="filters" class="filter-form">
        <el-form-item :label="$t('收入编号')">
          <el-input v-model="filters.income_id" :placeholder="$t('输入编号查询')" clearable style="width: 200px" @keyup.enter="handleSearch" />
        </el-form-item>

        <el-form-item :label="$t('所属项目')">
          <el-select v-model="filters.project_id" :placeholder="$t('全部')" clearable filterable style="width: 220px">
            <el-option v-for="item in projectOptions" :key="item.value" :label="$t(item.label)" :value="item.value" />
          </el-select>
        </el-form-item>

        <el-form-item :label="$t('收入类别')">
          <el-select v-model="filters.income_category" :placeholder="$t('全部')" clearable filterable style="width: 180px">
            <el-option v-for="item in incomeCategoryOptions" :key="item.value" :label="$t(item.label)" :value="item.value" />
          </el-select>
        </el-form-item>

        <el-form-item :label="$t('回款状态')">
          <el-select v-model="filters.collection_status" :placeholder="$t('全部')" clearable style="width: 150px">
            <el-option :label="$t('已回款')" value="paid" />
            <el-option :label="$t('正常')" value="normal" />
            <el-option :label="$t('逾期')" value="overdue" />
            <el-option :label="$t('严重逾期')" value="severe" />
            <el-option :label="$t('未设置')" value="unset" />
          </el-select>
        </el-form-item>

        <el-form-item class="button-group">
          <el-button type="primary" @click="handleSearch" :loading="loading" :icon="Search">{{ $t('查询') }}</el-button>
          <el-button @click="resetFilters" :icon="Refresh">{{ $t('重置') }}</el-button>
          <el-button type="success" plain @click="handleExport" :loading="exporting" :icon="Download">{{ $t('导出 Excel') }}</el-button>
          <el-button type="primary" @click="openCreateDialog" :icon="Plus">{{ $t('新增收入') }}</el-button>
        </el-form-item>
      </el-form>
    </el-card>

    <!-- 数据表格 -->
    <el-card class="table-card" shadow="hover">
      <AdaptiveTable border
        :data="rawList"
        :cell-style="incomeCellStyle"
        stripe
        v-loading="loading"
        style="width: 100%"
        :row-key="row => row.id"
        :header-cell-style="{ background: '#f5f7fa', color: '#606266', fontWeight: '600' }"
      >
        <el-table-column prop="income_id" :label="$t('收入编号')" :width="W(120, 120, 130)" show-overflow-tooltip />
        <el-table-column prop="project_name" :label="$t('所属项目')" :min-width="W(120, 120, 120)" show-overflow-tooltip />
        <el-table-column prop="income_category" :label="$t(locale === 'id' ? '收入类别列' : '收入类别')" :min-width="W(100, 130, 100)" class-name="category-col">
          <template #default="{ row }">
            <el-tag size="small" effect="plain">{{ getIncomeCategoryLabel(row.income_category) }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column prop="description" :label="$t(locale === 'id' ? '收入说明列' : '收入说明')" :min-width="W(150, 160, 120)" show-overflow-tooltip />
        <el-table-column prop="amount" :label="$t('金额 (Rp)')" width="124" align="right" class-name="money-col" show-overflow-tooltip>
          <template #default="{ row }">
            <span class="amount-text">{{ parseFloat(row.amount).toLocaleString() }}</span>
          </template>
        </el-table-column>
        <el-table-column prop="payment_amount" :label="$t('回款金额 (Rp)')" width="124" align="right" class-name="money-col" show-overflow-tooltip>
          <template #default="{ row }">
            <span class="payment-text">{{ parseFloat(row.payment_amount || 0).toLocaleString() }}</span>
          </template>
        </el-table-column>
        <el-table-column :label="$t('回款率')" column-key="collectionRate" class-name="progress-col" :width="W(93, 118, 128)" align="center">
          <template #default="{ row }">{{ Number(row.amount) > 0 ? getCollectionRate(row).text : '-' }}</template>
        </el-table-column>
        <el-table-column prop="belong_month" :label="$t('归属月份')" :width="W(100, 115, 120)" align="center">
          <template #default="{ row }">
            {{ row.belong_month || (row.income_date ? dayjs(row.income_date).format('YYYY-MM') : '-') }}
          </template>
        </el-table-column>
        <el-table-column prop="payment_due_date" :label="$t('截止时间')" :width="W(88, 88, 113)" align="center" class-name="due-col">
          <template #default="{ row }">
            <span v-if="row.payment_due_date">{{ dayjs(row.payment_due_date).format('YYYY-MM-DD') }}</span>
            <span v-else class="payment-status-none">-</span>
          </template>
        </el-table-column>
        <el-table-column :label="$t('回款状态')" class-name="collection-status" :width="W(93, 118, 128)" align="center">
          <template #header>
            {{ $t('回款状态') }}<HelpTip :content="$t('已回款：回款金额≥金额；正常：未回款且未过截止时间；逾期：未回款且超期≤3个月；严重逾期：未回款且超期>3个月；未设置：未回款且未填截止时间')" />
          </template>
          <template #default="{ row }">
            <el-tag :type="getCollectionStatus(row).type" size="small" effect="plain">{{ getCollectionStatus(row).label }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column :label="$t('操作')" :width="W(200, 230, 220)" fixed="right" align="center" class-name="ops-col">
          <template #default="{ row }">
            <el-button type="primary" link size="small" @click="openDetailDialog(row)">{{ $t('📄 详情') }}</el-button>
            <el-button type="success" link size="small" @click="openEditDialog(row)">{{ $t('✏️ 编辑') }}</el-button>
            <el-button type="danger" link size="small" @click="handleDelete(row)">{{ $t('🗑️ 删除') }}</el-button>
          </template>
        </el-table-column>
      </AdaptiveTable>

      <!-- 分页器 -->
      <div class="pagination-container" v-if="total > 0">
        <el-pagination
          v-model:current-page="currentPage"
          v-model:page-size="pageSize"
          layout="sizes, prev, pager, next, total, jumper"
          :total="total"
          @size-change="handleSizeChange"
          @current-change="handlePageChange"
          background
        />
      </div>

      <!-- 空状态提示 -->
      <el-empty v-if="rawList.length === 0 && !loading" :description="$t('暂无收入记录')" :image-size="200" />
    </el-card>

    <!-- 新增/编辑对话框 -->
    <el-dialog
      v-model="formDialogVisible"
      :title="isEditMode ? $t('✏️ 编辑收入') : $t('➕ 新增收入')"
      width="750px"
      :close-on-click-modal="false"
      class="form-dialog"
    >
      <el-form :model="formData" :rules="formRules" ref="formRef" label-width="110px" label-position="right">
        <el-row :gutter="20">
          <el-col :span="12">
            <el-form-item :label="$t('收入编号')" prop="income_id">
              <el-input v-model="formData.income_id" :placeholder="$t('自动生成可留空')" :disabled="isEditMode" />
            </el-form-item>
          </el-col>
          <el-col :span="12">
            <el-form-item :label="$t('开单日期')" prop="income_date">
              <el-date-picker v-model="formData.income_date" type="date" :placeholder="$t('选择日期')" value-format="YYYY-MM-DD" style="width: 100%" />
            </el-form-item>
          </el-col>
        </el-row>

        <el-row :gutter="20">
          <el-col :span="12">
            <el-form-item :label="$t('归属月份')" prop="belong_month">
              <el-date-picker v-model="formData.belong_month" type="month" :placeholder="$t('选择月份')" value-format="YYYY-MM" clearable style="width: 100%" @change="belongMonthManual = true" />
            </el-form-item>
          </el-col>
          <el-col :span="12">
            <el-form-item :label="$t('所属项目')" prop="project_id">
              <el-select v-model="formData.project_id" :placeholder="$t('请选择')" clearable filterable style="width: 100%">
                <el-option v-for="item in projectOptions" :key="item.value" :label="$t(item.label)" :value="item.value" />
              </el-select>
            </el-form-item>
          </el-col>
        </el-row>

        <el-row :gutter="20">
          <el-col :span="12">
            <el-form-item :label="$t('收入类别')" prop="income_category">
              <el-select v-model="formData.income_category" :placeholder="$t('请选择')" style="width: 100%">
                <el-option v-for="item in incomeCategoryOptions" :key="item.value" :label="$t(item.label)" :value="item.value" />
              </el-select>
            </el-form-item>
          </el-col>
          <el-col :span="12">
            <el-form-item :label="$t('金额 (Rp)')" prop="amount">
              <el-input-number v-model="formData.amount" :min="0" :precision="2" :step="1000" placeholder="0" style="width: 100%" controls-position="right" />
            </el-form-item>
          </el-col>
        </el-row>

        <el-row :gutter="20">
          <el-col :span="12">
            <el-form-item :label="$t('回款金额 (Rp)')" prop="payment_amount">
              <el-input-number v-model="formData.payment_amount" :min="0" :precision="2" :step="1000" placeholder="0" style="width: 100%" controls-position="right" />
            </el-form-item>
          </el-col>
          <el-col :span="12">
            <el-form-item :label="$t('截止时间')" prop="payment_due_date">
              <el-date-picker v-model="formData.payment_due_date" type="date" :placeholder="$t('选择日期')" value-format="YYYY-MM-DD" clearable style="width: 100%" />
            </el-form-item>
          </el-col>
        </el-row>

        <el-row :gutter="20">
          <el-col :span="24">
            <el-form-item :label="$t('收入说明')" prop="description">
              <el-input v-model="formData.description" :placeholder="$t('请输入收入说明')" />
            </el-form-item>
          </el-col>
        </el-row>

        <el-row :gutter="20">
          <el-col :span="24">
            <el-form-item :label="$t('备注')" prop="notes">
              <el-input v-model="formData.notes" type="textarea" :rows="3" :placeholder="$t('请输入备注信息')" />
            </el-form-item>
          </el-col>
        </el-row>
      </el-form>

      <template #footer>
        <el-button @click="formDialogVisible = false">{{ $t('取消') }}</el-button>
        <el-button type="primary" @click="submitForm" :loading="submitting">{{ $t('确定') }}</el-button>
      </template>
    </el-dialog>

    <!-- 详情对话框 -->
    <el-dialog v-model="detailDialogVisible" :title="$t('📄 收入详情')" width="750px" class="detail-dialog">
      <el-descriptions :column="2" border v-if="detailData">
        <el-descriptions-item :label="$t('收入编号')">{{ detailData.income_id }}</el-descriptions-item>
        <el-descriptions-item :label="$t('开单日期')">{{ dayjs(detailData.income_date).format('YYYY-MM-DD') }}</el-descriptions-item>
        <el-descriptions-item :label="$t('归属月份')">{{ detailData.belong_month || (detailData.income_date ? dayjs(detailData.income_date).format('YYYY-MM') : '-') }}</el-descriptions-item>
        <el-descriptions-item :label="$t('所属项目')">{{ detailData.project_name || '-' }}</el-descriptions-item>
        <el-descriptions-item :label="$t('收入类别')">{{ getIncomeCategoryLabel(detailData.income_category) }}</el-descriptions-item>
        <el-descriptions-item :label="$t('金额 (Rp)')">
          <span class="amount-text">{{ parseFloat(detailData.amount).toLocaleString() }}</span>
        </el-descriptions-item>
        <el-descriptions-item :label="$t('回款金额 (Rp)')">
          <span class="payment-text">{{ parseFloat(detailData.payment_amount || 0).toLocaleString() }}</span>
        </el-descriptions-item>
        <el-descriptions-item :label="$t('回款率')" class-name="progress-detail">
          <span v-if="Number(detailData.amount) > 0" :style="progressCellStyle(getCollectionRate(detailData))">
            {{ getCollectionRate(detailData).text }}
          </span>
          <span v-else>-</span>
        </el-descriptions-item>
        <el-descriptions-item :label="$t('回款状态')">
          <el-tag :type="getCollectionStatus(detailData).type" size="small">{{ getCollectionStatus(detailData).label }}</el-tag>
        </el-descriptions-item>
        <el-descriptions-item :label="$t('截止时间')">
          {{ detailData.payment_due_date ? dayjs(detailData.payment_due_date).format('YYYY-MM-DD') : '-' }}
        </el-descriptions-item>
        <el-descriptions-item :label="$t('收入说明')" :span="2">{{ detailData.description || '-' }}</el-descriptions-item>
        <el-descriptions-item :label="$t('备注')" :span="2">{{ detailData.notes || '-' }}</el-descriptions-item>
        <el-descriptions-item :label="$t('创建人')">{{ detailData.created_by || '-' }}</el-descriptions-item>
        <el-descriptions-item :label="$t('创建时间')">{{ dayjs(detailData.created_at).format('YYYY-MM-DD HH:mm:ss') }}</el-descriptions-item>
        <el-descriptions-item :label="$t('更新时间')">{{ dayjs(detailData.updated_at).format('YYYY-MM-DD HH:mm:ss') }}</el-descriptions-item>
      </el-descriptions>
      <template #footer>
        <el-button @click="detailDialogVisible = false">{{ $t('关闭') }}</el-button>
        <el-button type="primary" @click="openEditDialog(detailData); detailDialogVisible = false">{{ $t('✏️ 编辑') }}</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import AdaptiveTable from '../components/AdaptiveTable.vue'
import { progressCellStyle, type TableCellContext } from '../utils/table'
import { useI18n } from 'vue-i18n'
const { t, locale } = useI18n()
// 列宽按语言离散取值：中文紧凑、英文/印尼语按表头与内容实测像素放宽，避免换行与省略号
const W = (zh: number, en: number, id: number) => (locale.value === 'zh-CN' ? zh : locale.value === 'en' ? en : id)
import { ref, onMounted, nextTick, watch } from 'vue'
import { useRouter } from 'vue-router'
import dayjs from 'dayjs'
import { ElMessage, ElMessageBox } from 'element-plus'
import { incomeApi, projectApi, dictApi } from '../api'
import { exportStyledExcel } from '../utils/exportExcel'
import { Plus, Search, Refresh, Download } from '@element-plus/icons-vue'
import HelpTip from '../components/HelpTip.vue'
import type { FormInstance, FormRules } from 'element-plus'

const router = useRouter()
const projectOptions = ref<any[]>([])

// 筛选条件
const filters = ref({
  income_id: '',
  project_id: '',
  income_category: '',
  collection_status: ''
})

const rawList = ref([])
const total = ref(0)
const currentPage = ref(1)
const pageSize = ref(20)
const loading = ref(false)

const formDialogVisible = ref(false)
const isEditMode = ref(false)
const submitting = ref(false)
const formRef = ref<FormInstance>()

const formData = ref({
  id: null,
  income_id: '',
  income_date: dayjs().format('YYYY-MM-DD'),
  belong_month: dayjs().format('YYYY-MM'),
  payment_due_date: '',
  project_id: '',
  income_category: '',
  description: '',
  amount: 0,
  payment_amount: 0,
  status: 'active',
  notes: ''
})

const formRules: FormRules = {
  income_date: [{ required: true, message: t('请选择开单日期'), trigger: 'change' }],
  income_category: [{ required: true, message: t('请选择收入类别'), trigger: 'change' }],
  amount: [{ required: true, message: t('请输入金额'), trigger: 'blur' }]
}

// 归属月份：默认跟随开单日期所在月；用户手动选择月份后不再自动跟随
const belongMonthManual = ref(false)
watch(() => formData.value.income_date, (val) => {
  if (!belongMonthManual.value && val) {
    formData.value.belong_month = dayjs(val).format('YYYY-MM')
  }
})

const detailDialogVisible = ref(false)
const detailData = ref<any>(null)

// 字典兜底：字典接口不可用时使用内置选项
const DEFAULT_INCOME_CATEGORIES = [
  { value: '工程款', label: '工程款' },
  { value: '设备租赁收入', label: '设备租赁收入' },
  { value: '服务收入', label: '服务收入' },
  { value: '其他收入', label: '其他收入' }
]

// 选项以「系统管理 → 字典管理」为准
const incomeCategoryOptions = ref(DEFAULT_INCOME_CATEGORIES)

async function loadDictOptions() {
  try {
    const res: any = await dictApi.getOptions()
    const d = res.data || {}
    if (d.income_category?.length) incomeCategoryOptions.value = d.income_category
  } catch (e) {
    console.error('加载字典选项失败:', e)
  }
}

function getIncomeCategoryLabel(category: string): string {
  if (!category) return '-'
  const option = incomeCategoryOptions.value.find(o => o.value === category)
  return option ? t(option.label) : category
}

const incomeCellStyle = ({ row, column }: TableCellContext) => {
  if (column.columnKey === 'collectionRate' && Number(row.amount) > 0) {
    return progressCellStyle(getCollectionRate(row))
  }
}

// 回款率：与设备还款进度同款视觉（百分比 + 语义色底）；全额回款绿 / 部分回款蓝 / 无金额灰
function getCollectionRate(row: any) {
  const amount = Number(row.amount) || 0
  const paid = Number(row.payment_amount) || 0
  if (!amount) return { percent: 0, color: '#909399', text: '-' }
  const percent = Math.min(Math.round((paid / amount) * 100), 100)
  if (paid >= amount) return { percent: 100, color: '#67C23A', text: '100%' }
  return { percent, color: '#409EFF', text: `${percent}%` }
}

// 回款状态：全额回款→已回款；未设截止时间→未设置；截止期内正常；超期≤3个月逾期；>3个月严重逾期
function getCollectionStatus(row: any): { label: string; type: 'success' | 'warning' | 'danger' | 'info' } {
  const amount = Number(row.amount) || 0
  const paid = Number(row.payment_amount) || 0
  if (amount > 0 && paid >= amount) return { label: t('已回款'), type: 'success' }
  if (!row.payment_due_date) return { label: t('未设置'), type: 'info' }
  // 按自然日比较，避免当天时刻差导致整月边界误判（如恰好 3 个月当天被当作超 3 个月）
  const due = dayjs(row.payment_due_date).startOf('day')
  const now = dayjs().startOf('day')
  if (!now.isAfter(due, 'day')) return { label: t('正常'), type: 'success' }
  const overdueMonths = now.diff(due, 'month', true)
  if (overdueMonths <= 3) return { label: t('逾期'), type: 'warning' }
  return { label: t('严重逾期'), type: 'danger' }
}

async function loadProjects() {
  try {
    const res: any = await projectApi.getList()
    projectOptions.value = (res.data || []).map((p: any) => ({
      value: p.id,
      label: p.project_name
    }))
  } catch (e) {
    console.warn('加载项目列表失败:', e)
  }
}

async function loadData() {
  loading.value = true

  const token = localStorage.getItem('token')
  if (!token) {
    ElMessage.warning(t('请先登录系统'))
    router.push('/login')
    loading.value = false
    return
  }

  try {
    const params: any = {
      page: currentPage.value,
      page_size: pageSize.value
    }

    if (filters.value.income_id) params.income_id = filters.value.income_id
    if (filters.value.project_id) params.project_id = filters.value.project_id
    if (filters.value.income_category) params.income_category = filters.value.income_category
    if (filters.value.collection_status) params.collection_status = filters.value.collection_status

    const incomeRes: any = await incomeApi.getList(params)

    rawList.value = incomeRes.data || []
    total.value = incomeRes.total || 0

    if (rawList.value.length === 0) {
      ElMessage.info(t('当前没有符合条件的收入记录'))
    }

  } catch (e: any) {
    console.error('加载失败:', e)
    ElMessage.error(t('加载收入列表失败'))
  } finally {
    loading.value = false
  }
}

function handleSearch() {
  currentPage.value = 1
  loadData()
}

function resetFilters() {
  filters.value = {
    income_id: '',
    project_id: '',
    income_category: '',
    collection_status: ''
  }
  handleSearch()
}

function handleSizeChange(val: number) {
  pageSize.value = val
  currentPage.value = 1
  loadData()
}

function handlePageChange(val: number) {
  currentPage.value = val
  loadData()
}

// ---------- 导出 Excel（与支出明细同款版式/主题样式/黑框线） ----------
const exporting = ref(false)
function filterParams() {
  const params: any = {}
  const kw = filters.value.income_id.trim()
  if (kw) params.income_id = kw
  if (filters.value.project_id) params.project_id = filters.value.project_id
  if (filters.value.income_category) params.income_category = filters.value.income_category
  if (filters.value.collection_status) params.collection_status = filters.value.collection_status
  return params
}
// 循环翻页取全量（与列表筛选条件一致）
async function fetchAllFiltered(): Promise<any[]> {
  const params: any = { ...filterParams(), page: 1, page_size: 200 }
  const first: any = await incomeApi.getList(params)
  let rows: any[] = first.data || []
  const totalCount = Number(first.total || 0)
  while (rows.length < totalCount) {
    params.page += 1
    const res: any = await incomeApi.getList(params)
    const batch: any[] = res.data || []
    if (!batch.length) break
    rows = rows.concat(batch)
  }
  return rows
}
const COLLECTION_STATUS_COLOR: Record<string, string> = {
  success: '#67C23A',
  warning: '#E6A23C',
  danger: '#F56C6C',
  info: '#909399'
}
async function handleExport() {
  exporting.value = true
  try {
    const rows = await fetchAllFiltered()
    if (!rows.length) { ElMessage.warning(t('暂无可导出的数据')); return }
    await exportStyledExcel({
      columns: [
        { header: t('收入编号'), value: (r: any) => r.income_id || '' },
        { header: t('所属项目'), value: (r: any) => r.project_name || '' },
        { header: t('收入类别'), value: (r: any) => getIncomeCategoryLabel(r.income_category) },
        { header: t('收入说明'), value: (r: any) => r.description || '' },
        { header: t('金额 (Rp)'), value: (r: any) => parseFloat(r.amount).toLocaleString(), color: () => '#67C23A' },
        { header: t('回款金额 (Rp)'), value: (r: any) => parseFloat(r.payment_amount || 0).toLocaleString(), color: () => '#409EFF' },
        { header: t('回款率'), align: 'center', value: (r: any) => getCollectionRate(r).text, color: (r: any) => getCollectionRate(r).color },
        { header: t('归属月份'), align: 'center', value: (r: any) => r.belong_month || (r.income_date ? dayjs(r.income_date).format('YYYY-MM') : '-') },
        { header: t('截止时间'), align: 'center', value: (r: any) => (r.payment_due_date ? dayjs(r.payment_due_date).format('YYYY-MM-DD') : '-') },
        { header: t('回款状态'), align: 'center', value: (r: any) => getCollectionStatus(r).label, color: (r: any) => COLLECTION_STATUS_COLOR[getCollectionStatus(r).type] }
      ],
      rows,
      sheetName: t('收入明细'),
      fileName: `${t('收入明细')}_${dayjs().format('YYYYMMDD_HHmm')}.xlsx`
    })
    ElMessage.success(t('已导出 {n} 条数据', { n: rows.length }))
  } catch (e: any) {
    ElMessage.error(t('导出 Excel 失败：') + (e?.message || e))
  } finally {
    exporting.value = false
  }
}

function openCreateDialog() {
  isEditMode.value = false
  belongMonthManual.value = false
  formData.value = {
    id: null,
    income_id: '',
    income_date: dayjs().format('YYYY-MM-DD'),
    belong_month: dayjs().format('YYYY-MM'),
    payment_due_date: '',
    project_id: '',
    income_category: '',
    description: '',
    amount: 0,
    payment_amount: 0,
    status: 'active',
    notes: ''
  }
  formDialogVisible.value = true
}

function openEditDialog(row: any) {
  isEditMode.value = true
  belongMonthManual.value = true
  formData.value = {
    id: row.id,
    income_id: row.income_id,
    income_date: row.income_date,
    belong_month: row.belong_month || (row.income_date ? dayjs(row.income_date).format('YYYY-MM') : ''),
    payment_due_date: row.payment_due_date ? dayjs(row.payment_due_date).format('YYYY-MM-DD') : '',
    project_id: row.project_id,
    income_category: row.income_category,
    description: row.description || '',
    amount: parseFloat(row.amount),
    payment_amount: parseFloat(row.payment_amount || 0),
    status: row.status || 'active',
    notes: row.notes || ''
  }
  formDialogVisible.value = true
}

function openDetailDialog(row: any) {
  detailData.value = row
  detailDialogVisible.value = true
}

async function submitForm() {
  if (!formRef.value) return

  await formRef.value.validate(async (valid) => {
    if (!valid) return

    submitting.value = true
    try {
      if (isEditMode.value) {
        await incomeApi.update(formData.value.id, formData.value)
        ElMessage.success(t('更新成功'))
      } else {
        await incomeApi.create(formData.value)
        ElMessage.success(t('创建成功'))
      }
      formDialogVisible.value = false
      loadData()
    } catch (e: any) {
      console.error('提交失败:', e)
      ElMessage.error(isEditMode.value ? t('更新失败') : t('创建失败'))
    } finally {
      submitting.value = false
    }
  })
}

// 删除：软隐藏（DB 标记 deleted 保留行），列表/详情/报表不再返回
async function handleDelete(row: any) {
  try {
    await ElMessageBox.confirm(
      t('确定删除该收入记录？删除后列表不再显示，数据仅隐藏保留。'),
      t('提示'),
      { confirmButtonText: t('确定'), cancelButtonText: t('取消'), type: 'warning' }
    )

    await incomeApi.delete(row.id)
    ElMessage.success(t('删除成功'))
    loadData()
  } catch (e: any) {
    if (e !== 'cancel') {
      console.error('删除失败:', e)
      ElMessage.error(e.response?.data?.error || t('删除失败'))
    }
  }
}

onMounted(async () => {
  await nextTick()
  await loadDictOptions()
  await loadProjects()
  await loadData()
})
</script>

<style scoped>
.income-page {
  padding: 20px;
  background: linear-gradient(135deg, #f5f7fa 0%, #c3cfe2 100%);
  min-height: calc(100vh - 60px);
}

.filter-card {
  margin-bottom: 20px;
  border-radius: 12px;
}

.filter-card :deep(.el-card__body) {
  padding: 20px 16px;
}

.filter-form {
  display: flex;
  flex-wrap: wrap;
  gap: 16px;
  max-width: 100%;
}

.filter-form .el-form-item {
  margin-bottom: 0;
}

.button-group {
  /* 按钮靠右，右侧与下方表格右边缘对齐（表格卡片内边距 16px） */
  margin-left: auto;
  display: flex;
  gap: 8px;
}

.table-card {
  border-radius: 12px;
}

.table-card :deep(.el-card__body) {
  padding: 16px;
}

/* 压缩表格行高，与支出明细保持一致 */
.table-card :deep(.el-table .el-table__cell) {
  padding: 4px 0;
}

.table-card :deep(.el-table .cell) {
  line-height: 20px;
  white-space: nowrap;
}

/* 操作列：收紧链接按钮间距与内边距，确保详情/编辑/失效三个按钮完整显示 */
.table-card :deep(.el-table .el-button + .el-button) {
  margin-left: 6px;
}

.table-card :deep(.el-table .el-button.is-link) {
  padding: 0 2px;
}

/* 收入类别列收窄后压缩标签与单元格内边距，保证类别全称不被截断出省略号 */
.table-card :deep(.category-col .cell) {
  padding: 0 6px;
}

.table-card :deep(.category-col .el-tag) {
  padding: 0 5px;
}

/* 截止时间列收窄后压缩单元格内边距，保证日期完整显示不出省略号 */
.table-card :deep(.collection-status .cell),
.table-card :deep(.due-col .cell) {
  padding: 0 6px;
}

/* 金额列去掉 Rp 前缀后收窄，压缩内边距保证数字完整显示 */
.table-card :deep(.money-col .cell) {
  padding: 0 6px;
}

/* 操作列压缩内边距，为三语按钮（含 emoji）预留完整显示空间 */
.table-card :deep(.ops-col .cell) {
  padding: 0 6px;
}

.table-card :deep(.ops-col .el-button) {
  flex-shrink: 0;
}

.amount-text {
  color: #67c23a;
  font-weight: 600;
  font-size: 14px;
}

.payment-text {
  color: #409eff;
  font-weight: 600;
  font-size: 14px;
}

.payment-status-none {
  color: #c0c4cc;
}

.pagination-container {
  margin-top: 20px;
  display: flex;
  justify-content: flex-end;
}

.form-dialog :deep(.el-dialog__body) {
  padding: 24px 32px;
}

.detail-dialog :deep(.el-dialog__body) {
  padding: 24px 32px 12px;
}

:deep(.el-descriptions__label) {
  font-weight: 600;
  width: 120px;
}

:deep(.el-table th) {
  font-weight: 600;
}

:deep(.el-table--striped .el-table__body tr.el-table__row--striped td) {
  background: #fafafa;
}

:deep(.el-table__row:hover) {
  background: #f5f7fa !important;
}
</style>
