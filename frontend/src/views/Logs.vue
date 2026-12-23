<template>
  <div class="logs">
    <el-card>
      <!-- 筛选工具栏 -->
      <div class="toolbar">
        <el-form :inline="true">
          <el-form-item :label="$t('操作类型')">
            <el-select v-model="filters.operation_type" :placeholder="$t('全部')" clearable style="width: 120px" @change="loadData">
              <el-option :label="$t('创建')" value="create" />
              <el-option :label="$t('更新')" value="update" />
              <el-option :label="$t('删除')" value="delete" />
            </el-select>
          </el-form-item>
          <el-form-item :label="$t('操作表')">
            <el-select v-model="filters.table_name" :placeholder="$t('全部')" clearable style="width: 120px" @change="loadData">
              <el-option :label="$t('设备')" value="equipment" />
              <el-option :label="$t('项目')" value="project" />
              <el-option :label="$t('人员')" value="personnel" />
              <el-option :label="$t('使用记录')" value="equipment_usage" />
              <el-option :label="$t('合同')" value="contract" />
              <el-option :label="$t('费用')" value="cost" />
              <el-option :label="$t('定时任务')" value="scheduled_tasks" />
            </el-select>
          </el-form-item>
          <el-form-item :label="$t('用户名')">
            <el-input v-model="filters.username" :placeholder="$t('搜索用户名')" style="width: 150px" @keyup.enter="loadData" />
          </el-form-item>
          <el-form-item :label="$t('时间范围')">
            <el-date-picker
              v-model="dateRange"
              type="daterange"
              :range-separator="$t('至')"
              :start-placeholder="$t('开始日期')"
              :end-placeholder="$t('结束日期')"
              @change="onDateChange"
            />
          </el-form-item>
          <el-form-item>
            <el-button type="primary" @click="loadData"><el-icon><Search /></el-icon>{{ $t('查询') }}</el-button>
            <el-button type="success" @click="resetFilters"><el-icon><Refresh /></el-icon>{{ $t('重置') }}</el-button>
          </el-form-item>
        </el-form>
      </div>

      <!-- 统计卡片 -->
      <el-row :gutter="12" style="margin-bottom: 10px">
        <el-col :span="6">
          <el-card shadow="hover" class="stat-card">
            <div class="stat-item">
              <div class="stat-value" style="color: #409EFF">{{ stats.total || 0 }}</div>
              <div class="stat-label">{{ $t('总操作数') }}</div>
            </div>
          </el-card>
        </el-col>
        <el-col :span="6">
          <el-card shadow="hover" class="stat-card">
            <div class="stat-item">
              <div class="stat-value" style="color: #67C23A">{{ stats.today_create || 0 }}</div>
              <div class="stat-label">{{ $t('今日创建') }}</div>
            </div>
          </el-card>
        </el-col>
        <el-col :span="6">
          <el-card shadow="hover" class="stat-card">
            <div class="stat-item">
              <div class="stat-value" style="color: #E6A23C">{{ stats.today_update || 0 }}</div>
              <div class="stat-label">{{ $t('今日更新') }}</div>
            </div>
          </el-card>
        </el-col>
        <el-col :span="6">
          <el-card shadow="hover" class="stat-card">
            <div class="stat-item">
              <div class="stat-value" style="color: #F56C6C">{{ stats.today_delete || 0 }}</div>
              <div class="stat-label">{{ $t('今日删除') }}</div>
            </div>
          </el-card>
        </el-col>
      </el-row>

      <!-- 日志列表 -->
      <AdaptiveTable border :data="logList" v-loading="loading" stripe show-overflow-tooltip>
        <el-table-column prop="id" label="ID" width="100" />
        <el-table-column prop="username" :label="$t('操作用户')" min-width="120" />
        <el-table-column :label="$t('操作类型')" width="120">
          <template #default="{ row }">
            <el-tag :type="getOperationType(row.operation_type)" size="small">
              {{ getOperationLabel(row.operation_type) }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column :label="$t('操作表')" min-width="120">
          <template #default="{ row }">
            <span>{{ getTableName(row.table_name) }}</span>
          </template>
        </el-table-column>
        <el-table-column prop="record_id" :label="$t('记录 ID')" min-width="100" />
        <el-table-column prop="ip_address" :label="$t('IP 地址')" min-width="150" />
        <el-table-column prop="created_at" :label="$t('操作时间')" min-width="200">
          <template #default="{ row }">
            {{ dayjs(row.created_at).format('YYYY-MM-DD HH:mm:ss') }}
          </template>
        </el-table-column>
        <el-table-column :label="$t('操作')" width="100" align="center" fixed="right">
          <template #default="{ row }">
            <el-button link type="primary" @click="handleViewDetail(row)">{{ $t('详情') }}</el-button>
          </template>
        </el-table-column>
      </AdaptiveTable>

      <!-- 分页器 -->
      <div class="pagination-container">
        <el-pagination
          v-model:current-page="currentPage"
          v-model:page-size="pageSize"
          :page-sizes="[20, 30, 50, 100]"
          layout="sizes, prev, pager, next, total, jumper"
          :total="total"
          @size-change="handleSizeChange"
          @current-change="handleCurrentChange"
          background
        />
      </div>
    </el-card>

    <!-- 日志详情对话框 -->
    <el-dialog v-model="showDetailDialog" :title="$t('操作日志详情')" width="900px">
      <el-descriptions :column="1" border v-if="detailData">
        <el-descriptions-item :label="$t('操作 ID')">{{ detailData.id }}</el-descriptions-item>
        <el-descriptions-item :label="$t('操作用户')">{{ detailData.username }}</el-descriptions-item>
        <el-descriptions-item :label="$t('操作类型')">
          <el-tag :type="getOperationType(detailData.operation_type)">
            {{ getOperationLabel(detailData.operation_type) }}
          </el-tag>
        </el-descriptions-item>
        <el-descriptions-item :label="$t('操作表')">{{ getTableName(detailData.table_name) }}</el-descriptions-item>
        <el-descriptions-item :label="$t('记录 ID')">{{ detailData.record_id || '-' }}</el-descriptions-item>
        <el-descriptions-item :label="$t('IP 地址')">{{ detailData.ip_address || '-' }}</el-descriptions-item>
        <el-descriptions-item :label="$t('用户代理')">{{ detailData.user_agent || '-' }}</el-descriptions-item>
        <el-descriptions-item :label="$t('操作时间')">{{ dayjs(detailData.created_at).format('YYYY-MM-DD HH:mm:ss') }}</el-descriptions-item>
        <el-descriptions-item :label="$t('操作前数据')" v-if="detailData.old_data">
          <pre class="json-data">{{ JSON.stringify(JSON.parse(detailData.old_data), null, 2) }}</pre>
        </el-descriptions-item>
        <el-descriptions-item :label="$t('操作后数据')" v-if="detailData.new_data">
          <pre class="json-data">{{ JSON.stringify(JSON.parse(detailData.new_data), null, 2) }}</pre>
        </el-descriptions-item>
      </el-descriptions>
      <template #footer>
        <el-button @click="showDetailDialog = false">{{ $t('关闭') }}</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import AdaptiveTable from '../components/AdaptiveTable.vue'
import { useI18n } from 'vue-i18n'
const { t } = useI18n()
import { ref, computed, onMounted } from 'vue'
import dayjs from 'dayjs'
import { ElMessage } from 'element-plus'
import { Search, Refresh } from '@element-plus/icons-vue'
import axios from 'axios'

const logList = ref([])
const total = ref(0)
const loading = ref(false)
const showDetailDialog = ref(false)
const detailData = ref<any>(null)
const stats = ref({
  total: 0,
  today_create: 0,
  today_update: 0,
  today_delete: 0
})

const currentPage = ref(1)
const pageSize = ref(20)

const filters = ref({
  operation_type: undefined,
  table_name: undefined,
  username: undefined,
  start_date: undefined,
  end_date: undefined,
  page: 1,
  page_size: 20
})

const dateRange = ref<[Date, Date] | null>(null)

const onDateChange = (val: [Date, Date] | null) => {
  if (val && val.length === 2) {
    filters.value.start_date = dayjs(val[0]).format('YYYY-MM-DD')
    filters.value.end_date = dayjs(val[1]).format('YYYY-MM-DD 23:59:59')
  } else {
    filters.value.start_date = undefined
    filters.value.end_date = undefined
  }
  loadData()
}

const getOperationType = (type: string) => {
  const map: any = { 
    'create': 'success', 
    'update': 'warning', 
    'delete': 'danger' 
  }
  return map[type] || 'info'
}

const getOperationLabel = (type: string) => {
  const map: any = { 
    'create': t('创建'), 
    'update': t('更新'), 
    'delete': t('删除') 
  }
  return map[type] || type
}

const getTableName = (name: string) => {
  const map: any = { 
    'equipment': t('设备'),
    'project': t('项目'),
    'personnel': t('人员'),
    'equipment_usage': t('使用记录'),
    'contract': t('合同'),
    'cost': t('费用'),
    'equipment_types': t('设备类型'),
    'scheduled_tasks': t('定时任务')
  }
  return map[name] || name
}

const loadData = async () => {
  loading.value = true
  try {
    filters.value.page = currentPage.value
    filters.value.page_size = pageSize.value
    
    const token = localStorage.getItem('token')
    const res = await axios.get('/api/logs', {
      params: filters.value,
      headers: { Authorization: `Bearer ${token}` }
    })
    
    logList.value = res.data.data || []
    total.value = res.data.total || 0
    
    // 加载统计
    await loadStats()
  } catch (e: any) {
    console.error('加载日志失败', e)
    ElMessage.error(t('加载日志失败'))
  } finally {
    loading.value = false
  }
}

const loadStats = async () => {
  try {
    const token = localStorage.getItem('token')
    const res = await axios.get('/api/logs/stats/summary', {
      headers: { Authorization: `Bearer ${token}` }
    })
    
    const data = res.data.data
    const totalStats = data.total_stats || []
    const todayStats = data.today_stats || []
    
    stats.value.total = totalStats.reduce((sum: number, item: any) => sum + (item.count || 0), 0)
    stats.value.today_create = todayStats.find((s: any) => s.operation_type === 'create')?.count || 0
    stats.value.today_update = todayStats.find((s: any) => s.operation_type === 'update')?.count || 0
    stats.value.today_delete = todayStats.find((s: any) => s.operation_type === 'delete')?.count || 0
  } catch (e) {
    console.error('加载统计失败', e)
  }
}

const handleSizeChange = (val: number) => {
  pageSize.value = val
  currentPage.value = 1
  loadData()
}

const handleCurrentChange = (val: number) => {
  currentPage.value = val
  loadData()
}

const resetFilters = () => {
  filters.value = {
    operation_type: undefined,
    table_name: undefined,
    username: undefined,
    start_date: undefined,
    end_date: undefined,
    page: 1,
    page_size: pageSize.value
  }
  dateRange.value = null
  currentPage.value = 1
  loadData()
}

const handleViewDetail = async (row: any) => {
  try {
    const token = localStorage.getItem('token')
    const res = await axios.get(`/api/logs/${row.id}`, {
      headers: { Authorization: `Bearer ${token}` }
    })
    detailData.value = res.data.data
    showDetailDialog.value = true
  } catch (e: any) {
    ElMessage.error(t('加载日志详情失败'))
  }
}

onMounted(() => {
  loadData()
})
</script>

<style scoped>
.logs {
  padding: 16px;
}

.logs :deep(.el-card__body) {
  padding: 16px;
}

.toolbar {
  margin-bottom: 12px;
}

.toolbar :deep(.el-form-item) {
  margin-bottom: 0;
  margin-right: 20px;
}

.toolbar :deep(.el-button) {
  margin-left: 10px;
}

.stat-card :deep(.el-card__body) {
  padding: 8px 12px;
}

.stat-item {
  display: flex;
  align-items: baseline;
  justify-content: center;
  gap: 8px;
  line-height: 22px;
}

.stat-value {
  font-size: 22px;
  font-weight: bold;
}

.stat-label {
  font-size: 13px;
  color: #909399;
}

.pagination-container {
  margin-top: 12px;
  display: flex;
  justify-content: flex-end;
}

:deep(.el-table) {
  width: 100% !important;
}

:deep(.el-table__body-wrapper) {
  width: 100% !important;
}

:deep(.el-table__inner-wrapper) {
  width: 100% !important;
}

:deep(.el-table th),
:deep(.el-table td) {
  padding: 3px 4px;
}

:deep(.el-table .cell) {
  line-height: 20px;
}

.json-data {
  background: #f5f7fa;
  padding: 12px;
  border-radius: 4px;
  font-family: 'Courier New', monospace;
  font-size: 12px;
  max-height: 300px;
  overflow: auto;
  margin: 0;
}
</style>
