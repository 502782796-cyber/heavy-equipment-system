<template>
  <div class="user-activity">
    <div class="overview">
      <div v-for="card in cards" :key="card.label" class="stat-card" :class="card.color">
        <el-icon class="stat-icon"><component :is="card.icon" /></el-icon>
        <div><div class="stat-value">{{ card.value }}</div><div class="stat-label">{{ $t(card.label) }}</div></div>
      </div>
    </div>
    <el-card shadow="never" class="activity-card">
      <template #header>
        <div class="card-header">
          <div class="heading">
            <span>{{ $t('用户数据') }}</span>
            <el-tooltip :content="$t('用户数据口径')" placement="bottom" :show-after="200" popper-class="activity-help">
              <el-icon class="help-icon"><QuestionFilled /></el-icon>
            </el-tooltip>
          </div>
          <div class="refresh-area">
            <span class="refresh-hint">{{ $t('每30秒自动刷新') }}<template v-if="updatedAt"> · {{ updatedAt }}</template></span>
            <el-button size="small" :loading="loading" @click="loadUsers()"><el-icon><Refresh /></el-icon>{{ $t('刷新') }}</el-button>
          </div>
        </div>
      </template>
      <div class="toolbar">
        <span class="filter-label">{{ $t('统计周期') }}</span>
        <el-radio-group v-model="period" size="small" @change="changePeriod">
          <el-radio-button value="today">{{ $t('今天') }}</el-radio-button>
          <el-radio-button value="7d">{{ $t('近7天') }}</el-radio-button>
          <el-radio-button value="30d">{{ $t('近30天') }}</el-radio-button>
          <el-radio-button value="month">{{ $t('本月') }}</el-radio-button>
        </el-radio-group>
        <el-date-picker v-model="dateRange" type="daterange" value-format="YYYY-MM-DD" :clearable="false"
          :range-separator="$t('至')" :start-placeholder="$t('开始日期')" :end-placeholder="$t('结束日期')"
          :disabled-date="(date: Date) => date.getTime() > Date.now()" @change="changeDates" />
        <el-input v-model="keyword" :placeholder="$t('搜索姓名或登录账号')" clearable class="keyword" :prefix-icon="Search" />
        <el-select v-model="accountType" clearable :placeholder="$t('账号类型')" class="type-select">
          <el-option :label="$t('管理员账号')" value="admin" /><el-option :label="$t('人员账号')" value="personnel" />
        </el-select>
        <el-select v-model="onlineFilter" clearable :placeholder="$t('在线状态')" class="type-select">
          <el-option :label="$t('在线')" value="online" /><el-option :label="$t('离线')" value="offline" />
        </el-select>
        <el-button @click="resetFilters">{{ $t('重置') }}</el-button>
        <span class="scope-note" :title="$t('在线状态为当前状态，其余指标按统计周期汇总')">{{ $t('在线状态为当前状态，其余指标按统计周期汇总') }}</span>
      </div>
      <div ref="tableWrap" class="table-wrap">
        <AdaptiveTable border :data="pagedUsers" v-loading="loading" stripe size="small" :height="tableHeight" row-key="key" class="compact-table" @sort-change="changeSort">
          <el-table-column :label="$t('用户')" min-width="130" fixed="left" show-overflow-tooltip>
            <template #default="{ row }">
              <span class="user-name">{{ row.name }}</span><span class="account-text">{{ row.account }}</span>
              <el-tag v-if="!row.account_enabled" size="small" type="info" class="disabled-tag">{{ $t('已停用') }}</el-tag>
            </template>
          </el-table-column>
          <el-table-column :label="$t('账号类型')" :width="colW.type">
            <template #default="{ row }">{{ row.user_type === 'admin' ? $t('管理员（账号类型）') : $t('人员（账号类型）') }}</template>
          </el-table-column>
          <el-table-column :label="$t('部门')" min-width="90" show-overflow-tooltip>
            <template #default="{ row }">{{ dictText(row.department, '-') }}</template>
          </el-table-column>
          <el-table-column :label="$t('在线状态')" :width="colW.status" align="center">
            <template #default="{ row }"><el-tag :type="row.online ? 'success' : 'info'" size="small">
              <span class="status-dot" :class="{ online: row.online }"></span>{{ row.online ? $t('在线') : $t('离线') }}
            </el-tag></template>
          </el-table-column>
          <el-table-column prop="login_count" :label="$t('登录次数')" :width="colW.logins" align="center" sortable="custom" />
          <el-table-column prop="active_days" :label="$t('活跃天数')" :width="colW.days" align="center" sortable="custom" />
          <el-table-column prop="duration_sec" :label="$t('登录时长')" :width="colW.duration" sortable="custom">
            <template #default="{ row }">{{ duration(row.duration_sec) }}</template>
          </el-table-column>
          <el-table-column prop="request_count" :label="$t('接口调用次数')" :width="colW.requests" align="center" sortable="custom" />
          <el-table-column prop="operation_count" :label="$t('业务操作次数（列头）')" :width="colW.operations" align="center" sortable="custom" />
          <el-table-column :label="$t('最近登录')" :width="colW.lastLogin">
            <template #default="{ row }">{{ fmtShort(row.last_login_at) }}</template>
          </el-table-column>
          <el-table-column :label="$t('最近活跃')" :width="colW.lastActive">
            <template #default="{ row }">{{ fmtShort(row.last_active_at) }}</template>
          </el-table-column>
          <el-table-column :label="$t('操作')" :width="colW.action" align="center" fixed="right">
            <template #default="{ row }"><el-button link size="small" type="primary" @click="openSessions(row)">{{ $t('登录记录') }}</el-button></template>
          </el-table-column>
        </AdaptiveTable>
      </div>
      <div class="pagination-container">
        <el-pagination v-model:current-page="page" v-model:page-size="pageSize" :page-sizes="[10, 20, 50, 100]"
          layout="total, sizes, prev, pager, next" :total="filteredUsers.length" background @size-change="page = 1" />
      </div>
    </el-card>

    <el-dialog v-model="sessionVisible" :title="`${selectedUser?.name || ''} · ${$t('登录记录')}`" width="90%" class="session-dialog">
      <div class="session-range">{{ $t('统计周期') }}：{{ appliedRange[0] }} {{ $t('至') }} {{ appliedRange[1] }}</div>
      <AdaptiveTable border :data="sessions" v-loading="sessionLoading" stripe size="small" class="compact-table" :height="sessionTableHeight">
        <el-table-column :label="$t('登录时间')" width="170">
          <template #default="{ row }">{{ fmt(row.login_at) }}<el-tooltip v-if="!row.is_login" :content="$t('旧令牌从首次观测开始记录，不计为新登录')">
            <el-icon class="help-icon"><QuestionFilled /></el-icon></el-tooltip></template>
        </el-table-column>
        <el-table-column :label="$t('最近活跃')" width="165"><template #default="{ row }">{{ fmt(row.last_active_at) }}</template></el-table-column>
        <el-table-column :label="$t('退出时间')" width="165"><template #default="{ row }">{{ fmt(row.logout_at) }}</template></el-table-column>
        <el-table-column :label="$t('状态')" min-width="120"><template #default="{ row }">
          <el-tag size="small" :type="row.status === 'online' ? 'success' : 'info'">{{ sessionStatus(row.status) }}</el-tag>
        </template></el-table-column>
        <el-table-column :label="$t('统计期在线时长')" min-width="160"><template #default="{ row }">{{ duration(row.duration_sec) }}</template></el-table-column>
        <el-table-column prop="request_count" :label="$t('接口调用次数')" min-width="140" align="center" />
        <el-table-column prop="ip_address" label="IP" width="145" show-overflow-tooltip />
        <el-table-column prop="user_agent" :label="$t('浏览器信息')" min-width="220" show-overflow-tooltip />
      </AdaptiveTable>
      <div class="pagination-container">
        <el-pagination v-model:current-page="sessionPage" :page-size="10" :total="sessionTotal"
          layout="total, prev, pager, next" background @current-change="loadSessions" />
      </div>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import AdaptiveTable from '../components/AdaptiveTable.vue'
