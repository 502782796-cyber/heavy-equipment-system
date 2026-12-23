<template>
  <div class="inventory-page">
    <!-- 筛选栏 -->
    <el-card class="filter-card" shadow="hover">
      <el-form :inline="true" :model="filters" class="filter-form">
        <el-form-item :label="$t('关键词')">
          <el-input v-model="filters.keyword" :placeholder="$t('单号项目领用人')" clearable @keyup.enter="handleSearch" />
        </el-form-item>

        <el-form-item :label="$t('仓库')">
          <el-select v-model="filters.warehouse" :placeholder="$t('全部仓库')" style="width: 172px">
            <el-option :label="$t('全部仓库')" value="" />
            <el-option v-for="opt in warehouseOptions" :key="opt.value" :label="opt.label" :value="opt.value" />
          </el-select>
        </el-form-item>

        <el-form-item :label="$t('领用项目')">
          <el-select v-model="filters.project_id" :placeholder="$t('全部')" clearable filterable>
            <el-option v-for="p in projectOptions" :key="p.value" :label="p.label" :value="p.value" />
          </el-select>
        </el-form-item>

        <el-form-item :label="$t('出库日期')">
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
      <el-button type="primary" class="add-btn" :icon="Plus" @click="openCreateDialog">{{ $t('新增出库单') }}</el-button>
    </el-card>

    <!-- 出库单列表 -->
    <el-card class="table-card" shadow="hover">
      <div class="list-summary">
        <span>{{ $t('筛选结果合计出库成本') }}：<b class="amount-text">Rp {{ formatMoney(summaryAmount) }}</b></span>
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
                <el-table-column prop="material_no" :label="$t('物料编号')" width="110" show-overflow-tooltip />
                <el-table-column prop="material_name" :label="$t('物料名称')" min-width="130" show-overflow-tooltip />
                <el-table-column prop="spec" :label="$t('规格型号')" min-width="100" show-overflow-tooltip>
                  <template #default="scope">{{ scope.row.spec || '-' }}</template>
                </el-table-column>
                <el-table-column prop="quantity" :label="$t('数量')" width="86" align="right" show-overflow-tooltip>
                  <template #default="scope">{{ formatQty(scope.row.quantity) }} {{ $t(scope.row.unit || '') }}</template>
                </el-table-column>
                <el-table-column prop="unit_cost" :label="$t('成本单价 (Rp)')" width="112" align="right" show-overflow-tooltip>
                  <template #default="scope">Rp {{ formatMoney(scope.row.unit_cost) }}</template>
                </el-table-column>
                <el-table-column prop="amount" :label="$t('小计 (Rp)')" width="118" align="right" show-overflow-tooltip>
                  <template #default="scope">Rp {{ formatMoney(scope.row.amount) }}</template>
                </el-table-column>
              </AdaptiveTable>
            </div>
          </template>
        </el-table-column>
        <el-table-column prop="order_no" :label="$t('出库单号')" width="170" show-overflow-tooltip />
        <el-table-column prop="order_date" :label="$t('出库日期')" width="120" align="center">
          <template #default="{ row }">{{ formatDate(row.order_date) }}</template>
        </el-table-column>
        <el-table-column prop="project_name" :label="$t('领用项目')" min-width="180" show-overflow-tooltip>
          <template #default="{ row }">{{ row.project_name || '-' }}</template>
        </el-table-column>
        <el-table-column prop="receiver" :label="$t('领用人')" width="110" show-overflow-tooltip>
          <template #default="{ row }">{{ row.receiver || '-' }}</template>
        </el-table-column>
        <el-table-column :label="$t('仓库')" width="140" show-overflow-tooltip>
          <template #default="{ row }">{{ warehouseName(row.warehouse_code) }}</template>
        </el-table-column>
        <el-table-column prop="order_type" :label="$t('出库类型')" width="122" align="center">
          <template #default="{ row }">
            <el-tag size="small" effect="plain" :type="row.order_type === 'other' ? 'info' : 'primary'">
              {{ row.order_type === 'other' ? $t('其他出库（标签）') : $t('项目领用（标签）') }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column prop="total_amount" :label="$t('出库成本 (Rp)')" width="160" align="right">
          <template #default="{ row }">
            <span class="amount-text">Rp {{ formatMoney(row.total_amount) }}</span>
          </template>
        </el-table-column>
        <el-table-column prop="status" width="90" align="center">
          <template #header>
            {{ $t('状态') }}<HelpTip :content="$t('出库单保存后立即扣减库存；作废后自动回滚库存，出库成本按当时平均成本保留')" />
          </template>
          <template #default="{ row }">
            <el-tag :type="row.status === 'confirmed' ? 'success' : 'danger'" size="small" effect="plain">
              {{ row.status === 'confirmed' ? $t('已出库') : $t('已作废') }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column width="124" align="center">
          <template #header>
            {{ $t('回执单状态') }}<HelpTip :content="$t('上传领用人签字确认的回执单，保存后列表回执单状态变为已上传')" />
          </template>
          <template #default="{ row }">
            <el-tag :type="hasReceipt(row) ? 'success' : 'info'" size="small" effect="plain">
              {{ hasReceipt(row) ? $t('已上传') : $t('未上传') }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column prop="created_by" :label="$t('制单人')" width="110" show-overflow-tooltip>
          <template #default="{ row }">{{ row.created_by || '-' }}</template>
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

      <el-empty v-if="list.length === 0 && !loading" :description="$t('暂无出库单')" :image-size="200" />
    </el-card>

    <!-- 新增出库单 -->
    <el-dialog
      v-model="formDialogVisible"
      :title="$t('新增出库单')"
      width="900px"
      :close-on-click-modal="false"
      class="form-dialog"
    >
      <el-form :model="formData" :rules="formRules" ref="formRef" label-width="110px">
        <el-row :gutter="20">
          <el-col :span="12">
            <el-form-item :label="$t('出库日期')" prop="order_date">
              <el-date-picker v-model="formData.order_date" type="date" value-format="YYYY-MM-DD" :placeholder="$t('选择日期')" style="width: 100%" />
            </el-form-item>
          </el-col>
          <el-col :span="12">
            <el-form-item prop="order_type">
              <template #label>
                {{ $t('出库类型') }}<HelpTip :content="$t('项目领用需选择领用项目，便于按项目归集物料成本；其他出库（报废、内部消耗等）不关联项目')" />
              </template>
              <el-radio-group v-model="formData.order_type">
                <el-radio value="project">{{ $t('项目领用') }}</el-radio>
                <el-radio value="other">{{ $t('其他出库') }}</el-radio>
              </el-radio-group>
            </el-form-item>
          </el-col>
        </el-row>

        <el-row :gutter="20">
          <el-col :span="12">
            <el-form-item :label="$t('领用项目')" prop="project_id">
              <el-select
                v-model="formData.project_id"
                :placeholder="$t('请选择项目')"
                clearable
                filterable
                :disabled="formData.order_type === 'other'"
                style="width: 100%"
              >
                <el-option v-for="p in projectOptions" :key="p.value" :label="p.label" :value="p.value" />
              </el-select>
            </el-form-item>
          </el-col>
          <el-col :span="12">
            <el-form-item prop="receiver">
              <template #label>
                {{ $t('领用人') }}<HelpTip :content="$t('只能选择在职人员，支持按姓名、工号、部门模糊搜索；单据保存的是姓名文本，人员离职不影响历史单据')" />
              </template>
              <el-select
                v-model="formData.receiver"
                :placeholder="$t('请选择领用人')"
                clearable
                filterable
                :filter-method="filterReceiver"
                @visible-change="onReceiverVisible"
                style="width: 100%"
              >
                <el-option
                  v-for="p in receiverOptions"
                  :key="p.id"
                  :label="receiverLabel(p)"
                  :value="p.name"
                />
              </el-select>
            </el-form-item>
          </el-col>
        </el-row>

        <el-row :gutter="20">
          <el-col :span="12">
            <el-form-item prop="warehouse_code">
              <template #label>
                {{ $t('出库仓库') }}<HelpTip :content="$t('只能从该仓库的现有库存出库；切换仓库后物料当前库存会重新加载，仓库名称在「仓库管理」中维护')" />
              </template>
              <el-select v-model="formData.warehouse_code" :placeholder="$t('请选择仓库')" style="width: 100%" @change="onWarehouseChange">
                <el-option v-for="opt in warehouseOptions" :key="opt.value" :label="opt.label" :value="opt.value" />
              </el-select>
            </el-form-item>
          </el-col>
        </el-row>

        <el-form-item :label="$t('备注')" prop="remark">
          <el-input v-model="formData.remark" :placeholder="$t('请输入备注信息')" />
        </el-form-item>

        <!-- 出库明细 -->
        <el-form-item :label="$t('出库明细')" class="items-form-item">
          <div class="items-editor">
            <div class="items-header">
              <span class="items-col col-material">{{ $t('物料') }}</span>
              <span class="items-col col-qty">{{ $t('数量') }}<HelpTip :content="$t('出库数量不能大于所选仓库的当前库存，系统不允许负库存；库存不足时无法保存')" :width="260" /></span>
              <span class="items-col col-cost">{{ $t('成本单价 (Rp)') }}<HelpTip :content="$t('取物料当前移动加权平均成本，出库不改动平均成本')" :width="260" /></span>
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
                <div class="stock-hint" v-if="item.material_id">
                  {{ $t('仓库库存') }}：{{ formatQty(materialOf(item.material_id)?.current_stock) }}
                  <span v-if="overStock(item)" class="stock-warn">{{ $t('库存不足') }}</span>
                </div>
              </div>
              <div class="items-col col-qty">
                <el-input-number v-model="item.quantity" :min="0.01" :precision="2" :step="1" style="width: 100%" controls-position="right" />
              </div>
              <div class="items-col col-cost">
                <span class="cost-text">Rp {{ formatMoney(materialOf(item.material_id)?.avg_cost) }}</span>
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
                {{ $t('出库成本合计') }}：<b class="amount-text">Rp {{ formatMoney(computedTotal) }}</b>
              </div>
            </div>
          </div>
        </el-form-item>

        <el-alert
          type="info"
          :closable="false"
          show-icon
          :title="$t('出库成本按加权平均成本自动计算，物料领用暂不计入项目成本')"
        />
      </el-form>

      <template #footer>
        <el-button @click="formDialogVisible = false">{{ $t('取消') }}</el-button>
        <el-button type="primary" @click="submitForm" :loading="submitting">{{ $t('确定') }}</el-button>
      </template>
    </el-dialog>

    <!-- 出库单详情 -->
    <el-dialog v-model="detailDialogVisible" :title="$t('出库单详情')" width="860px" class="detail-dialog">
      <template v-if="detailData">
        <el-descriptions :column="2" border>
          <el-descriptions-item :label="$t('出库单号')">{{ detailData.order_no }}</el-descriptions-item>
          <el-descriptions-item :label="$t('出库日期')">{{ formatDate(detailData.order_date) }}</el-descriptions-item>
          <el-descriptions-item :label="$t('领用项目')">{{ detailData.project_name || '-' }}</el-descriptions-item>
          <el-descriptions-item :label="$t('领用人')">{{ detailData.receiver || '-' }}</el-descriptions-item>
          <el-descriptions-item :label="$t('仓库')">{{ warehouseName(detailData.warehouse_code) }}</el-descriptions-item>
          <el-descriptions-item :label="$t('出库类型')">
            {{ detailData.order_type === 'other' ? $t('其他出库') : $t('项目领用') }}
          </el-descriptions-item>
          <el-descriptions-item :label="$t('出库成本 (Rp)')">
            <span class="amount-text">Rp {{ formatMoney(detailData.total_amount) }}</span>
          </el-descriptions-item>
          <el-descriptions-item :label="$t('状态')">
            {{ detailData.status === 'confirmed' ? $t('已出库') : $t('已作废') }}
          </el-descriptions-item>
          <el-descriptions-item :label="$t('制单人')">{{ detailData.created_by || '-' }}</el-descriptions-item>
          <el-descriptions-item :label="$t('备注')" :span="2">{{ detailData.remark || '-' }}</el-descriptions-item>
        </el-descriptions>

        <div class="detail-items-bar">
          <span class="detail-items-title">{{ $t('出库明细') }}</span>
        </div>
        <AdaptiveTable stripe :data="detailData.items || []" size="small" border class="detail-items-table">
          <el-table-column prop="material_no" :label="$t('物料编号')" width="110" show-overflow-tooltip />
          <el-table-column prop="material_name" :label="$t('物料名称')" min-width="130" show-overflow-tooltip />
          <el-table-column prop="spec" :label="$t('规格型号')" min-width="100" show-overflow-tooltip>
            <template #default="scope">{{ scope.row.spec || '-' }}</template>
          </el-table-column>
          <el-table-column prop="quantity" :label="$t('数量')" width="86" align="right" show-overflow-tooltip>
            <template #default="scope">{{ formatQty(scope.row.quantity) }} {{ $t(scope.row.unit || '') }}</template>
          </el-table-column>
          <el-table-column prop="unit_cost" :label="$t('成本单价 (Rp)')" width="112" align="right" show-overflow-tooltip>
            <template #default="scope">Rp {{ formatMoney(scope.row.unit_cost) }}</template>
          </el-table-column>
          <el-table-column prop="amount" :label="$t('小计 (Rp)')" width="118" align="right" show-overflow-tooltip>
            <template #default="scope">Rp {{ formatMoney(scope.row.amount) }}</template>
          </el-table-column>
        </AdaptiveTable>
        <div class="detail-items-footer">
          <el-button type="primary" size="small" :icon="Download" :loading="exporting" @click="handleExportDetail">{{ $t('导出 Excel') }}</el-button>
        </div>

        <!-- 回执单：上传即保存，列表回执单状态同步更新 -->
        <div class="receipt-section">
          <div class="receipt-bar">
            <span class="receipt-title">{{ $t('回执单') }}<HelpTip :content="$t('上传领用人签字确认的回执单，保存后列表回执单状态变为已上传')" /></span>
            <el-tag :type="receiptFiles.length ? 'success' : 'info'" size="small" effect="plain">
              {{ receiptFiles.length ? $t('已上传') : $t('未上传') }}
            </el-tag>
          </div>
          <AttachmentManager :model-value="receiptFiles" @update:model-value="saveReceipt" />
        </div>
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
import { inventoryApi, projectApi, personnelApi } from '../api'
import HelpTip from '../components/HelpTip.vue'
import AttachmentManager from '../components/AttachmentManager.vue'
import { exportOutboundExcel } from '../utils/exportOutbound'
import { Plus, Minus, Search, Refresh, Download } from '@element-plus/icons-vue'
import type { FormInstance, FormRules } from 'element-plus'

interface OutboundItem {
  material_id: number | undefined
  quantity: number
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
  project_id: undefined as number | undefined
})
const dateRange = ref<[string, string] | null>(null)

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

const projectOptions = ref<any[]>([])
const personnelOptions = ref<any[]>([])
const receiverKeyword = ref('')
const materialOptions = ref<any[]>([])
// 物料缓存：远程搜索时选项会被替换，已选行靠缓存仍能取到库存/成本
const materialCache = ref<Record<number, any>>({})
const materialLoading = ref(false)

const formDialogVisible = ref(false)
const submitting = ref(false)
const formRef = ref<FormInstance>()

const detailDialogVisible = ref(false)
const detailData = ref<any>(null)
const exporting = ref(false)

// 回执单附件：与设备/合同/项目同口径，容错解析 JSON 字符串/数组
const parseAttachments = (v: any): any[] => {
  if (!v) return []
  try {
    const a = typeof v === 'string' ? JSON.parse(v) : v
    return Array.isArray(a) ? a : []
  } catch {
    return []
  }
}

const receiptFiles = computed(() => parseAttachments(detailData.value?.attachments))
const hasReceipt = (row: any) => parseAttachments(row.attachments).length > 0

// 上传/删除回执单即保存，同步刷新详情与列表状态列；失败时不更新本地状态，附件区自动回退
async function saveReceipt(files: any[]) {
  if (!detailData.value) return
  try {
    await inventoryApi.updateOutboundReceipt(detailData.value.id, files)
    const serialized = JSON.stringify(files)
    detailData.value = { ...detailData.value, attachments: serialized }
    const hit = list.value.find((r: any) => r.id === detailData.value.id)
    if (hit) hit.attachments = serialized
    ElMessage.success(t('回执单已保存'))
  } catch (e: any) {
    ElMessage.error(e?.response?.data?.error || t('保存回执单失败'))
  }
}

// 导出出库单：单头信息 + 明细（均不含价格字段）+ 领用人签名区
async function handleExportDetail() {
  const d = detailData.value
  const items = d?.items || []
  if (!items.length) {
    ElMessage.warning(t('暂无可导出的数据'))
    return
  }
  exporting.value = true
  try {
    await exportOutboundExcel({
      title: t('出库单'),
      fields: [
        { label: t('出库单号'), value: d.order_no || '' },
        { label: t('出库日期'), value: formatDate(d.order_date) },
        { label: t('领用项目'), value: d.project_name || '-' },
        { label: t('领用人'), value: d.receiver || '-' },
        { label: t('仓库'), value: warehouseName(d.warehouse_code) },
        { label: t('出库类型'), value: d.order_type === 'other' ? t('其他出库') : t('项目领用') },
        { label: t('状态'), value: d.status === 'confirmed' ? t('已出库') : t('已作废') },
        { label: t('制单人'), value: d.created_by || '-' }
      ],
      remarkLabel: t('备注'),
      remark: d.remark || '-',
      itemHeaders: [t('物料编号'), t('物料名称'), t('规格型号'), t('数量'), t('单位')],
      items: items.map((r: any) => ({
        material_no: r.material_no || '',
        material_name: r.material_name || '',
        spec: r.spec || '-',
        quantity: Number(r.quantity) || 0,
        unit: t(r.unit || '')
      })),
      totalLabel: t('合计'),
      signatureText: `${t('领用人签名')}: ______________    ${t('日期')}: ______________`,
      sheetName: t('出库单'),
      fileName: `${t('出库单')}_${d.order_no}_${dayjs().format('YYYYMMDD_HHmm')}.xlsx`
    })
    ElMessage.success(t('已导出 {n} 条数据', { n: items.length }))
  } catch (e: any) {
    console.error('导出失败:', e)
    ElMessage.error(t('导出 Excel 失败：') + (e?.message || e))
  } finally {
    exporting.value = false
  }
}

function emptyItem(): OutboundItem {
  return { material_id: undefined, quantity: 1 }
}

function emptyForm() {
  return {
    order_date: dayjs().format('YYYY-MM-DD'),
    project_id: undefined as number | undefined,
    receiver: '',
    warehouse_code: '',
    order_type: 'project',
    remark: '',
    items: [emptyItem()] as OutboundItem[]
  }
}

const formData = ref(emptyForm())

const formRules: FormRules = {
  order_date: [{ required: true, message: t('请选择出库日期'), trigger: 'change' }],
  warehouse_code: [{ required: true, message: t('请选择仓库'), trigger: 'change' }],
  project_id: [
    {
      validator: (_rule, value, callback) => {
        if (formData.value.order_type === 'project' && !value) {
          callback(new Error(t('请选择领用项目')))
        } else {
          callback()
        }
      },
      trigger: 'change'
    }
  ]
}

function materialOf(id: number | undefined) {
  if (!id) return null
  return materialCache.value[id] || null
}

// 领用人下拉：只列在职人员，支持按姓名 / 工号 / 部门模糊匹配
function receiverLabel(p: any): string {
  const no = p.employee_id ? `（${p.employee_id}）` : ''
  const dept = p.department ? ` · ${p.department}` : ''
  return `${p.name || ''}${no}${dept}`
}

const receiverOptions = computed(() => {
  const kw = receiverKeyword.value.trim().toLowerCase()
  if (!kw) return personnelOptions.value
  return personnelOptions.value.filter((p: any) =>
    String(p.name || '').toLowerCase().includes(kw) ||
    String(p.employee_id || '').toLowerCase().includes(kw) ||
    String(p.department || '').toLowerCase().includes(kw)
  )
})

function filterReceiver(query: string) {
  receiverKeyword.value = query || ''
}

// 关闭下拉时清空搜索词，下次打开回到完整列表
function onReceiverVisible(visible: boolean) {
  if (!visible) receiverKeyword.value = ''
}

function cacheMaterials(rows: any[]) {
  const next: Record<number, any> = { ...materialCache.value }
  for (const r of rows || []) next[r.id] = r
  materialCache.value = next
}

function overStock(item: OutboundItem): boolean {
  const m = materialOf(item.material_id)
  if (!m) return false
  return (Number(item.quantity) || 0) > Number(m.current_stock || 0)
}

function lineTotal(item: OutboundItem): number | string {
  const m = materialOf(item.material_id)
  // 无价格权限时成本为 '***' 掩码，小计同样显示星号
  if (m?.avg_cost === '***') return '***'
  const cost = Number(m?.avg_cost || 0)
  return Number(((Number(item.quantity) || 0) * cost).toFixed(2))
}

const computedTotal = computed(() => {
  if (formData.value.items.some((it) => materialOf(it.material_id)?.avg_cost === '***')) return '***'
  return Number(formData.value.items.reduce((s, it) => s + Number(lineTotal(it)), 0).toFixed(2))
})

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
    const [pj, ps, wh]: any[] = await Promise.all([
      projectApi.getList(),
      personnelApi.getActive(),
      inventoryApi.getWarehouseOptions()
    ])
    projectOptions.value = (pj.data || []).map((p: any) => ({ value: p.id, label: p.project_name }))
    personnelOptions.value = ps.data || []
    warehouseDict.value = wh.data || []
    if (!formData.value.warehouse_code && warehouseDict.value.length) {
      formData.value.warehouse_code = warehouseDict.value[0].value
    }
    await reloadMaterials(formData.value.warehouse_code)
  } catch (e) {
    console.warn('加载下拉选项失败:', e)
  }
}

