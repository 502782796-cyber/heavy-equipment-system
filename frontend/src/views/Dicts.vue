<template>
  <div class="dicts">
    <!-- 左侧：字典类型 -->
    <el-card shadow="never" class="type-card">
      <template #header>
        <div class="card-header">
          <span>{{ $t('字典类型') }}</span>
          <el-tag size="small" type="info" effect="plain">{{ types.length }}</el-tag>
        </div>
      </template>
      <div class="type-list">
        <div
          v-for="t in types"
          :key="t.type_code"
          class="type-item"
          :class="{ active: t.type_code === activeType }"
          @click="selectType(t.type_code)"
        >
          <span class="type-name">{{ typeLabel(t) }}</span>
          <span class="type-count">{{ t.item_count }}</span>
        </div>
      </div>
    </el-card>

    <!-- 右侧：字典项 -->
    <el-card shadow="never" class="items-card">
      <template #header>
        <div class="card-header">
          <div class="card-title">
            <span>{{ currentType ? typeLabel(currentType) : $t('字典项') }}</span>
            <el-tag v-if="currentType?.is_system" size="small" type="info" effect="plain">{{ $t('内置') }}</el-tag>
            <span v-if="typeDesc(currentType)" class="sub-text">{{ typeDesc(currentType) }}</span>
          </div>
          <div class="actions">
            <el-input
              v-model="keyword"
              :placeholder="$t('搜索显示名或存储值')"
              clearable
              style="width: 200px"
            >
              <template #prefix><el-icon><Search /></el-icon></template>
            </el-input>
            <el-button type="primary" :disabled="!activeType || !isAdmin" @click="openCreate">
              <el-icon><Plus /></el-icon>{{ $t('新增') }}
            </el-button>
          </div>
        </div>
      </template>

      <AdaptiveTable stripe
        v-loading="loading"
        :data="filteredItems"
        class="compact-table"
        border
        size="small"
        :empty-text="$t('暂无数据')"
      >
        <el-table-column :label="$t('显示名（中文）')" prop="item_label" min-width="130" show-overflow-tooltip />
        <el-table-column v-if="isExpenseType" :label="$t('支出类别')" min-width="110" show-overflow-tooltip>
          <template #default="{ row }">{{ parentLabel(row.parent_value) }}</template>
        </el-table-column>
        <el-table-column :label="$t('英文')" min-width="140" show-overflow-tooltip>
          <template #default="{ row }">{{ row.item_label_en || '-' }}</template>
        </el-table-column>
        <el-table-column :label="$t('印尼文')" min-width="140" show-overflow-tooltip>
          <template #default="{ row }">{{ row.item_label_id || '-' }}</template>
        </el-table-column>
        <el-table-column :label="$t('存储值')" min-width="140">
          <template #default="{ row }">
            <span>{{ row.item_value }}</span>
            <el-tooltip v-if="row.is_locked" placement="top" :content="$t('该存储值被业务逻辑使用，不能修改，只能改显示名')">
              <el-icon class="lock-icon"><Lock /></el-icon>
            </el-tooltip>
          </template>
        </el-table-column>
        <el-table-column :label="$t('排序')" prop="sort_order" width="80" align="center" />
        <el-table-column :label="$t('状态')" width="90" align="center">
          <template #default="{ row }">
            <el-switch
              :model-value="!!row.enabled"
              :disabled="!isAdmin || togglingId === row.id"
              size="small"
              @change="(v) => toggleEnabled(row, v)"
            />
          </template>
        </el-table-column>
        <el-table-column :label="$t('备注')" prop="remark" min-width="150" show-overflow-tooltip>
          <template #default="{ row }">{{ row.remark || '-' }}</template>
        </el-table-column>
        <el-table-column :label="$t('操作')" width="130" align="center" fixed="right">
          <template #default="{ row }">
            <el-button link type="primary" size="small" :disabled="!isAdmin" @click="openEdit(row)">{{ $t('编辑') }}</el-button>
            <el-button link type="danger" size="small" :disabled="!isAdmin" @click="handleDelete(row)">{{ $t('删除') }}</el-button>
          </template>
        </el-table-column>
      </AdaptiveTable>

      <div class="table-footer">
        <span class="sub-text">
          {{ $t('共 {n} 项', { n: items.length }) }}<template v-if="!isAdmin"> · {{ $t('仅管理员可维护') }}</template>
        </span>
      </div>
    </el-card>

    <!-- 新增 / 编辑 -->
    <el-dialog
      v-model="dialogVisible"
      :title="editing ? $t('编辑字典项') : $t('新增字典项')"
      width="520px"
      :close-on-click-modal="false"
      @closed="resetForm"
    >
      <el-form ref="formRef" :model="form" :rules="rules" label-width="120px">
        <el-form-item v-if="isExpenseType" :label="$t('支出类别')" prop="parent_value">
          <el-select v-model="form.parent_value" :placeholder="$t('请选择支出类别')" filterable style="width: 100%">
            <el-option v-for="c in categoryOptions" :key="c.item_value" :label="itemLabelText(c)" :value="c.item_value" />
          </el-select>
        </el-form-item>
        <el-form-item :label="$t('显示名（中文）')" prop="item_label">
          <el-input v-model="form.item_label" maxlength="100" />
        </el-form-item>
        <el-form-item :label="$t('英文')">
          <el-input v-model="form.item_label_en" maxlength="100" :placeholder="$t('留空时使用中文显示名')" />
        </el-form-item>
        <el-form-item :label="$t('印尼文')">
          <el-input v-model="form.item_label_id" maxlength="100" :placeholder="$t('留空时使用中文显示名')" />
        </el-form-item>
        <el-form-item v-if="!isEquipmentType" :label="$t('存储值')" prop="item_value">
          <el-input v-model="form.item_value" maxlength="100" :disabled="valueLocked" :placeholder="$t('留空则与显示名相同')" />
          <div v-if="valueLocked" class="form-tip">{{ $t('该存储值被业务逻辑使用，不能修改') }}</div>
        </el-form-item>
        <el-form-item :label="$t('排序')">
          <el-input-number v-model="form.sort_order" :min="0" :max="9999" controls-position="right" style="width: 140px" />
          <span class="form-tip inline">{{ $t('数字越小越靠前') }}</span>
        </el-form-item>
        <el-form-item :label="$t('状态')">
          <el-switch v-model="form.enabled" :active-text="$t('启用')" :inactive-text="$t('停用')" />
        </el-form-item>
        <el-form-item :label="$t('备注')">
          <el-input v-model="form.remark" type="textarea" :rows="2" maxlength="200" show-word-limit />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="dialogVisible = false">{{ $t('取消') }}</el-button>
        <el-button type="primary" :loading="saving" @click="submit">{{ $t('保存') }}</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import AdaptiveTable from '../components/AdaptiveTable.vue'