import { ref, computed, watch, onMounted, onBeforeUnmount } from 'vue'
import { useI18n } from 'vue-i18n'
import { ElMessage } from 'element-plus'
import { Search, Refresh, QuestionFilled } from '@element-plus/icons-vue'
import dayjs from 'dayjs'
import { userActivityApi } from '../api'
import { dictText } from '../utils/dictText'

const { t, locale } = useI18n()
// 按三语表头/内容实测宽度定宽，中文更窄以保证常见屏宽下无横向滚动
const colW = computed(() => String(locale.value).startsWith('zh')
  ? { type: 80, status: 80, logins: 90, days: 90, duration: 100, requests: 115, operations: 115, lastLogin: 120, lastActive: 120, action: 80 }
  : { type: 100, status: 100, logins: 125, days: 110, duration: 120, requests: 125, operations: 125, lastLogin: 120, lastActive: 125, action: 105 })
const users = ref<any[]>([])
const summary = ref<any>({})
const loading = ref(false)
const period = ref('7d')
const dateRange = ref<[string, string]>([dayjs().subtract(6, 'day').format('YYYY-MM-DD'), dayjs().format('YYYY-MM-DD')])
const appliedRange = ref<[string, string]>([...dateRange.value])
const keyword = ref('')
const accountType = ref('')
const onlineFilter = ref('')
const page = ref(1)
const pageSize = ref(20)
const sortProp = ref('')
const sortOrder = ref('')
const updatedAt = ref('')
const tableWrap = ref<HTMLElement | null>(null)
const tableHeight = ref(300)
const sessionTableHeight = ref(Math.max(150, Math.min(380, window.innerHeight - 300)))
let resizeObserver: ResizeObserver | undefined
let pollTimer: number | undefined
let requestSeq = 0
let stopped = false

