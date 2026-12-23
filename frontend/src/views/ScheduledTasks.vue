<template>
  <div class="scheduled-tasks" ref="pageRef">
    <!-- 概览 -->
    <div class="stat-grid">
      <div class="stat-card">
        <div class="stat-value" style="color: #409EFF">{{ summary.total }}</div>
        <div class="stat-label">{{ $t('任务总数') }}</div>
      </div>
      <div class="stat-card">
        <div class="stat-value" style="color: #67C23A">{{ summary.enabled }}</div>
        <div class="stat-label">{{ $t('已启用') }}</div>
      </div>
      <div class="stat-card">
        <div class="stat-value" style="color: #67C23A">{{ summary.success7d }}</div>
        <div class="stat-label">{{ $t('近7天成功') }}</div>
      </div>
      <div class="stat-card">
        <div class="stat-value" style="color: #F56C6C">{{ summary.failed7d }}</div>
        <div class="stat-label">{{ $t('近7天失败') }}</div>
      </div>
      <div class="stat-card">
        <div class="stat-value" :style="{ color: summary.abnormal ? '#F56C6C' : '#909399' }">{{ summary.abnormal }}</div>
        <div class="stat-label">{{ $t('异常任务') }}</div>
      </div>
    </div>

    <!-- 任务列表 -->
    <el-card class="table-card" shadow="never">
      <template #header>
        <div class="card-header">
          <div class="card-title">
            <span>{{ $t('任务列表') }}</span>
            <el-tooltip placement="top" :content="schedulerTip">
              <el-tag :type="scheduler.alive ? 'success' : 'danger'" size="small" effect="light" class="scheduler-tag">
                <span class="dot" :class="scheduler.alive ? 'ok' : 'bad'"></span>
                {{ scheduler.alive ? $t('调度器运行中') : $t('调度器未运行') }}
              </el-tag>
            </el-tooltip>
            <span v-if="scheduler.last_tick_at" class="sub-text">{{ $t('最近检查') }}：{{ fmt(scheduler.last_tick_at) }}</span>
          </div>
          <div v-if="!isAdmin" class="sub-text">{{ $t('仅管理员可修改周期、启停或手动执行任务') }}</div>
          <el-button size="small" @click="refreshAll" :loading="loading"><el-icon><Refresh /></el-icon>{{ $t('刷新') }}</el-button>
        </div>
      </template>

      <AdaptiveTable border :data="tasks" v-loading="loading && !tasks.length" stripe class="compact-table task-table" :max-height="taskTableMaxHeight">
        <el-table-column :label="$t('任务名称')" min-width="160">
          <template #default="{ row }">
            <span class="task-name">{{ $t(row.task_name) }}</span>
            <el-tooltip v-if="row.description" placement="top" :content="row.description" popper-class="task-desc-tip">
              <el-icon class="desc-icon"><QuestionFilled /></el-icon>
            </el-tooltip>
          </template>
        </el-table-column>
        <el-table-column :label="$t('运行状况')" width="110">
          <template #default="{ row }">
            <el-tooltip placement="top" :content="healthTip(row)" :disabled="!healthTip(row)">
              <el-tag :type="healthTag(row.health)" size="small" effect="dark">{{ healthLabel(row.health) }}</el-tag>
            </el-tooltip>
          </template>
        </el-table-column>
        <el-table-column :label="$t('执行周期')" min-width="170">
          <template #default="{ row }">
            <el-tooltip placement="top" :content="row.cron_expr">
              <span>{{ describeCron(row.cron_expr) }}</span>
            </el-tooltip>
            <el-tag v-if="row.cron_expr !== row.default_cron" size="small" type="warning" effect="plain" class="ml6">{{ $t('已修改') }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column :label="$t('启用')" width="70" align="center">
          <template #default="{ row }">
            <el-switch
              :model-value="row.enabled"
              :disabled="!isAdmin"
              :loading="switching[row.task_key]"
              @change="(v: any) => toggleEnabled(row, !!v)"
            />
          </template>
        </el-table-column>
        <el-table-column :label="$t('下次执行')" width="140">
          <template #default="{ row }">{{ row.next_run_at ? fmt(row.next_run_at, 'YYYY-MM-DD HH:mm') : '-' }}</template>
        </el-table-column>
        <el-table-column :label="$t('上次执行')" min-width="220">
          <template #default="{ row }">
            <template v-if="row.last_run_at">
              <span>{{ fmt(row.last_run_at, 'MM-DD HH:mm:ss') }}</span>
              <el-tag :type="statusTag(row.last_status)" size="small" class="ml6">{{ statusLabel(row.last_status) }}</el-tag>
              <span v-if="row.last_status !== 'running' && row.last_duration_ms != null" class="sub-text ml6">{{ fmtDuration(row.last_duration_ms) }}</span>
            </template>
            <span v-else class="sub-text">{{ $t('尚未执行') }}</span>
          </template>
        </el-table-column>
        <el-table-column :label="$t('近7天')" width="90" align="center">
          <template #default="{ row }">
            <span class="ok-num">{{ row.stats_7d.success }}</span>
            <span class="sep">/</span>
            <span :class="row.stats_7d.failed ? 'bad-num' : 'sub-text'">{{ row.stats_7d.failed }}</span>
            <el-tooltip v-if="row.stats_7d.avg_duration_ms != null" placement="top" :content="$t('平均耗时') + '：' + fmtDuration(row.stats_7d.avg_duration_ms)">
              <el-icon class="desc-icon"><Timer /></el-icon>
            </el-tooltip>
          </template>
        </el-table-column>
        <el-table-column :label="$t('操作')" width="240" align="center" fixed="right">
          <template #default="{ row }">
            <el-button link type="primary" :disabled="!isAdmin || row.running" :loading="runningKeys[row.task_key]" @click="handleRun(row)">
              {{ row.running ? $t('执行中') : $t('立即执行') }}
            </el-button>
            <el-button link type="primary" :disabled="!isAdmin" @click="openEdit(row)">{{ $t('修改周期') }}</el-button>
            <el-button link type="primary" @click="viewLogs(row)">{{ $t('执行记录') }}</el-button>
          </template>
        </el-table-column>
      </AdaptiveTable>
    </el-card>

    <!-- 执行记录 -->
    <el-card class="table-card log-card" shadow="never" ref="logCardRef">
      <template #header>
        <div class="card-header">
          <div class="card-title">
            <span>{{ $t('执行记录') }}</span>
            <el-tag v-if="logFilters.task_key" size="small" effect="plain" closable @close="clearTaskFilter">
              {{ $t(taskNameOf(logFilters.task_key)) }}
            </el-tag>
          </div>
        </div>
      </template>

      <div ref="logTableWrapRef" class="log-table-wrap">
        <AdaptiveTable border :data="logs" v-loading="logLoading" stripe class="compact-table" :height="logTableHeight">
        <el-table-column prop="id" label="ID" width="80" />
        <el-table-column :label="$t('任务')" min-width="150" show-overflow-tooltip>
          <template #default="{ row }">{{ row.task_name ? $t(row.task_name) : row.task_key }}</template>
        </el-table-column>
        <el-table-column :label="$t('触发方式')" width="140">
          <template #default="{ row }">
            <el-tag size="small" :type="row.trigger_type === 'manual' ? 'warning' : 'info'" effect="plain">
              {{ row.trigger_type === 'manual' ? $t('手动') : $t('定时') }}
            </el-tag>
            <span v-if="row.trigger_type === 'manual'" class="sub-text ml6">{{ row.triggered_by }}</span>
          </template>
        </el-table-column>
        <el-table-column :label="$t('开始时间')" width="160">
          <template #default="{ row }">{{ fmt(row.start_time) }}</template>
        </el-table-column>
        <el-table-column :label="$t('结束时间')" width="160">
          <template #default="{ row }">{{ row.end_time ? fmt(row.end_time) : '-' }}</template>
        </el-table-column>
        <el-table-column :label="$t('耗时')" width="90">
          <template #default="{ row }">{{ row.duration_ms != null ? fmtDuration(row.duration_ms) : '-' }}</template>
        </el-table-column>
        <el-table-column :label="$t('状态')" width="90">
          <template #default="{ row }">
            <el-tag :type="statusTag(row.status)" size="small">{{ statusLabel(row.status) }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column prop="message" :label="$t('执行结果')" min-width="260" show-overflow-tooltip />
        <el-table-column :label="$t('操作')" width="80" align="center" fixed="right">
          <template #default="{ row }">
            <el-button link type="primary" @click="showLogDetail(row)">{{ $t('详情') }}</el-button>
          </template>
        </el-table-column>
      </AdaptiveTable>
      </div>

      <div class="pagination-container">
        <el-pagination
          v-model:current-page="logPage"
          v-model:page-size="logPageSize"
          :page-sizes="[10, 20, 30, 50, 100]"
          layout="sizes, prev, pager, next, total, jumper"
          :total="logTotal"
          @size-change="() => { logPage = 1; loadLogs() }"
          @current-change="loadLogs"
          background
        />
      </div>
    </el-card>

    <!-- 修改周期 -->
    <el-dialog v-model="editVisible" :title="$t('修改执行周期')" width="560px" :close-on-click-modal="false">
      <el-form label-width="96px" v-if="editTask">
        <el-form-item :label="$t('任务')">
          <span>{{ $t(editTask.task_name) }}</span>
        </el-form-item>
        <el-form-item :label="$t('周期类型')">
          <el-radio-group v-model="builder.mode" @change="buildCron">
            <el-radio-button value="interval">{{ $t('按分钟') }}</el-radio-button>
            <el-radio-button value="hourly">{{ $t('每小时') }}</el-radio-button>
            <el-radio-button value="daily">{{ $t('每天') }}</el-radio-button>
            <el-radio-button value="weekly">{{ $t('每周') }}</el-radio-button>
            <el-radio-button value="monthly">{{ $t('每月') }}</el-radio-button>
            <el-radio-button value="custom">{{ $t('自定义') }}</el-radio-button>
          </el-radio-group>
        </el-form-item>
        <el-form-item v-if="builder.mode === 'interval'" :label="$t('间隔')">
          <el-select v-model="builder.interval" style="width: 120px" @change="buildCron">
            <el-option v-for="n in [1, 2, 5, 10, 15, 20, 30]" :key="n" :label="$t('{n} 分钟', { n })" :value="n" />
          </el-select>
        </el-form-item>
        <el-form-item v-if="builder.mode === 'hourly'" :label="$t('第几分钟')">
          <el-input-number v-model="builder.minute" :min="0" :max="59" controls-position="right" style="width: 120px" @change="buildCron" />
        </el-form-item>
        <el-form-item v-if="builder.mode === 'weekly'" :label="$t('星期')">
          <el-select v-model="builder.weekday" style="width: 120px" @change="buildCron">
            <el-option v-for="(w, i) in WEEKDAYS" :key="i" :label="$t(w)" :value="i" />
          </el-select>
        </el-form-item>
        <el-form-item v-if="builder.mode === 'monthly'" :label="$t('日期')">
          <el-input-number v-model="builder.day" :min="1" :max="31" controls-position="right" style="width: 120px" @change="buildCron" />
          <span class="sub-text ml6">{{ $t('号') }}</span>
          <span v-if="builder.day > 28" class="warn-text ml6">{{ $t('没有该日期的月份不会执行') }}</span>
        </el-form-item>
        <el-form-item v-if="['daily', 'weekly', 'monthly'].includes(builder.mode)" :label="$t('时间')">
          <el-time-picker
            v-model="builder.time"
            format="HH:mm"
            value-format="HH:mm"
            :clearable="false"
            style="width: 120px"
            @change="buildCron"
          />
        </el-form-item>
        <el-form-item :label="$t('cron 表达式')">
          <el-input v-model="cronInput" placeholder="0 2 * * *" @input="onCronInput" style="font-family: monospace" />
          <div class="cron-help">{{ $t('格式：分 时 日 月 周，例如 0 2 * * * 表示每天 02:00') }}</div>
        </el-form-item>
        <el-form-item :label="$t('执行预览')">
          <div class="preview-box">
            <div v-if="preview.loading" class="sub-text">{{ $t('计算中...') }}</div>
            <div v-else-if="!preview.valid" class="bad-num">{{ preview.error }}</div>
            <template v-else>
              <div class="sub-text">{{ describeCron(cronInput) }}，{{ $t('未来 5 次执行时间：') }}</div>
              <div v-for="(r, i) in preview.next_runs" :key="i" class="preview-item">{{ fmt(r, 'YYYY-MM-DD HH:mm') }} {{ $t(WEEKDAYS[dayjs(r).day()]) }}</div>
            </template>
          </div>
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button v-if="editTask" link type="primary" class="reset-btn" @click="restoreDefault">
          {{ $t('恢复默认') }}（{{ editTask.default_cron }}）
        </el-button>
        <el-button @click="editVisible = false">{{ $t('取消') }}</el-button>
        <el-button type="primary" :loading="saving" :disabled="!preview.valid || preview.loading" @click="saveCron">{{ $t('保存') }}</el-button>
      </template>
    </el-dialog>

    <!-- 执行详情 -->
    <el-dialog v-model="detailVisible" :title="$t('执行详情')" width="760px">
      <el-descriptions v-if="detail" :column="2" border>
        <el-descriptions-item :label="$t('任务')">{{ detail.task_name ? $t(detail.task_name) : detail.task_key }}</el-descriptions-item>
        <el-descriptions-item :label="$t('状态')">
          <el-tag :type="statusTag(detail.status)" size="small">{{ statusLabel(detail.status) }}</el-tag>
        </el-descriptions-item>
        <el-descriptions-item :label="$t('触发方式')">
          {{ detail.trigger_type === 'manual' ? $t('手动') : $t('定时') }}（{{ detail.triggered_by || '-' }}）
        </el-descriptions-item>
        <el-descriptions-item :label="$t('计划时间')">{{ detail.scheduled_at ? fmt(detail.scheduled_at) : '-' }}</el-descriptions-item>
        <el-descriptions-item :label="$t('开始时间')">{{ fmt(detail.start_time) }}</el-descriptions-item>
        <el-descriptions-item :label="$t('结束时间')">{{ detail.end_time ? fmt(detail.end_time) : '-' }}</el-descriptions-item>
        <el-descriptions-item :label="$t('耗时')" :span="2">{{ detail.duration_ms != null ? fmtDuration(detail.duration_ms) : '-' }}</el-descriptions-item>
        <el-descriptions-item :label="$t('执行结果')" :span="2">{{ detail.message || '-' }}</el-descriptions-item>
        <el-descriptions-item v-if="detail.error" :label="$t('错误详情')" :span="2">
          <pre class="error-pre">{{ detail.error }}</pre>
        </el-descriptions-item>
      </el-descriptions>
      <template #footer>
        <el-button @click="detailVisible = false">{{ $t('关闭') }}</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import AdaptiveTable from '../components/AdaptiveTable.vue'
import { ref, reactive, computed, onMounted, onBeforeUnmount, nextTick } from 'vue'
import { useI18n } from 'vue-i18n'
import dayjs from 'dayjs'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Refresh, QuestionFilled, Timer } from '@element-plus/icons-vue'
import { scheduledTaskApi } from '../api'
import { useUserStore } from '../stores/user'

const { t } = useI18n()
const userStore = useUserStore()
const isAdmin = computed(() => userStore.userInfo?.role === 'admin')

const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']

const fmt = (v: any, f = 'YYYY-MM-DD HH:mm:ss') => (v ? dayjs(v).format(f) : '-')
const fmtDuration = (ms: number) => {
  if (ms < 1000) return `${ms} ms`
  if (ms < 60000) return `${(ms / 1000).toFixed(1)} s`
  return `${Math.floor(ms / 60000)} min ${Math.round((ms % 60000) / 1000)} s`
}
const pad2 = (n: number | string) => String(n).padStart(2, '0')

// ---------- cron 文字描述 / 周期构造 ----------
const isNum = (s: string) => /^\d+$/.test(s)

type Builder = { mode: string; interval: number; minute: number; time: string; weekday: number; day: number }

/** 将 cron 识别为常用周期类型；无法识别时返回 custom */
function parseToBuilder(expr: string): Builder | null {
  const p = (expr || '').trim().split(/\s+/)
  if (p.length !== 5) return null
  const [mi, h, dom, mon, dow] = p
  const base = { interval: 5, minute: 0, time: '02:00', weekday: 1, day: 1 }
  const iv = mi === '*' ? ['*', '1'] : mi.match(/^\*\/(\d+)$/)
  if (iv && h === '*' && dom === '*' && mon === '*' && dow === '*') return { ...base, mode: 'interval', interval: +iv[1] }
  if (!isNum(mi) || mon !== '*') return null
  if (h === '*' && dom === '*' && dow === '*') return { ...base, mode: 'hourly', minute: +mi }
  if (!isNum(h)) return null
  const time = `${pad2(h)}:${pad2(mi)}`
  if (dom === '*' && dow === '*') return { ...base, mode: 'daily', time }
  if (dom === '*' && isNum(dow)) return { ...base, mode: 'weekly', time, weekday: +dow % 7 }
  if (isNum(dom) && dow === '*') return { ...base, mode: 'monthly', time, day: +dom }
  return null
}

function describeCron(expr: string) {
  const b = parseToBuilder(expr)
  if (!b) return t('自定义周期')
  switch (b.mode) {
    case 'interval': return t('每 {n} 分钟', { n: b.interval })
    case 'hourly': return t('每小时第 {m} 分', { m: b.minute })
    case 'daily': return t('每天 {time}', { time: b.time })
    case 'weekly': return t('每{w} {time}', { w: t(WEEKDAYS[b.weekday]), time: b.time })
    case 'monthly': return t('每月 {d} 号 {time}', { d: b.day, time: b.time })
  }
  return t('自定义周期')
}

// ---------- 状态显示 ----------
const statusTag = (s: string) => ({ success: 'success', failed: 'danger', running: 'primary', skipped: 'info' } as any)[s] || 'info'
const statusLabel = (s: string) => ({ success: t('成功'), failed: t('失败'), running: t('执行中'), skipped: t('跳过') } as any)[s] || s || '-'
const healthTag = (h: string) => ({ normal: 'success', pending: 'info', running: 'primary', missed: 'warning', failed: 'danger', disabled: 'info' } as any)[h] || 'info'
const healthLabel = (h: string) => ({
  normal: t('正常'), pending: t('等待首次执行'), running: t('执行中'), missed: t('未按时执行'), failed: t('执行失败'), disabled: t('已停用')
} as any)[h] || h
const healthTip = (row: any) => {
  if (row.cron_error) return row.cron_error
  if (row.health === 'missed') return t('应于 {time} 执行，但未检测到执行记录', { time: fmt(row.expected_run_at, 'YYYY-MM-DD HH:mm') })
  if (row.health === 'failed') return row.last_message || ''
  return ''
}

// ---------- 任务列表 ----------
const tasks = ref<any[]>([])
const scheduler = ref<any>({})
const loading = ref(false)
const switching = reactive<Record<string, boolean>>({})
const runningKeys = reactive<Record<string, boolean>>({})

const summary = computed(() => ({
  total: tasks.value.length,
  enabled: tasks.value.filter(x => x.enabled).length,
  success7d: tasks.value.reduce((s, x) => s + x.stats_7d.success, 0),
  failed7d: tasks.value.reduce((s, x) => s + x.stats_7d.failed, 0),
  abnormal: tasks.value.filter(x => x.health === 'missed' || x.health === 'failed').length,
}))

const schedulerTip = computed(() => {
  const s = scheduler.value
  if (!s.started_at) return t('调度器未启动，定时任务不会自动执行，请检查后端服务日志')
  if (!s.alive) return t('调度器超过 2 分钟未检查任务，可能已停止工作，请检查后端服务')
  return t('启动于 {time}，每分钟检查一次待执行任务', { time: fmt(s.started_at) })
})

let pollTimer: number | null = null
let hadRunning = false

async function loadTasks(silent = false) {
  if (!silent) loading.value = true
  try {
    const res: any = await scheduledTaskApi.getList()
    tasks.value = res.data || []
    scheduler.value = res.scheduler || {}
  } catch (e: any) {
    if (!silent) ElMessage.error(e.response?.data?.error || t('获取定时任务列表失败'))
  } finally {
    loading.value = false
  }
}

function schedulePoll() {
  if (pollTimer) clearTimeout(pollTimer)
  const anyRunning = tasks.value.some(x => x.running)
  pollTimer = window.setTimeout(async () => {
    await loadTasks(true)
    const nowRunning = tasks.value.some(x => x.running)
    // 有任务执行中或刚执行结束时同步刷新执行记录
    if (nowRunning || hadRunning) loadLogs(true)
    hadRunning = nowRunning
    schedulePoll()
  }, anyRunning ? 4000 : 30000)
}

async function refreshAll() {
  await Promise.all([loadTasks(), loadLogs()])
  schedulePoll()
}

async function toggleEnabled(row: any, val: boolean) {
  switching[row.task_key] = true
  try {
    await scheduledTaskApi.update(row.task_key, { enabled: val })
    ElMessage.success(val ? t('已启用') : t('已停用'))
    await loadTasks(true)
  } catch (e: any) {
    ElMessage.error(e.response?.data?.error || t('操作失败'))
  } finally {
    switching[row.task_key] = false
  }
}

async function handleRun(row: any) {
  try {
    const review = ['equipment_depreciation_allocate', 'personnel_cost_allocate'].includes(row.task_key)
    const msg = t('确定立即执行「{name}」吗？', { name: t(row.task_name) })
    await ElMessageBox.confirm(review ? msg + t('提交 admin 确认，满 72 小时未确认将自动入账。') : msg, t('提示'), { type: 'warning' })
  } catch {
    return
  }
  runningKeys[row.task_key] = true
  row.running = true
  try {
    const res: any = await scheduledTaskApi.run(row.task_key)
    if (res.status === 'success') ElMessage.success(`${t('执行成功')}：${res.message}`)
    else if (res.status === 'failed') ElMessage.error(`${t('执行失败')}：${res.message}`)
    else ElMessage.info(res.message)
  } catch (e: any) {
    ElMessage.error(e.response?.data?.error || t('执行失败'))
  } finally {
    runningKeys[row.task_key] = false
    await Promise.all([loadTasks(true), loadLogs(true)])
    hadRunning = tasks.value.some(x => x.running)
    schedulePoll()
  }
}

// ---------- 修改周期 ----------
const editVisible = ref(false)
const editTask = ref<any>(null)
const saving = ref(false)
const cronInput = ref('')
const builder = reactive<Builder>({ mode: 'daily', interval: 5, minute: 0, time: '02:00', weekday: 1, day: 1 })
const preview = reactive<{ loading: boolean; valid: boolean; error: string; next_runs: string[] }>({
  loading: false, valid: true, error: '', next_runs: []
})

function syncBuilder(expr: string) {
  const b = parseToBuilder(expr)
  if (b) Object.assign(builder, b)
  else builder.mode = 'custom'
}

function buildCron() {
  const [hh, mm] = (builder.time || '00:00').split(':').map(Number)
  switch (builder.mode) {
    case 'interval': cronInput.value = builder.interval === 1 ? '* * * * *' : `*/${builder.interval} * * * *`; break
    case 'hourly': cronInput.value = `${builder.minute ?? 0} * * * *`; break
    case 'daily': cronInput.value = `${mm} ${hh} * * *`; break
    case 'weekly': cronInput.value = `${mm} ${hh} * * ${builder.weekday}`; break
    case 'monthly': cronInput.value = `${mm} ${hh} ${builder.day ?? 1} * *`; break
    default: return // 自定义：保留当前表达式
  }
  requestPreview()
}

function onCronInput() {
  syncBuilder(cronInput.value)
  requestPreview()
}

let previewTimer: number | null = null
let previewSeq = 0
function requestPreview() {
  preview.loading = true
  if (previewTimer) clearTimeout(previewTimer)
  previewTimer = window.setTimeout(async () => {
    const seq = ++previewSeq
    try {
      const res: any = await scheduledTaskApi.previewCron(cronInput.value)
      if (seq !== previewSeq) return
      preview.valid = !!res.valid
      preview.error = res.error || ''
      preview.next_runs = res.next_runs || []
    } catch {
      if (seq !== previewSeq) return
      preview.valid = false
      preview.error = t('校验失败')
    } finally {
      if (seq === previewSeq) preview.loading = false
    }
  }, 300)
}

function openEdit(row: any) {
  editTask.value = row
  cronInput.value = row.cron_expr
  syncBuilder(row.cron_expr)
  editVisible.value = true
  requestPreview()
}

function restoreDefault() {
  if (!editTask.value) return
  cronInput.value = editTask.value.default_cron
  onCronInput()
}

async function saveCron() {
  if (!editTask.value) return
  saving.value = true
  try {
    await scheduledTaskApi.update(editTask.value.task_key, { cron_expr: cronInput.value })
    ElMessage.success(t('已保存'))
    editVisible.value = false
    await loadTasks(true)
  } catch (e: any) {
    ElMessage.error(e.response?.data?.error || t('保存失败'))
  } finally {
    saving.value = false
  }
}

// ---------- 执行记录 ----------
const logs = ref<any[]>([])
const logTotal = ref(0)
const logPage = ref(1)
const logPageSize = ref(10)
const logLoading = ref(false)
// 执行记录筛选行已移除，仅保留点击「执行记录」时按任务过滤（卡片标题以标签形式展示当前过滤）
const logFilters = reactive<{ task_key?: string }>({})
const taskNameOf = (key: string) => tasks.value.find((t: any) => t.task_key === key)?.task_name || key
const logCardRef = ref<any>(null)
// 表格高度由外层容器实际尺寸驱动：页面不出现滚动条，执行记录在卡片内部滚动
const pageRef = ref<HTMLElement | null>(null)
const logTableWrapRef = ref<HTMLElement | null>(null)
const logTableHeight = ref<number | undefined>(undefined)
// 挂载后再设置实测上限，避免 Element Plus 延迟写入初始高度，覆盖首次测量结果。
const taskTableMaxHeight = ref<number>()
let logResizeObserver: ResizeObserver | null = null
let pageResizeObserver: ResizeObserver | null = null

// 两张表共享剩余高度，先为默认的 10 条执行记录留出表头和行高。
const recalcTableHeights = () => {
  const task = pageRef.value?.querySelector<HTMLElement>('.task-table')
  const log = logTableWrapRef.value
  if (!task || !log) return
  const area = task.offsetHeight + log.clientHeight
  const reserve = Math.max(window.innerHeight < 700 ? 205 : 222, Math.floor(area / 2))
  taskTableMaxHeight.value = Math.max(90, Math.min(360, area - reserve))
}

async function loadLogs(silent = false) {
  if (!silent) logLoading.value = true
  try {
    const res: any = await scheduledTaskApi.getLogs({
      page: logPage.value,
      page_size: logPageSize.value,
      task_key: logFilters.task_key || undefined,
    })
    logs.value = res.data || []
    logTotal.value = res.total || 0
  } catch (e: any) {
    if (!silent) ElMessage.error(e.response?.data?.error || t('获取执行记录失败'))
  } finally {
    logLoading.value = false
  }
}

function searchLogs() {
  logPage.value = 1
  loadLogs()
}

function resetLogFilters() {
  logFilters.task_key = undefined
  searchLogs()
}

async function viewLogs(row: any) {
  logFilters.task_key = row.task_key
  searchLogs()
  await nextTick()
  logCardRef.value?.$el?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

function clearTaskFilter() {
  resetLogFilters()
}

const detailVisible = ref(false)
const detail = ref<any>(null)
function showLogDetail(row: any) {
  detail.value = row
  detailVisible.value = true
}

onMounted(() => {
  refreshAll()
  if (logTableWrapRef.value) {
    logResizeObserver = new ResizeObserver((entries) => {
      const h = Math.floor(entries[0]?.contentRect.height || 0)
      if (h > 0) logTableHeight.value = Math.max(60, h)
    })
    logResizeObserver.observe(logTableWrapRef.value)
  }
  // 窗口尺寸变化（含多语言换行）时重新分配两个表格的高度
  pageResizeObserver = new ResizeObserver(() => recalcTableHeights())
  if (pageRef.value) pageResizeObserver.observe(pageRef.value)
  recalcTableHeights()
})
onBeforeUnmount(() => {
  if (pollTimer) clearTimeout(pollTimer)
  if (previewTimer) clearTimeout(previewTimer)
  logResizeObserver?.disconnect()
  pageResizeObserver?.disconnect()
})
</script>

<style scoped>
.scheduled-tasks {
  padding: 0;
  /* 整页固定为可视区域高度：内容不再撑出页面滚动条，表格在卡片内部滚动 */
  height: 100%;
  min-height: 0;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.stat-grid {
  display: grid;
  grid-template-columns: repeat(5, 1fr);
  gap: 12px;
  margin-bottom: 12px;
  flex: 0 0 auto;
}

.stat-card {
  background: #fff;
  border-radius: 12px;
  padding: 10px 12px;
  text-align: center;
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.06);
}

.stat-value {
  font-size: 20px;
  font-weight: bold;
  line-height: 1.25;
  margin-bottom: 2px;
}

.stat-label {
  font-size: 12px;
  color: #909399;
  line-height: 1.4;
}

.table-card {
  border-radius: 12px;
  margin-bottom: 12px;
  flex: 0 0 auto;
}

/* 执行记录卡片：吃掉剩余高度，表格自己滑 */
.log-card {
  margin-bottom: 0;
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.log-card :deep(.el-card__body) {
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
  flex-direction: column;
}

.log-table-wrap {
  flex: 1 1 auto;
  min-height: 0;
}

.table-card :deep(.el-card__header) {
  padding: 6px 12px;
}

.table-card :deep(.el-card__body) {
  padding: 16px;
}

.card-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.card-title {
  display: flex;
  align-items: center;
  gap: 12px;
  font-weight: 600;
  font-size: 15px;
}

.scheduler-tag {
  font-weight: normal;
}

.dot {
  display: inline-block;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  margin-right: 4px;
  vertical-align: middle;
}

.dot.ok {
  background: #67C23A;
  animation: blink 2s infinite;
}

.dot.bad {
  background: #F56C6C;
}

@keyframes blink {
  50% { opacity: 0.3; }
}

.sub-text {
  color: #909399;
  font-size: 12px;
  font-weight: normal;
}

.warn-text {
  color: #E6A23C;
  font-size: 12px;
}

.ml6 {
  margin-left: 6px;
}

.task-name {
  font-weight: 500;
}

.desc-icon {
  margin-left: 4px;
  color: #909399;
  vertical-align: -2px;
  cursor: help;
}

.ok-num {
  color: #67C23A;
  font-weight: 600;
}

.bad-num {
  color: #F56C6C;
  font-weight: 600;
}

.sep {
  margin: 0 4px;
  color: #c0c4cc;
}

.compact-table :deep(.el-table__cell) {
  padding: 4px 0;
}

/* 任务列表：行高再压一档，让任务尽量一屏看完 */
.task-table :deep(.el-table__cell) {
  padding: 2px 0;
}

.compact-table :deep(.cell) {
  line-height: 20px;
  white-space: nowrap;
}

.pagination-container {
  margin-top: 10px;
  display: flex;
  justify-content: flex-end;
  flex: 0 0 auto;
}

.cron-help {
  font-size: 12px;
  color: #909399;
  line-height: 18px;
  margin-top: 4px;
}

/* 笔记本小屏：进一步压缩概览卡片与间距，把高度留给两张表格 */
@media (max-height: 820px) {
  .stat-card {
    display: flex;
    justify-content: center;
    gap: 8px;
    align-items: center;
    padding: 3px 10px;
  }
  .table-card :deep(.el-card__header) { padding: 3px 12px; }
  .stat-value {
    font-size: 18px;
  }
  .stat-label {
    font-size: 11px;
  }
  .stat-grid {
    gap: 10px;
    margin-bottom: 8px;
  }
  .table-card {
    margin-bottom: 8px;
  }
  .pagination-container {
    margin-top: 6px;
  }
}

.preview-box {
  line-height: 22px;
}

.preview-item {
  font-family: Consolas, Monaco, monospace;
  font-size: 13px;
  color: #303133;
}

.reset-btn {
  float: left;
  margin-top: 8px;
}

.error-pre {
  margin: 0;
  max-height: 300px;
  overflow: auto;
  background: #f5f7fa;
  padding: 10px;
  border-radius: 4px;
  font-size: 12px;
  white-space: pre-wrap;
  word-break: break-all;
}
</style>

<style>
.task-desc-tip {
  max-width: 420px;
  line-height: 1.6;
}
</style>
