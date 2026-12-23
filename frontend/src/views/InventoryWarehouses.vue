<template>
  <div class="inventory-page">
    <!-- 仓库概览 -->
    <div class="stat-row">
      <div class="stat-item">
        <span class="stat-label">{{ $t('仓库总数') }}</span>
        <span class="stat-value">{{ statTotal.toLocaleString() }}</span>
      </div>
      <div class="stat-item is-primary">
        <span class="stat-label">{{ $t('启用仓库') }}</span>
        <span class="stat-value">{{ statEnabled.toLocaleString() }}</span>
      </div>
      <div class="stat-item is-warning">
        <span class="stat-label">{{ $t('库存总量') }}</span>
        <span class="stat-value">{{ formatQty(statQty) }}</span>
      </div>
      <div class="stat-item is-danger">
        <span class="stat-label">{{ $t('库存总金额 (Rp)') }}<HelpTip placement="bottom" :content="$t('仓库管理员与 admin 账号可见物料价格，其他账号价格以星号显示')" /></span>
        <span class="stat-value">Rp {{ formatMoney(statAmount) }}</span>
      </div>
    </div>

    <!-- 筛选栏 -->
    <el-card class="filter-card" shadow="hover">
      <el-form :inline="true" :model="filters" class="filter-form">
        <el-form-item :label="$t('关键词')">
          <el-input v-model="filters.keyword" :placeholder="$t('编码名称管理员')" clearable @keyup.enter="handleSearch" />
        </el-form-item>

        <el-form-item :label="$t('状态')">
          <el-select v-model="filters.enabled" :placeholder="$t('全部')" clearable style="width: 140px" @change="handleSearch">
            <el-option :label="$t('启用')" value="1" />
            <el-option :label="$t('停用')" value="0" />
          </el-select>
        </el-form-item>

        <el-form-item class="button-group">
          <el-button type="primary" @click="handleSearch" :loading="loading" :icon="Search">{{ $t('查询') }}</el-button>
          <el-button @click="resetFilters" :icon="Refresh">{{ $t('重置') }}</el-button>
        </el-form-item>
      </el-form>
      <el-button v-if="canManage" type="primary" class="add-btn" :icon="Plus" @click="openCreateDialog">{{ $t('新建仓库') }}</el-button>
    </el-card>

    <!-- 仓库列表 -->
    <el-card class="table-card" shadow="hover">
      <AdaptiveTable border
        :data="list"
        stripe
        v-loading="loading"
        style="width: 100%"
        :header-cell-style="{ background: '#f5f7fa', color: '#606266', fontWeight: '600' }"
      >
        <el-table-column prop="warehouse_code" :label="$t('仓库编码')" width="150" show-overflow-tooltip>
          <template #default="{ row }">
            <span class="code-text">{{ row.warehouse_code }}</span>
            <el-tag v-if="row.warehouse_code === 'WH_MAIN'" size="small" type="primary" effect="plain" class="default-tag">{{ $t('默认') }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column :label="$t('仓库名称')" min-width="170" show-overflow-tooltip>
          <template #default="{ row }">{{ whName(row) }}</template>
        </el-table-column>
        <el-table-column :label="$t('管理员')" width="180" show-overflow-tooltip>
          <template #default="{ row }">
            <template v-if="row.manager_name">
              <span>{{ row.manager_name }}</span>
              <el-tag size="small" :type="row.manager_type === 'user' ? 'warning' : 'success'" effect="plain" class="manager-tag">
                {{ row.manager_type === 'user' ? $t('系统账号') : $t('人员账号') }}
              </el-tag>
            </template>
            <span v-else class="muted">-</span>
          </template>
        </el-table-column>
        <el-table-column prop="material_kinds" :label="$t('物料种类')" width="100" align="right">
          <template #default="{ row }">{{ Number(row.material_kinds || 0).toLocaleString() }}</template>
        </el-table-column>
        <el-table-column prop="total_qty" :label="$t('库存总量')" width="120" align="right">
          <template #default="{ row }">{{ formatQty(row.total_qty) }}</template>
        </el-table-column>
        <el-table-column prop="stock_amount" :label="$t('库存金额 (Rp)')" width="160" align="right">
          <template #default="{ row }">
            <span class="amount-text">Rp {{ formatMoney(row.stock_amount) }}</span>
          </template>
        </el-table-column>
        <el-table-column prop="enabled" :label="$t('状态')" width="80" align="center">
          <template #default="{ row }">
            <el-tag :type="row.enabled ? 'success' : 'info'" size="small" effect="plain">
              {{ row.enabled ? $t('启用') : $t('停用') }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column prop="remark" :label="$t('备注')" min-width="140" show-overflow-tooltip>
          <template #default="{ row }">{{ row.remark || '-' }}</template>
        </el-table-column>
        <el-table-column :label="$t('操作')" width="230" fixed="right" align="center">
          <template #default="{ row }">
            <div class="action-cell">
              <el-button type="success" link size="small" @click="openMaterialsDialog(row)">{{ $t('仓库物料') }}</el-button>
              <template v-if="canManage">
                <el-button type="primary" link size="small" @click="openEditDialog(row)">{{ $t('编辑') }}</el-button>
                <template v-if="row.warehouse_code !== 'WH_MAIN'">
                  <el-button
                    v-if="row.enabled"
                    type="warning" link size="small" @click="toggleEnabled(row, false)">{{ $t('停用') }}
                  </el-button>
                  <el-button
                    v-else
                    type="success" link size="small" @click="toggleEnabled(row, true)">{{ $t('启用') }}
                  </el-button>
                  <el-button type="danger" link size="small" @click="deleteWarehouse(row)">{{ $t('删除') }}</el-button>
                </template>
              </template>
            </div>
          </template>
        </el-table-column>
      </AdaptiveTable>

      <el-empty v-if="list.length === 0 && !loading" :description="$t('暂无仓库')" :image-size="200" />
    </el-card>

    <!-- 新建/编辑仓库 -->
    <el-dialog
      v-model="formDialogVisible"
      :title="isEditMode ? $t('编辑仓库') : $t('新建仓库')"
      width="680px"
      :close-on-click-modal="false"
      class="form-dialog"
    >
      <el-form :model="formData" :rules="formRules" ref="formRef" label-width="120px">
        <el-row :gutter="20">
          <el-col :span="12">
            <el-form-item prop="warehouse_code">
              <template #label>
                {{ $t('仓库编码') }}<HelpTip :content="$t('仓库编码创建后不可修改；留空时自动生成')" />
              </template>
              <el-input v-model="formData.warehouse_code" :placeholder="$t('留空自动生成')" :disabled="isEditMode" />
            </el-form-item>
          </el-col>
          <el-col :span="12">
            <el-form-item :label="$t('仓库名称')" prop="warehouse_name">
              <el-input v-model="formData.warehouse_name" :placeholder="$t('请输入仓库名称')" />
            </el-form-item>
          </el-col>
        </el-row>

        <el-row :gutter="20">
          <el-col :span="12">
            <el-form-item :label="$t('英文名称')" prop="name_en">
              <el-input v-model="formData.name_en" :placeholder="$t('请输入英文名称')" />
            </el-form-item>
          </el-col>
          <el-col :span="12">
            <el-form-item :label="$t('印尼名称')" prop="name_id">
              <el-input v-model="formData.name_id" :placeholder="$t('请输入印尼名称')" />
            </el-form-item>
          </el-col>
        </el-row>

        <el-form-item prop="manager">
          <template #label>
            {{ $t('管理员') }}<HelpTip :content="$t('仓库管理员与 admin 账号可见物料价格，其他账号价格以星号显示')" />
          </template>
          <el-select v-model="formData.manager" :placeholder="$t('请选择管理员')" clearable filterable style="width: 100%">
            <el-option-group :label="$t('系统账号')">
              <el-option
                v-for="u in managerUsers"
                :key="`user:${u.id}`"
                :label="`${u.username}（${u.role}）`"
                :value="`user:${u.id}`"
              />
            </el-option-group>
            <el-option-group :label="$t('人员账号')">
              <el-option
                v-for="p in managerPersonnel"
                :key="`personnel:${p.id}`"
                :label="personnelLabel(p)"
                :value="`personnel:${p.id}`"
              />
            </el-option-group>
          </el-select>
        </el-form-item>

        <el-row :gutter="20">
          <el-col :span="12">
            <el-form-item :label="$t('排序')" prop="sort_order">
              <el-input-number v-model="formData.sort_order" :min="0" :precision="0" style="width: 100%" controls-position="right" />
            </el-form-item>
          </el-col>
          <el-col :span="12">
            <el-form-item :label="$t('状态')" prop="enabled">
              <el-radio-group v-model="formData.enabled" :disabled="isEditMode && formData.warehouse_code === 'WH_MAIN'">
                <el-radio :value="true">{{ $t('启用') }}</el-radio>
                <el-radio :value="false">{{ $t('停用') }}</el-radio>
              </el-radio-group>
            </el-form-item>
          </el-col>
        </el-row>

        <el-form-item :label="$t('备注')" prop="remark">
          <el-input v-model="formData.remark" type="textarea" :rows="2" :placeholder="$t('请输入备注信息')" />
        </el-form-item>
      </el-form>

      <template #footer>
        <el-button @click="formDialogVisible = false">{{ $t('取消') }}</el-button>
        <el-button type="primary" @click="submitForm" :loading="submitting">{{ $t('确定') }}</el-button>
      </template>
    </el-dialog>

    <!-- 仓库物料明细 -->
    <el-dialog v-model="matDialogVisible" :title="matTitle" width="980px" class="detail-dialog">
      <div class="mat-toolbar">
        <el-input
          v-model="matKeyword"
          :placeholder="$t('编号名称规格品牌')"
          clearable
          style="width: 260px"
          :prefix-icon="Search"
          @keyup.enter="loadMaterials"
          @clear="loadMaterials"
        />
        <el-button type="primary" :loading="matLoading" @click="loadMaterials">{{ $t('查询') }}</el-button>
      </div>
      <AdaptiveTable :data="matList" stripe v-loading="matLoading" size="small" border max-height="440">
        <el-table-column prop="material_no" :label="$t('物料编号')" width="110" show-overflow-tooltip />
        <el-table-column prop="material_name" :label="$t('物料名称')" min-width="130" show-overflow-tooltip />
        <el-table-column prop="category" :label="$t('物料分类')" width="110" show-overflow-tooltip>
          <template #default="{ row }">{{ row.category ? $t(row.category) : '-' }}</template>
        </el-table-column>
        <el-table-column prop="spec" :label="$t('规格型号')" min-width="100" show-overflow-tooltip>
          <template #default="{ row }">{{ row.spec || '-' }}</template>
        </el-table-column>
        <el-table-column prop="unit" :label="$t('单位')" width="64" align="center">
          <template #default="{ row }">{{ row.unit ? $t(row.unit) : '-' }}</template>
        </el-table-column>
        <el-table-column prop="quantity" :label="$t('库存数量')" width="90" align="right">
          <template #default="{ row }">
            <span :class="Number(row.quantity) <= 0 ? 'stock-out' : ''">{{ formatQty(row.quantity) }}</span>
          </template>
        </el-table-column>
        <el-table-column prop="avg_cost" :label="$t('平均成本 (Rp)')" width="130" align="right">
          <template #default="{ row }">Rp {{ formatMoney(row.avg_cost) }}</template>
        </el-table-column>
        <el-table-column prop="amount" :label="$t('库存金额 (Rp)')" width="130" align="right">
          <template #default="{ row }">
            <span class="amount-text">Rp {{ formatMoney(row.amount) }}</span>
          </template>
        </el-table-column>
      </AdaptiveTable>
      <div class="mat-total" v-if="matList.length">
        {{ $t('合计') }}: <b>{{ formatQty(matTotalQty) }}</b>
        <span class="sep">|</span>
        <span class="amount-text">Rp {{ formatMoney(matTotalAmount) }}</span>
      </div>
      <el-empty v-if="matList.length === 0 && !matLoading" :description="$t('该仓库暂无物料')" :image-size="120" />
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import AdaptiveTable from '../components/AdaptiveTable.vue'
import { useI18n } from 'vue-i18n'
const { t, locale } = useI18n()
import { ref, computed, onMounted } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { inventoryApi } from '../api'
import { useUserStore } from '../stores/user'
import HelpTip from '../components/HelpTip.vue'
import { Plus, Search, Refresh } from '@element-plus/icons-vue'
import type { FormInstance, FormRules } from 'element-plus'

const userStore = useUserStore()
// 仓库维护（新建/编辑/启停/删除）仅管理员角色可操作，与后端 WRITE_ROLES 一致
const canManage = computed(() => ['admin', 'equipment_admin'].includes(userStore.userInfo?.role))

const loading = ref(false)
const list = ref<any[]>([])

const filters = ref({ keyword: '', enabled: '' })

// 概览统计（金额含掩码时整体显示星号，避免 NaN）
const statTotal = computed(() => list.value.length)
const statEnabled = computed(() => list.value.filter((r: any) => r.enabled).length)
const statQty = computed(() => list.value.reduce((s: number, r: any) => s + Number(r.total_qty || 0), 0))
const statAmount = computed(() => {
  if (list.value.some((r: any) => r.stock_amount === '***')) return '***'
  return list.value.reduce((s: number, r: any) => s + Number(r.stock_amount || 0), 0)
})

// 仓库名称随语言切换（英文/印尼文留空时回退中文名）
function whName(row: any): string {
  if (!row) return '-'
  if (locale.value === 'en') return row.name_en || row.warehouse_name
  if (locale.value === 'id') return row.name_id || row.warehouse_name
  return row.warehouse_name
}

function personnelLabel(p: any): string {
  const no = p.employee_id ? `（${p.employee_id}）` : ''
  const dept = p.department ? ` · ${p.department}` : ''
  return `${p.name || ''}${no}${dept}`
}

function formatMoney(v: any): string {
  if (v === '***') return '******'
  return Number(v || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

function formatQty(v: any): string {
  const n = Number(v || 0)
  return Number.isInteger(n) ? n.toLocaleString() : n.toLocaleString(undefined, { maximumFractionDigits: 2 })
}

async function loadData() {
  loading.value = true
  try {
    const params: any = {}
    if (filters.value.keyword) params.keyword = filters.value.keyword
    if (filters.value.enabled !== '') params.enabled = filters.value.enabled
    const res: any = await inventoryApi.getWarehouses(params)
    list.value = res.data || []
  } catch (e: any) {
    console.error('加载仓库列表失败:', e)
    ElMessage.error(t('加载仓库列表失败'))
  } finally {
    loading.value = false
  }
}

function handleSearch() {
  loadData()
}

function resetFilters() {
  filters.value = { keyword: '', enabled: '' }
  loadData()
}

/* ---------------- 新建/编辑 ---------------- */

const formDialogVisible = ref(false)
const isEditMode = ref(false)
const submitting = ref(false)
const formRef = ref<FormInstance>()
const managerUsers = ref<any[]>([])
const managerPersonnel = ref<any[]>([])

function emptyForm() {
  return {
    id: null as number | null,
    warehouse_code: '',
    warehouse_name: '',
    name_en: '',
    name_id: '',
    manager: '',
    sort_order: 100,
    enabled: true,
    remark: ''
  }
}

const formData = ref(emptyForm())

const formRules: FormRules = {
  warehouse_name: [{ required: true, message: t('请输入仓库名称'), trigger: 'blur' }]
}

async function loadManagerOptions() {
  try {
    const res: any = await inventoryApi.getWarehouseManagerOptions()
    managerUsers.value = res.data?.users || []
    managerPersonnel.value = res.data?.personnel || []
  } catch (e) {
    console.warn('加载管理员选项失败:', e)
  }
}

function openCreateDialog() {
  isEditMode.value = false
  formData.value = emptyForm()
  formDialogVisible.value = true
}

function openEditDialog(row: any) {
  isEditMode.value = true
  formData.value = {
    id: row.id,
    warehouse_code: row.warehouse_code || '',
    warehouse_name: row.warehouse_name || '',
    name_en: row.name_en || '',
    name_id: row.name_id || '',
    manager: row.manager_type && row.manager_id ? `${row.manager_type}:${row.manager_id}` : '',
    sort_order: Number(row.sort_order || 0),
    enabled: !!row.enabled,
    remark: row.remark || ''
  }
  formDialogVisible.value = true
}

async function submitForm() {
  if (!formRef.value) return
  await formRef.value.validate(async (valid) => {
    if (!valid) return
    submitting.value = true
    try {
      const f = formData.value
      const payload: any = {
        warehouse_name: f.warehouse_name,
        name_en: f.name_en || null,
        name_id: f.name_id || null,
        remark: f.remark || null,
        sort_order: f.sort_order,
        enabled: f.enabled
      }
      // 管理员下拉值编码为 type:id，清空时两者置 null
      if (f.manager) {
        const [mt, mid] = f.manager.split(':')
        payload.manager_type = mt
        payload.manager_id = Number(mid)
      } else {
        payload.manager_type = null
        payload.manager_id = null
      }
      if (isEditMode.value && f.id) {
        await inventoryApi.updateWarehouse(f.id, payload)
        ElMessage.success(t('仓库更新成功'))
      } else {
        payload.warehouse_code = f.warehouse_code
        await inventoryApi.createWarehouse(payload)
        ElMessage.success(t('仓库创建成功'))
      }
      formDialogVisible.value = false
      await loadData()
    } catch (e: any) {
      ElMessage.error(e?.response?.data?.error || t('保存失败'))
    } finally {
      submitting.value = false
    }
  })
}

async function toggleEnabled(row: any, enabled: boolean) {
  const action = enabled ? t('启用') : t('停用')
  try {
    await ElMessageBox.confirm(
      t('确定要{action}仓库「{name}」吗？', { action, name: whName(row) }),
      t('提示'),
      { type: 'warning' }
    )
  } catch {
    return
  }
  try {
    await inventoryApi.updateWarehouse(row.id, { enabled })
    ElMessage.success(t('操作成功'))
    await loadData()
  } catch (e: any) {
    ElMessage.error(e?.response?.data?.error || t('操作失败'))
  }
}

async function deleteWarehouse(row: any) {
  try {
    await ElMessageBox.confirm(
      t('确定要删除仓库「{name}」吗？被库存或单据引用的仓库不能删除，可改为停用', { name: whName(row) }),
      t('提示'),
      { type: 'warning' }
    )
  } catch {
    return
  }
  try {
    await inventoryApi.deleteWarehouse(row.id)
    ElMessage.success(t('仓库已删除'))
    await loadData()
  } catch (e: any) {
    ElMessage.error(e?.response?.data?.error || t('删除失败'))
  }
}

/* ---------------- 仓库物料 ---------------- */

const matDialogVisible = ref(false)
const matLoading = ref(false)
const matList = ref<any[]>([])
const matKeyword = ref('')
const matTitle = ref('')
const matWarehouseId = ref<number | null>(null)

const matTotalQty = computed(() => matList.value.reduce((s: number, r: any) => s + Number(r.quantity || 0), 0))
const matTotalAmount = computed(() => {
  if (matList.value.some((r: any) => r.amount === '***')) return '***'
  return matList.value.reduce((s: number, r: any) => s + Number(r.amount || 0), 0)
})

function openMaterialsDialog(row: any) {
  matWarehouseId.value = row.id
  matTitle.value = t('仓库物料 - {name}', { name: whName(row) })
  matKeyword.value = ''
  matList.value = []
  matDialogVisible.value = true
  loadMaterials()
}

async function loadMaterials() {
  if (!matWarehouseId.value) return
  matLoading.value = true
  try {
    const params: any = {}
    if (matKeyword.value.trim()) params.keyword = matKeyword.value.trim()
    const res: any = await inventoryApi.getWarehouseMaterials(matWarehouseId.value, params)
    matList.value = res.data?.materials || []
  } catch (e: any) {
    ElMessage.error(e?.response?.data?.error || t('加载仓库物料失败'))
  } finally {
    matLoading.value = false
  }
}

onMounted(async () => {
  await loadData()
  if (canManage.value) await loadManagerOptions()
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

.stat-item.is-primary { border-left-color: #67c23a; }
.stat-item.is-warning { border-left-color: #e6a23c; }
.stat-item.is-danger { border-left-color: #f56c6c; }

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

.add-btn {
  height: 32px;
  flex-shrink: 0;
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

.code-text {
  font-family: 'SFMono-Regular', Consolas, monospace;
  font-size: 12px;
}

.default-tag {
  margin-left: 6px;
}

.manager-tag {
  margin-left: 6px;
}

.muted {
  color: #c0c4cc;
}

.amount-text {
  color: #e6a23c;
  font-weight: 600;
}

.stock-out {
  color: #f56c6c;
  font-weight: 700;
}

.mat-toolbar {
  display: flex;
  gap: 8px;
  margin-bottom: 12px;
}

.mat-total {
  margin-top: 12px;
  text-align: right;
  font-size: 13px;
  color: #606266;
}

.mat-total .sep {
  margin: 0 8px;
  color: #dcdfe6;
}

.form-dialog :deep(.el-dialog__body) {
  padding: 24px 32px 8px;
}

.detail-dialog :deep(.el-dialog__body) {
  padding: 16px 24px 24px;
}
</style>