const fmt = (v: any) => v ? dayjs(v).format('YYYY-MM-DD HH:mm:ss') : '-'
const fmtShort = (v: any) => v ? dayjs(v).format('YYYY-MM-DD HH:mm') : '-'
const duration = (n: number) => {
  const seconds = Math.max(0, Math.floor(Number(n) || 0))
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor(seconds % 3600 / 60)
  return hours ? `${hours} h ${minutes} min` : minutes ? `${minutes} min ${seconds % 60} s` : `${seconds} s`
}
const cards = computed(() => [
  { label: '当前在线用户', value: summary.value.online_users || 0, color: 'green', icon: 'Monitor' },
  { label: '启用账号数', value: summary.value.total_accounts || 0, color: 'blue', icon: 'User' },
  { label: '活跃用户数', value: summary.value.active_users || 0, color: 'purple', icon: 'TrendCharts' },
  { label: '登录次数', value: summary.value.login_count || 0, color: 'orange', icon: 'Key' },
  { label: '累计在线时长', value: duration(summary.value.total_duration_sec), color: 'cyan', icon: 'Timer' }
])
const filteredUsers = computed(() => {
  const k = keyword.value.trim().toLowerCase()
  return users.value.filter(r => (!k || `${r.name} ${r.account}`.toLowerCase().includes(k))
    && (!accountType.value || r.user_type === accountType.value)
    && (!onlineFilter.value || r.online === (onlineFilter.value === 'online')))
})
const sortedUsers = computed(() => {
  const rows = [...filteredUsers.value]
  if (sortProp.value && sortOrder.value) rows.sort((a, b) =>
    (Number(a[sortProp.value]) - Number(b[sortProp.value])) * (sortOrder.value === 'ascending' ? 1 : -1))
  return rows
})
const pagedUsers = computed(() => sortedUsers.value.slice((page.value - 1) * pageSize.value, page.value * pageSize.value))
function changeSort({ prop, order }: any) { sortProp.value = prop || ''; sortOrder.value = order || ''; page.value = 1 }
watch([keyword, accountType, onlineFilter], () => { page.value = 1 })
watch(() => filteredUsers.value.length, n => { page.value = Math.min(page.value, Math.max(1, Math.ceil(n / pageSize.value))) })