// 按仓库重新拉取物料选项（当前库存为仓库维度）
async function reloadMaterials(warehouseCode: string) {
  try {
    const res: any = await inventoryApi.getMaterialOptions({ warehouse: warehouseCode || undefined })
    materialOptions.value = res.data || []
    cacheMaterials(res.data || [])
  } catch (e) {
    console.warn('加载物料失败:', e)
  }
}

// 切换出库仓库后刷新物料库存
async function onWarehouseChange() {
  try {
    const res: any = await inventoryApi.getMaterialOptions({ warehouse: formData.value.warehouse_code })
    const rows = res.data || []
    materialOptions.value = rows
    const next: Record<number, any> = {}
    for (const r of rows) next[r.id] = r
    // 已选物料若在该仓库没有记录，保留成本信息但库存记为 0，避免误用其他仓库的库存
    for (const it of formData.value.items) {
      const id = it.material_id
      if (id && !next[id] && materialCache.value[id]) {
        next[id] = { ...materialCache.value[id], current_stock: 0 }
      }
    }
    materialCache.value = next
  } catch (e) {
    console.warn('切换仓库加载物料失败:', e)
  }
}

// 物料可远程搜索（物料种类多时不必一次加载全部）
async function searchMaterials(keyword: string) {
  materialLoading.value = true
  try {
    const res: any = await inventoryApi.getMaterialOptions({ keyword, warehouse: formData.value.warehouse_code || undefined })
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
    if (filters.value.project_id) params.project_id = filters.value.project_id
    if (dateRange.value && dateRange.value.length === 2) {
      params.start_date = dateRange.value[0]
      params.end_date = dateRange.value[1]
    }

    const res: any = await inventoryApi.getOutboundList(params)
    list.value = res.data || []
    total.value = res.total || 0
    summaryAmount.value = res.summary_amount || 0
  } catch (e: any) {
    console.error('加载出库单列表失败:', e)
    ElMessage.error(t('加载出库单列表失败'))
  } finally {
    loading.value = false
  }
}