import { ref, reactive, computed, onMounted } from 'vue'
import { useI18n } from 'vue-i18n'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Search, Plus, Lock } from '@element-plus/icons-vue'
import type { FormInstance, FormRules } from 'element-plus'
import { dictApi } from '../api'
import { useUserStore } from '../stores/user'
import { loadDictTexts } from '../utils/dictText'

const { t, locale } = useI18n()
const userStore = useUserStore()
const isAdmin = computed(() => userStore.userInfo?.role === 'admin')

const types = ref<any[]>([])
const items = ref<any[]>([])
const activeType = ref('')
const keyword = ref('')
const loading = ref(false)
const togglingId = ref<number | null>(null)

const currentType = computed(() => types.value.find(t => t.type_code === activeType.value) || null)
const isEquipmentType = computed(() => activeType.value === 'equipment_type')
const isExpenseType = computed(() => activeType.value === 'expense_type')

// 费用类型的归属类别选项（支出类别字典项）
const categoryOptions = ref<any[]>([])
function parentLabel(parentValue: string): string {
  if (!parentValue) return '-'
  const hit = categoryOptions.value.find(c => c.item_value === parentValue)
  return hit ? itemLabelText(hit) : parentValue
}

// 类型名称 / 说明按当前语言显示（字典维护的三语取自数据库，缺失时回退中文）
const lang = computed(() => String(locale.value))
function typeLabel(type: any): string {
  if (!type) return ''
  if (lang.value === 'en') return type.type_name_en || type.type_name
  if (lang.value === 'id') return type.type_name_id || type.type_name
  return type.type_name
}
function typeDesc(type: any): string {
  if (!type?.description) return ''
  if (lang.value === 'en') return type.description_en || type.description
  if (lang.value === 'id') return type.description_id || type.description
  return type.description
}
function itemLabelText(row: any): string {
  if (!row) return ''
  if (lang.value === 'en') return row.item_label_en || row.item_label
  if (lang.value === 'id') return row.item_label_id || row.item_label
  return row.item_label
}