async function loadUsers(silent = false) {
  const seq = ++requestSeq
  const requested: [string, string] = [...dateRange.value]
  if (!silent) loading.value = true
  try {
    const res: any = await userActivityApi.getUsers({ start_date: requested[0], end_date: requested[1] })
    if (stopped || seq !== requestSeq) return
    users.value = (res.data || []).map((row: any) => ({ ...row, key: `${row.user_type}:${row.user_id}` }))
    summary.value = res.summary || {}
    appliedRange.value = requested
    updatedAt.value = dayjs().format('HH:mm:ss')
  } catch (e: any) {
    if (!silent && seq === requestSeq) ElMessage.error(e.response?.data?.error || t('获取用户数据失败'))
  } finally {
    if (seq === requestSeq) loading.value = false
  }
}
function changePeriod() {
  const today = dayjs()
  const start = period.value === 'today' ? today : period.value === 'month' ? today.startOf('month') : today.subtract(period.value === '30d' ? 29 : 6, 'day')
  dateRange.value = [start.format('YYYY-MM-DD'), today.format('YYYY-MM-DD')]
  changeRange()
}
function changeDates() { period.value = ''; changeRange() }
function changeRange() { page.value = 1; sessionVisible.value = false; loadUsers() }
function resetFilters() {
  keyword.value = ''; accountType.value = ''; onlineFilter.value = ''; period.value = '7d'; changePeriod()
}
function schedulePoll() {
  if (stopped) return
  pollTimer = window.setTimeout(async () => {
    if (!document.hidden && !loading.value) {
      await loadUsers(true)
      if (sessionVisible.value) await loadSessions(true)
    }
    schedulePoll()
  }, 30000)
}

const sessionVisible = ref(false)
const selectedUser = ref<any>(null)
const sessions = ref<any[]>([])
const sessionPage = ref(1)
const sessionTotal = ref(0)
const sessionLoading = ref(false)
let sessionSeq = 0
const sessionStatus = (s: string) => s === 'online' ? t('在线') : s === 'logout' ? t('已退出') : t('超时离线')
function openSessions(row: any) {
  selectedUser.value = row; sessions.value = []; sessionTotal.value = 0; sessionPage.value = 1
  sessionVisible.value = true
  loadSessions()
}
async function loadSessions(silent: any = false) {
  const seq = ++sessionSeq
  if (!selectedUser.value) return
  if (silent !== true) sessionLoading.value = true
  try {
    const res: any = await userActivityApi.getSessions({
      user_type: selectedUser.value.user_type, user_id: selectedUser.value.user_id, page: sessionPage.value, page_size: 10,
      start_date: appliedRange.value[0], end_date: appliedRange.value[1]
    })
    if (stopped || seq !== sessionSeq) return
    sessions.value = res.data || []; sessionTotal.value = res.total || 0
  } catch (e: any) {
    if (silent !== true && seq === sessionSeq) ElMessage.error(e.response?.data?.error || t('获取登录记录失败'))
  } finally {
    if (seq === sessionSeq) sessionLoading.value = false
  }
}
onMounted(() => {
  loadUsers(); schedulePoll()
  resizeObserver = new ResizeObserver(entries => { tableHeight.value = Math.max(60, Math.floor(entries[0].contentRect.height)) })
  if (tableWrap.value) resizeObserver.observe(tableWrap.value)
})
onBeforeUnmount(() => {
  stopped = true; requestSeq++; sessionSeq++
  clearTimeout(pollTimer); resizeObserver?.disconnect()
})
</script>

