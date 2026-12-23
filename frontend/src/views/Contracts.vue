<template>
  <div class="contracts-page">
    <!-- 筛选栏 -->
    <el-card class="filter-card" shadow="hover">
      <el-form :inline="true" :model="filters" class="filter-form">
        <el-form-item :label="$t('合同编号')">
          <el-input v-model="filters.contract_no" :placeholder="$t('输入编号查询')" clearable style="width: 180px" @keyup.enter="handleSearch" />
        </el-form-item>

        <el-form-item :label="$t('供应商')">
          <el-input v-model="filters.customer_name" :placeholder="$t('输入供应商查询')" clearable style="width: 180px" @keyup.enter="handleSearch" />
        </el-form-item>

        <el-form-item :label="$t('设备类型')">
          <el-select v-model="filters.equipment_type_id" :placeholder="$t('全部')" clearable filterable style="width: 160px">
            <el-option v-for="item in equipmentTypes" :key="item.id" :label="item.type_name" :value="item.id" />
          </el-select>
        </el-form-item>

        <el-form-item :label="$t('状态')">
          <el-select v-model="filters.status" :placeholder="$t('全部')" clearable style="width: 120px">
            <el-option :label="$t('有效')" value="active" />
            <el-option :label="$t('失效')" value="inactive" />
          </el-select>
        </el-form-item>

        <el-form-item class="button-group">
          <el-button type="primary" @click="handleSearch" :loading="loading" :icon="Search">{{ $t('查询') }}</el-button>
          <el-button @click="resetFilters" :icon="Refresh">{{ $t('重置') }}</el-button>
        </el-form-item>
      </el-form>
      <el-button type="primary" class="add-btn" :icon="Plus" @click="openCreateDialog">{{ $t('新增合同') }}</el-button>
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
        <el-table-column type="expand">
          <template #default="{ row }">
            <div class="items-expand">
              <AdaptiveTable stripe :data="row.items || []" size="small" border :show-header="true">
                <el-table-column prop="equipment_type_name" :label="$t('设备类型')" min-width="120" :formatter="dictCell" />
                <el-table-column prop="quantity" :label="$t('台数')" width="80" align="center" />
                <el-table-column prop="unit_price" :label="$t('单价 (Rp)')" width="140" align="right">
                  <template #default="scope">Rp {{ parseFloat(scope.row.unit_price || 0).toLocaleString() }}</template>
                </el-table-column>
                <el-table-column prop="line_total" :label="$t('小计 (Rp)')" width="150" align="right">
                  <template #default="scope">Rp {{ parseFloat(scope.row.line_total || 0).toLocaleString() }}</template>
                </el-table-column>
              </AdaptiveTable>
            </div>
          </template>
        </el-table-column>
        <el-table-column prop="contract_no" :label="$t('合同编号')" width="160" show-overflow-tooltip />
        <el-table-column prop="customer_name" :label="$t('供应商')" min-width="150" show-overflow-tooltip />
        <el-table-column prop="items_summary" :label="$t('设备明细')" min-width="200" show-overflow-tooltip>
          <template #default="{ row }">
            <span>{{ row.items_summary || '-' }}</span>
          </template>
        </el-table-column>
        <el-table-column prop="total_quantity" :label="$t('总台数')" width="80" align="center" />
        <el-table-column prop="total_price" :label="$t('设备总价 (Rp)')" width="160" align="right">
          <template #default="{ row }">
            <span class="total-text">Rp {{ parseFloat(row.total_price || 0).toLocaleString() }}</span>
          </template>
        </el-table-column>
        <el-table-column prop="advance_payment" :label="$t('预付款 (Rp)')" width="150" align="right">
          <template #default="{ row }">
            <span class="payment-text">Rp {{ parseFloat(row.advance_payment || 0).toLocaleString() }}</span>
          </template>
        </el-table-column>
        <el-table-column prop="payment_cycle" :label="$t('付款周期')" width="100" align="center">
          <template #default="{ row }">
            <el-tag size="small" effect="plain">{{ getCycleLabel(row.payment_cycle) }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column prop="installments" :label="$t('分期数')" width="90" align="center">
          <template #default="{ row }">{{ row.installments }} {{ $t('期') }}</template>
        </el-table-column>
        <el-table-column prop="sign_date" :label="$t('签订日期')" width="110" align="center">
          <template #default="{ row }">
            {{ row.sign_date ? dayjs(row.sign_date).format('YYYY-MM-DD') : '-' }}
          </template>
        </el-table-column>
        <el-table-column prop="status" :label="$t('状态')" width="80" align="center">
          <template #default="{ row }">
            <el-tag :type="row.status === 'active' ? 'success' : 'info'" size="small" effect="plain">
              {{ row.status === 'active' ? $t('有效') : $t('失效') }}
            </el-tag>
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
      <el-empty v-if="rawList.length === 0 && !loading" :description="$t('暂无合同记录')" :image-size="200" />
    </el-card>

    <!-- 新增/编辑对话框 -->
    <el-dialog
      v-model="formDialogVisible"
      :title="isEditMode ? $t('✏️ 编辑合同') : $t('➕ 新增合同')"
      width="900px"
      top="4vh"
      :close-on-click-modal="false"
      class="form-dialog"
    >
      <el-form :model="formData" :rules="formRules" ref="formRef" label-width="110px" label-position="right">
        <el-row :gutter="20">
          <el-col :span="12">
            <el-form-item :label="$t('合同编号')" prop="contract_no">
              <el-input v-model="formData.contract_no" :placeholder="$t('自动生成可留空')" :disabled="isEditMode" />
            </el-form-item>
          </el-col>
          <el-col :span="12">
            <el-form-item :label="$t('供应商')" prop="customer_name">
              <el-input v-model="formData.customer_name" :placeholder="$t('请输入供应商名称')" />
            </el-form-item>
          </el-col>
        </el-row>

        <!-- 设备明细（可增删多行） -->
        <el-form-item :label="$t('设备明细')" class="items-form-item">
          <div class="items-editor">
            <div class="items-header">
              <span class="items-col col-type">{{ $t('设备类型') }}</span>
              <span class="items-col col-qty">{{ $t('台数') }}</span>
              <span class="items-col col-price">{{ $t('单价 (Rp)') }}</span>
              <span class="items-col col-subtotal">{{ $t('小计 (Rp)') }}</span>
              <span class="items-col col-op"></span>
            </div>
            <div v-for="(item, idx) in formData.items" :key="idx" class="items-row">
              <div class="items-col col-type">
                <el-select v-model="item.equipment_type_id" :placeholder="$t('请选择')" clearable filterable style="width: 100%">
                  <el-option v-for="t2 in equipmentTypes" :key="t2.id" :label="t2.type_name" :value="t2.id" />
                </el-select>
              </div>
              <div class="items-col col-qty">
                <el-input-number v-model="item.quantity" :min="1" :max="100000" :step="1" step-strictly style="width: 100%" controls-position="right" />
              </div>
              <div class="items-col col-price">
                <el-input-number v-model="item.unit_price" :min="0" :precision="2" :step="1000" placeholder="0" style="width: 100%" controls-position="right" />
              </div>
              <div class="items-col col-subtotal">
                <span class="row-subtotal">Rp {{ lineTotal(item).toLocaleString() }}</span>
              </div>
              <div class="items-col col-op">
                <el-button
                  type="primary" circle size="small" :icon="Plus"
                  :title="$t('添加一行')"
                  @click="addItemRow(idx)"
                />
                <el-button
                  type="danger" circle size="small" :icon="Minus" plain
                  :title="$t('删除此行')"
                  :disabled="formData.items.length <= 1"
                  @click="removeItemRow(idx)"
                />
              </div>
            </div>
            <div class="items-footer">
              <el-button type="primary" link :icon="Plus" @click="addItemRow()">{{ $t('添加设备') }}</el-button>
              <div class="items-total">
                {{ $t('总台数') }}：<b>{{ totalQuantity }}</b>　
                {{ $t('设备总价 (Rp)') }}：<b class="total-text">Rp {{ computedTotal.toLocaleString() }}</b>
              </div>
            </div>
          </div>
        </el-form-item>

        <el-row :gutter="20">
          <el-col :span="12">
            <el-form-item :label="$t('预付款 (Rp)')" prop="advance_payment">
              <el-input-number v-model="formData.advance_payment" :min="0" :precision="2" :step="1000" placeholder="0" style="width: 100%" controls-position="right" />
            </el-form-item>
          </el-col>
          <el-col :span="12">
            <el-form-item :label="$t('付款周期')" prop="payment_cycle">
              <el-radio-group v-model="formData.payment_cycle">
                <el-radio value="monthly">{{ $t('按月付') }}</el-radio>
                <el-radio value="quarterly">{{ $t('按季付') }}</el-radio>
              </el-radio-group>
            </el-form-item>
          </el-col>
        </el-row>

        <el-row :gutter="20">
          <el-col :span="12">
            <el-form-item :label="$t('分期数')" prop="installments">
              <el-input-number v-model="formData.installments" :min="1" :max="100000" :step="1" step-strictly style="width: 100%" controls-position="right" />
              <div class="installment-hint" v-if="perInstallment > 0">
                {{ $t('扣除预付款后每期约') }} Rp {{ perInstallment.toLocaleString() }}
              </div>
            </el-form-item>
          </el-col>
          <el-col :span="12">
            <el-form-item :label="$t('签订日期')" prop="sign_date">
              <el-date-picker v-model="formData.sign_date" type="date" :placeholder="$t('选择日期')" value-format="YYYY-MM-DD" style="width: 100%" />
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

        <!-- 附件（上传/预览/下载/删除，口径同设备档案） -->
        <el-row :gutter="20">
          <el-col :span="24">
            <el-form-item :label="$t('附件')">
              <AttachmentManager v-model="formData.attachments" />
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
    <el-dialog v-model="detailDialogVisible" :title="$t('📄 合同详情')" width="800px" top="4vh" class="detail-dialog">
      <el-descriptions :column="2" border v-if="detailData">
        <el-descriptions-item :label="$t('合同编号')">{{ detailData.contract_no }}</el-descriptions-item>
        <el-descriptions-item :label="$t('供应商')">{{ detailData.customer_name }}</el-descriptions-item>
        <el-descriptions-item :label="$t('设备总价 (Rp)')">
          <span class="total-text">Rp {{ parseFloat(detailData.total_price || 0).toLocaleString() }}</span>
        </el-descriptions-item>
        <el-descriptions-item :label="$t('预付款 (Rp)')">
          <span class="payment-text">Rp {{ parseFloat(detailData.advance_payment || 0).toLocaleString() }}</span>
        </el-descriptions-item>
        <el-descriptions-item :label="$t('付款周期')">{{ getCycleLabel(detailData.payment_cycle) }}</el-descriptions-item>
        <el-descriptions-item :label="$t('分期数')">{{ detailData.installments }} {{ $t('期') }}</el-descriptions-item>
        <el-descriptions-item :label="$t('签订日期')">{{ detailData.sign_date ? dayjs(detailData.sign_date).format('YYYY-MM-DD') : '-' }}</el-descriptions-item>
        <el-descriptions-item :label="$t('状态')">
          <el-tag :type="detailData.status === 'active' ? 'success' : 'info'" size="small">
            {{ detailData.status === 'active' ? $t('有效') : $t('失效') }}
          </el-tag>
        </el-descriptions-item>
        <el-descriptions-item :label="$t('创建人')">{{ detailData.created_by || '-' }}</el-descriptions-item>
        <el-descriptions-item :label="$t('创建时间')">{{ dayjs(detailData.created_at).format('YYYY-MM-DD HH:mm:ss') }}</el-descriptions-item>
        <el-descriptions-item :label="$t('备注')" :span="2">{{ detailData.notes || '-' }}</el-descriptions-item>
        <el-descriptions-item :label="$t('附件')" :span="2">
          <AttachmentManager readonly :model-value="detailAttachments" />
        </el-descriptions-item>
        <el-descriptions-item :label="$t('设备明细')" :span="2">
          <AdaptiveTable stripe :data="detailData.items || []" size="small" border>
            <el-table-column type="index" label="#" width="50" align="center" />
            <el-table-column prop="equipment_type_name" :label="$t('设备类型')" min-width="120" :formatter="dictCell" />
            <el-table-column prop="quantity" :label="$t('台数')" width="80" align="center" />
            <el-table-column prop="unit_price" :label="$t('单价 (Rp)')" width="140" align="right">
              <template #default="{ row }">Rp {{ parseFloat(row.unit_price || 0).toLocaleString() }}</template>
            </el-table-column>
            <el-table-column prop="line_total" :label="$t('小计 (Rp)')" width="150" align="right">
              <template #default="{ row }">Rp {{ parseFloat(row.line_total || 0).toLocaleString() }}</template>
            </el-table-column>
          </AdaptiveTable>
          <div class="detail-items-total">
            {{ $t('总台数') }}：<b>{{ detailTotalQuantity }}</b>　
            {{ $t('设备总价 (Rp)') }}：<b class="total-text">Rp {{ parseFloat(detailData.total_price || 0).toLocaleString() }}</b>
          </div>
        </el-descriptions-item>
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
import { contractApi, equipmentApi } from '../api'
import { dictText } from '../utils/dictText'
import { Plus, Minus, Search, Refresh } from '@element-plus/icons-vue'
import type { FormInstance, FormRules } from 'element-plus'
import AttachmentManager from '../components/AttachmentManager.vue'

// 表格直出字段的字典多语言格式化（设备类型等）
const dictCell = (_row: any, _col: any, value: any) => dictText(value)

interface ContractItem {
  equipment_type_id: number | undefined
  quantity: number
  unit_price: number
}

const router = useRouter()
const equipmentTypes = ref<any[]>([])

// 筛选条件
const filters = ref({
  contract_no: '',
  customer_name: '',
  equipment_type_id: undefined as number | undefined,
  status: ''
})

const rawList = ref<any[]>([])
const total = ref(0)
const currentPage = ref(1)
const pageSize = ref(20)
const loading = ref(false)

const formDialogVisible = ref(false)
const isEditMode = ref(false)
const submitting = ref(false)
const formRef = ref<FormInstance>()

function emptyItem(): ContractItem {
  return { equipment_type_id: undefined, quantity: 1, unit_price: 0 }
}

function emptyForm() {
  return {
    id: null as number | null,
    contract_no: '',
    customer_name: '',
    items: [emptyItem()] as ContractItem[],
    advance_payment: 0,
    payment_cycle: 'monthly',
    installments: 1,
    sign_date: dayjs().format('YYYY-MM-DD'),
    notes: '',
    attachments: [] as any[]
  }
}

const formData = ref(emptyForm())

// 附件 JSON 字符串→数组（后端存 JSON，口径同设备/审批附件）
const parseAttachments = (v: any): any[] => {
  if (!v) return []
  try {
    const a = typeof v === 'string' ? JSON.parse(v) : v
    return Array.isArray(a) ? a : []
  } catch { return [] }
}
const detailAttachments = computed(() => parseAttachments(detailData.value?.attachments))

// 行小计 = 台数 × 单价
function lineTotal(item: ContractItem): number {
  const qty = Number(item.quantity) || 0
  const price = Number(item.unit_price) || 0
  return Number((qty * price).toFixed(2))
}

// 设备总价 = 各行小计之和（前端展示，后端为准重新计算）
const computedTotal = computed(() =>
  Number(formData.value.items.reduce((s, it) => s + lineTotal(it), 0).toFixed(2))
)

// 总台数
const totalQuantity = computed(() =>
  formData.value.items.reduce((s, it) => s + (Number(it.quantity) || 0), 0)
)

// 每期约 =（设备总价 - 预付款）/ 分期数
const perInstallment = computed(() => {
  const inst = Number(formData.value.installments) || 0
  if (inst <= 0) return 0
  const remain = computedTotal.value - (Number(formData.value.advance_payment) || 0)
  if (remain <= 0) return 0
  return Number((remain / inst).toFixed(2))
})

function addItemRow(afterIdx?: number) {
  const item = emptyItem()
  if (afterIdx === undefined) {
    formData.value.items.push(item)
  } else {
    formData.value.items.splice(afterIdx + 1, 0, item)
  }
}

function removeItemRow(idx: number) {
  if (formData.value.items.length <= 1) return
  formData.value.items.splice(idx, 1)
}

const formRules: FormRules = {
  customer_name: [{ required: true, message: t('请输入供应商名称'), trigger: 'blur' }],
  payment_cycle: [{ required: true, message: t('请选择付款周期'), trigger: 'change' }],
  installments: [{ required: true, message: t('请输入分期数'), trigger: 'blur' }],
  advance_payment: [
    {
      validator: (_rule, value, callback) => {
        if (Number(value || 0) > computedTotal.value) {
          callback(new Error(t('预付款不能大于设备总价')))
        } else {
          callback()
        }
      },
      trigger: 'blur'
    }
  ]
}

const detailDialogVisible = ref(false)
const detailData = ref<any>(null)

const detailTotalQuantity = computed(() =>
  (detailData.value?.items || []).reduce((s: number, it: any) => s + Number(it.quantity || 0), 0)
)

function getCycleLabel(cycle: string): string {
  if (cycle === 'quarterly') return t('按季付')
  if (cycle === 'monthly') return t('按月付')
  return cycle || '-'
}

async function loadEquipmentTypes() {
  try {
    const res: any = await equipmentApi.getTypes()
    equipmentTypes.value = res.data || []
  } catch (e) {
    console.warn('加载设备类型失败:', e)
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

    if (filters.value.contract_no) params.contract_no = filters.value.contract_no
    if (filters.value.customer_name) params.customer_name = filters.value.customer_name
    if (filters.value.equipment_type_id) params.equipment_type_id = filters.value.equipment_type_id
    if (filters.value.status === 'active' || filters.value.status === 'inactive') {
      params.status = filters.value.status
    }

    const res: any = await contractApi.getList(params)

    rawList.value = res.data || []
    total.value = res.total || 0
  } catch (e: any) {
    console.error('加载失败:', e)
    ElMessage.error(t('加载合同列表失败'))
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
    contract_no: '',
    customer_name: '',
    equipment_type_id: undefined,
    status: ''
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
  formData.value = emptyForm()
  formDialogVisible.value = true
}

function openEditDialog(row: any) {
  if (!row) return
  isEditMode.value = true
  formData.value = {
    id: row.id,
    contract_no: row.contract_no,
    customer_name: row.customer_name,
    items: (row.items && row.items.length > 0)
      ? row.items.map((it: any) => ({
          equipment_type_id: it.equipment_type_id,
          quantity: Number(it.quantity) || 1,
          unit_price: parseFloat(it.unit_price || 0)
        }))
      : [emptyItem()],
    advance_payment: parseFloat(row.advance_payment || 0),
    payment_cycle: row.payment_cycle || 'monthly',
    installments: Number(row.installments) || 1,
    sign_date: row.sign_date ? dayjs(row.sign_date).format('YYYY-MM-DD') : '',
    notes: row.notes || '',
    attachments: parseAttachments(row.attachments)
  }
  formDialogVisible.value = true
}

function openDetailDialog(row: any) {
  detailData.value = row
  detailDialogVisible.value = true
}

// 提交前校验设备明细
function validateItems(): string | null {
  if (formData.value.items.length === 0) return t('请至少添加一条设备明细')
  for (let i = 0; i < formData.value.items.length; i++) {
    const it = formData.value.items[i]
    if (!it.equipment_type_id) return t('第{n}行：请选择设备类型', { n: i + 1 })
    if (!Number(it.quantity) || Number(it.quantity) <= 0) return t('第{n}行：请输入台数', { n: i + 1 })
    if (Number(it.unit_price || 0) < 0) return t('第{n}行：单价无效', { n: i + 1 })
  }
  return null
}

async function submitForm() {
  if (!formRef.value) return

  await formRef.value.validate(async (valid) => {
    if (!valid) return

    const itemErr = validateItems()
    if (itemErr) {
      ElMessage.warning(itemErr)
      return
    }

    submitting.value = true
    try {
      if (isEditMode.value) {
        await contractApi.update(formData.value.id as number, formData.value)
        ElMessage.success(t('更新成功'))
      } else {
        await contractApi.create(formData.value)
        ElMessage.success(t('创建成功'))
      }
      formDialogVisible.value = false
      loadData()
    } catch (e: any) {
      console.error('提交失败:', e)
      const msg = e.response?.data?.error
      ElMessage.error(msg ? `${isEditMode.value ? t('更新失败') : t('创建失败')}：${msg}` : (isEditMode.value ? t('更新失败') : t('创建失败')))
    } finally {
      submitting.value = false
    }
  })
}

async function toggleStatus(row: any, newStatus: string) {
  try {
    await ElMessageBox.confirm(
      t('确定要将此合同{op}吗？', { op: newStatus === 'active' ? t('恢复') : t('设为失效') }),
      t('提示'),
      { confirmButtonText: t('确定'), cancelButtonText: t('取消'), type: 'warning' }
    )

    if (newStatus === 'inactive') {
      await contractApi.delete(row.id)
    } else {
      await contractApi.update(row.id, { ...row, status: 'active' })
    }
    ElMessage.success(t('操作成功'))
    loadData()
  } catch (e: any) {
    if (e !== 'cancel') {
      console.error('操作失败:', e)
      ElMessage.error(t('操作失败：') + (e.response?.data?.error || e.message))
    }
  }
}

onMounted(async () => {
  await nextTick()
  await loadEquipmentTypes()
  await loadData()
})
</script>

<style scoped>
.contracts-page {
  padding: 20px;
  background: linear-gradient(135deg, #f5f7fa 0%, #c3cfe2 100%);
  min-height: calc(100vh - 60px);
}

.filter-card {
  margin-bottom: 20px;
  border-radius: 12px;
}

.filter-card :deep(.el-card__body) {
  padding: 20px 24px;
  display: flex;
  align-items: flex-end;
  gap: 12px;
}

.filter-form {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  align-items: flex-end;
  flex: 1;
  min-width: 0;
  max-width: 100%;
}

.filter-form .el-form-item {
  margin-bottom: 0;
}

.filter-form :deep(.el-form-item__label) {
  line-height: 32px;
  height: 32px;
}

.button-group {
  margin-left: auto;
  display: flex;
  gap: 8px;
  align-items: flex-end;
  flex-shrink: 0;
}

.button-group .el-button {
  height: 32px;
}

.add-btn {
  height: 32px;
  flex-shrink: 0;
}

.table-card {
  border-radius: 12px;
}

/* 压缩表格行高，与设备档案保持一致 */
.table-card :deep(.el-table .el-table__cell) {
  padding: 4px 0;
}

.table-card :deep(.el-table .cell) {
  line-height: 20px;
}

/* 展开图标随行高一起压缩，避免箭头把行撑高 */
.table-card :deep(.el-table__expand-icon) {
  height: 20px;
  line-height: 20px;
}

.table-card :deep(.el-card__body) {
  padding: 16px;
}

.items-expand {
  padding: 8px 16px 8px 48px;
}

.amount-text {
  color: #67c23a;
  font-weight: 600;
  font-size: 14px;
}

.total-text {
  color: #e6a23c;
  font-weight: 700;
  font-size: 14px;
}

.payment-text {
  color: #409eff;
  font-weight: 600;
  font-size: 14px;
}

/* 设备明细编辑器 */
.items-form-item :deep(.el-form-item__content) {
  display: block;
}

.items-col.col-type { flex: 2; min-width: 0; }
.items-col.col-qty { flex: 1.1; min-width: 0; }
.items-col.col-price { flex: 1.5; min-width: 0; }
.items-col.col-subtotal { flex: 1.2; min-width: 0; }

.row-subtotal {
  font-size: 14px;
  font-weight: 600;
  color: #e6a23c;
  white-space: nowrap;
}

.items-footer {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-top: 4px;
  padding-top: 8px;
  border-top: 1px dashed #dcdfe6;
}

.items-total {
  font-size: 14px;
  color: #606266;
}

.detail-items-total {
  margin-top: 8px;
  text-align: right;
  font-size: 14px;
  color: #606266;
}

.installment-hint {
  font-size: 12px;
  color: #909399;
  line-height: 18px;
  margin-top: 2px;
}

.pagination-container {
  margin-top: 20px;
  display: flex;
  justify-content: flex-end;
}

/* 编辑/详情弹窗：满高约束 + 内部滚动，页面不出现上下滚动条（约定同设备档案） */
.form-dialog,
.detail-dialog {
  max-width: 94vw;
  max-height: 92vh;
  display: flex;
  flex-direction: column;
}

.form-dialog :deep(.el-dialog__body) {
  padding: 18px 24px 6px;
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  scrollbar-width: thin;
  scrollbar-color: #9FC4EE #EAF0F7;
}

.detail-dialog :deep(.el-dialog__body) {
  padding: 24px 32px 12px;
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  scrollbar-width: thin;
  scrollbar-color: #9FC4EE #EAF0F7;
}

.form-dialog :deep(.el-dialog__body)::-webkit-scrollbar,
.detail-dialog :deep(.el-dialog__body)::-webkit-scrollbar {
  width: 6px;
}

.form-dialog :deep(.el-dialog__body)::-webkit-scrollbar-thumb,
.detail-dialog :deep(.el-dialog__body)::-webkit-scrollbar-thumb {
  background: #9FC4EE;
  border-radius: 3px;
}

.form-dialog :deep(.el-dialog__body)::-webkit-scrollbar-thumb:hover,
.detail-dialog :deep(.el-dialog__body)::-webkit-scrollbar-thumb:hover {
  background: #1677FF;
}

.form-dialog :deep(.el-dialog__body)::-webkit-scrollbar-track,
.detail-dialog :deep(.el-dialog__body)::-webkit-scrollbar-track {
  background: #EAF0F7;
}

@media (max-height: 800px) {
  .form-dialog :deep(.el-dialog__body) {
    padding: 12px 24px 2px;
  }
}

@media (max-height: 740px) {
  .form-dialog :deep(.el-dialog__body) {
    padding: 10px 24px 0;
  }
  .form-dialog :deep(.el-dialog__footer) {
    padding: 8px 16px 12px;
  }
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
