<template>
  <div class="inventory-page">
    <!-- 筛选栏 -->
    <el-card class="filter-card" shadow="hover">
      <el-form :inline="true" :model="filters" class="filter-form">
        <el-form-item :label="$t('关键词')">
          <el-input v-model="filters.keyword" :placeholder="$t('单号供应商备注')" clearable @keyup.enter="handleSearch" />
        </el-form-item>

        <el-form-item :label="$t('仓库')">
          <el-select v-model="filters.warehouse" :placeholder="$t('全部仓库')" style="width: 172px">
            <el-option :label="$t('全部仓库')" value="" />
            <el-option v-for="opt in warehouseOptions" :key="opt.value" :label="opt.label" :value="opt.value" />
          </el-select>
        </el-form-item>

        <el-form-item :label="$t('供应商')">
          <el-select v-model="filters.supplier_id" :placeholder="$t('全部')" clearable filterable>
            <el-option v-for="s in supplierOptions" :key="s.id" :label="s.supplier_name" :value="s.id" />
          </el-select>
        </el-form-item>

        <el-form-item :label="$t('入库日期')">
          <el-date-picker
            v-model="dateRange"
            type="daterange"
            value-format="YYYY-MM-DD"
            :range-separator="$t('至')"
            :start-placeholder="$t('开始日期')"
            :end-placeholder="$t('结束日期')"
          />
        </el-form-item>

        <el-form-item class="button-group">
          <el-button type="primary" @click="handleSearch" :loading="loading" :icon="Search">{{ $t('查询') }}</el-button>
          <el-button @click="resetFilters" :icon="Refresh">{{ $t('重置') }}</el-button>
        </el-form-item>
      </el-form>
      <el-button type="primary" class="add-btn" :icon="Plus" @click="openCreateDialog">{{ $t('新增入库单') }}</el-button>
    </el-card>

    <!-- 入库单列表 -->
    <el-card class="table-card" shadow="hover">
      <div class="list-summary">
        <span>{{ $t('筛选结果合计入库金额') }}：<b class="amount-text">Rp {{ formatMoney(summaryAmount) }}</b></span>
      </div>

      <AdaptiveTable border
        :data="list"
        stripe
        v-loading="loading"
        style="width: 100%"
        :row-key="row => row.id"
        :header-cell-style="{ background: '#f5f7fa', color: '#606266', fontWeight: '600' }"
      >
        <el-table-column type="expand">
          <template #default="{ row }">
            <div class="items-expand">
              <AdaptiveTable stripe :data="row.items || []" size="small" border>
                <el-table-column prop="material_no" :label="$t('物料编号')" width="150" />
                <el-table-column prop="material_name" :label="$t('物料名称')" min-width="180" />
                <el-table-column prop="spec" :label="$t('规格型号')" min-width="150">
                  <template #default="scope">{{ scope.row.spec || '-' }}</template>
                </el-table-column>
                <el-table-column prop="quantity" :label="$t('数量')" width="110" align="right">
                  <template #default="scope">{{ formatQty(scope.row.quantity) }} {{ $t(scope.row.unit || '') }}</template>
                </el-table-column>
                <el-table-column prop="unit_price" :label="$t('单价 (Rp)')" width="140" align="right">
                  <template #default="scope">Rp {{ formatMoney(scope.row.unit_price) }}</template>
                </el-table-column>
                <el-table-column prop="amount" :label="$t('小计 (Rp)')" width="150" align="right">
                  <template #default="scope">Rp {{ formatMoney(scope.row.amount) }}</template>
                </el-table-column>
              </AdaptiveTable>
            </div>
          </template>
        </el-table-column>
        <el-table-column prop="order_no" :label="$t('入库单号')" width="170" show-overflow-tooltip />
        <el-table-column prop="order_date" :label="$t('入库日期')" width="120" align="center">
          <template #default="{ row }">{{ formatDate(row.order_date) }}</template>
        </el-table-column>
        <el-table-column prop="supplier_name" :label="$t('供应商')" min-width="180" show-overflow-tooltip>
          <template #default="{ row }">{{ row.supplier_name || '-' }}</template>
        </el-table-column>
        <el-table-column :label="$t('仓库')" width="140" show-overflow-tooltip>
          <template #default="{ row }">{{ warehouseName(row.warehouse_code) }}</template>
        </el-table-column>
        <el-table-column prop="order_type" :label="$t('入库类型')" width="110" align="center">
          <template #default="{ row }">
            <el-tag size="small" effect="plain" :type="row.order_type === 'return' ? 'warning' : ''">
              {{ row.order_type === 'return' ? $t('退货入库（标签）') : $t('采购入库（标签）') }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column prop="total_amount" :label="$t('入库金额 (Rp)')" width="166" align="right">
          <template #default="{ row }">
            <span class="amount-text">Rp {{ formatMoney(row.total_amount) }}</span>
          </template>
        </el-table-column>
        <el-table-column prop="status" width="90" align="center">
          <template #header>
            {{ $t('状态') }}<HelpTip :content="$t('入库单保存后立即增加库存；作废后自动回滚库存并反算平均成本，历史单据保留')" />
          </template>
          <template #default="{ row }">
            <el-tag :type="row.status === 'confirmed' ? 'success' : 'danger'" size="small" effect="plain">
              {{ row.status === 'confirmed' ? $t('已入库') : $t('已作废') }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column prop="created_by" :label="$t('制单人')" width="110" show-overflow-tooltip>
          <template #default="{ row }">{{ row.created_by || '-' }}</template>
        </el-table-column>
        <el-table-column prop="remark" :label="$t('备注')" min-width="140" show-overflow-tooltip>
          <template #default="{ row }">{{ row.remark || '-' }}</template>
        </el-table-column>
        <el-table-column :label="$t('操作')" width="150" fixed="right" align="center">
          <template #default="{ row }">
            <el-button type="primary" link size="small" @click="openDetailDialog(row)">{{ $t('详情') }}</el-button>
            <el-button
              v-if="row.status === 'confirmed'"
              type="danger" link size="small" @click="voidOrder(row)">{{ $t('作废') }}
            </el-button>
          </template>
        </el-table-column>
      </AdaptiveTable>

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

      <el-empty v-if="list.length === 0 && !loading" :description="$t('暂无入库单')" :image-size="200" />
    </el-card>

    <!-- 新增入库单 -->
    <el-dialog
      v-model="formDialogVisible"
      :title="$t('新增入库单')"
      width="900px"
      :close-on-click-modal="false"
      class="form-dialog"
    >
      <el-form :model="formData" :rules="formRules" ref="formRef" label-width="110px">
        <el-row :gutter="20">
          <el-col :span="12">
            <el-form-item :label="$t('入库日期')" prop="order_date">
              <el-date-picker v-model="formData.order_date" type="date" value-format="YYYY-MM-DD" :placeholder="$t('选择日期')" style="width: 100%" />
            </el-form-item>
          </el-col>
          <el-col :span="12">
            <el-form-item :label="$t('供应商')" prop="supplier_id">
              <el-select v-model="formData.supplier_id" :placeholder="$t('请选择供应商')" clearable filterable style="width: 100%">
                <el-option v-for="s in supplierOptions" :key="s.id" :label="s.supplier_name" :value="s.id" />
              </el-select>
            </el-form-item>
          </el-col>
        </el-row>

        <el-row :gutter="20">
          <el-col :span="12">
            <el-form-item prop="order_type">
              <template #label>
                {{ $t('入库类型') }}<HelpTip :content="$t('采购入库为常规进货；退货入库为退回的货物重新入库；两种类型都会增加库存并按入库单价重算平均成本')" />
              </template>
              <el-radio-group v-model="formData.order_type">
                <el-radio value="purchase">{{ $t('采购入库') }}</el-radio>
                <el-radio value="return">{{ $t('退货入库') }}</el-radio>
              </el-radio-group>
            </el-form-item>
          </el-col>
          <el-col :span="12">
            <el-form-item prop="warehouse_code">
              <template #label>
                {{ $t('入库仓库') }}<HelpTip :content="$t('整张入库单的物料都会入到该仓库；仓库名称在「仓库管理」中维护')" />
              </template>
              <el-select v-model="formData.warehouse_code" :placeholder="$t('请选择仓库')" style="width: 100%">
                <el-option v-for="opt in warehouseOptions" :key="opt.value" :label="opt.label" :value="opt.value" />
              </el-select>
            </el-form-item>
          </el-col>
        </el-row>

        <el-form-item :label="$t('备注')" prop="remark">
          <el-input v-model="formData.remark" :placeholder="$t('请输入备注信息')" />
        </el-form-item>

        <!-- 入库明细 -->
        <el-form-item :label="$t('入库明细')" class="items-form-item">
          <div class="items-editor">
            <div class="items-header">
              <span class="items-col col-material">{{ $t('物料') }}</span>
              <span class="items-col col-qty">{{ $t('数量') }}</span>
              <span class="items-col col-price">{{ $t('单价 (Rp)') }}<HelpTip :content="$t('入库单价参与移动加权平均成本计算，会影响该物料之后每次出库的成本金额')" :width="260" /></span>
              <span class="items-col col-subtotal">{{ $t('小计 (Rp)') }}</span>
              <span class="items-col col-op"></span>
            </div>
            <div v-for="(item, idx) in formData.items" :key="idx" class="items-row">
              <div class="items-col col-material">
                <el-select
                  v-model="item.material_id"
                  :placeholder="$t('请选择物料')"
                  clearable
                  filterable
                  remote
                  reserve-keyword
                  :remote-method="searchMaterials"
                  :loading="materialLoading"
                  style="width: 100%"
                >
                  <el-option
                    v-for="m in materialSelectOptions"
                    :key="m.id"
                    :label="`${m.material_no} ${m.material_name}${m.spec ? ' / ' + m.spec : ''}`"
                    :value="m.id"
                  />
                </el-select>
              </div>
              <div class="items-col col-qty">
                <el-input-number v-model="item.quantity" :min="0.01" :precision="2" :step="1" style="width: 100%" controls-position="right" />
              </div>
              <div class="items-col col-price">
                <el-input-number v-model="item.unit_price" :min="0" :precision="2" :step="100" style="width: 100%" controls-position="right" />
              </div>
              <div class="items-col col-subtotal">
                <span class="row-subtotal">Rp {{ formatMoney(lineTotal(item)) }}</span>
              </div>
              <div class="items-col col-op">
                <el-button type="primary" circle size="small" :icon="Plus" :title="$t('添加一行')" @click="addItemRow(idx)" />
                <el-button
                  type="danger" circle size="small" :icon="Minus" plain
                  :title="$t('删除此行')"
                  :disabled="formData.items.length <= 1"
                  @click="removeItemRow(idx)"
                />
              </div>
            </div>
            <div class="items-footer">
              <el-button type="primary" link :icon="Plus" @click="addItemRow()">{{ $t('添加物料') }}</el-button>
              <div class="items-total">
                {{ $t('入库合计') }}：<b class="amount-text">Rp {{ formatMoney(computedTotal) }}</b>
              </div>
            </div>
          </div>
        </el-form-item>
      </el-form>

      <template #footer>
        <el-button @click="formDialogVisible = false">{{ $t('取消') }}</el-button>
        <el-button type="primary" @click="submitForm" :loading="submitting">{{ $t('确定') }}</el-button>
      </template>
    </el-dialog>

    <!-- 入库单详情 -->
    <el-dialog v-model="detailDialogVisible" :title="$t('入库单详情')" width="860px" class="detail-dialog">
      <template v-if="detailData">
        <el-descriptions :column="2" border>
          <el-descriptions-item :label="$t('入库单号')">{{ detailData.order_no }}</el-descriptions-item>
          <el-descriptions-item :label="$t('入库日期')">{{ formatDate(detailData.order_date) }}</el-descriptions-item>
          <el-descriptions-item :label="$t('供应商')">{{ detailData.supplier_name || '-' }}</el-descriptions-item>
          <el-descriptions-item :label="$t('仓库')">{{ warehouseName(detailData.warehouse_code) }}</el-descriptions-item>
          <el-descriptions-item :label="$t('入库类型')">
            {{ detailData.order_type === 'return' ? $t('退货入库') : $t('采购入库') }}
          </el-descriptions-item>
          <el-descriptions-item :label="$t('入库金额 (Rp)')">
            <span class="amount-text">Rp {{ formatMoney(detailData.total_amount) }}</span>
          </el-descriptions-item>
          <el-descriptions-item :label="$t('状态')">
            {{ detailData.status === 'confirmed' ? $t('已入库') : $t('已作废') }}
          </el-descriptions-item>
          <el-descriptions-item :label="$t('制单人')">{{ detailData.created_by || '-' }}</el-descriptions-item>
          <el-descriptions-item :label="$t('备注')">{{ detailData.remark || '-' }}</el-descriptions-item>
        </el-descriptions>

        <AdaptiveTable stripe :data="detailData.items || []" size="small" border class="detail-items-table">
          <el-table-column prop="material_no" :label="$t('物料编号')" width="150" />
          <el-table-column prop="material_name" :label="$t('物料名称')" min-width="180" />
          <el-table-column prop="spec" :label="$t('规格型号')" min-width="150">
            <template #default="scope">{{ scope.row.spec || '-' }}</template>
          </el-table-column>
          <el-table-column prop="quantity" :label="$t('数量')" width="110" align="right">
            <template #default="scope">{{ formatQty(scope.row.quantity) }} {{ $t(scope.row.unit || '') }}</template>
          </el-table-column>
          <el-table-column prop="unit_price" :label="$t('单价 (Rp)')" width="140" align="right">
            <template #default="scope">Rp {{ formatMoney(scope.row.unit_price) }}</template>
          </el-table-column>
          <el-table-column prop="amount" :label="$t('小计 (Rp)')" width="150" align="right">
            <template #default="scope">Rp {{ formatMoney(scope.row.amount) }}</template>
          </el-table-column>
        </AdaptiveTable>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import AdaptiveTable from '../components/AdaptiveTable.vue'
import { useI18n } from 'vue-i18n'
const { t, locale } = useI18n()
import { ref, computed, onMounted } from 'vue'
import dayjs from 'dayjs'
import { ElMessage, ElMessageBox } from 'element-plus'
import { inventoryApi } from '../api'
import HelpTip from '../components/HelpTip.vue'
import { Plus, Minus, Search, Refresh } from '@element-plus/icons-vue'
import type { FormInstance, FormRules } from 'element-plus'

interface InboundItem {
  material_id: number | undefined
  quantity: number
  unit_price: number
}

const loading = ref(false)
const list = ref<any[]>([])
const total = ref(0)
const summaryAmount = ref(0)
const currentPage = ref(1)
const pageSize = ref(20)

const filters = ref({
  keyword: '',
  warehouse: '',
  supplier_id: undefined as number | undefined
})
const dateRange = ref<[string, string] | null>(null)

const supplierOptions = ref<any[]>([])
// 仓库来自仓库管理，显示名随语言切换
const warehouseDict = ref<any[]>([])

function dictLabel(item: any): string {
  if (!item) return ''
  if (locale.value === 'en') return item.label_en || item.label
  if (locale.value === 'id') return item.label_id || item.label
  return item.label
}

const warehouseOptions = computed(() =>
  warehouseDict.value.map((i: any) => ({ value: i.value, label: dictLabel(i) }))
)

function warehouseName(code: any): string {
  if (!code) return '-'
  const hit = warehouseDict.value.find((i: any) => i.value === code)
  return hit ? dictLabel(hit) : String(code)
}
const materialOptions = ref<any[]>([])
// 物料缓存：远程搜索会替换选项，已选行靠缓存仍能正确显示名称
const materialCache = ref<Record<number, any>>({})
const materialLoading = ref(false)

const formDialogVisible = ref(false)
const submitting = ref(false)
const formRef = ref<FormInstance>()

const detailDialogVisible = ref(false)
const detailData = ref<any>(null)

function emptyItem(): InboundItem {
  return { material_id: undefined, quantity: 1, unit_price: 0 }
}

function emptyForm() {
  return {
    order_date: dayjs().format('YYYY-MM-DD'),
    supplier_id: undefined as number | undefined,
    warehouse_code: '',
    order_type: 'purchase',
    remark: '',
    items: [emptyItem()] as InboundItem[]
  }
}

const formData = ref(emptyForm())

const formRules: FormRules = {
  order_date: [{ required: true, message: t('请选择入库日期'), trigger: 'change' }],
  warehouse_code: [{ required: true, message: t('请选择仓库'), trigger: 'change' }]
}

function lineTotal(item: InboundItem): number {
  return Number(((Number(item.quantity) || 0) * (Number(item.unit_price) || 0)).toFixed(2))
}

const computedTotal = computed(() =>
  Number(formData.value.items.reduce((s, it) => s + lineTotal(it), 0).toFixed(2))
)

function cacheMaterials(rows: any[]) {
  const next: Record<number, any> = { ...materialCache.value }
  for (const r of rows || []) next[r.id] = r
  materialCache.value = next
}

// 下拉选项 = 搜索结果 + 当前已选物料（避免远程搜索后已选项显示成 ID）
const materialSelectOptions = computed(() => {
  const map = new Map<number, any>()
  for (const it of formData.value.items) {
    const hit = it.material_id ? materialCache.value[it.material_id] : null
    if (hit) map.set(hit.id, hit)
  }
  for (const m of materialOptions.value) map.set(m.id, m)
  return Array.from(map.values())
})

function formatMoney(v: any): string {
  if (v === '***') return '******'
  return Number(v || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

function formatQty(v: any): string {
  const n = Number(v || 0)
  return Number.isInteger(n) ? n.toLocaleString() : n.toLocaleString(undefined, { maximumFractionDigits: 2 })
}

function formatDate(v: any): string {
  if (!v) return '-'
  return dayjs(v).format('YYYY-MM-DD')
}

async function loadOptions() {
  try {
    const [sp, mt, wh]: any[] = await Promise.all([
      inventoryApi.getSupplierOptions(),
      inventoryApi.getMaterialOptions(),
      inventoryApi.getWarehouseOptions()
    ])
    supplierOptions.value = sp.data || []
    materialOptions.value = mt.data || []
    cacheMaterials(mt.data || [])
    warehouseDict.value = wh.data || []
  } catch (e) {
    console.warn('加载下拉选项失败:', e)
  }
}

// 物料可远程搜索（物料种类多时不必一次加载全部）
async function searchMaterials(keyword: string) {
  materialLoading.value = true
  try {
    const res: any = await inventoryApi.getMaterialOptions({ keyword })
    materialOptions.value = res.data || []
    cacheMaterials(res.data || [])
  } catch (e) {
    console.warn('搜索物料失败:', e)
  } finally {
    materialLoading.value = false
  }
}

async function loadData() {
  loading.value = true
  try {
    const params: any = { page: currentPage.value, page_size: pageSize.value }
    if (filters.value.keyword) params.keyword = filters.value.keyword
    if (filters.value.warehouse) params.warehouse = filters.value.warehouse
    if (filters.value.supplier_id) params.supplier_id = filters.value.supplier_id
    if (dateRange.value && dateRange.value.length === 2) {
      params.start_date = dateRange.value[0]
      params.end_date = dateRange.value[1]
    }

    const res: any = await inventoryApi.getInboundList(params)
    list.value = res.data || []
    total.value = res.total || 0
    summaryAmount.value = res.summary_amount || 0
  } catch (e: any) {
    console.error('加载入库单列表失败:', e)
    ElMessage.error(t('加载入库单列表失败'))
  } finally {
    loading.value = false
  }
}

function handleSearch() {
  currentPage.value = 1
  loadData()
}

function resetFilters() {
    filters.value = { keyword: '', warehouse: '', supplier_id: undefined }
  dateRange.value = null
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

function openCreateDialog() {
  formData.value = emptyForm()
  if (warehouseDict.value.length) formData.value.warehouse_code = warehouseDict.value[0].value
  formDialogVisible.value = true
}

function validateItems(): string | null {
  if (formData.value.items.length === 0) return t('请至少添加一条入库明细')
  for (let i = 0; i < formData.value.items.length; i++) {
    const it = formData.value.items[i]
    if (!it.material_id) return t('第{n}行：请选择物料', { n: i + 1 })
    if (!Number(it.quantity) || Number(it.quantity) <= 0) return t('第{n}行：入库数量必须大于 0', { n: i + 1 })
    if (Number(it.unit_price || 0) < 0) return t('第{n}行：入库单价不能为负数', { n: i + 1 })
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
      const res: any = await inventoryApi.createInbound(formData.value)
      ElMessage.success(t('入库成功，单号：{no}', { no: res.order_no }))
      formDialogVisible.value = false
      await Promise.all([loadData(), loadOptions()])
    } catch (e: any) {
      ElMessage.error(e?.response?.data?.error || t('入库失败'))
    } finally {
      submitting.value = false
    }
  })
}

async function openDetailDialog(row: any) {
  detailData.value = null
  detailDialogVisible.value = true
  try {
    const res: any = await inventoryApi.getInboundDetail(row.id)
    detailData.value = res.data
  } catch (e: any) {
    ElMessage.error(e?.response?.data?.error || t('获取入库单详情失败'))
  }
}

async function voidOrder(row: any) {
  try {
    await ElMessageBox.confirm(
      t('作废后将回滚库存，确定作废入库单「{no}」吗？', { no: row.order_no }),
      t('提示'),
      { type: 'warning' }
    )
  } catch {
    return
  }
  try {
    await inventoryApi.voidInbound(row.id)
    ElMessage.success(t('入库单已作废'))
    await Promise.all([loadData(), loadOptions()])
  } catch (e: any) {
    ElMessage.error(e?.response?.data?.error || t('作废失败'))
  }
}

onMounted(async () => {
  await loadOptions()
  await loadData()
})
</script>

<style scoped>
.inventory-page {
  padding: 20px;
  background: linear-gradient(135deg, #f5f7fa 0%, #c3cfe2 100%);
  /* 顶部导航 60px + 主区上下内边距 40px，避免多余纵向滚动条 */
  min-height: calc(100vh - 100px);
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

.table-card :deep(.el-table .el-table__cell) {
  padding: 4px 0;
}

.table-card :deep(.el-table .cell) {
  line-height: 20px;
}

/* 表头单行显示（中/英/印尼语切换不换行），与物料档案页保持一致 */
.table-card :deep(.el-table__header .cell) {
  font-size: 12px;
  white-space: nowrap;
}

/* 单元格左右内边距收紧，给列宽腾出空间 */
.table-card :deep(.el-table__cell > .cell) {
  padding-left: 8px;
  padding-right: 8px;
}

.table-card :deep(.el-table__expand-icon) {
  height: 20px;
  line-height: 20px;
}

.table-card :deep(.el-card__body) {
  padding: 16px;
}

.list-summary {
  margin-bottom: 12px;
  font-size: 14px;
  color: #606266;
  text-align: right;
}

.items-expand {
  padding: 8px 16px 8px 48px;
}

.amount-text {
  color: #e6a23c;
  font-weight: 700;
}

.pagination-container {
  margin-top: 20px;
  display: flex;
  justify-content: flex-end;
}

.detail-items-table {
  margin-top: 16px;
}

/* 入库明细编辑器 */
.items-form-item :deep(.el-form-item__content) {
  display: block;
}

.items-col.col-material { flex: 3; min-width: 0; }
.items-col.col-qty { flex: 1.1; min-width: 0; }
.items-col.col-price { flex: 1.4; min-width: 0; }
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

.form-dialog :deep(.el-dialog__body) {
  padding: 24px 32px 8px;
}

.detail-dialog :deep(.el-dialog__body) {
  padding: 24px 32px;
}
</style>