<style scoped>
.user-activity { height: 100%; min-height: 0; box-sizing: border-box; display: flex; flex-direction: column; gap: 14px; overflow: hidden; }
.overview { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 14px; flex: 0 0 auto; }
.stat-card { display: flex; align-items: center; gap: 14px; background: #fff; padding: 18px; border-radius: 12px; border: 1px solid #ebeef5; }
.stat-icon { width: 44px; height: 44px; border-radius: 12px; font-size: 23px; flex-shrink: 0; background: #edf5ff; color: #409eff; }
.green .stat-icon { color: #25a56a; background: #eaf8f0; }
.purple .stat-icon { color: #8264d5; background: #f1edfb; }
.orange .stat-icon { color: #d99030; background: #fff6e9; }
.cyan .stat-icon { color: #19a0ad; background: #eaf8fa; }
.stat-value { font-size: 23px; font-weight: 700; color: #26374b; line-height: 1.35; }
.stat-label { color: #8792a2; font-size: 12px; margin-top: 3px; }
.activity-card { border-radius: 12px; flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; overflow: hidden; }
.activity-card :deep(.el-card__body) { flex: 1; min-height: 0; display: flex; flex-direction: column; padding: 16px; }
.activity-card :deep(.el-card__header) { padding: 14px 18px; }
.card-header, .heading, .refresh-area, .toolbar { display: flex; align-items: center; gap: 10px; }
.card-header { justify-content: space-between; }
.heading { font-size: 15px; font-weight: 600; }
.help-icon { color: #909399; cursor: help; vertical-align: middle; margin-left: 4px; }
.refresh-hint, .scope-note { color: #909399; font-size: 12px; }
.toolbar { flex-wrap: nowrap; flex: 0 0 auto; margin-bottom: 12px; min-width: 0; }
.toolbar > * { flex-shrink: 0; }
.filter-label { color: #606266; font-size: 13px; white-space: nowrap; }
.toolbar :deep(.el-date-editor) { flex-grow: 0; width: 250px; }
.keyword { width: 200px; }
.type-select { width: 130px; }
.toolbar .scope-note { margin-left: auto; flex: 0 1 auto; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.table-wrap { flex: 1; min-height: 0; }
.user-name { font-weight: 600; }
.account-text { color: #909399; font-size: 12px; margin-left: 6px; }
.disabled-tag { margin-left: 6px; }
.status-dot { display: inline-block; height: 6px; width: 6px; background: #a7adb5; border-radius: 50%; margin-right: 5px; vertical-align: middle; }
.status-dot.online { background: #25a56a; }
.compact-table { font-size: 13px; }
.compact-table :deep(.el-table__cell) { padding: 3px 0; }
.compact-table :deep(.el-table__cell .cell) { padding: 0 8px; line-height: 22px; white-space: nowrap; }
.compact-table :deep(th.el-table__cell .cell) { font-size: 12px; }
.compact-table :deep(.el-tag--small) { height: 20px; }
.pagination-container { display: flex; justify-content: flex-end; margin-top: 12px; flex: 0 0 auto; }
.session-range { font-size: 13px; color: #909399; margin-bottom: 12px; }
@media (max-width: 1200px) { .stat-card { gap: 8px; padding: 12px; } .stat-icon { width: 32px; height: 32px; font-size: 18px; } .stat-value { font-size: 18px; } }
@media (max-height: 820px) { .stat-card { padding: 10px 14px; } .stat-value { font-size: 20px; } .user-activity { gap: 10px; } .activity-card :deep(.el-card__body) { padding: 12px; } .toolbar { margin-bottom: 8px; } }
@media (max-width: 760px) { .overview { grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; } .stat-icon { display: none; } .refresh-hint { display: none; } .keyword { width: 200px; } .type-select { width: 125px; } }
</style>

<style>
.activity-help { max-width: 480px; line-height: 1.8; white-space: pre-line; }
.session-dialog { max-width: 1400px; }
</style>