const filteredItems = computed(() => {
  const kw = keyword.value.trim().toLowerCase()
  if (!kw) return items.value
  return items.value.filter(i =>
    String(i.item_label || '').toLowerCase().includes(kw) ||
    String(i.item_label_en || '').toLowerCase().includes(kw) ||
    String(i.item_label_id || '').toLowerCase().includes(kw) ||
    String(i.item_value || '').toLowerCase().includes(kw) ||
    String(i.remark || '').toLowerCase().includes(kw)
  )
})

// ---------- 数据加载 ----------
async function loadTypes() {
  const res: any = await dictApi.getTypes()
  types.value = res.data || []
  if (!activeType.value && types.value.length) {
    activeType.value = types.value[0].type_code
  }
}

async function loadItems() {
  if (!activeType.value) return
  loading.value = true
  try {
    const res: any = await dictApi.getItems(activeType.value)
    items.value = res.data || []
    if (isExpenseType.value) {
      const catRes: any = await dictApi.getItems('expense_category')
      categoryOptions.value = catRes.data || []
    }
    syncCount()
  } finally {
    loading.value = false
  }
}

/** 条目数量同步到左侧类型列表 */
function syncCount() {
  const cur = types.value.find(t => t.type_code === activeType.value)
  if (cur) cur.item_count = items.value.length
}

async function selectType(code: string) {
  if (code === activeType.value) return
  activeType.value = code
  keyword.value = ''
  await loadItems()
}

onMounted(async () => {
  try {
    await loadTypes()
    await loadItems()
  } catch (e: any) {
    ElMessage.error(e.response?.data?.error || t('加载失败'))
  }
})

// ---------- 新增 / 编辑 ----------
const dialogVisible = ref(false)
const saving = ref(false)
const editing = ref<any>(null)
const formRef = ref<FormInstance>()

const emptyForm = () => ({
  item_label: '',
  item_label_en: '',
  item_label_id: '',
  item_value: '',
  parent_value: '',
  sort_order: 100,
  enabled: true,
  remark: ''
})
const form = reactive<any>(emptyForm())

const valueLocked = computed(() => !!editing.value?.is_locked)

const rules = computed<FormRules>(() => ({
  item_label: [{ required: true, message: t('请输入显示名'), trigger: 'blur' }],
  ...(isExpenseType.value ? { parent_value: [{ required: true, message: t('请选择支出类别'), trigger: 'change' }] } : {})
}))

function resetForm() {
  editing.value = null
  Object.assign(form, emptyForm())
  formRef.value?.clearValidate()
}

function openCreate() {
  if (!activeType.value) return ElMessage.warning(t('请先选择字典类型'))
  resetForm()
  // 默认排序接在当前最大排序后面 +1（列表按排序升序，即排在当前条目之后）
  const maxSort = items.value.reduce((m, i) => Math.max(m, Number(i.sort_order) || 0), 0)
  form.sort_order = maxSort + 1
  dialogVisible.value = true
}