function handleSearch() {
  currentPage.value = 1
  loadData()
}

function resetFilters() {
    filters.value = { keyword: '', warehouse: '', project_id: undefined }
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

async function openCreateDialog() {
  formData.value = emptyForm()
  receiverKeyword.value = ''
  if (warehouseDict.value.length) formData.value.warehouse_code = warehouseDict.value[0].value
  formDialogVisible.value = true
  // 每次打开都按仓库刷新库存，避免依据过期的库存数出库
  await reloadMaterials(formData.value.warehouse_code)
}

function validateItems(): string | null {
  if (formData.value.items.length === 0) return t('请至少添加一条出库明细')
  for (let i = 0; i < formData.value.items.length; i++) {
    const it = formData.value.items[i]
    if (!it.material_id) return t('第{n}行：请选择物料', { n: i + 1 })
    if (!Number(it.quantity) || Number(it.quantity) <= 0) return t('第{n}行：出库数量必须大于 0', { n: i + 1 })
    if (overStock(it)) return t('第{n}行：该仓库库存不足', { n: i + 1 })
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
      const payload: any = { ...formData.value }
      if (payload.order_type === 'other') payload.project_id = undefined
      const res: any = await inventoryApi.createOutbound(payload)
      ElMessage.success(t('出库成功，单号：{no}', { no: res.order_no }))
      formDialogVisible.value = false
      await Promise.all([loadData(), loadOptions()])
    } catch (e: any) {
      ElMessage.error(e?.response?.data?.error || t('出库失败'))
    } finally {
      submitting.value = false
    }
  })
}

