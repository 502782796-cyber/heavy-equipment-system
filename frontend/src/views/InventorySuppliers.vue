<template>
  <div class="inventory-page">
    <!-- 筛选栏 -->
    <el-card class="filter-card" shadow="hover">
      <el-form :inline="true" :model="filters" class="filter-form">
        <el-form-item :label="$t('关键词')">
          <el-input v-model="filters.keyword" :placeholder="$t('编号名称联系人电话')" clearable @keyup.enter="handleSearch" />
        </el-form-item>

        <el-form-item :label="$t('状态')">
          <el-select v-model="filters.status" :placeholder="$t('全部')" clearable>
            <el-option :label="$t('启用')" value="active" />
            <el-option :label="$t('停用')" value="inactive" />
          </el-select>
        </el-form-item>

        <el-form-item class="button-group">
          <el-button type="primary" @click="handleSearch" :loading="loading" :icon="Search">{{ $t('查询') }}</el-button>
          <el-button @click="resetFilters" :icon="Refresh">{{ $t('重置') }}</el-button>
        </el-form-item>
      </el-form>
      <el-button type="primary" class="add-btn" :icon="Plus" @click="openCreateDialog">{{ $t('新增供应商') }}</el-button>
    </el-card>

    <!-- 供应商列表 -->
    <el-card class="table-card" shadow="hover">
      <AdaptiveTable border
        :data="list"
        stripe
        v-loading="loading"
        style="width: 100%"
        :header-cell-style="{ background: '#f5f7fa', color: '#606266', fontWeight: '600' }"
      >
        <el-table-column prop="supplier_no" :label="$t('供应商编号')" width="150" show-overflow-tooltip />
        <el-table-column prop="supplier_name" :label="$t('供应商名称')" min-width="200" show-overflow-tooltip />
        <el-table-column prop="contact_person" :label="$t('联系人')" width="120" show-overflow-tooltip>
          <template #default="{ row }">{{ row.contact_person || '-' }}</template>
        </el-table-column>
        <el-table-column prop="phone" :label="$t('联系电话')" width="150">
          <template #default="{ row }">{{ row.phone || '-' }}</template>
        </el-table-column>
        <el-table-column prop="email" :label="$t('邮箱')" min-width="170" show-overflow-tooltip>
          <template #default="{ row }">{{ row.email || '-' }}</template>
        </el-table-column>
        <el-table-column prop="wa_wechat" :label="$t('WA/Wechat')" width="140" show-overflow-tooltip>
          <template #default="{ row }">{{ row.wa_wechat || '-' }}</template>
        </el-table-column>
        <el-table-column prop="address" :label="$t('地址')" min-width="200" show-overflow-tooltip>
          <template #default="{ row }">{{ row.address || '-' }}</template>
        </el-table-column>
        <el-table-column prop="remark" :label="$t('备注')" min-width="150" show-overflow-tooltip>
          <template #default="{ row }">{{ row.remark || '-' }}</template>
        </el-table-column>
        <el-table-column prop="status" width="80" align="center">
          <template #header>
            {{ $t('状态') }}<HelpTip :content="$t('停用后该供应商不再出现在入库单的供应商下拉中，历史入库单仍保留供应商名称')" />
          </template>
          <template #default="{ row }">
            <el-tag :type="row.status === 'active' ? 'success' : 'info'" size="small" effect="plain">
              {{ row.status === 'active' ? $t('启用') : $t('停用') }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column :label="$t('操作')" width="200" fixed="right" align="center">
          <template #default="{ row }">
            <el-button type="primary" link size="small" @click="openEditDialog(row)">{{ $t('编辑') }}</el-button>
            <el-button
              v-if="row.status === 'active'"
              type="danger" link size="small" @click="toggleStatus(row, 'inactive')">{{ $t('停用') }}
            </el-button>
            <el-button
              v-else
              type="success" link size="small" @click="toggleStatus(row, 'active')">{{ $t('启用') }}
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

      <el-empty v-if="list.length === 0 && !loading" :description="$t('暂无供应商档案')" :image-size="200" />
    </el-card>

    <!-- 新增/编辑供应商 -->
    <el-dialog
      v-model="formDialogVisible"
      :title="isEditMode ? $t('编辑供应商') : $t('新增供应商')"
      width="640px"
      :close-on-click-modal="false"
      class="form-dialog"
    >
      <el-form :model="formData" :rules="formRules" ref="formRef" label-width="110px">
        <el-form-item prop="supplier_no">
          <template #label>
            {{ $t('供应商编号') }}<HelpTip :content="$t('留空时自动生成：GYS + 日期 + 4 位随机数')" />
          </template>
          <el-input v-model="formData.supplier_no" :placeholder="$t('留空自动生成')" :disabled="isEditMode" />
        </el-form-item>

        <el-form-item :label="$t('供应商名称')" prop="supplier_name">
          <el-input v-model="formData.supplier_name" :placeholder="$t('请输入供应商名称')" />
        </el-form-item>

        <el-row :gutter="20">
          <el-col :span="12">
            <el-form-item :label="$t('联系人')" prop="contact_person">
              <el-input v-model="formData.contact_person" :placeholder="$t('请输入联系人')" />
            </el-form-item>
          </el-col>
          <el-col :span="12">
            <el-form-item :label="$t('联系电话')" prop="phone">
              <el-input v-model="formData.phone" :placeholder="$t('请输入联系电话')" />
            </el-form-item>
          </el-col>
        </el-row>

        <el-row :gutter="20">
          <el-col :span="12">
            <el-form-item :label="$t('邮箱')" prop="email">
              <el-input v-model="formData.email" :placeholder="$t('请输入邮箱')" />
            </el-form-item>
          </el-col>
          <el-col :span="12">
            <el-form-item :label="$t('WA/Wechat')" prop="wa_wechat">
              <el-input v-model="formData.wa_wechat" :placeholder="$t('请输入WA或Wechat账号')" />
            </el-form-item>
          </el-col>
        </el-row>

        <el-form-item :label="$t('地址')" prop="address">
          <el-input v-model="formData.address" :placeholder="$t('请输入地址')" />
        </el-form-item>

        <el-form-item :label="$t('备注')" prop="remark">
          <el-input v-model="formData.remark" type="textarea" :rows="2" :placeholder="$t('请输入备注信息')" />
        </el-form-item>

        <el-form-item :label="$t('状态')" prop="status">
          <el-radio-group v-model="formData.status">
            <el-radio value="active">{{ $t('启用') }}</el-radio>
            <el-radio value="inactive">{{ $t('停用') }}</el-radio>
          </el-radio-group>
        </el-form-item>
      </el-form>

      <template #footer>
        <el-button @click="formDialogVisible = false">{{ $t('取消') }}</el-button>
        <el-button type="primary" @click="submitForm" :loading="submitting">{{ $t('确定') }}</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import AdaptiveTable from '../components/AdaptiveTable.vue'
import { useI18n } from 'vue-i18n'
const { t } = useI18n()
import { ref, onMounted } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { inventoryApi } from '../api'
import HelpTip from '../components/HelpTip.vue'
import { Plus, Search, Refresh } from '@element-plus/icons-vue'
import type { FormInstance, FormRules } from 'element-plus'

const loading = ref(false)
const list = ref<any[]>([])
const total = ref(0)
const currentPage = ref(1)
const pageSize = ref(20)

const filters = ref({ keyword: '', status: '' })

const formDialogVisible = ref(false)
const isEditMode = ref(false)
const submitting = ref(false)
const formRef = ref<FormInstance>()

function emptyForm() {
  return {
    id: null as number | null,
    supplier_no: '',
    supplier_name: '',
    contact_person: '',
    phone: '',
    email: '',
    wa_wechat: '',
    address: '',
    remark: '',
    status: 'active'
  }
}

const formData = ref(emptyForm())

const formRules: FormRules = {
  supplier_name: [{ required: true, message: t('请输入供应商名称'), trigger: 'blur' }],
  email: [{ type: 'email', message: t('邮箱格式不正确'), trigger: 'blur' }]
}

async function loadData() {
  loading.value = true
  try {
    const params: any = { page: currentPage.value, page_size: pageSize.value }
    if (filters.value.keyword) params.keyword = filters.value.keyword
    if (filters.value.status) params.status = filters.value.status

    const res: any = await inventoryApi.getSuppliers(params)
    list.value = res.data || []
    total.value = res.total || 0
  } catch (e: any) {
    console.error('加载供应商列表失败:', e)
    ElMessage.error(t('加载供应商列表失败'))
  } finally {
    loading.value = false
  }
}

function handleSearch() {
  currentPage.value = 1
  loadData()
}

function resetFilters() {
  filters.value = { keyword: '', status: '' }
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
  isEditMode.value = true
  formData.value = {
    id: row.id,
    supplier_no: row.supplier_no || '',
    supplier_name: row.supplier_name || '',
    contact_person: row.contact_person || '',
    phone: row.phone || '',
    email: row.email || '',
    wa_wechat: row.wa_wechat || '',
    address: row.address || '',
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
        await inventoryApi.updateSupplier(payload.id, payload)
        ElMessage.success(t('供应商更新成功'))
      } else {
        await inventoryApi.createSupplier(payload)
        ElMessage.success(t('供应商创建成功'))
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

async function toggleStatus(row: any, status: string) {
  const action = status === 'inactive' ? t('停用') : t('启用')
  try {
    await ElMessageBox.confirm(
      t('确定要{action}供应商「{name}」吗？', { action, name: row.supplier_name }),
      t('提示'),
      { type: 'warning' }
    )
  } catch {
    return
  }
  try {
    await inventoryApi.updateSupplier(row.id, { ...row, status })
    ElMessage.success(t('操作成功'))
    await loadData()
  } catch (e: any) {
    ElMessage.error(e?.response?.data?.error || t('操作失败'))
  }
}

onMounted(loadData)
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

.table-card :deep(.el-card__body) {
  padding: 16px;
}

.pagination-container {
  margin-top: 20px;
  display: flex;
  justify-content: flex-end;
}

.form-dialog :deep(.el-dialog__body) {
  padding: 24px 32px 8px;
}
</style>
