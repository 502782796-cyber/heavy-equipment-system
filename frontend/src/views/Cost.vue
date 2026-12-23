<template>
  <div class="cost-page">
    <!-- 筛选栏 -->
    <el-card class="filter-card" shadow="hover">
      <el-form :inline="true" :model="filters" class="filter-form">
        <el-form-item :label="$t('支出编号')">
          <el-autocomplete
            v-model="filters.cost_id"
            :fetch-suggestions="queryCostIds"
            :placeholder="$t('输入编号模糊查询')"
            :debounce="300"
            value-key="cost_id"
            clearable
            style="width: 150px"
            popper-class="cost-id-popper"
            @select="onCostIdSelect"
            @clear="handleSearch"
            @keyup.enter="handleSearch"
          >
            <template #default="{ item }">
              <div class="cost-id-suggestion">
                <span class="cost-id-text">{{ item.cost_id }}</span>
                <span class="cost-id-project">{{ item.project_name || '' }}</span>
              </div>
            </template>
          </el-autocomplete>
        </el-form-item>
        
        <el-form-item :label="$t('所属项目')">
          <el-select v-model="filters.project_id" :placeholder="$t('全部')" clearable filterable style="width: 160px">
            <el-option v-for="item in projectOptions" :key="item.value" :label="$t(item.label)" :value="item.value" />
          </el-select>
        </el-form-item>
        
        <el-form-item :label="$t('支出类别')">
          <el-select v-model="filters.expense_category" :placeholder="$t('全部')" clearable filterable style="width: 120px" @change="onFilterCategoryChange">
            <el-option v-for="item in expenseCategoryOptions" :key="item.value" :label="$t(item.label)" :value="item.value" />
          </el-select>
        </el-form-item>
        
        <el-form-item :label="$t('费用类型')">
          <el-select v-model="filters.expense_type" :placeholder="$t('全部')" clearable filterable style="width: 130px" @change="onFilterTypeChange">
            <el-option v-for="item in filterTypeOptions" :key="item.value" :label="$t(item.label)" :value="item.value" />
          </el-select>
        </el-form-item>
        
        <el-form-item :label="$t('支付状态')">
          <el-select v-model="filters.payment_status" :placeholder="$t('全部')" clearable style="width: 90px">
            <el-option v-for="item in paymentStatusOptions" :key="item.value" :label="$t(item.label)" :value="item.value" />
          </el-select>
        </el-form-item>
        
        <el-form-item class="button-group">
          <el-button type="primary" @click="handleSearch" :loading="loading" :icon="Search">{{ $t('查询') }}</el-button>
          <el-button @click="resetFilters" :icon="Refresh">{{ $t('重置') }}</el-button>
          <el-button type="success" plain @click="handleExport" :loading="exporting" :icon="Download">{{ $t('导出 Excel') }}</el-button>
          <el-button type="primary" @click="openCreateDialog" :icon="Plus">{{ $t('新增支出') }}</el-button>
        </el-form-item>
      </el-form>
    </el-card>

    <!-- 数据表格 -->
    <el-card class="table-card" shadow="hover">
      <AdaptiveTable border
        :data="rawList" 
        stripe 
        v-loading="loading" 
        style="width: 100%" 
        :row-key="row => row.id"
        :header-cell-style="{ background: '#f5f7fa', color: '#606266', fontWeight: '600' }"
      >
        <el-table-column prop="cost_id" :label="$t('支出编号')" width="200" show-overflow-tooltip />
        <el-table-column prop="project_name" :label="$t('所属项目')" width="180" show-overflow-tooltip />
        <el-table-column prop="expense_category" :label="$t('支出类别')" width="110">
          <template #default="{ row }">
            <el-tag size="small" effect="plain">{{ getExpenseCategoryLabel(row.expense_category) }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column prop="expense_type" :label="$t('费用类型')" width="140">
          <template #default="{ row }">
            <el-tag size="small" type="info" effect="plain">{{ getExpenseTypeLabel(row.expense_type) }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column prop="payment_description" :label="$t('付款说明')" min-width="180" show-overflow-tooltip />
        <el-table-column prop="amount" :label="$t('金额 (Rp)')" width="140" align="right">
          <template #default="{ row }">
            <span class="amount-text">Rp {{ parseFloat(row.amount).toLocaleString() }}</span>
          </template>
        </el-table-column>
        <el-table-column prop="payment_status" :label="$t('支付状态')" width="90" align="center">
          <template #default="{ row }">
            <el-tag :type="getPaymentStatusType(row.payment_status)" size="small" effect="plain">
              {{ getPaymentStatusLabel(row.payment_status) }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column prop="status" :label="$t('状态')" width="80" align="center">
          <template #default="{ row }">
            <el-tag :type="row.status === 'active' ? 'success' : 'info'" size="small" effect="plain">
              {{ row.status === 'active' ? $t('有效') : $t('失效') }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column prop="cost_date" :label="$t('支出日期')" width="110" align="center">
          <template #default="{ row }">
            {{ dayjs(row.cost_date).format('YYYY-MM-DD') }}
          </template>
        </el-table-column>
        <el-table-column :label="$t('操作')" width="200" fixed="right" align="center">
          <template #default="{ row }">
            <el-button type="primary" link size="small" @click="openDetailDialog(row)">{{ $t('📄 详情') }}</el-button>
            <el-button type="success" link size="small" @click="openEditDialog(row)">{{ $t('✏️ 编辑') }}</el-button>
            <el-button 
              v-if="row.status === 'active'" 
              type="danger" link size="small" @click="toggleStatus(row, 'inactive')">{{ $t('❌ 失效') }}
            </el-button>
            <el-button 
              v-else 
              type="warning" link size="small" @click="toggleStatus(row, 'active')">{{ $t('✅ 恢复') }}
            </el-button>
          </template>
        </el-table-column>
      </AdaptiveTable>

      <!-- 分页器 -->
      <div class="pagination-container" v-if="total > 0">
        <el-pagination
          v-model:current-page="currentPage"
          v-model:page-size="pageSize"
          :page-sizes="[20, 30, 50, 100]"
          layout="sizes, prev, pager, next, total, jumper"
          :total="total"
          @size-change="handleSizeChange"
          @current-change="handlePageChange"
          background
        />
      </div>

      <!-- 空状态提示 -->
      <el-empty v-if="rawList.length === 0 && !loading" :description="$t('暂无支出记录')" :image-size="200" />
    </el-card>

    <!-- 新增/编辑对话框 -->
    <el-dialog 
      v-model="formDialogVisible" 
      :title="isEditMode ? $t('✏️ 编辑支出') : $t('➕ 新增支出')" 
      width="750px"
      :close-on-click-modal="false"
      class="form-dialog"
    >
      <el-form :model="formData" :rules="formRules" ref="formRef" label-width="110px" label-position="right">
        <el-row :gutter="20">
          <el-col :span="12">
            <el-form-item :label="$t('支出编号')" prop="cost_id">
              <el-input v-model="formData.cost_id" :placeholder="$t('自动生成可留空')" :disabled="isEditMode" />
            </el-form-item>
          </el-col>
          <el-col :span="12">
            <el-form-item :label="$t('支出日期')" prop="cost_date">
              <el-date-picker v-model="formData.cost_date" type="date" :placeholder="$t('选择日期')" value-format="YYYY-MM-DD" style="width: 100%" />
            </el-form-item>
          </el-col>
        </el-row>

        <el-row :gutter="20">
          <el-col :span="12">
            <el-form-item :label="$t('支出类别')" prop="expense_category">
              <el-select v-model="formData.expense_category" :placeholder="$t('请选择')" style="width: 100%" @change="onFormCategoryChange">
                <el-option v-for="item in expenseCategoryOptions" :key="item.value" :label="$t(item.label)" :value="item.value" />
              </el-select>
            </el-form-item>
          </el-col>
          <el-col :span="12">
            <el-form-item :label="$t('费用类型')" prop="expense_type">
              <el-select v-model="formData.expense_type" :placeholder="$t('请选择')" filterable style="width: 100%" @change="onFormTypeChange">
                <el-option v-for="item in formTypeOptions" :key="item.value" :label="$t(item.label)" :value="item.value" />
              </el-select>
            </el-form-item>
          </el-col>
        </el-row>

        <el-row :gutter="20">
          <el-col :span="12">
            <el-form-item :label="$t('金额 (Rp)')" prop="amount">
              <el-input-number v-model="formData.amount" :min="0" :precision="2" :step="1000" placeholder="0" style="width: 100%" controls-position="right" />
            </el-form-item>
          </el-col>
          <el-col :span="12">
            <el-form-item :label="$t('支付状态')" prop="payment_status">
              <el-select v-model="formData.payment_status" :placeholder="$t('请选择')" style="width: 100%">
                <el-option v-for="item in paymentStatusOptions" :key="item.value" :label="$t(item.label)" :value="item.value" />
              </el-select>
            </el-form-item>
          </el-col>
        </el-row>

        <el-row :gutter="20">
          <el-col :span="24">
            <el-form-item :label="$t('付款说明')" prop="payment_description">
              <el-input v-model="formData.payment_description" :placeholder="$t('请输入付款说明（中文）')" />
            </el-form-item>
          </el-col>
        </el-row>

        <el-row :gutter="20">
          <el-col :span="24">
            <el-form-item :label="$t('备注')" prop="description">
              <el-input v-model="formData.description" type="textarea" :rows="3" :placeholder="$t('请输入备注信息')" />
            </el-form-item>
          </el-col>
        </el-row>

        <el-row :gutter="20">
          <el-col :span="24">
            <el-form-item :label="$t('发票号')" prop="invoice_number">
              <el-input v-model="formData.invoice_number" :placeholder="$t('请输入发票号')" />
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
    <el-dialog v-model="detailDialogVisible" :title="$t('📄 支出详情')" width="750px" class="detail-dialog">
      <el-descriptions :column="2" border v-if="detailData">
        <el-descriptions-item :label="$t('支出编号')">{{ detailData.cost_id }}</el-descriptions-item>
        <el-descriptions-item :label="$t('支出日期')">{{ dayjs(detailData.cost_date).format('YYYY-MM-DD') }}</el-descriptions-item>
        <el-descriptions-item :label="$t('所属项目')">{{ detailData.project_name || '-' }}</el-descriptions-item>
        <el-descriptions-item :label="$t('支出类别')">{{ getExpenseCategoryLabel(detailData.expense_category) }}</el-descriptions-item>
        <el-descriptions-item :label="$t('费用类型')">{{ getExpenseTypeLabel(detailData.expense_type) }}</el-descriptions-item>
        <el-descriptions-item :label="$t('金额 (Rp)')">
          <span class="amount-text">Rp {{ parseFloat(detailData.amount).toLocaleString() }}</span>
        </el-descriptions-item>
        <el-descriptions-item :label="$t('支付状态')">
          <el-tag :type="getPaymentStatusType(detailData.payment_status)" size="small">{{ getPaymentStatusLabel(detailData.payment_status) }}</el-tag>
        </el-descriptions-item>
        <el-descriptions-item :label="$t('状态')">
          <el-tag :type="detailData.status === 'active' ? 'success' : 'info'" size="small">
            {{ detailData.status === 'active' ? $t('有效') : $t('失效') }}
          </el-tag>
        </el-descriptions-item>
        <el-descriptions-item :label="$t('付款说明')" :span="2">{{ detailData.payment_description || '-' }}</el-descriptions-item>
        <el-descriptions-item :label="$t('备注')" :span="2">{{ detailData.description || '-' }}</el-descriptions-item>
        <el-descriptions-item :label="$t('发票号')">{{ detailData.invoice_number || '-' }}</el-descriptions-item>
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
import { useI18n } from 'vue-i18n'
const { t } = useI18n()
import { ref, computed, onMounted, nextTick } from 'vue'
import { useRouter } from 'vue-router'
import dayjs from 'dayjs'
import { ElMessage, ElMessageBox } from 'element-plus'
import { costApi, projectApi, dictApi } from '../api'
import { exportStyledExcel } from '../utils/exportExcel'
import { Plus, Search, Refresh, Download } from '@element-plus/icons-vue'
import type { FormInstance, FormRules } from 'element-plus'

const router = useRouter()
const debugMode = ref(false)
const projectOptions = ref<any[]>([])

// 筛选条件（状态筛选已移除，列表默认展示全部状态）
const filters = ref({
  cost_id: '',
  project_id: '',
  expense_category: '',
  expense_type: '',
  payment_status: ''
})

// 支出编号自动完成：输入片段后端 LIKE 模糊匹配，下拉列出命中的编号供选择
async function queryCostIds(queryString: string, cb: (list: any[]) => void) {
  const kw = (queryString || '').trim()
  if (!kw) { cb([]); return }
  try {
    const res: any = await costApi.getList({ cost_id: kw, page: 1, page_size: 15 })
    cb((res.data || []).map((r: any) => ({ cost_id: r.cost_id, project_name: r.project_name })))
  } catch {
    cb([])
  }
}
function onCostIdSelect(item: any) {
  filters.value.cost_id = item.cost_id
  handleSearch()
}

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
  cost_id: '',
  cost_date: dayjs().format('YYYY-MM-DD'),
  expense_category: '',
  expense_type: '',
  amount: 0,
  payment_status: 'pending',
  payment_description: '',
  description: '',
  invoice_number: '',
  status: 'active'
})

const formRules: FormRules = {
  cost_date: [{ required: true, message: t('请选择支出日期'), trigger: 'change' }],
  expense_category: [{ required: true, message: t('请选择支出类别'), trigger: 'change' }],
  expense_type: [{ required: true, message: t('请选择费用类型'), trigger: 'change' }],
  amount: [{ required: true, message: t('请输入金额'), trigger: 'blur' }]
}

const detailDialogVisible = ref(false)
const detailData = ref<any>(null)

// 字典兜底：字典接口不可用时使用内置选项
const DEFAULT_EXPENSE_CATEGORIES = [
  { value: '材料支出', label: '材料支出' },
  { value: '人员支出', label: '人员支出' },
  { value: '其他支出', label: '其他支出' },
  { value: '设备车辆成本', label: '设备车辆成本' }
]

const DEFAULT_EXPENSE_TYPES = [
  { value: '配件工机具', label: '配件工机具', parent_value: '材料支出' },
  { value: '油品采购', label: '油品采购', parent_value: '材料支出' },
  { value: '物流费', label: '物流费', parent_value: '材料支出' },
  { value: '工资&补贴', label: '工资&补贴', parent_value: '人员支出' },
  { value: '膳食津贴', label: '膳食津贴', parent_value: '人员支出' },
  { value: '员工保险', label: '员工保险', parent_value: '人员支出' },
  { value: '差旅交通费', label: '差旅交通费', parent_value: '人员支出' },
  { value: '房租水电费', label: '房租水电费', parent_value: '其他支出' },
  { value: '签证费', label: '签证费', parent_value: '人员支出' },
  { value: '备用金/招待费', label: '备用金/招待费', parent_value: '其他支出' },
  { value: '办公用品', label: '办公用品', parent_value: '其他支出' },
  { value: '其他费用', label: '其他费用', parent_value: '其他支出' },
  { value: '税费', label: '税费', parent_value: '其他支出' },
  { value: '设备折旧', label: '设备折旧', parent_value: '设备车辆成本' }
]

// 选项以「系统管理 → 字典管理」为准
const expenseCategoryOptions = ref(DEFAULT_EXPENSE_CATEGORIES)
const expenseTypeOptions = ref(DEFAULT_EXPENSE_TYPES)

async function loadDictOptions() {
  try {
    const res: any = await dictApi.getOptions()
    const d = res.data || {}
    if (d.expense_category?.length) expenseCategoryOptions.value = d.expense_category
    if (d.expense_type?.length) expenseTypeOptions.value = d.expense_type
  } catch (e) {
    console.error('加载字典选项失败:', e)
  }
}

// ---------- 支出类别 → 费用类型 联动 ----------
// 筛选：选定类别后仅展示归属该类别的费用类型
const filterTypeOptions = computed(() => {
  const cat = filters.value.expense_category
  if (!cat) return expenseTypeOptions.value
  return expenseTypeOptions.value.filter((o: any) => o.parent_value === cat)
})
// 表单：同样联动；编辑历史数据时保留当前值避免显示丢失
const formTypeOptions = computed(() => {
  const cat = formData.value.expense_category
  const list = cat ? expenseTypeOptions.value.filter((o: any) => o.parent_value === cat) : expenseTypeOptions.value
  const cur = formData.value.expense_type
  if (cur && !list.some((o: any) => o.value === cur)) {
    const hit = expenseTypeOptions.value.find((o: any) => o.value === cur)
    if (hit) return [hit, ...list]
  }
  return list
})
function onFilterCategoryChange() {
  const cur = filters.value.expense_type
  if (cur && !filterTypeOptions.value.some((o: any) => o.value === cur)) filters.value.expense_type = ''
}
function onFilterTypeChange(val: string) {
  // 反向联动：未选类别时直接选类型，自动带出其归属类别
  if (val && !filters.value.expense_category) {
    const hit = expenseTypeOptions.value.find((o: any) => o.value === val)
    if (hit?.parent_value) filters.value.expense_category = hit.parent_value
  }
}
function onFormCategoryChange() {
  const cat = formData.value.expense_category
  const cur = formData.value.expense_type
  if (cur && cat && !expenseTypeOptions.value.some((o: any) => o.value === cur && o.parent_value === cat)) {
    formData.value.expense_type = ''
  }
}
function onFormTypeChange(val: string) {
  if (val && !formData.value.expense_category) {
    const hit = expenseTypeOptions.value.find((o: any) => o.value === val)
    if (hit?.parent_value) formData.value.expense_category = hit.parent_value
  }
}

// ---------- 导出 Excel（与设备档案同款版式/主题样式） ----------
const exporting = ref(false)
function filterParams() {
  const params: any = {}
  const costKw = filters.value.cost_id.trim()
  if (costKw) params.cost_id = costKw
  if (filters.value.project_id) params.project_id = filters.value.project_id
  if (filters.value.expense_category) params.expense_category = filters.value.expense_category
  if (filters.value.expense_type) params.expense_type = filters.value.expense_type
  if (filters.value.payment_status) params.payment_status = filters.value.payment_status
  return params
}
// 循环翻页取全量（与列表筛选条件一致）
async function fetchAllFiltered(): Promise<any[]> {
  const params: any = { ...filterParams(), page: 1, page_size: 200 }
  const first: any = await costApi.getList(params)
  let rows: any[] = first.data || []
  const totalCount = Number(first.total || 0)
  while (rows.length < totalCount) {
    params.page += 1
    const res: any = await costApi.getList(params)
    const batch: any[] = res.data || []
    if (!batch.length) break
    rows = rows.concat(batch)
  }
  return rows
}
async function handleExport() {
  exporting.value = true
  try {
    const rows = await fetchAllFiltered()
    if (!rows.length) { ElMessage.warning(t('暂无可导出的数据')); return }
    await exportStyledExcel({
      columns: [
        { header: t('支出编号'), value: (r: any) => r.cost_id || '' },
        { header: t('所属项目'), value: (r: any) => r.project_name || '' },
        { header: t('支出类别'), value: (r: any) => getExpenseCategoryLabel(r.expense_category) },
        { header: t('费用类型'), value: (r: any) => getExpenseTypeLabel(r.expense_type) },
        { header: t('付款说明'), value: (r: any) => r.payment_description || '' },
        { header: t('金额 (Rp)'), value: (r: any) => `Rp ${parseFloat(r.amount).toLocaleString()}`, color: () => '#E74C3C' },
        { header: t('支付状态'), align: 'center', value: (r: any) => getPaymentStatusLabel(r.payment_status), color: (r: any) => (r.payment_status === 'paid' ? '#67C23A' : '#E6A23C') },
        { header: t('状态'), align: 'center', value: (r: any) => (r.status === 'active' ? t('有效') : t('失效')), color: (r: any) => (r.status === 'active' ? '#67C23A' : '#909399') },
        { header: t('支出日期'), align: 'center', value: (r: any) => dayjs(r.cost_date).format('YYYY-MM-DD') }
      ],
      rows,
      sheetName: t('支出明细'),
      fileName: `${t('支出明细')}_${dayjs().format('YYYYMMDD_HHmm')}.xlsx`
    })
    ElMessage.success(t('已导出 {n} 条数据', { n: rows.length }))
  } catch (e: any) {
    ElMessage.error(t('导出 Excel 失败：') + (e?.message || e))
  } finally {
    exporting.value = false
  }
}

const paymentStatusOptions = [
  { value: 'pending', label: '待支付' },
  { value: 'paid', label: '已支付' }
]

function getExpenseCategoryLabel(category: string): string {
  if (!category) return '-'
  const option = expenseCategoryOptions.value.find(o => o.value === category)
  return option ? t(option.label) : category
}

function getExpenseTypeLabel(type: string): string {
  if (!type) return '-'
  const option = expenseTypeOptions.value.find(o => o.value === type)
  return option ? t(option.label) : type
}

function getPaymentStatusType(status: string): string {
  return status === 'paid' ? 'success' : 'warning'
}

function getPaymentStatusLabel(status: string): string {
  return status === 'paid' ? t('已支付') : t('待支付')
}

async function loadProjects() {
  try {
    const res: any = await projectApi.getList()
    // 所属项目筛选只加载子项目，排除母项目（保留"平台支出"平台项目）
    projectOptions.value = (res.data || [])
      .filter((p: any) => p.project_type !== 'parent')
      .map((p: any) => ({
        value: p.id,
        label: p.project_name
      }))
    // 确保包含"平台支出"选项
    const hasPlatform = projectOptions.value.some((p: any) => p.label === '平台支出')
    if (!hasPlatform) {
      projectOptions.value.push({ value: null, label: '平台支出' })
    }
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
    // 构建查询参数，空字符串不传递
    const params: any = {
      page: currentPage.value,
      page_size: pageSize.value
    }
    
    // 只有非空值才加入查询参数（编号去首尾空格后模糊匹配）
    const costKw = filters.value.cost_id.trim()
    if (costKw) params.cost_id = costKw
    if (filters.value.project_id) params.project_id = filters.value.project_id
    if (filters.value.expense_category) params.expense_category = filters.value.expense_category
    if (filters.value.expense_type) params.expense_type = filters.value.expense_type
    if (filters.value.payment_status) params.payment_status = filters.value.payment_status
    
    const costRes: any = await costApi.getList(params)
    
    rawList.value = costRes.data || []
    total.value = costRes.total || 0
    
    if (rawList.value.length === 0) {
      ElMessage.info(t('当前没有符合条件的支出记录'))
    }
    
  } catch (e: any) {
    console.error('加载失败:', e)
    ElMessage.error(t('加载支出列表失败'))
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
    cost_id: '',
    project_id: '',
    expense_category: '',
    expense_type: '',
    payment_status: ''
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

function openCreateDialog() {
  isEditMode.value = false
  formData.value = {
    id: null,
    cost_id: '',
    cost_date: dayjs().format('YYYY-MM-DD'),
    expense_category: '',
    expense_type: '',
    amount: 0,
    payment_status: 'pending',
    payment_description: '',
    description: '',
    invoice_number: '',
    status: 'active'
  }
  formDialogVisible.value = true
}

function openEditDialog(row: any) {
  isEditMode.value = true
  formData.value = {
    id: row.id,
    cost_id: row.cost_id,
    cost_date: row.cost_date,
    expense_category: row.expense_category,
    expense_type: row.expense_type,
    amount: parseFloat(row.amount),
    payment_status: row.payment_status,
    payment_description: row.payment_description,
    description: row.description,
    invoice_number: row.invoice_number,
    status: row.status || 'active'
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
        await costApi.update(formData.value.id, formData.value)
        ElMessage.success(t('更新成功'))
      } else {
        await costApi.create(formData.value)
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

async function toggleStatus(row: any, newStatus: string) {
  try {
    await ElMessageBox.confirm(
      t('确定要将此支出记录{op}吗？', { op: newStatus === 'active' ? t('恢复') : t('设为失效') }),
      t('提示'),
      { confirmButtonText: t('确定'), cancelButtonText: t('取消'), type: 'warning' }
    )
    
    console.log('更新状态:', row.id, '->', newStatus)
    
    // 只更新 status 字段
    const result = await costApi.update(row.id, { status: newStatus })
    console.log('更新结果:', result)
    
    ElMessage.success(t('操作成功'))
    loadData()  // 刷新列表
  } catch (e: any) {
    if (e !== 'cancel') {
      console.error('操作失败:', e)
      console.error('错误详情:', e.response?.data || e.message)
      ElMessage.error(t('操作失败：') + (e.response?.data?.error || e.message))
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
.cost-page {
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

/* 筛选条件与按钮同一行，按钮靠右；窄屏时自动换行兜底 */
.filter-form {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px;
  max-width: 100%;
}

.filter-form .el-form-item {
  margin-bottom: 0;
  margin-right: 0;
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

/* 压缩表格行高，与设备等页面保持一致 */
.table-card :deep(.el-table .el-table__cell) {
  padding: 4px 0;
}

.table-card :deep(.el-table .cell) {
  line-height: 20px;
  white-space: nowrap;
}

.amount-text {
  color: #e74c3c;
  font-weight: 600;
  font-size: 14px;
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

<!-- 编号自动完成下拉传送到 body，需非 scoped 样式 -->
<style>
.cost-id-popper {
  min-width: 300px !important;
}
.cost-id-popper .cost-id-suggestion {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  line-height: 1.4;
}
.cost-id-popper .cost-id-text {
  font-weight: 600;
  color: #303133;
}
.cost-id-popper .cost-id-project {
  flex: 0 1 auto;
  max-width: 150px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12px;
  color: #909399;
}
</style>