async function openDetailDialog(row: any) {
  detailData.value = null
  detailDialogVisible.value = true
  try {
    const res: any = await inventoryApi.getOutboundDetail(row.id)
    detailData.value = res.data
  } catch (e: any) {
    ElMessage.error(e?.response?.data?.error || t('获取出库单详情失败'))
  }
}

async function voidOrder(row: any) {
  try {
    await ElMessageBox.confirm(
      t('作废后库存将回加到物料上，确定作废出库单「{no}」吗？', { no: row.order_no }),
      t('提示'),
      { type: 'warning' }
    )
  } catch {
    return
  }
  try {
    await inventoryApi.voidOutbound(row.id)
    ElMessage.success(t('出库单已作废'))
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

.detail-items-bar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-top: 16px;
}

.detail-items-title {
  font-size: 14px;
  font-weight: 600;
  color: #303133;
}

.detail-items-table {
  margin-top: 8px;
}

/* 详情明细表：紧凑列宽 + 单行表头，860px 弹窗内无横向滚动条 */
.detail-items-table :deep(.el-table__header .cell) {
  font-size: 12px;
  white-space: nowrap;
}

.detail-items-table :deep(.el-table__cell > .cell) {
  padding-left: 6px;
  padding-right: 6px;
}

/* 导出按钮置于明细表下方，右对齐 */
.detail-items-footer {
  display: flex;
  justify-content: flex-end;
  margin-top: 10px;
}

.receipt-section {
  margin-top: 16px;
  padding-top: 12px;
  border-top: 1px dashed #dcdfe6;
}

.receipt-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 8px;
}

