<template>
  <div class="inventory-page">
    <!-- 库存概览 -->
    <div class="stat-row">
      <div class="stat-item">
        <span class="stat-label">{{ $t('物料种类') }}</span>
        <span class="stat-value">{{ Number(summary.material_count || 0).toLocaleString() }}</span>
      </div>
      <div class="stat-item is-warning">
        <span class="stat-label">{{ $t('低库存物料') }}<HelpTip placement="bottom" :content="$t('当前库存大于 0 且不超过安全库存时记为低库存；未设置安全库存（为 0）的物料不参与该统计')" /></span>
        <span class="stat-value">{{ Number(summary.low_stock_count || 0).toLocaleString() }}</span>
      </div>
      <div class="stat-item is-danger">
        <span class="stat-label">{{ $t('缺货物料') }}<HelpTip placement="bottom" :content="$t('当前库存小于等于 0 时记为缺货，需要及时补货')" /></span>
        <span class="stat-value">{{ Number(summary.out_of_stock_count || 0).toLocaleString() }}</span>
      </div>
      <div class="stat-item is-primary">
        <span class="stat-label">{{ $t('库存总金额 (Rp)') }}<HelpTip placement="bottom" :content="$t('所有物料的「当前库存 × 平均成本」之和，由入库、出库、作废单据自动维护')" /></span>
        <span class="stat-value">Rp {{ formatMoney(summary.stock_amount) }}</span>
      </div>
    </div>

    <!-- 筛选栏 -->
    <el-card class="filter-card" shadow="hover">
      <el-form :inline="true" :model="filters" class="filter-form">
        <el-form-item :label="$t('关键词')">
          <el-input v-model="filters.keyword" :placeholder="$t('编号名称规格品牌')" clearable @keyup.enter="handleSearch" />
        </el-form-item>

        <el-form-item :label="$t('仓库')">
          <el-select v-model="filters.warehouse" :placeholder="$t('全部仓库')" style="width: 172px" @change="handleSearch">
            <el-option :label="$t('全部仓库')" value="" />
            <el-option v-for="opt in warehouseOptions" :key="opt.value" :label="opt.label" :value="opt.value" />
          </el-select>
        </el-form-item>

        <el-form-item :label="$t('物料分类')">
          <el-select v-model="filters.category" :placeholder="$t('全部')" clearable filterable>
            <el-option v-for="opt in categoryOptions" :key="opt.value" :label="opt.label" :value="opt.value" />
          </el-select>
        </el-form-item>

        <el-form-item :label="$t('库存状态')">
          <el-select v-model="filters.stock_status" :placeholder="$t('全部')" clearable>
            <el-option :label="$t('正常')" value="normal" />
            <el-option :label="$t('低库存')" value="low" />
            <el-option :label="$t('缺货')" value="out" />
          </el-select>
        </el-form-item>

        <el-form-item class="button-group">
          <el-button type="primary" @click="handleSearch" :loading="loading" :icon="Search">{{ $t('查询') }}</el-button>
          <el-button @click="resetFilters" :icon="Refresh">{{ $t('重置') }}</el-button>
        </el-form-item>
      </el-form>
      <div class="card-actions">
        <el-button type="success" plain @click="handleExport" :loading="exporting" :icon="Download" class="action-top-btn">{{ $t('导出 Excel') }}</el-button>
        <el-button type="primary" :icon="Plus" class="action-top-btn" @click="openCreateDialog">{{ $t('新增物料') }}</el-button>
      </div>
    </el-card>

    <!-- 物料列表 -->
    <el-card class="table-card" shadow="hover">
      <AdaptiveTable border
        :data="list"
        stripe
        v-loading="loading"
        style="width: 100%"
        :header-cell-style="{ background: '#f5f7fa', color: '#606266', fontWeight: '600' }"
      >
        <el-table-column prop="material_no" :label="$t('物料编号')" width="126" show-overflow-tooltip />
        <el-table-column prop="material_name" :label="$t('物料名称')" min-width="150" show-overflow-tooltip />
        <el-table-column prop="category" :label="$t('物料分类')" width="140" show-overflow-tooltip>
          <template #default="{ row }">{{ row.category ? $t(row.category) : '-' }}</template>
        </el-table-column>
        <el-table-column prop="spec" :label="$t('规格型号')" min-width="136" show-overflow-tooltip>
          <template #default="{ row }">{{ row.spec || '-' }}</template>
        </el-table-column>
        <el-table-column prop="unit" :label="$t('单位')" width="76" align="center">
          <template #default="{ row }">{{ row.unit ? $t(row.unit) : '-' }}</template>
        </el-table-column>
        <el-table-column prop="current_stock" width="136" align="right">
          <template #header>
            {{ filters.warehouse ? $t('仓库库存') : $t('当前库存') }}<HelpTip :content="$t('选择仓库后显示该仓库的库存与库存金额，选「全部仓库」时显示所有仓库合计')" />
          </template>
          <template #default="{ row }">
            <span :class="stockClass(row)">{{ formatQty(row.current_stock) }}</span>
          </template>
        </el-table-column>
        <el-table-column prop="safety_stock" :label="$t('安全库存')" width="114" align="right">
          <template #default="{ row }">{{ formatQty(row.safety_stock) }}</template>
        </el-table-column>
        <el-table-column prop="avg_cost" width="174" align="right">
          <template #header>
            {{ $t('平均成本 (Rp)') }}<HelpTip :content="$t('按移动加权平均法计算：入库后成本 =（原库存 × 原成本 + 本次数量 × 本次单价）÷ 入库后总库存；出库不改动平均成本，作废入库会自动反算')" />
          </template>
          <template #default="{ row }">Rp {{ formatMoney(row.avg_cost) }}</template>
        </el-table-column>
        <el-table-column prop="stock_amount" width="150" align="right">
          <template #header>
            {{ $t('库存金额 (Rp)') }}<HelpTip :content="$t('库存金额 = 当前库存 × 平均成本')" />
          </template>
          <template #default="{ row }">
            <span class="amount-text">Rp {{ formatMoney(row.stock_amount) }}</span>
          </template>
        </el-table-column>
        <el-table-column prop="status" :label="$t('状态')" width="78" align="center">
          <template #default="{ row }">
            <el-tag :type="row.status === 'active' ? 'success' : 'info'" size="small" effect="plain">
              {{ row.status === 'active' ? $t('启用') : $t('停用') }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column :label="$t('操作')" width="262" fixed="right" align="center">
          <template #default="{ row }">
            <div class="action-cell">
              <el-button type="primary" link size="small" @click="openEditDialog(row)">{{ $t('编辑') }}</el-button>
              <el-tooltip :content="$t('查看该物料在各仓库的库存数量与金额')" placement="top" :show-after="300">
                <el-button type="success" link size="small" @click="openStocksDialog(row)">{{ $t('各仓库存') }}</el-button>
              </el-tooltip>
              <el-button type="warning" link size="small" @click="openLogsDialog(row)">{{ $t('库存流水') }}</el-button>
              <el-button
                v-if="row.status === 'active'"
                type="danger" link size="small" @click="toggleStatus(row, 'inactive')">{{ $t('停用') }}
              </el-button>
              <el-button
                v-else
                type="success" link size="small" @click="toggleStatus(row, 'active')">{{ $t('启用') }}
              </el-button>
            </div>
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

      <el-empty v-if="list.length === 0 && !loading" :description="$t('暂无物料档案')" :image-size="200" />
    </el-card>

    <!-- 新增/编辑物料 -->
    <el-dialog
      v-model="formDialogVisible"
      :title="isEditMode ? $t('编辑物料') : $t('新增物料')"
      width="800px"
      :close-on-click-modal="false"
      class="form-dialog"
    >
      <el-form :model="formData" :rules="formRules" ref="formRef" label-width="184px">
        <el-row :gutter="20">
          <el-col :span="12">
            <el-form-item prop="material_no">
              <template #label>
                {{ $t('物料编号') }}<HelpTip :content="$t('留空时自动生成：WL + 日期 + 4 位随机数')" />
              </template>
              <el-input v-model="formData.material_no" :placeholder="$t('留空自动生成')" />
            </el-form-item>
          </el-col>
          <el-col :span="12">
            <el-form-item :label="$t('物料名称')" prop="material_name">
              <el-input v-model="formData.material_name" :placeholder="$t('请输入物料名称')" />
            </el-form-item>
          </el-col>
        </el-row>

        <el-row :gutter="20">
          <el-col :span="12">
            <el-form-item :label="$t('物料分类')" prop="category">
              <el-select v-model="formData.category" :placeholder="$t('请选择')" clearable filterable style="width: 100%">
                <el-option v-for="opt in categoryOptions" :key="opt.value" :label="opt.label" :value="opt.value" />
              </el-select>
            </el-form-item>
          </el-col>
          <el-col :span="12">
            <el-form-item :label="$t('单位')" prop="unit">
              <el-select v-model="formData.unit" :placeholder="$t('请选择')" clearable filterable style="width: 100%">
                <el-option v-for="opt in unitOptions" :key="opt.value" :label="opt.label" :value="opt.value" />
              </el-select>
            </el-form-item>
          </el-col>
        </el-row>

        <el-row :gutter="20">
          <el-col :span="12">
            <el-form-item :label="$t('规格型号')" prop="spec">
              <el-input v-model="formData.spec" :placeholder="$t('请输入规格型号')" />
            </el-form-item>
          </el-col>
          <el-col :span="12">
            <el-form-item :label="$t('品牌')" prop="brand">
              <el-input v-model="formData.brand" :placeholder="$t('请输入品牌')" />
            </el-form-item>
          </el-col>
        </el-row>

        <el-row :gutter="20">
          <el-col :span="12">
            <el-form-item prop="safety_stock">
              <template #label>
                {{ $t('安全库存') }}<HelpTip :content="$t('库存低于或等于该数量时在列表中标记为低库存，用于提醒补货；填 0 表示不做预警')" />
              </template>
              <el-input-number v-model="formData.safety_stock" :min="0" :precision="2" style="width: 100%" controls-position="right" />
            </el-form-item>
          </el-col>
          <el-col :span="12">
            <el-form-item :label="$t('状态')" prop="status">
              <el-radio-group v-model="formData.status">
                <el-radio value="active">{{ $t('启用') }}</el-radio>
                <el-radio value="inactive">{{ $t('停用') }}</el-radio>
              </el-radio-group>
            </el-form-item>
          </el-col>
        </el-row>

        <el-row :gutter="20" v-if="!isEditMode">
          <el-col :span="12">
            <el-form-item prop="current_stock">
              <template #label>
                {{ $t('期初库存') }}<HelpTip :content="$t('仅建档时录入，用于初始化库存数量与平均成本；之后的库存和成本只能通过入库/出库单变更')" />
              </template>
              <el-input-number v-model="formData.current_stock" :min="0" :precision="2" style="width: 100%" controls-position="right" />
            </el-form-item>
          </el-col>
          <el-col :span="12">
            <el-form-item :label="$t('期初成本单价')" prop="avg_cost">
              <el-input-number v-model="formData.avg_cost" :min="0" :precision="2" :step="100" style="width: 100%" controls-position="right" />
            </el-form-item>
          </el-col>
        </el-row>

        <!-- 期初库存归属仓库（有期初库存时才需要选择） -->
        <el-row :gutter="20" v-if="!isEditMode && Number(formData.current_stock) > 0">
          <el-col :span="12">
            <el-form-item prop="warehouse_code">
              <template #label>
                {{ $t('期初仓库') }}<HelpTip :content="$t('期初库存记入该仓库；后续入库、出库按单据上选择的仓库增减库存')" />
              </template>
              <el-select v-model="formData.warehouse_code" :placeholder="$t('请选择仓库')" style="width: 100%">
                <el-option v-for="opt in warehouseOptions" :key="opt.value" :label="opt.label" :value="opt.value" />
              </el-select>
            </el-form-item>
          </el-col>
        </el-row>

        <el-form-item :label="$t('备注')" prop="remark">
          <el-input v-model="formData.remark" type="textarea" :rows="2" :placeholder="$t('请输入备注信息')" />
        </el-form-item>

        <el-alert
          v-if="isEditMode"
          type="info"
          :closable="false"
          show-icon
          :title="$t('库存数量与成本由入库/出库单自动更新，不在此处修改')"
        />
      </el-form>

      <template #footer>
        <el-button @click="formDialogVisible = false">{{ $t('取消') }}</el-button>
        <el-button type="primary" @click="submitForm" :loading="submitting">{{ $t('确定') }}</el-button>
      </template>
    </el-dialog>

    <!-- 分仓库存明细 -->
    <el-dialog v-model="stocksDialogVisible" :title="stocksTitle" width="640px" class="detail-dialog">
      <AdaptiveTable :data="stocks" stripe v-loading="stocksLoading" size="small" border max-height="420">
        <el-table-column :label="$t('仓库')" min-width="170" show-overflow-tooltip>
          <template #default="{ row }">{{ warehouseText(row) }}</template>
        </el-table-column>
        <el-table-column :label="$t('库存数量')" width="140" align="right">
          <template #default="{ row }">
            <span :class="Number(row.quantity) <= 0 ? 'stock-out' : ''">{{ formatQty(row.quantity) }}</span>
          </template>
        </el-table-column>
        <el-table-column :label="$t('库存金额 (Rp)')" width="170" align="right">
          <template #default="{ row }">Rp {{ formatMoney(row.amount) }}</template>
        </el-table-column>
      </AdaptiveTable>
      <div class="stocks-total" v-if="stocks.length">
        {{ $t('合计') }}: <b>{{ formatQty(stocksTotalQty) }}</b>
        <span class="sep">|</span>
        <span class="amount-text">Rp {{ formatMoney(stocksTotalAmount) }}</span>
      </div>
    </el-dialog>

    <!-- 库存流水 -->
    <el-dialog v-model="logsDialogVisible" :title="logsTitle" width="1280px" class="detail-dialog">
      <AdaptiveTable class="logs-table" :data="logs" stripe v-loading="logsLoading" size="small" border max-height="520">
        <el-table-column prop="created_at" :label="$t('时间')" width="160">
          <template #default="{ row }">{{ formatTime(row.created_at) }}</template>
        </el-table-column>
        <el-table-column prop="biz_type" :label="$t('业务类型')" width="120" align="center">
          <template #default="{ row }">
            <el-tag :type="bizTagType(row.biz_type)" size="small" effect="plain">{{ bizLabel(row.biz_type) }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column :label="$t('仓库')" width="150" show-overflow-tooltip>
          <template #default="{ row }">{{ warehouseName(row.warehouse_code) }}</template>
        </el-table-column>
        <el-table-column prop="biz_no" :label="$t('关联单号')" width="150" show-overflow-tooltip />
        <el-table-column prop="change_qty" :label="$t('变动数量')" width="144" align="right">
          <template #default="{ row }">
            <span :class="Number(row.change_qty) >= 0 ? 'qty-in' : 'qty-out'">
              {{ Number(row.change_qty) >= 0 ? '+' : '' }}{{ formatQty(row.change_qty) }}
            </span>
          </template>
        </el-table-column>
        <el-table-column prop="after_qty" :label="$t('变动后库存')" width="126" align="right">
          <template #default="{ row }">{{ formatQty(row.after_qty) }}</template>
        </el-table-column>
        <el-table-column prop="unit_price" :label="$t('单价 (Rp)')" width="146" align="right">
          <template #default="{ row }">Rp {{ formatMoney(row.unit_price) }}</template>
        </el-table-column>
        <el-table-column prop="operator" :label="$t('操作人')" width="110" show-overflow-tooltip />
        <el-table-column prop="remark" :label="$t('备注')" min-width="120" show-overflow-tooltip />
      </AdaptiveTable>
      <el-empty v-if="logs.length === 0 && !logsLoading" :description="$t('暂无库存流水')" :image-size="120" />
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import AdaptiveTable from '../components/AdaptiveTable.vue'
import { useI18n } from 'vue-i18n'
const { t, locale } = useI18n()
import { ref, reactive, computed, onMounted } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { inventoryApi, dictApi } from '../api'
import { exportStyledExcel } from '../utils/exportExcel'
import HelpTip from '../components/HelpTip.vue'
import { Plus, Search, Refresh, Download } from '@element-plus/icons-vue'
import type { FormInstance, FormRules } from 'element-plus'
import dayjs from 'dayjs'

const loading = ref(false)
const list = ref<any[]>([])
const total = ref(0)
const currentPage = ref(1)
const pageSize = ref(20)

const summary = ref<any>({})
const categoryOptions = ref<any[]>([])
const unitOptions = ref<any[]>([])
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

// 库存流水里的仓库编码回查显示名
function warehouseName(code: any): string {
  if (!code) return '-'
  const hit = warehouseDict.value.find((i: any) => i.value === code)
  return hit ? dictLabel(hit) : String(code)
}

// 分仓明细行自带三语显示名
function warehouseText(row: any): string {
  if (!row) return '-'
  if (locale.value === 'en') return row.item_label_en || row.item_label || row.warehouse_code
  if (locale.value === 'id') return row.item_label_id || row.item_label || row.warehouse_code
  return row.item_label || row.warehouse_code
}

const filters = ref({
  keyword: '',
  warehouse: '',
  category: '',
  stock_status: ''
})

const formDialogVisible = ref(false)
const isEditMode = ref(false)
const submitting = ref(false)
const formRef = ref<FormInstance>()

function emptyForm() {
  return {
    id: null as number | null,
    material_no: '',
    material_name: '',
    category: '',
    spec: '',
    unit: '',
    brand: '',
    safety_stock: 0,
    current_stock: 0,
    avg_cost: 0,
    warehouse_code: '',
    remark: '',
    status: 'active'
  }
}

const formData = ref(emptyForm())

const formRules: FormRules = {
  material_name: [{ required: true, message: t('请输入物料名称'), trigger: 'blur' }]
}

const logsDialogVisible = ref(false)
const logsLoading = ref(false)
const logs = ref<any[]>([])
const logsTitle = ref('')

const stocksDialogVisible = ref(false)
const stocksLoading = ref(false)
const stocks = ref<any[]>([])
const stocksTitle = ref('')
const stocksTotalQty = computed(() => stocks.value.reduce((s, r) => s + Number(r.quantity || 0), 0))
const stocksTotalAmount = computed(() => {
  // 无价格权限时后端返回 '***' 掩码，合计同样显示星号
  if (stocks.value.some((r: any) => r.amount === '***')) return '***'
  return stocks.value.reduce((s, r) => s + Number(r.amount || 0), 0)
})

function formatMoney(v: any): string {
  if (v === '***') return '******'
  return Number(v || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

function formatQty(v: any): string {
  const n = Number(v || 0)
  return Number.isInteger(n) ? n.toLocaleString() : n.toLocaleString(undefined, { maximumFractionDigits: 2 })
}

function formatTime(v: any): string {
  if (!v) return '-'
  return String(v).replace('T', ' ').slice(0, 19)
}

// 库存状态：缺货红色、低库存橙色、正常常规
function stockClass(row: any): string {
  const cur = Number(row.current_stock || 0)
  const safe = Number(row.safety_stock || 0)
  if (cur <= 0) return 'stock-out'
  if (safe > 0 && cur <= safe) return 'stock-low'
  return ''
}

function bizLabel(type: string): string {
  if (type === 'inbound') return t('入库')
  if (type === 'outbound') return t('出库')
  if (type === 'void') return t('作废回滚')
  if (type === 'opening') return t('期初库存')
  return type || '-'
}

function bizTagType(type: string): string {
  if (type === 'inbound') return 'success'
  if (type === 'outbound') return 'warning'
  if (type === 'void') return 'danger'
  return 'info'
}

async function loadSummary() {
  try {
    const params: any = {}
    if (filters.value.warehouse) params.warehouse = filters.value.warehouse
    const res: any = await inventoryApi.getSummary(params)
    summary.value = res.data || {}
  } catch (e) {
    console.warn('加载库存概览失败:', e)
  }
}

async function loadDictOptions() {
  try {
    const [res, wh]: any[] = await Promise.all([dictApi.getOptions(), inventoryApi.getWarehouseOptions()])
    const d = res.data || {}
    const pick = (arr: any[]) => (arr || []).map((i: any) => ({ value: i.value, label: t(i.label) }))
    categoryOptions.value = pick(d.material_category)
    unitOptions.value = pick(d.material_unit)
    warehouseDict.value = wh.data || []
    if (!formData.value.warehouse_code && warehouseDict.value.length) {
      formData.value.warehouse_code = warehouseDict.value[0].value
    }
  } catch (e) {
    console.warn('加载字典选项失败:', e)
  }
}

async function loadData() {
  loading.value = true
  try {
    const params: any = { page: currentPage.value, page_size: pageSize.value }
    if (filters.value.keyword) params.keyword = filters.value.keyword
    if (filters.value.warehouse) params.warehouse = filters.value.warehouse
    if (filters.value.category) params.category = filters.value.category
    if (filters.value.stock_status) params.stock_status = filters.value.stock_status

    const res: any = await inventoryApi.getMaterials(params)
    list.value = res.data || []
    total.value = res.total || 0
  } catch (e: any) {
    console.error('加载物料列表失败:', e)
    ElMessage.error(t('加载物料列表失败'))
  } finally {
    loading.value = false
  }
}

function handleSearch() {
  currentPage.value = 1
  Promise.all([loadSummary(), loadData()])
}

function resetFilters() {
  filters.value = { keyword: '', warehouse: '', category: '', stock_status: '' }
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

// ===== 导出 Excel：列与表格一致，导出当前筛选后的全部数据（不限当前页） =====
const exporting = ref(false)

function filterParams() {
  const params: any = {}
  if (filters.value.keyword) params.keyword = filters.value.keyword
  if (filters.value.warehouse) params.warehouse = filters.value.warehouse
  if (filters.value.category) params.category = filters.value.category
  if (filters.value.stock_status) params.stock_status = filters.value.stock_status
  return params
}

// 后端单页上限 200，循环翻页取全量
async function fetchAllFiltered(): Promise<any[]> {
  const params: any = { ...filterParams(), page: 1, page_size: 200 }
  const first: any = await inventoryApi.getMaterials(params)
  let rows: any[] = first.data || []
  const totalCount = Number(first.total || 0)
  while (rows.length < totalCount) {
    params.page += 1
    const res: any = await inventoryApi.getMaterials(params)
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
    if (!rows.length) {
      ElMessage.warning(t('暂无可导出的数据'))
      return
    }
    await exportStyledExcel({
      columns: [
        { header: t('物料编号'), value: (r: any) => r.material_no || '' },
        { header: t('物料名称'), value: (r: any) => r.material_name || '' },
        { header: t('物料分类'), value: (r: any) => (r.category ? t(r.category) : '-') },
        { header: t('规格型号'), value: (r: any) => r.spec || '-' },
        { header: t('单位'), align: 'center', value: (r: any) => (r.unit ? t(r.unit) : '-') },
        {
          header: filters.value.warehouse ? t('仓库库存') : t('当前库存'),
          value: (r: any) => formatQty(r.current_stock),
          color: (r: any) => ({ 'stock-out': '#F56C6C', 'stock-low': '#E6A23C' } as Record<string, string>)[stockClass(r)]
        },
        { header: t('安全库存'), value: (r: any) => formatQty(r.safety_stock) },
        { header: t('平均成本 (Rp)'), value: (r: any) => `Rp ${formatMoney(r.avg_cost)}` },
        { header: t('库存金额 (Rp)'), value: (r: any) => `Rp ${formatMoney(r.stock_amount)}`, color: () => '#E6A23C' },
        {
          header: t('状态'), align: 'center',
          value: (r: any) => (r.status === 'active' ? t('启用') : t('停用')),
          color: (r: any) => (r.status === 'active' ? '#67C23A' : '#909399')
        }
      ],
      rows,
      sheetName: t('物料档案'),
      fileName: `${t('物料档案')}_${dayjs().format('YYYYMMDD_HHmm')}.xlsx`
    })
    ElMessage.success(t('已导出 {n} 条数据', { n: rows.length }))
  } catch (e: any) {
    console.error('导出失败:', e)
    ElMessage.error(t('导出 Excel 失败：') + (e?.message || e))
  } finally {
    exporting.value = false
  }
}

function openCreateDialog() {
  isEditMode.value = false
  formData.value = emptyForm()
  if (warehouseDict.value.length) formData.value.warehouse_code = warehouseDict.value[0].value
  formDialogVisible.value = true
}

function openEditDialog(row: any) {
  isEditMode.value = true
  formData.value = {
    id: row.id,
    material_no: row.material_no || '',
    material_name: row.material_name || '',
    category: row.category || '',
    spec: row.spec || '',
    unit: row.unit || '',
    brand: row.brand || '',
    safety_stock: Number(row.safety_stock || 0),
    current_stock: Number(row.current_stock || 0),
    avg_cost: row.avg_cost === '***' ? 0 : Number(row.avg_cost || 0),
    warehouse_code: row.warehouse_code || '',
    remark: row.remark || '',
    status: row.status || 'active'
  }
  formDialogVisible.value = true
}

async function submitForm() {
  if (!formRef.value) return
  await formRef.value.validate(async (valid) => {
    if (!valid) return
    submitting.value = true
    try {
      const payload: any = { ...formData.value }
      if (isEditMode.value && payload.id) {
        await inventoryApi.updateMaterial(payload.id, payload)
        ElMessage.success(t('物料更新成功'))
      } else {
        await inventoryApi.createMaterial(payload)
        ElMessage.success(t('物料创建成功'))
      }
      formDialogVisible.value = false
      await Promise.all([loadData(), loadSummary()])
    } catch (e: any) {
      ElMessage.error(e?.response?.data?.error || t('保存失败'))
    } finally {
      submitting.value = false
    }
  })
}

async function toggleStatus(row: any, status: string) {
  const action = status === 'inactive' ? t('停用') : t('启用')
  try {
    await ElMessageBox.confirm(
      t('确定要{action}物料「{name}」吗？', { action, name: row.material_name }),
      t('提示'),
      { type: 'warning' }
    )
  } catch {
    return
  }
  try {
    await inventoryApi.updateMaterial(row.id, { ...row, status })
    ElMessage.success(t('操作成功'))
    await Promise.all([loadData(), loadSummary()])
  } catch (e: any) {
    ElMessage.error(e?.response?.data?.error || t('操作失败'))
  }
}

async function openStocksDialog(row: any) {
  stocksTitle.value = t('分仓库存 - {name}', { name: row.material_name })
  stocks.value = []
  stocksDialogVisible.value = true
  stocksLoading.value = true
  try {
    const res: any = await inventoryApi.getMaterialStocks(row.id)
    stocks.value = res.data?.warehouses || []
  } catch (e: any) {
    ElMessage.error(e?.response?.data?.error || t('获取分仓库存失败'))
  } finally {
    stocksLoading.value = false
  }
}

async function openLogsDialog(row: any) {
  logsTitle.value = t('库存流水 - {name}', { name: row.material_name })
  logs.value = []
  logsDialogVisible.value = true
  logsLoading.value = true
  try {
    const res: any = await inventoryApi.getMaterialLogs(row.id)
    logs.value = res.data || []
  } catch (e: any) {
    ElMessage.error(e?.response?.data?.error || t('获取库存流水失败'))
  } finally {
    logsLoading.value = false
  }
}

onMounted(async () => {
  await loadDictOptions()
  await Promise.all([loadSummary(), loadData()])
})
</script>

<style scoped>
.inventory-page {
  padding: 12px 16px 16px;
  background: linear-gradient(135deg, #f5f7fa 0%, #c3cfe2 100%);
  /* 预留顶部导航 60px + 主区上下内边距 40px，避免页面出现多余纵向滚动条 */
  min-height: calc(100vh - 100px);
}

.stat-row {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 12px;
  margin-bottom: 12px;
}

.stat-item {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 10px 16px;
  background: #fff;
  border-radius: 10px;
  border-left: 4px solid #409eff;
  box-shadow: 0 2px 12px rgba(0, 0, 0, 0.06);
}

.stat-item.is-warning { border-left-color: #e6a23c; }
.stat-item.is-danger { border-left-color: #f56c6c; }
.stat-item.is-primary { border-left-color: #67c23a; }

.stat-label {
  font-size: 12px;
  line-height: 16px;
  color: #909399;
}

.stat-value {
  font-size: 18px;
  line-height: 24px;
  font-weight: 700;
  color: #303133;
}

.filter-card {
  margin-bottom: 12px;
  border-radius: 10px;
}

.filter-card :deep(.el-card__body) {
  padding: 12px 16px;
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

.card-actions {
  display: flex;
  gap: 8px;
  align-items: flex-end;
  flex-shrink: 0;
}

.action-top-btn {
  height: 32px;
  margin-left: 0 !important;
}

.table-card {
  border-radius: 10px;
}

.table-card :deep(.el-table .el-table__cell) {
  padding: 4px 0;
}

.table-card :deep(.el-table .cell) {
  line-height: 20px;
}

/* 表头单行显示（中/英/印尼语切换不换行）；单元格左右内边距收紧，给列宽腾出空间 */
.table-card :deep(.el-table__cell > .cell) {
  padding-left: 8px;
  padding-right: 8px;
}

.table-card :deep(.el-table__header .cell) {
  font-size: 12px;
  white-space: nowrap;
}

/* 操作列三个链接按钮固定单行，避免印尼语/英文长词把行高撑成多行 */
.table-card :deep(.action-cell) {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  white-space: nowrap;
}

.table-card :deep(.action-cell .el-button) {
  margin-left: 0;
  padding: 0;
  font-size: 12px;
}

.table-card :deep(.el-card__body) {
  padding: 12px;
}

.amount-text {
  color: #e6a23c;
  font-weight: 600;
}

.stocks-total {
  margin-top: 12px;
  text-align: right;
  font-size: 13px;
  color: #606266;
}

.stocks-total .sep {
  margin: 0 8px;
  color: #dcdfe6;
}

.stock-out {
  color: #f56c6c;
  font-weight: 700;
}

.stock-low {
  color: #e6a23c;
  font-weight: 700;
}

.qty-in { color: #67c23a; font-weight: 600; }
.qty-out { color: #f56c6c; font-weight: 600; }

.pagination-container {
  margin-top: 12px;
  display: flex;
  justify-content: flex-end;
}

.form-dialog :deep(.el-dialog__body) {
  padding: 24px 32px 8px;
}

.detail-dialog :deep(.el-dialog__body) {
  padding: 16px 24px 24px;
}

/* 弹窗内表格表头单行显示（中/英/印尼语不换行）——弹窗内容不在本组件作用域内，需用 :global */
:global(.logs-table .el-table__header .cell) {
  font-size: 12px;
  white-space: nowrap;
}
</style>
