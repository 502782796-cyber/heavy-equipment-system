<template>
  <div class="customer-page">
    <!-- 回款总览 -->
    <el-card class="kpi-card" shadow="hover">
      <div class="kpi-row">
        <div class="kpi">
          <span class="kpi-label">{{ $t('客户数') }}</span>
          <span class="kpi-value num">{{ summary.customer_count }}</span>
        </div>
        <div class="kpi">
          <span class="kpi-label">{{ $t('应收金额') }}</span>
          <span class="kpi-value num">{{ fmt(summary.total_receivable) }}</span>
        </div>
        <div class="kpi">
          <span class="kpi-label">{{ $t('已回款') }}</span>
          <span class="kpi-value num is-success">{{ fmt(summary.total_received) }}</span>
        </div>
        <div class="kpi">
          <span class="kpi-label">{{ $t('未回款') }}</span>
          <span class="kpi-value num is-warning">{{ fmt(summary.total_outstanding) }}</span>
        </div>
        <div class="kpi">
          <span class="kpi-label">{{ $t('逾期金额') }}</span>
          <span class="kpi-value num is-danger">{{ fmt(summary.total_overdue) }}</span>
        </div>
        <div class="kpi">
          <span class="kpi-label">{{ $t('平均回款率') }}</span>
          <span class="kpi-value num">{{ summary.avg_collection_rate }}%</span>
        </div>
      </div>
    </el-card>

    <!-- 筛选栏 -->
    <el-card class="filter-card" shadow="hover">
      <el-form :inline="true" class="filter-form" @submit.prevent>
        <el-form-item :label="$t('客户名称')">
          <el-input
            v-model="filters.keyword"
            :placeholder="$t('客户名称/简称/联系人')"
            clearable
            style="width: 200px"
            @keyup.enter="handleSearch"
          />
        </el-form-item>
        <el-form-item :label="$t('状态')">
          <el-select v-model="filters.status" clearable style="width: 120px">
            <el-option :label="$t('全部')" value="" />
            <el-option :label="$t('合作中')" value="1" />
            <el-option :label="$t('已停用')" value="0" />
          </el-select>
        </el-form-item>
        <el-form-item :label="$t('星级')">
          <el-select v-model="filters.stars" style="width: 130px">
            <el-option :label="$t('全部')" value="all" />
            <el-option :label="$t('5 星')" value="5" />
            <el-option :label="$t('4 星')" value="4" />
            <el-option :label="$t('3 星')" value="3" />
            <el-option :label="$t('2 星')" value="2" />
            <el-option :label="$t('1 星')" value="1" />
            <el-option :label="$t('未评分')" value="none" />
          </el-select>
        </el-form-item>
        <el-form-item :label="$t('排序')">
          <el-select v-model="filters.sort" style="width: 150px">
            <el-option :label="$t('评分优先')" value="score" />
            <el-option :label="$t('应收金额')" value="receivable" />
            <el-option :label="$t('逾期金额')" value="overdue" />
            <el-option :label="$t('客户名称')" value="name" />
          </el-select>
        </el-form-item>
        <el-form-item class="button-group">
          <el-button type="primary" :icon="Search" @click="handleSearch">{{ $t('查询') }}</el-button>
          <el-button :icon="Refresh" @click="resetFilters">{{ $t('重置') }}</el-button>
          <el-button :icon="RefreshRight" :loading="syncing" @click="handleSync">{{ $t('同步客户') }}</el-button>
        </el-form-item>
      </el-form>
    </el-card>

    <!-- 客户表格 -->
    <el-card class="table-card" shadow="hover">
      <AdaptiveTable :data="rows" :cell-style="customerCellStyle" v-loading="loading" stripe border class="customer-table">
        <el-table-column :label="$t('客户名称')" min-width="180" fixed="left">
          <template #default="{ row }">
            <div class="name-cell">
              <span class="name-text">{{ row.customer_name }}</span>
              <span v-if="row.short_name" class="name-sub">{{ row.short_name }}</span>
            </div>
          </template>
        </el-table-column>
        <el-table-column :label="$t('关联项目')" width="80" align="center">
          <template #default="{ row }">
            <span class="num">{{ row.active_project_count }}/{{ row.project_count }}</span>
          </template>
        </el-table-column>
        <el-table-column :label="$t('应收金额 (Rp)')" width="112" align="right">
          <template #default="{ row }">{{ fmt(row.receivable) }}</template>
        </el-table-column>
        <el-table-column :label="$t('已回款 (Rp)')" width="112" align="right">
          <template #default="{ row }"><span class="is-success">{{ fmt(row.received) }}</span></template>
        </el-table-column>
        <el-table-column :label="$t('未回款 (Rp)')" width="112" align="right">
          <template #default="{ row }">
            <span :class="row.outstanding > 0 ? 'is-warning' : ''">{{ fmt(row.outstanding) }}</span>
          </template>
        </el-table-column>
        <el-table-column :label="$t('逾期金额 (Rp)')" width="140" align="right">
          <template #default="{ row }">
            <span :class="row.overdue_amount > 0 ? 'is-danger strong' : ''">{{ fmt(row.overdue_amount) }}</span>
          </template>
        </el-table-column>
        <el-table-column :label="$t('逾期笔数')" width="76" align="center">
          <template #default="{ row }">
            <span :class="row.overdue_count > 0 ? 'is-danger strong' : 'muted'">{{ row.overdue_count }}</span>
          </template>
        </el-table-column>
        <el-table-column :label="$t('最长逾期天数')" width="106" align="center">
          <template #default="{ row }">
            <span :class="row.max_overdue_days > 0 ? 'is-danger strong' : 'muted'">{{ row.max_overdue_days }}</span>
          </template>
        </el-table-column>
        <el-table-column :label="$t('回款率')" column-key="collectionRate" class-name="progress-col" width="93" align="center">
          <template #default="{ row }">{{ row.collection_rate }}%</template>
        </el-table-column>
        <el-table-column :label="$t('最终评级')" width="150" align="center">
          <template #default="{ row }">
            <div v-if="row.final_stars != null" class="rate-cell">
              <el-rate :model-value="row.final_stars" disabled size="small" />
              <el-tag v-if="row.rating_source === 'manual'" size="small" type="warning" effect="plain">{{ $t('人工') }}</el-tag>
              <el-tag v-else size="small" type="info" effect="plain">{{ $t('自动') }}</el-tag>
            </div>
            <span v-else class="muted">{{ $t('未评分') }}</span>
          </template>
        </el-table-column>
        <el-table-column :label="$t('状态')" width="93" align="center">
          <template #default="{ row }">
            <el-tag :type="row.status === 1 ? 'success' : 'info'" size="small" effect="plain">
              {{ row.status === 1 ? $t('合作中') : $t('已停用') }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column :label="$t('操作')" width="134" align="center" fixed="right">
          <template #default="{ row }">
            <el-button link type="primary" @click="openDetail(row)">{{ $t('详情') }}</el-button>
            <el-button link type="primary" @click="openEdit(row)">{{ $t('编辑档案') }}</el-button>
          </template>
        </el-table-column>
        <template #empty>
          <el-empty :description="$t('暂无客户数据')" />
        </template>
      </AdaptiveTable>
      <div class="pager">
        <el-pagination
          v-model:current-page="page"
          v-model:page-size="pageSize"
          :total="total"
          :page-sizes="[10, 20, 50, 100]"
          layout="total, sizes, prev, pager, next"
          @current-change="loadList"
          @size-change="handleSizeChange"
        />
      </div>
    </el-card>

    <!-- 详情弹窗 -->
    <el-dialog v-model="detailVisible" :title="$t('客户详情')" width="980px" top="5vh">
      <div v-if="detail" class="detail-body">
        <div class="detail-head">
          <div class="detail-name">
            <span class="name-text">{{ detail.customer_name }}</span>
            <span v-if="detail.short_name" class="name-sub">{{ detail.short_name }}</span>
          </div>
          <div class="detail-stars">
            <el-rate v-if="detail.final_stars != null" :model-value="detail.final_stars" disabled />
            <span v-else class="muted">{{ $t('未评分') }}</span>
            <el-tag v-if="detail.rating_source === 'manual'" size="small" type="warning" effect="plain">{{ $t('人工评分') }}</el-tag>
            <el-tag v-else-if="detail.rating_source === 'auto'" size="small" type="info" effect="plain">{{ $t('自动评分') }}</el-tag>
          </div>
        </div>

        <el-descriptions :column="3" border size="small" class="detail-desc">
          <el-descriptions-item :label="$t('联系人')">{{ detail.contact_person || '-' }}</el-descriptions-item>
          <el-descriptions-item :label="$t('联系电话')">{{ detail.contact_phone || '-' }}</el-descriptions-item>
          <el-descriptions-item :label="$t('邮箱')">{{ detail.email || '-' }}</el-descriptions-item>
          <el-descriptions-item :label="$t('地址')" :span="2">{{ detail.address || '-' }}</el-descriptions-item>
          <el-descriptions-item :label="$t('状态')">
            {{ detail.status === 1 ? $t('合作中') : $t('已停用') }}
          </el-descriptions-item>
          <el-descriptions-item :label="$t('关联项目')">{{ detail.active_project_count }}/{{ detail.project_count }}</el-descriptions-item>
          <el-descriptions-item :label="$t('应收金额 (Rp)')">{{ fmt(detail.receivable) }}</el-descriptions-item>
          <el-descriptions-item :label="$t('回款率')" class-name="progress-detail">
            <span :style="collectionStyle(detail.collection_rate)">{{ detail.collection_rate }}%</span>
          </el-descriptions-item>
          <el-descriptions-item :label="$t('评分备注')" :span="3">{{ detail.rating_note || '-' }}</el-descriptions-item>
        </el-descriptions>

        <!-- 评分构成 -->
        <div class="score-block">
          <div class="score-total">
            <span class="score-label">{{ $t('自动综合评分') }}</span>
            <span class="score-num num">{{ detail.auto_score != null ? detail.auto_score : '-' }}</span>
            <span class="score-scale">/ 100</span>
            <span class="score-updated">
              {{ $t('评分每月 1 日自动更新') }}
              <template v-if="detail.score_updated_at"> · {{ $t('更新于 {date}', { date: detail.score_updated_at }) }}</template>
            </span>
          </div>
          <div v-if="detail.score_breakdown" class="score-bars">
            <div class="score-bar">
              <span class="bar-label">{{ $t('回款率得分') }} (50)</span>
              <el-progress :percentage="Math.round((detail.score_breakdown.rate_score / 50) * 100)" :stroke-width="8" />
              <span class="bar-value num">{{ detail.score_breakdown.rate_score }}</span>
            </div>
            <div class="score-bar">
              <span class="bar-label">{{ $t('逾期控制得分') }} (30)</span>
              <el-progress
                :percentage="Math.round((detail.score_breakdown.overdue_score / 30) * 100)"
                :stroke-width="8"
                status="warning"
              />
              <span class="bar-value num">{{ detail.score_breakdown.overdue_score }}</span>
            </div>
            <div class="score-bar">
              <span class="bar-label">{{ $t('及时性得分') }} (20)</span>
              <el-progress
                :percentage="Math.round((detail.score_breakdown.on_time_score / 20) * 100)"
                :stroke-width="8"
                status="success"
              />
              <span class="bar-value num">{{ detail.score_breakdown.on_time_score }}</span>
            </div>
          </div>
          <div v-else class="muted">{{ $t('暂无收入记录，无法计算评分') }}</div>
        </div>

        <!-- 名下项目回款 -->
        <div class="detail-section">
          <div class="section-title">{{ $t('名下项目回款') }}</div>
          <AdaptiveTable stripe :data="detail.projects" :cell-style="customerCellStyle" size="small" border max-height="240">
            <el-table-column prop="project_no" :label="$t('项目编号')" width="130" />
            <el-table-column prop="project_name" :label="$t('项目名称')" min-width="180" show-overflow-tooltip />
            <el-table-column :label="$t('状态')" width="93" align="center">
              <template #default="{ row }">{{ statusText(row.status) }}</template>
            </el-table-column>
            <el-table-column :label="$t('应收金额 (Rp)')" width="130" align="right">
              <template #default="{ row }">{{ fmt(row.receivable) }}</template>
            </el-table-column>
            <el-table-column :label="$t('已回款 (Rp)')" width="130" align="right">
              <template #default="{ row }">{{ fmt(row.received) }}</template>
            </el-table-column>
            <el-table-column :label="$t('回款率')" column-key="collectionRate" class-name="progress-col" width="93" align="center">
              <template #default="{ row }">{{ row.collection_rate }}%</template>
            </el-table-column>
            <el-table-column :label="$t('逾期金额 (Rp)')" width="130" align="right">
              <template #default="{ row }">
                <span :class="row.overdue_amount > 0 ? 'is-danger' : ''">{{ fmt(row.overdue_amount) }}</span>
              </template>
            </el-table-column>
            <template #empty>
              <span class="muted">{{ $t('暂无项目') }}</span>
            </template>
          </AdaptiveTable>
        </div>

        <!-- 收入回款流水 -->
        <div class="detail-section">
          <div class="section-title">
            {{ $t('收入回款流水') }}
            <span class="section-sub">{{ $t('共 {n} 笔', { n: incomeTotal }) }}</span>
          </div>
          <AdaptiveTable stripe :data="incomes" size="small" border max-height="260" v-loading="incomeLoading">
            <el-table-column prop="income_id" :label="$t('收入编号')" width="130" />
            <el-table-column prop="project_name" :label="$t('项目名称')" min-width="150" show-overflow-tooltip />
            <el-table-column prop="income_category" :label="$t('收入类别')" width="110" />
            <el-table-column prop="income_date" :label="$t('收入日期')" width="110" align="center" />
            <el-table-column prop="payment_due_date" :label="$t('付款截止')" width="110" align="center">
              <template #default="{ row }">{{ row.payment_due_date || '-' }}</template>
            </el-table-column>
            <el-table-column :label="$t('金额 (Rp)')" width="130" align="right">
              <template #default="{ row }">{{ fmt(row.amount) }}</template>
            </el-table-column>
            <el-table-column :label="$t('回款金额 (Rp)')" width="130" align="right">
              <template #default="{ row }">{{ fmt(row.payment_amount) }}</template>
            </el-table-column>
            <el-table-column :label="$t('回款状态')" width="110" align="center">
              <template #default="{ row }">
                <el-tag :type="collectionTag(row.collection_status).type" size="small" effect="plain">
                  {{ collectionTag(row.collection_status).label }}
                </el-tag>
              </template>
            </el-table-column>
            <template #empty>
              <span class="muted">{{ $t('暂无收入记录') }}</span>
            </template>
          </AdaptiveTable>
          <div class="pager">
            <el-pagination
              v-model:current-page="incomePage"
              :page-size="incomePageSize"
              :total="incomeTotal"
              layout="total, prev, pager, next"
              small
              @current-change="loadIncomes"
            />
          </div>
        </div>
      </div>
      <template #footer>
        <el-button @click="detailVisible = false">{{ $t('关闭') }}</el-button>
        <el-button type="primary" @click="openEditFromDetail">{{ $t('编辑档案') }}</el-button>
      </template>
    </el-dialog>

    <!-- 编辑弹窗 -->
    <el-dialog v-model="editVisible" :title="$t('编辑客户档案')" width="640px" top="8vh">
      <el-form :model="editForm" label-width="110px">
        <el-form-item :label="$t('客户名称')">
          <el-input :model-value="editForm.customer_name" disabled />
        </el-form-item>
        <el-form-item :label="$t('客户简称')">
          <el-input v-model="editForm.short_name" maxlength="100" clearable />
        </el-form-item>
        <el-form-item :label="$t('联系人')">
          <el-input v-model="editForm.contact_person" maxlength="100" clearable />
        </el-form-item>
        <el-form-item :label="$t('联系电话')">
          <el-input v-model="editForm.contact_phone" maxlength="50" clearable />
        </el-form-item>
        <el-form-item :label="$t('邮箱')">
          <el-input v-model="editForm.email" maxlength="200" clearable />
        </el-form-item>
        <el-form-item :label="$t('地址')">
          <el-input v-model="editForm.address" maxlength="500" clearable />
        </el-form-item>
        <el-form-item :label="$t('人工评分')">
          <div class="rating-editor">
            <el-rate v-model="editForm.manual_rating" :max="5" :allow-half="false" />
            <el-button v-if="editForm.manual_rating" link type="primary" @click="editForm.manual_rating = null">
              {{ $t('清除人工评分') }}
            </el-button>
            <span class="rating-hint">
              {{ editForm.original_auto_score != null ? $t('自动评分 {n}', { n: editForm.original_auto_score }) : $t('暂无自动评分') }}
              · {{ $t('留空则采用自动评分') }}
            </span>
          </div>
        </el-form-item>
        <el-form-item :label="$t('评分备注')">
          <el-input v-model="editForm.rating_note" type="textarea" :rows="2" maxlength="500" show-word-limit />
        </el-form-item>
        <el-form-item :label="$t('状态')">
          <el-select v-model="editForm.status" style="width: 160px">
            <el-option :label="$t('合作中')" :value="1" />
            <el-option :label="$t('已停用')" :value="0" />
          </el-select>
        </el-form-item>
        <el-form-item :label="$t('备注')">
          <el-input v-model="editForm.remark" type="textarea" :rows="2" maxlength="500" show-word-limit />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="editVisible = false">{{ $t('取消') }}</el-button>
        <el-button type="primary" :loading="saving" @click="handleSave">{{ $t('保存') }}</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import AdaptiveTable from '../components/AdaptiveTable.vue'
import { progressCellStyle, type TableCellContext } from '../utils/table'
import { onMounted, reactive, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { ElMessage } from 'element-plus'
import { Search, Refresh, RefreshRight } from '@element-plus/icons-vue'
import { customerApi } from '../api'
import { formatMoneyShort } from '../utils/money'

const { t } = useI18n()

const loading = ref(false)
const syncing = ref(false)
const saving = ref(false)
const rows = ref<any[]>([])
const total = ref(0)
const page = ref(1)
const pageSize = ref(20)
const summary = ref<any>({
  customer_count: 0,
  total_receivable: 0,
  total_received: 0,
  total_outstanding: 0,
  total_overdue: 0,
  avg_collection_rate: 0
})

const filters = reactive({
  keyword: '',
  status: '',
  stars: 'all',
  sort: 'score'
})

// 详情
const detailVisible = ref(false)
const detail = ref<any>(null)
const incomes = ref<any[]>([])
const incomeTotal = ref(0)
const incomePage = ref(1)
const incomePageSize = 10
const incomeLoading = ref(false)

// 编辑
const editVisible = ref(false)
const editForm = reactive<any>({
  id: null,
  customer_name: '',
  short_name: '',
  contact_person: '',
  contact_phone: '',
  email: '',
  address: '',
  manual_rating: null,
  rating_note: '',
  status: 1,
  remark: '',
  original_auto_score: null
})

const fmt = (v: any) => `Rp ${formatMoneyShort(v)}`

const customerCellStyle = ({ row, column }: TableCellContext) => {
  if (column.columnKey === 'collectionRate') return collectionStyle(row.collection_rate)
}

const collectionStyle = (rate: number) => {
  const percent = Number(rate)
  const color = percent >= 80 ? '#67C23A' : percent >= 50 ? '#E6A23C' : '#F56C6C'
  return progressCellStyle({ percent, color })
}

const statusText = (s: number) => {
  if (Number(s) === 1) return t('进行中')
  if (Number(s) === 2) return t('已完成')
  if (Number(s) === 3) return t('已暂停')
  return '-'
}

const collectionTag = (status: string): { label: string; type: 'success' | 'warning' | 'danger' | 'info' } => {
  switch (status) {
    case 'paid': return { label: t('已回款'), type: 'success' }
    case 'normal': return { label: t('正常'), type: 'warning' }
    case 'overdue': return { label: t('逾期'), type: 'danger' }
    case 'severe': return { label: t('严重逾期'), type: 'danger' }
    default: return { label: t('未设置'), type: 'info' }
  }
}

const loadList = async () => {
  loading.value = true
  try {
    const res: any = await customerApi.getList({
      keyword: filters.keyword || undefined,
      status: filters.status || undefined,
      stars: filters.stars || 'all',
      sort: filters.sort,
      page: page.value,
      page_size: pageSize.value
    })
    rows.value = res.data || []
    total.value = res.total || 0
    if (res.summary) summary.value = res.summary
    if (res.synced > 0) ElMessage.success(t('已同步 {n} 个新客户', { n: res.synced }))
  } catch (e: any) {
    ElMessage.error(e.response?.data?.error || t('获取客户列表失败'))
  } finally {
    loading.value = false
  }
}

const handleSearch = () => {
  page.value = 1
  loadList()
}

const resetFilters = () => {
  filters.keyword = ''
  filters.status = ''
  filters.stars = 'all'
  filters.sort = 'score'
  page.value = 1
  loadList()
}

const handleSizeChange = () => {
  page.value = 1
  loadList()
}

const handleSync = async () => {
  syncing.value = true
  try {
    const res: any = await customerApi.sync()
    ElMessage.success(res.message || t('客户名单已是最新'))
    await loadList()
  } catch (e: any) {
    ElMessage.error(e.response?.data?.error || t('同步客户失败'))
  } finally {
    syncing.value = false
  }
}

const loadIncomes = async () => {
  if (!detail.value) return
  incomeLoading.value = true
  try {
    const res: any = await customerApi.getIncomes(detail.value.id, {
      page: incomePage.value,
      page_size: incomePageSize
    })
    incomes.value = res.data || []
    incomeTotal.value = res.total || 0
  } catch (e: any) {
    ElMessage.error(e.response?.data?.error || t('获取客户收入流水失败'))
  } finally {
    incomeLoading.value = false
  }
}

const openDetail = async (row: any) => {
  try {
    const res: any = await customerApi.getDetail(row.id)
    detail.value = res.data
    detailVisible.value = true
    incomePage.value = 1
    await loadIncomes()
  } catch (e: any) {
    ElMessage.error(e.response?.data?.error || t('获取客户详情失败'))
  }
}

const fillEditForm = (data: any) => {
  editForm.id = data.id
  editForm.customer_name = data.customer_name
  editForm.short_name = data.short_name || ''
  editForm.contact_person = data.contact_person || ''
  editForm.contact_phone = data.contact_phone || ''
  editForm.email = data.email || ''
  editForm.address = data.address || ''
  editForm.manual_rating = data.manual_rating ?? null
  editForm.rating_note = data.rating_note || ''
  editForm.status = data.status ?? 1
  editForm.remark = data.remark || ''
  editForm.original_auto_score = data.auto_score ?? null
}

const openEdit = (row: any) => {
  fillEditForm(row)
  editVisible.value = true
}

const openEditFromDetail = () => {
  if (!detail.value) return
  detailVisible.value = false
  fillEditForm(detail.value)
  editVisible.value = true
}

const handleSave = async () => {
  if (!editForm.id) return
  saving.value = true
  try {
    await customerApi.update(editForm.id, {
      short_name: editForm.short_name,
      contact_person: editForm.contact_person,
      contact_phone: editForm.contact_phone,
      email: editForm.email,
      address: editForm.address,
      manual_rating: editForm.manual_rating,
      rating_note: editForm.rating_note,
      status: editForm.status,
      remark: editForm.remark
    })
    ElMessage.success(t('客户档案已更新'))
    editVisible.value = false
    await loadList()
    if (detail.value && detail.value.id === editForm.id) {
      const res: any = await customerApi.getDetail(editForm.id)
      detail.value = res.data
    }
  } catch (e: any) {
    ElMessage.error(e.response?.data?.error || t('保存客户档案失败'))
  } finally {
    saving.value = false
  }
}

onMounted(loadList)
</script>

<style scoped>
.customer-page {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.kpi-card :deep(.el-card__body) {
  padding: 10px 16px;
}

.kpi-row {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
}

.kpi {
  flex: 1 1 140px;
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 2px 10px;
  border-left: 3px solid var(--color-primary, #1677ff);
  background: #f7faff;
  border-radius: 6px;
}

.kpi-label {
  font-size: 11px;
  color: #6b7280;
}

.kpi-value {
  font-size: 18px;
  font-weight: 600;
  line-height: 1.3;
  color: #1f2937;
}

.num {
  font-variant-numeric: tabular-nums;
}

.is-success {
  color: #22c55e;
}

.is-warning {
  color: #f59e0b;
}

.is-danger {
  color: #ef4444;
}

.strong {
  font-weight: 600;
}

.muted {
  color: #9ca3af;
}

.filter-form {
  margin-bottom: 0;
}

.filter-card :deep(.el-card__body) {
  padding: 10px 16px;
}

.filter-form :deep(.el-form-item) {
  margin-bottom: 0;
}

.table-card :deep(.el-card__body) {
  padding: 10px 16px;
}

.name-cell {
  display: flex;
  justify-content: center;
  align-items: baseline;
  gap: 6px;
  min-width: 0;
  white-space: nowrap;
}

.name-text {
  font-weight: 600;
  color: #1f2937;
  overflow: hidden;
  text-overflow: ellipsis;
}

.name-sub {
  font-size: 12px;
  color: #909399;
  flex-shrink: 0;
}

/* 表格统单行：缩小单元格上下内边距与左右内边距，保证行高一致且一屏尽量多显示 */
.customer-table :deep(.cell) {
  padding: 0 8px;
  white-space: nowrap;
}

.customer-table :deep(.el-table__cell) {
  padding: 3px 0;
  vertical-align: middle;
}

.customer-table :deep(.el-table__header th) {
  padding: 7px 0;
}

.rate-cell {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
}

.pager {
  display: flex;
  justify-content: flex-end;
  margin-top: 8px;
}

.detail-body {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.detail-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.detail-name {
  display: flex;
  align-items: baseline;
  gap: 8px;
}

.detail-name .name-text {
  font-size: 18px;
}

.detail-stars {
  display: flex;
  align-items: center;
  gap: 8px;
}

.score-block {
  border: 1px solid #ebeef5;
  border-radius: 8px;
  padding: 12px 16px;
  display: flex;
  gap: 24px;
  align-items: center;
  background: #fafcff;
}

.score-total {
  display: flex;
  align-items: baseline;
  gap: 6px;
  min-width: 190px;
  flex-wrap: wrap;
}

.score-updated {
  flex-basis: 100%;
  font-size: 12px;
  color: #909399;
}

.score-label {
  font-size: 13px;
  color: #6b7280;
}

.score-num {
  font-size: 30px;
  font-weight: 700;
  color: #1677ff;
}

.score-scale {
  font-size: 12px;
  color: #9ca3af;
}

.score-bars {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.score-bar {
  display: flex;
  align-items: center;
  gap: 10px;
}

.bar-label {
  width: 140px;
  font-size: 12px;
  color: #6b7280;
}

.score-bar :deep(.el-progress) {
  flex: 1;
}

.bar-value {
  width: 44px;
  text-align: right;
  font-weight: 600;
}

.detail-section {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.section-title {
  font-weight: 600;
  font-size: 14px;
  color: #1f2937;
  display: flex;
  align-items: baseline;
  gap: 8px;
}

.section-sub {
  font-size: 12px;
  font-weight: 400;
  color: #909399;
}

.rating-editor {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

.rating-hint {
  font-size: 12px;
  color: #909399;
}
</style>