.receipt-title {
  font-size: 14px;
  font-weight: 600;
  color: #303133;
}

/* 出库明细编辑器 */
.items-form-item :deep(.el-form-item__content) {
  display: block;
}

.items-col.col-material { flex: 3; min-width: 0; }
.items-col.col-qty { flex: 1.1; min-width: 0; }
.items-col.col-cost { flex: 1.2; min-width: 0; }
.items-col.col-subtotal { flex: 1.2; min-width: 0; }

.stock-hint {
  margin-top: 2px;
  font-size: 12px;
  color: #909399;
  line-height: 16px;
}

.stock-warn {
  color: #f56c6c;
  font-weight: 600;
  margin-left: 6px;
}

.cost-text {
  display: inline-block;
  line-height: 32px;
  font-size: 13px;
  color: #606266;
  white-space: nowrap;
}

.row-subtotal {
  display: inline-block;
  line-height: 32px;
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
  max-height: calc(92vh - 120px);
  overflow-y: auto;
  scrollbar-width: thin;
  scrollbar-color: #9FC4EE #EAF0F7;
}

.detail-dialog :deep(.el-dialog__body)::-webkit-scrollbar {
  width: 6px;
}

.detail-dialog :deep(.el-dialog__body)::-webkit-scrollbar-thumb {
  background: #9FC4EE;
  border-radius: 3px;
}

.detail-dialog :deep(.el-dialog__body)::-webkit-scrollbar-thumb:hover {
  background: #1677FF;
}

.detail-dialog :deep(.el-dialog__body)::-webkit-scrollbar-track {
  background: #EAF0F7;
}
</style>
