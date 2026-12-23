<template>
  <div class="usage">
    <el-card>
      <div class="toolbar">
        <el-form :inline="true">
          <el-form-item :label="$t('状态')">
            <el-select v-model="filters.usage_status" :placeholder="$t('全部')" clearable style="width: 180px" @change="loadData">
              <el-option :label="$t('使用中')" value="using" />
              <el-option :label="$t('已完成')" value="completed" />
            </el-select>
          </el-form-item>
          <el-form-item>
            <el-button type="primary" @click="showCheckinDialog = true"><el-icon><VideoPlay /></el-icon>{{ $t('设备签到') }}</el-button>
          </el-form-item>
        </el-form>
      </div>

      <AdaptiveTable border :data="paginatedList" v-loading="loading" stripe>
        <el-table-column prop="usage_id" :label="$t('使用 ID')" width="150" />
        <el-table-column prop="equipment_name" :label="$t('设备名称')" />
        <el-table-column prop="project_name" :label="$t('项目')" />
        <el-table-column prop="primary_operator" :label="$t('操作员')" />
        <el-table-column prop="checkin_time" :label="$t('签到时间')" width="160" />
        <el-table-column prop="checkout_time" :label="$t('签退时间')" width="160" />
        <el-table-column prop="actual_hours" :label="$t('使用时长 (小时)')" width="100" />
        <el-table-column :label="$t('状态')" width="100">
          <template #default="{ row }">
            <el-tag :type="row.usage_status === 'using' ? 'primary' : 'success'">
              {{ row.usage_status === 'using' ? $t('使用中') : $t('已完成') }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column :label="$t('操作')" width="150" align="center" fixed="right">
          <template #default="{ row }">
            <el-button v-if="row.usage_status === 'using'" link type="warning" @click="handleCheckout(row)">{{ $t('签退') }}</el-button>
          </template>
        </el-table-column>
      </AdaptiveTable>

      <!-- 分页器 -->
      <div class="pagination-container">
        <el-pagination
          v-model:current-page="currentPage"
          v-model:page-size="pageSize"
          layout="prev, pager, next, total"
          :total="total"
          @current-change="handlePageChange"
          background
        />
      </div>
    </el-card>

    <!-- 签到对话框 -->
    <el-dialog v-model="showCheckinDialog" :title="$t('设备签到')" width="500px">
      <el-form :model="checkinForm" label-width="100px">
        <el-form-item :label="$t('设备')" required>
          <el-select v-model="checkinForm.equipment_id" :placeholder="$t('选择设备')" style="width: 100%">
            <el-option v-for="item in idleEquipment" :key="item.id" :label="item.equipment_name" :value="item.id" />
          </el-select>
        </el-form-item>
        <el-form-item :label="$t('项目')" required>
          <el-select v-model="checkinForm.project_id" :placeholder="$t('选择项目')" style="width: 100%">
            <el-option v-for="item in projects" :key="item.id" :label="item.project_name" :value="item.id" />
          </el-select>
        </el-form-item>
        <el-form-item :label="$t('操作员')" required>
          <el-select v-model="checkinForm.primary_operator_id" :placeholder="$t('选择操作员')" style="width: 100%">
            <el-option v-for="item in operators" :key="item.id" :label="item.name" :value="item.id" />
          </el-select>
        </el-form-item>
        <el-form-item :label="$t('开始位置')">
          <el-input v-model="checkinForm.start_location" />
        </el-form-item>
        <el-form-item :label="$t('备注')">
          <el-input v-model="checkinForm.notes" type="textarea" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="showCheckinDialog = false">{{ $t('取消') }}</el-button>
        <el-button type="primary" @click="handleCheckin">{{ $t('确定') }}</el-button>
      </template>
    </el-dialog>

    <!-- 签退对话框 -->
    <el-dialog v-model="showCheckoutDialog" :title="$t('设备签退')" width="500px">
      <el-form :model="checkoutForm" label-width="100px">
        <el-form-item :label="$t('结束位置')">
          <el-input v-model="checkoutForm.end_location" />
        </el-form-item>
        <el-form-item :label="$t('燃油消耗 (L)')">
          <el-input-number v-model="checkoutForm.fuel_consumption" :precision="2" style="width: 100%" />
        </el-form-item>
        <el-form-item :label="$t('备注')">
          <el-input v-model="checkoutForm.notes" type="textarea" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="showCheckoutDialog = false">{{ $t('取消') }}</el-button>
        <el-button type="primary" @click="confirmCheckout">{{ $t('确定') }}</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import AdaptiveTable from '../components/AdaptiveTable.vue'
import { useI18n } from 'vue-i18n'
const { t } = useI18n()
import { ref, reactive, computed, onMounted } from 'vue'
import { ElMessage } from 'element-plus'
import { usageApi, equipmentApi, projectApi, personnelApi } from '../api'

const loading = ref(false)
const rawList = ref([]) // 原始数据列表
const total = ref(0) // 总记录数

// 分页相关 - 固定每页 10 条
const currentPage = ref(1)
const pageSize = ref(10)

// 计算当前页的数据
const paginatedList = computed(() => {
  const start = (currentPage.value - 1) * pageSize.value
  const end = start + pageSize.value
  return rawList.value.slice(start, end)
})

const idleEquipment = ref([])
const projects = ref([])
const operators = ref([])

const showCheckinDialog = ref(false)
const showCheckoutDialog = ref(false)
const currentUsage = ref<any>(null)

const filters = reactive({ 
  usage_status: null,
  page: 1,
  page_size: 10
})

const checkinForm = reactive({
  equipment_id: null,
  project_id: null,
  primary_operator_id: null,
  secondary_operator_id: null,
  start_location: '',
  notes: ''
})

const checkoutForm = reactive({
  end_location: '',
  fuel_consumption: 0,
  notes: ''
})

const loadData = async () => {
  loading.value = true
  try {
    // 更新分页参数
    filters.page = currentPage.value
    filters.page_size = pageSize.value
    
    const res: any = await usageApi.getList(filters)
    rawList.value = res.data || []
    total.value = res.total || res.count || rawList.value.length
  } catch (e) {
    ElMessage.error(t('加载失败'))
  } finally {
    loading.value = false
  }
}

const loadOptions = async () => {
  try {
    const [eqRes, projRes, perRes] = await Promise.all([
      equipmentApi.getList({ status: 1 }),
      projectApi.getList({ status: 1 }),
      personnelApi.getList({})
    ])
    idleEquipment.value = eqRes.data || []
    projects.value = projRes.data || []
    operators.value = (perRes.data || []).filter(p => p.position.includes('操作员'))
  } catch (e) {
    console.error('加载选项失败', e)
  }
}

const handlePageChange = (page: number) => {
  currentPage.value = page
  loadData()
}

const handleCheckin = async () => {
  try {
    await usageApi.checkin(checkinForm)
    ElMessage.success(t('签到成功'))
    showCheckinDialog.value = false
    loadData()
    loadOptions()
  } catch (e: any) {
    ElMessage.error(e.response?.data?.error || t('签到失败'))
  }
}

const handleCheckout = (row: any) => {
  currentUsage.value = row
  showCheckoutDialog.value = true
}

const confirmCheckout = async () => {
  try {
    await usageApi.checkout({
      usage_id: currentUsage.value.usage_id,
      ...checkoutForm
    })
    ElMessage.success(t('签退成功'))
    showCheckoutDialog.value = false
    loadData()
  } catch (e: any) {
    ElMessage.error(e.response?.data?.error || t('签退失败'))
  }
}

onMounted(() => {
  loadData()
  loadOptions()
})
</script>

<style scoped>
.usage {
  padding: 16px;
}

.toolbar {
  margin-bottom: 20px;
}

.toolbar :deep(.el-form-item) {
  margin-bottom: 0;
  margin-right: 20px;
}

.toolbar :deep(.el-select) {
  width: 180px;
}

.toolbar :deep(.el-button) {
  margin-left: 10px;
}

/* 分页器样式 */
.pagination-container {
  margin-top: 20px;
  display: flex;
  justify-content: flex-end;
  padding: 10px 0;
}
</style>