function openEdit(row: any) {
  resetForm()
  editing.value = row
  Object.assign(form, {
    item_label: row.item_label,
    item_label_en: row.item_label_en || '',
    item_label_id: row.item_label_id || '',
    item_value: row.item_value,
    parent_value: row.parent_value || '',
    sort_order: Number(row.sort_order) || 0,
    enabled: !!row.enabled,
    remark: row.remark || ''
  })
  dialogVisible.value = true
}

async function submit() {
  const ok = await formRef.value?.validate().catch(() => false)
  if (!ok) return
  saving.value = true
  try {
    const payload: any = {
      item_label: form.item_label.trim(),
      item_label_en: form.item_label_en.trim(),
      item_label_id: form.item_label_id.trim(),
      sort_order: form.sort_order,
      enabled: form.enabled,
      remark: form.remark
    }
    if (!isEquipmentType.value) payload.item_value = form.item_value.trim()
    if (isExpenseType.value) payload.parent_value = form.parent_value

    if (editing.value) {
      await dictApi.updateItem(activeType.value, editing.value.id, payload)
      ElMessage.success(t('已保存'))
    } else {
      await dictApi.createItem(activeType.value, payload)
      ElMessage.success(t('已新增'))
    }
    dialogVisible.value = false
    await loadItems()
    // 三种语言显示名可能变化，刷新全局字典译文
    loadDictTexts(true)
  } catch (e: any) {
    ElMessage.error(e.response?.data?.error || t('保存失败'))
  } finally {
    saving.value = false
  }
}

// ---------- 启停 / 删除 ----------
async function toggleEnabled(row: any, value: any) {
  togglingId.value = row.id
  try {
    await dictApi.updateItem(activeType.value, row.id, { enabled: !!value })
    row.enabled = !!value
    ElMessage.success(value ? t('已启用') : t('已停用'))
  } catch (e: any) {
    ElMessage.error(e.response?.data?.error || t('操作失败'))
  } finally {
    togglingId.value = null
  }
}

async function handleDelete(row: any) {
  try {
    await ElMessageBox.confirm(
      t('确定删除「{name}」吗？删除后原有数据将无法显示该选项。', { name: itemLabelText(row) }),
      t('删除确认'),
      { type: 'warning', confirmButtonText: t('确定'), cancelButtonText: t('取消') }
    )
  } catch {
    return
  }
  try {
    await dictApi.deleteItem(activeType.value, row.id)
    ElMessage.success(t('已删除'))
    await loadItems()
  } catch (e: any) {
    ElMessage.error(e.response?.data?.error || t('删除失败'))
  }
}
</script>

<style scoped>
.dicts {
  display: flex;
  gap: 12px;
  align-items: flex-start;
}

.type-card {
  width: 220px;
  flex-shrink: 0;
}

.type-list {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.type-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 10px;
  border-radius: 4px;
  cursor: pointer;
  font-size: 14px;
  color: #303133;
  transition: background-color 0.2s;
}

.type-item:hover {
  background-color: #f5f7fa;
}

.type-item.active {
  background-color: #ecf5ff;
  color: #409eff;
  font-weight: 600;
}

.type-count {
  font-size: 12px;
  color: #909399;
}

.type-item.active .type-count {
  color: #409eff;
}

.items-card {
  flex: 1;
  min-width: 0;
}

.card-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.card-title {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.sub-text {
  font-size: 12px;
  color: #909399;
  font-weight: normal;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.actions {
  display: flex;
  gap: 8px;
  flex-shrink: 0;
}

.compact-table :deep(.el-table__cell) {
  padding: 4px 0;
}

.compact-table :deep(.cell) {
  line-height: 20px;
}

.lock-icon {
  margin-left: 4px;
  color: #e6a23c;
  vertical-align: -2px;
}

.table-footer {
  margin-top: 10px;
  text-align: right;
}

.form-tip {
  font-size: 12px;
  color: #909399;
  line-height: 18px;
}

.form-tip.inline {
  margin-left: 8px;
}
</style>
