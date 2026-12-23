<template>
  <div class="tf-page">
    <!-- 氛围背景：极光 + 网格 + 漂浮光斑 -->
    <div class="tf-bg" aria-hidden="true">
      <div class="tf-aurora a1"></div>
      <div class="tf-aurora a2"></div>
      <div class="tf-aurora a3"></div>
      <div class="tf-mesh"></div>
    </div>

    <!-- 指挥台头部（无模块大标题，指挥栏即页首） -->
    <header class="tf-command">
      <div class="tf-controls">
        <div class="tf-scopes" role="tablist">
          <button
            v-for="s in scopes"
            :key="s.key"
            class="tf-scope"
            :class="{ active: filters.scope === s.key }"
            role="tab"
            :aria-selected="filters.scope === s.key"
            @click="setScope(s.key)"
          >
            {{ $t(s.label) }}
            <span v-if="s.count" class="tf-scope-count">{{ s.count }}</span>
          </button>
        </div>

        <div class="tf-search">
          <el-icon class="tf-search-icon"><Search /></el-icon>
          <input
            v-model="filters.keyword"
            :placeholder="$t('搜索任务编号/标题/人员')"
            @keyup.enter="search"
          />
          <button v-if="filters.keyword" class="tf-search-clear" @click="filters.keyword = ''; search()">×</button>
        </div>

        <div class="tf-status-seg">
          <button
            v-for="st in statusOptions"
            :key="st.value"
            class="tf-seg"
            :class="{ active: filters.status === st.value }"
            @click="setStatus(st.value)"
          >{{ $t(st.label) }}</button>
        </div>

        <el-select v-model="sort" class="tf-sort" @change="search">
          <el-option :label="$t('最近更新')" value="updated" />
          <el-option :label="$t('优先级')" value="priority" />
          <el-option :label="$t('截止日期')" value="due" />
        </el-select>

        <button class="tf-create" @click="openCreate">
          <el-icon><Plus /></el-icon>
          <span>{{ $t('新建任务') }}</span>
        </button>

        <!-- 沉浸页顶栏控件：语言切换 + 账号（系统顶栏已隐藏） -->
        <div class="tf-utils">
          <el-dropdown trigger="click" popper-class="tf-popper" @command="(c: string) => setLocale(c)">
            <button type="button" class="tf-util-btn">
              <span>{{ currentLocaleName }}</span>
              <el-icon :size="12"><ArrowDown /></el-icon>
            </button>
            <template #dropdown>
              <el-dropdown-menu>
                <el-dropdown-item
                  v-for="l in LOCALES"
                  :key="l.code"
                  :command="l.code"
                  :class="{ 'locale-active': locale === l.code }"
                >{{ l.name }}</el-dropdown-item>
              </el-dropdown-menu>
            </template>
          </el-dropdown>
          <el-dropdown trigger="click" popper-class="tf-popper" @command="onUserCommand">
            <button type="button" class="tf-util-user" :title="roleLabel">
              <span class="tf-avatar sm" :style="avatarStyle(userStore.displayName)">{{ initials(userStore.displayName) }}</span>
              <span class="tf-util-name">{{ userStore.displayName }}</span>
              <el-icon :size="12"><ArrowDown /></el-icon>
            </button>
            <template #dropdown>
              <el-dropdown-menu>
                <el-dropdown-item command="logout">
                  <el-icon><SwitchButton /></el-icon>{{ $t('退出登录') }}
                </el-dropdown-item>
              </el-dropdown-menu>
            </template>
          </el-dropdown>
        </div>
      </div>
    </header>

    <!-- 指标舱 -->
    <section class="tf-kpis">
      <button
        v-for="k in kpis"
        :key="k.key"
        class="tf-kpi"
        :class="[k.tone, { active: k.active }]"
        :style="{ '--kpi-color': k.color }"
        @click="k.onClick()"
      >
        <span class="tf-kpi-icon"><el-icon :size="18"><component :is="k.icon" /></el-icon></span>
        <span class="tf-kpi-body">
          <span class="tf-kpi-value">{{ k.value }}</span>
          <span class="tf-kpi-label">{{ $t(k.label) }}</span>
        </span>
        <span class="tf-kpi-bar"></span>
      </button>
    </section>

    <!-- 任务卡片矩阵（区域内滚动，页面本身不滚动） -->
    <section class="tf-board">
      <div ref="boardRef" class="tf-scroll" tabindex="0">
      <div v-if="loading" class="tf-grid">
        <div v-for="n in 6" :key="n" class="tf-card tf-skeleton">
          <div class="sk-line w40"></div>
          <div class="sk-line w80"></div>
          <div class="sk-line w60"></div>
          <div class="sk-chain"><span v-for="m in 3" :key="m" class="sk-dot"></span></div>
          <div class="sk-line w50"></div>
        </div>
      </div>

      <div v-else-if="!list.length" class="tf-empty">
        <svg class="tf-empty-orbit" viewBox="0 0 200 200" aria-hidden="true">
          <circle cx="100" cy="100" r="70" class="orbit-ring" />
          <circle cx="100" cy="100" r="46" class="orbit-ring r2" />
          <circle cx="100" cy="30" r="7" class="orbit-dot d1" />
          <circle cx="146" cy="100" r="5" class="orbit-dot d2" />
          <circle cx="100" cy="100" r="12" class="orbit-core" />
        </svg>
        <p class="tf-empty-title">{{ $t('暂无任务') }}</p>
        <p class="tf-empty-sub">{{ $t('发起人指派 · 逐级转派 · 当前处理人结束') }}</p>
        <button class="tf-create" @click="openCreate">
          <el-icon><Plus /></el-icon><span>{{ $t('创建第一个任务') }}</span>
        </button>
      </div>

      <div v-else class="tf-grid">
        <article
          v-for="(row, idx) in list"
          :key="row.id"
          class="tf-card"
          :class="[`prio-${row.priority}`, { done: row.status === 'finished', mine: row.can_act }]"
          :style="{ '--i': idx }"
          @click="openDetail(row)"
        >
          <span class="tf-card-edge"></span>
          <span class="tf-card-sheen"></span>

          <div class="tf-card-top">
            <span class="tf-no">{{ row.task_no }}</span>
            <span class="tf-status" :class="row.status === 'finished' ? 'ok' : 'live'">
              <i class="tf-dot"></i>{{ statusLabel(row) }}
            </span>
          </div>

          <h3 class="tf-title">{{ row.title }}</h3>
          <p class="tf-desc">{{ row.description || '—' }}</p>

          <div class="tf-chain" :title="$t('流转链路')">
            <template v-for="(node, i) in chainView(row)" :key="i">
              <div
                class="tf-node"
                :class="{
                  current: isCurrentNode(row, node, i),
                  creator: node.kind === 'creator',
                  more: node.more,
                  finished: row.status === 'finished' && i === chainView(row).length - 1
                }"
              >
                <span v-if="node.more" class="tf-avatar tf-more">+{{ node.count }}</span>
                <span v-else class="tf-avatar" :style="avatarStyle(node.name)">{{ initials(node.name) }}</span>
                <span class="tf-node-name">{{ node.more ? $t('流转链路') : node.name }}</span>
                <span v-if="isCurrentNode(row, node, i)" class="tf-node-tag">{{ $t('当前') }}</span>
                <span v-else-if="node.kind === 'creator'" class="tf-node-tag creator">{{ $t('发起') }}</span>
              </div>
              <span v-if="i < chainView(row).length - 1" class="tf-link">
                <svg viewBox="0 0 24 8" preserveAspectRatio="none"><path d="M0 4 H18 M14 1 L19 4 L14 7" /></svg>
              </span>
            </template>
          </div>

          <div class="tf-meta">
            <span class="tf-due" :class="{ overdue: isOverdue(row) }">
              <el-icon><Calendar /></el-icon>
              {{ row.review_due_at ? formatTime(row.review_due_at) : row.due_date || '—' }}
              <em v-if="isOverdue(row)">{{ $t('逾期') }}</em>
            </span>
            <span class="tf-steps">
              <el-icon><Connection /></el-icon>{{ row.step_count }}
            </span>
            <span v-if="attCount(row)" class="tf-atts" :title="$t('共 {n} 个附件', { n: attCount(row) })">
              <el-icon><Paperclip /></el-icon>{{ attCount(row) }}
            </span>
            <span class="tf-time">{{ formatTime(row.updated_at) }}</span>
          </div>

          <div class="tf-actions" @click.stop>
            <button v-if="row.can_act && row.review_due_at" class="tf-btn green" @click="openDetail(row)">
              <el-icon><CircleCheck /></el-icon>{{ $t('核对并确认') }}
            </button>
            <button v-else class="tf-btn ghost" @click="openDetail(row)">
              <el-icon><View /></el-icon>{{ $t('详情') }}
            </button>
            <template v-if="row.can_act && !row.review_due_at">
              <button class="tf-btn amber" @click="openTransfer(row)">
                <el-icon><Switch /></el-icon>{{ $t('转派') }}
              </button>
              <button class="tf-btn green" @click="finishTask(row)">
                <el-icon><CircleCheck /></el-icon>{{ $t('结束任务') }}
              </button>
            </template>
          </div>

          <span class="tf-prio" :class="`p${row.priority}`">{{ priorityLabel(row.priority) }}</span>
        </article>
      </div>
      </div>
      <div v-if="boardOverflow" class="tf-board-fade" aria-hidden="true"></div>
    </section>

    <footer v-if="total > 0" class="tf-pager">
      <el-pagination
        v-model:current-page="page"
        v-model:page-size="pageSize"
        background
        layout="total, sizes, prev, pager, next"
        :total="total"
        :page-sizes="[12, 24, 48]"
        @current-change="loadList"
        @size-change="onSizeChange"
      />
    </footer>

    <!-- 新建任务 -->
    <el-dialog v-model="createVisible" :title="$t('新建任务')" width="580px" class="tf-dialog" destroy-on-close>
      <el-form ref="createFormRef" :model="createForm" :rules="createRules" label-width="96px" class="tf-form">
        <el-form-item :label="$t('任务标题')" prop="title">
          <el-input v-model="createForm.title" :placeholder="$t('请填写任务标题')" maxlength="200" show-word-limit />
        </el-form-item>
        <el-form-item :label="$t('任务说明')">
          <el-input v-model="createForm.description" type="textarea" :rows="3" maxlength="1000" show-word-limit />
        </el-form-item>
        <el-form-item :label="$t('优先级')">
          <div class="tf-prio-picker">
            <button
              v-for="p in [1, 2, 3]"
              :key="p"
              type="button"
              class="tf-prio-opt"
              :class="[`p${p}`, { active: createForm.priority === p }]"
              @click="createForm.priority = p"
            >{{ priorityLabel(p) }}</button>
          </div>
        </el-form-item>
        <el-form-item :label="$t('截止日期')">
          <el-date-picker v-model="createForm.due_date" type="date" value-format="YYYY-MM-DD" :placeholder="$t('截止日期')" style="width: 100%" />
        </el-form-item>
        <el-form-item :label="$t('指派给')" prop="assignee_id">
          <el-select v-model="createForm.assignee_id" filterable :placeholder="$t('请选择指派人员')" style="width: 100%">
            <el-option v-for="p in personnelList" :key="p.id" :label="personnelLabel(p)" :value="p.id" />
          </el-select>
          <div class="tf-hint">{{ $t('仅显示已开通账号的在职人员') }}</div>
        </el-form-item>
        <el-form-item :label="$t('备注')">
          <el-input v-model="createForm.remark" maxlength="500" :placeholder="$t('备注')" />
        </el-form-item>
        <el-form-item :label="$t('附件')">
          <AttachmentManager v-model="createForm.attachments" />
        </el-form-item>
      </el-form>
      <template #footer>
        <button class="tf-btn ghost" @click="createVisible = false">{{ $t('取消') }}</button>
        <button class="tf-btn primary" :disabled="submitting" @click="submitCreate">{{ $t('确定') }}</button>
      </template>
    </el-dialog>

    <!-- 转派 -->
    <el-dialog v-model="transferVisible" :title="$t('转派')" width="520px" class="tf-dialog" destroy-on-close>
      <div v-if="transferTask" class="tf-transfer-head">
        <span class="tf-avatar" :style="avatarStyle(transferTask.current_personnel_name)">{{ initials(transferTask.current_personnel_name) }}</span>
        <div>
          <p class="tf-transfer-title">{{ transferTask.title }}</p>
          <p class="tf-transfer-sub">{{ $t('当前处理人') }}：{{ transferTask.current_personnel_name }}</p>
        </div>
      </div>
      <el-form label-width="96px" class="tf-form">
        <el-form-item :label="$t('转派给')" required>
          <el-select v-model="transferForm.to_personnel_id" filterable :placeholder="$t('请选择转派人员')" style="width: 100%">
            <el-option v-for="p in transferCandidates" :key="p.id" :label="personnelLabel(p)" :value="p.id" />
          </el-select>
          <div class="tf-hint">{{ $t('仅显示已开通账号的在职人员') }}</div>
        </el-form-item>
        <el-form-item :label="$t('转派说明')">
          <el-input v-model="transferForm.remark" type="textarea" :rows="2" maxlength="500" />
        </el-form-item>
      </el-form>
      <template #footer>
        <button class="tf-btn ghost" @click="transferVisible = false">{{ $t('取消') }}</button>
        <button class="tf-btn amber" :disabled="submitting" @click="submitTransfer">{{ $t('确定') }}</button>
      </template>
    </el-dialog>

    <!-- 任务详情：流程全景 -->
    <el-drawer v-model="detailVisible" :title="$t('任务详情')" size="600px" class="tf-drawer" destroy-on-close>
      <div v-if="detailLoading" class="tf-detail-loading">
        <span class="tf-spinner"></span>
      </div>
      <div v-else-if="detail" class="tf-detail">
        <div class="tf-detail-hero" :class="`prio-${detail.priority}`">
          <div class="tf-detail-tags">
            <span class="tf-status" :class="detail.status === 'finished' ? 'ok' : 'live'">
              <i class="tf-dot"></i>{{ statusLabel(detail) }}
            </span>
            <span class="tf-prio" :class="`p${detail.priority}`">{{ priorityLabel(detail.priority) }}</span>
            <span class="tf-no">{{ detail.task_no }}</span>
          </div>
          <h2>{{ detail.title }}</h2>
          <p v-if="detail.review" class="tf-detail-desc">
            {{ detail.status === 'finished' ? $t('已写入支出明细') : $t('提交 admin 确认，满 72 小时未确认将自动入账。') }}
          </p>
          <p v-else-if="detail.description" class="tf-detail-desc">{{ detail.description }}</p>
        </div>

        <div class="tf-detail-grid">
          <div class="tf-field"><label>{{ $t('发起人') }}</label><span>{{ detail.creator_name }}</span></div>
          <div class="tf-field"><label>{{ $t('当前处理人') }}</label><span class="hl">{{ detail.current_personnel_name || '—' }}</span></div>
          <div class="tf-field"><label>{{ $t('创建时间') }}</label><span>{{ formatTime(detail.created_at) }}</span></div>
          <div v-if="detail.review" class="tf-field"><label>{{ $t('自动确认时间') }}</label><span>{{ formatTime(detail.review_due_at) }}</span></div>
          <div v-else class="tf-field"><label>{{ $t('截止日期') }}</label><span :class="{ overdue: isOverdue(detail) }">{{ detail.due_date || '—' }}</span></div>
          <div class="tf-field"><label>{{ $t('流转次数') }}</label><span>{{ detail.step_count }}</span></div>
          <div class="tf-field"><label>{{ $t('结束时间') }}</label><span>{{ detail.status === 'finished' ? formatTime(detail.finished_at) : '—' }}</span></div>
        </div>

        <section v-if="detail.review" class="tf-section cost-review">
          <MonthlyCostReview :key="detail.id" :review="detail.review"
            :editable="detail.permissions.can_confirm_cost" :busy="confirming" @confirm="confirmCost(detail, $event)" />
        </section>

        <div class="tf-section">
          <h4>{{ $t('流程人员') }}</h4>
          <div class="tf-people">
            <span v-for="p in detail.participants" :key="p.personnel_id" class="tf-person">
              <span class="tf-avatar sm" :style="avatarStyle(p.name)">{{ initials(p.name) }}</span>{{ p.name }}
            </span>
            <span v-if="!detail.participants || !detail.participants.length" class="tf-muted">—</span>
          </div>
        </div>

        <div class="tf-section">
          <h4>{{ $t('流转记录') }}</h4>
          <div v-if="detail.steps && detail.steps.length" class="tf-timeline">
            <div
              v-for="(s, i) in detail.steps"
              :key="s.id"
              class="tf-step"
              :class="[s.action, { last: i === detail.steps.length - 1 }]"
            >
              <span class="tf-step-node">
                <el-icon v-if="s.action === 'finish'" :size="12"><Check /></el-icon>
                <el-icon v-else-if="s.action === 'transfer'" :size="12"><Switch /></el-icon>
                <el-icon v-else :size="12"><Promotion /></el-icon>
              </span>
              <div class="tf-step-body">
                <div class="tf-step-head">
                  <span class="tf-step-action">{{ detail.review && s.action === 'finish' ? $t('已入账') : actionLabel(s.action) }}</span>
                  <span class="tf-step-time">{{ formatTime(s.created_at) }}</span>
                </div>
                <p class="tf-step-actor">
                  <template v-if="s.action === 'finish'">{{ s.from_name }} {{ detail.review ? '' : $t('结束任务') }}</template>
                  <template v-else>{{ s.from_name }} <i>→</i> {{ s.to_name }}</template>
                </p>
                <p v-if="s.remark" class="tf-step-remark">{{ s.remark }}</p>
              </div>
            </div>
          </div>
          <p v-else class="tf-muted">{{ $t('暂无流转记录') }}</p>
        </div>

        <div v-if="!detail.review" class="tf-section">
          <h4>{{ $t('附件') }}</h4>
          <AttachmentManager readonly :model-value="parseAttachments(detail.attachments)" />
        </div>

        <div v-if="detail.permissions && (detail.permissions.can_transfer || detail.permissions.can_finish)" class="tf-detail-actions">
          <button v-if="detail.permissions.can_transfer" class="tf-btn amber" @click="openTransferFromDetail">
            <el-icon><Switch /></el-icon>{{ $t('转派') }}
          </button>
          <button v-if="detail.permissions.can_finish" class="tf-btn green" @click="finishFromDetail">
            <el-icon><CircleCheck /></el-icon>{{ $t('结束任务') }}
          </button>
        </div>
      </div>
    </el-drawer>
  </div>
</template>

<script setup lang="ts">
import { ref, reactive, computed, onMounted, onBeforeUnmount, nextTick, watch } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { ElMessage, ElMessageBox } from 'element-plus'
import {
  Plus, Search, Promotion, Calendar, Connection, View, Switch, CircleCheck, Check,
  Bell, FolderOpened, Loading, CircleCheckFilled, ArrowDown, SwitchButton, Paperclip
} from '@element-plus/icons-vue'
import { taskFlowApi, personnelApi } from '../api'
import { setLocale, LOCALES } from '../i18n'
import { useUserStore } from '../stores/user'
import AttachmentManager from '../components/AttachmentManager.vue'
import MonthlyCostReview from '../components/MonthlyCostReview.vue'

const { t, locale } = useI18n()
const userStore = useUserStore()
const router = useRouter()
const route = useRoute()

// 沉浸页顶栏：语言名 / 角色标签 / 退出登录（与系统顶栏行为一致）
const currentLocaleName = computed(() => LOCALES.find(l => l.code === locale.value)?.name || '中文')
const roleLabel = computed(() => {
  const roleMap: Record<string, string> = {
    admin: t('系统管理员'), project_manager: t('项目经理'), equipment_admin: t('设备管理员'),
    operator: t('操作员'), finance: t('财务人员'), personnel: t('普通员工'),
  }
  const role = (userStore.userInfo as any)?.role || ''
  return roleMap[role] || role
})
const onUserCommand = async (command: string) => {
  if (command === 'logout') {
    await userStore.logout()
    ElMessage.success(t('已退出登录'))
    router.push('/login')
  }
}

const filters = reactive({ keyword: '', status: '', scope: 'all' })
const sort = ref('updated')
const list = ref<any[]>([])
const total = ref(0)
const pendingCount = ref(0)
const createdCount = ref(0)
const inProgressCount = ref(0)
const finishedCount = ref(0)
const page = ref(1)
const pageSize = ref(12)
const loading = ref(false)
const submitting = ref(false)

const personnelList = ref<any[]>([])

const createVisible = ref(false)
const createFormRef = ref()
const createForm = reactive<any>({ title: '', description: '', priority: 2, due_date: '', assignee_id: null, remark: '', attachments: [] })
const createRules = computed(() => ({
  title: [{ required: true, message: t('请填写任务标题'), trigger: 'blur' }],
  assignee_id: [{ required: true, message: t('请选择指派人员'), trigger: 'change' }]
}))

const transferVisible = ref(false)
const transferTask = ref<any>(null)
const transferForm = reactive<any>({ to_personnel_id: null, remark: '' })
const transferCandidates = computed(() =>
  personnelList.value.filter(p => !transferTask.value || p.id !== transferTask.value.current_personnel_id)
)

const detailVisible = ref(false)
const detailLoading = ref(false)
const detail = ref<any>(null)

const scopes = computed(() => [
  { key: 'all', label: '全部', count: total.value },
  { key: 'pending', label: '待我处理', count: pendingCount.value },
  { key: 'created', label: '我发起的', count: createdCount.value }
])
const statusOptions = [
  { value: '', label: '全部' },
  { value: 'in_progress', label: '进行中' },
  { value: 'finished', label: '已完成' }
]
const kpis = computed(() => [
  {
    key: 'pending', label: '待我处理', value: pendingCount.value, tone: 'cyan', color: '#00D4FF', icon: Bell,
    active: filters.scope === 'pending',
    onClick: () => setScope(filters.scope === 'pending' ? 'all' : 'pending')
  },
  {
    key: 'created', label: '我发起的', value: createdCount.value, tone: 'blue', color: '#1677FF', icon: FolderOpened,
    active: filters.scope === 'created',
    onClick: () => setScope(filters.scope === 'created' ? 'all' : 'created')
  },
  {
    key: 'live', label: '进行中', value: inProgressCount.value, tone: 'amber', color: '#F59E0B', icon: Loading,
    active: filters.status === 'in_progress',
    onClick: () => setStatus(filters.status === 'in_progress' ? '' : 'in_progress')
  },
  {
    key: 'done', label: '已完成', value: finishedCount.value, tone: 'green', color: '#22C55E', icon: CircleCheckFilled,
    active: filters.status === 'finished',
    onClick: () => setStatus(filters.status === 'finished' ? '' : 'finished')
  }
])

const formatTime = (v: any) => {
  if (!v) return '—'
  const d = new Date(v)
  if (isNaN(d.getTime())) return String(v).slice(0, 16)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}
const today = () => {
  const d = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}
const isOverdue = (row: any) => !!row.due_date && row.status !== 'finished' && String(row.due_date).slice(0, 10) < today()
const priorityLabel = (p: number) => (p === 1 ? t('低') : p === 3 ? t('高') : t('中'))
const statusLabel = (row: any) => row.review_due_at
  ? t(row.status === 'finished' ? '已入账' : '待确认')
  : t(row.status === 'finished' ? '已完成' : '进行中')
const actionLabel = (a: string) => (a === 'finish' ? t('结束任务') : a === 'transfer' ? t('转派') : t('发起指派'))
const personnelLabel = (p: any) => {
  const extra = p.department || p.employee_id
  return extra ? `${p.name}（${extra}）` : p.name
}

// 头像：中文名取末两字，英文名取首字母；颜色由姓名哈希到固定色板
const AVATAR_HUES = [190, 215, 262, 320, 32, 152, 172, 286]
const hashName = (name: string) => {
  let h = 0
  for (const ch of String(name || '')) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  return h
}
const initials = (name: string) => {
  const s = String(name || '').trim()
  if (!s) return '?'
  if (/[\u4e00-\u9fa5]/.test(s)) return s.slice(-2)
  return s.split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase()
}
const avatarStyle = (name: string) => {
  const hue = AVATAR_HUES[hashName(name) % AVATAR_HUES.length]
  return {
    background: `linear-gradient(135deg, hsl(${hue} 90% 62%), hsl(${(hue + 40) % 360} 85% 48%))`,
    boxShadow: `0 0 12px hsl(${hue} 90% 60% / .45)`
  }
}

// 链路节点过多时折叠中间，保留发起人与当前处理人
const chainView = (row: any) => {
  const chain = row.chain || []
  if (chain.length <= 4) return chain
  return [chain[0], { more: true, count: chain.length - 3 }, chain[chain.length - 2], chain[chain.length - 1]]
}
const isCurrentNode = (row: any, node: any, i: number) =>
  !node.more && row.status === 'in_progress' && i === chainView(row).length - 1

const loadList = async () => {
  loading.value = true
  try {
    const res: any = await taskFlowApi.getList({
      keyword: filters.keyword || undefined,
      status: filters.status || undefined,
      scope: filters.scope === 'all' ? undefined : filters.scope,
      sort: sort.value,
      page: page.value,
      page_size: pageSize.value
    })
    list.value = res.data || []
    total.value = res.total || 0
    pendingCount.value = res.pending_count || 0
    createdCount.value = res.created_count || 0
    inProgressCount.value = res.in_progress_count || 0
    finishedCount.value = res.finished_count || 0
  } catch (e: any) {
    ElMessage.error(e?.response?.data?.error || e?.message || '加载失败')
  } finally {
    loading.value = false
  }
}

const loadPersonnel = async () => {
  if (personnelList.value.length) return
  try {
    // 指派/转派对象须能登录处理任务：仅拉取已开通账号的在职人员
    const res: any = await personnelApi.getActive({ account_enabled: 1 })
    personnelList.value = res.data || []
  } catch {
    personnelList.value = []
  }
}

const search = () => { page.value = 1; loadList() }
const setScope = (s: string) => { filters.scope = s; search() }
const setStatus = (s: string) => { filters.status = s; search() }
const onSizeChange = () => { page.value = 1; loadList() }

// 附件口径同设备/合同/项目：后端存 JSON 字符串，前端容错解析
const parseAttachments = (v: any): any[] => {
  if (!v) return []
  try {
    const a = typeof v === 'string' ? JSON.parse(v) : v
    return Array.isArray(a) ? a : []
  } catch { return [] }
}
const attCount = (row: any) => parseAttachments(row.attachments).length

// 一屏布局：卡片矩阵在区域内滚动（隐藏滚动条），溢出时底部渐变提示可继续滚动
const boardRef = ref<HTMLElement | null>(null)
const boardOverflow = ref(false)
const syncBoardOverflow = () => {
  const el = boardRef.value
  boardOverflow.value = !!el && el.scrollHeight > el.clientHeight + 4
}
watch([list, loading], () => nextTick(syncBoardOverflow))

const openCreate = async () => {
  createForm.title = ''
  createForm.description = ''
  createForm.priority = 2
  createForm.due_date = ''
  createForm.assignee_id = null
  createForm.remark = ''
  createForm.attachments = []
  createVisible.value = true
  await loadPersonnel()
}

const submitCreate = async () => {
  if (!createFormRef.value) return
  const valid = await createFormRef.value.validate().catch(() => false)
  if (!valid) return
  submitting.value = true
  try {
    await taskFlowApi.create({ ...createForm })
    ElMessage.success(t('任务创建成功'))
    createVisible.value = false
    if (filters.scope === 'pending') filters.scope = 'all'
    page.value = 1
    await loadList()
  } catch (e: any) {
    ElMessage.error(e?.response?.data?.error || e?.message || '创建失败')
  } finally {
    submitting.value = false
  }
}

const openTransfer = async (row: any) => {
  transferTask.value = row
  transferForm.to_personnel_id = null
  transferForm.remark = ''
  transferVisible.value = true
  await loadPersonnel()
}
const openTransferFromDetail = async () => {
  if (!detail.value) return
  await openTransfer(detail.value)
}

const submitTransfer = async () => {
  if (!transferTask.value) return
  if (!transferForm.to_personnel_id) {
    ElMessage.warning(t('请选择转派人员'))
    return
  }
  submitting.value = true
  try {
    await taskFlowApi.transfer(transferTask.value.id, { ...transferForm })
    ElMessage.success(t('转派成功'))
    transferVisible.value = false
    await loadList()
    if (detailVisible.value) await loadDetail(transferTask.value.id)
  } catch (e: any) {
    ElMessage.error(e?.response?.data?.error || e?.message || '转派失败')
  } finally {
    submitting.value = false
  }
}

const money = (amount: number) => Number(amount).toLocaleString('zh-CN', { maximumFractionDigits: 2 })
const confirming = ref(false)
const confirmCost = async (row: any, draft: { total: number; edits: object[] }) => {
  if (confirming.value) return
  confirming.value = true
  try {
    await ElMessageBox.confirm(
      row.title + ' · Rp ' + money(draft.total) + '。' + t('确认后将替换本月同类系统支出，是否继续？'),
      t('确认入账'),
      { confirmButtonText: t('确认入账'), cancelButtonText: t('取消'), type: 'warning', customClass: 'tf-msgbox' }
    )
    await taskFlowApi.confirmCost(row.id, draft.edits)
    ElMessage.success(t('已写入支出明细'))
  } catch (e: any) {
    if (e === 'cancel' || e === 'close') return
    ElMessage.error(e?.response?.data?.error || t('确认失败，请刷新后重试'))
    if (e?.response?.status !== 409) return
  } finally {
    confirming.value = false
  }
  await loadList()
  if (detailVisible.value && detail.value?.id === row.id) await loadDetail(row.id)
}

const finishTask = async (row: any) => {
  try {
    await ElMessageBox.confirm(t('确认结束该任务？'), t('结束任务'), {
      type: 'warning',
      confirmButtonText: t('确定'),
      cancelButtonText: t('取消'),
      customClass: 'tf-msgbox'
    })
  } catch {
    return
  }
  try {
    await taskFlowApi.finish(row.id)
    ElMessage.success(t('任务已结束'))
    await loadList()
    if (detailVisible.value && detail.value?.id === row.id) await loadDetail(row.id)
  } catch (e: any) {
    ElMessage.error(e?.response?.data?.error || e?.message || '结束任务失败')
  }
}
const finishFromDetail = async () => {
  if (!detail.value) return
  await finishTask(detail.value)
}

const loadDetail = async (id: number) => {
  detailLoading.value = true
  detail.value = null
  try {
    const res: any = await taskFlowApi.getDetail(id)
    detail.value = res.data
  } catch (e: any) {
    ElMessage.error(e?.response?.data?.error || e?.message || '加载详情失败')
    detailVisible.value = false
  } finally {
    detailLoading.value = false
  }
}

const openDetail = async (row: any) => {
  detailVisible.value = true
  await loadDetail(row.id)
}

onMounted(async () => {
  // 新任务弹窗/外部入口：?scope=pending 直达「待我处理」页签，?focus=<id> 自动打开任务详情
  const q = route.query
  if (q.scope === 'pending' || q.scope === 'created') filters.scope = String(q.scope)
  await loadList()
  if (q.focus) openDetail({ id: Number(q.focus) })
  if (q.focus || q.scope) router.replace({ query: {} })
  window.addEventListener('resize', syncBoardOverflow)
})
// 已停留在本页时点击弹窗「立即查看」：路由仅 query 变化不重建组件，监听 focus 补开详情
watch(() => route.query.focus, (v) => {
  if (!v) return
  openDetail({ id: Number(v) })
  router.replace({ query: {} })
})
// 汇总卡「前往处理」同理：补切「待我处理」页签并刷新列表
watch(() => route.query.scope, (v) => {
  if (v !== 'pending' && v !== 'created') return
  setScope(String(v))
  router.replace({ query: {} })
})
onBeforeUnmount(() => window.removeEventListener('resize', syncBoardOverflow))
</script>

<style scoped>
.tf-page {
  position: relative;
  height: 100vh;
  margin: -20px;
  padding: 16px 26px 14px;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background: radial-gradient(1200px 600px at 80% -10%, #10233f 0%, transparent 60%),
    radial-gradient(900px 500px at -10% 110%, #0d1f38 0%, transparent 55%),
    linear-gradient(160deg, #0a1628 0%, #0b1a30 55%, #091324 100%);
  color: #e6f0ff;
  overflow: hidden;
}
.tf-bg { position: absolute; inset: 0; pointer-events: none; }
.tf-aurora { position: absolute; border-radius: 50%; filter: blur(70px); opacity: .35; }
.tf-aurora.a1 { width: 420px; height: 420px; left: -120px; top: -140px; background: radial-gradient(circle, #1677ff, transparent 70%); animation: tf-drift 16s ease-in-out infinite alternate; }
.tf-aurora.a2 { width: 360px; height: 360px; right: -80px; top: 120px; background: radial-gradient(circle, #00d4ff, transparent 70%); animation: tf-drift 20s ease-in-out infinite alternate-reverse; }
.tf-aurora.a3 { width: 300px; height: 300px; left: 40%; bottom: -160px; background: radial-gradient(circle, #7c3aed, transparent 70%); opacity: .22; animation: tf-drift 24s ease-in-out infinite alternate; }
.tf-mesh {
  position: absolute; inset: 0;
  background-image: linear-gradient(rgba(0, 212, 255, .05) 1px, transparent 1px),
    linear-gradient(90deg, rgba(0, 212, 255, .05) 1px, transparent 1px);
  background-size: 44px 44px;
  mask-image: radial-gradient(800px 500px at 50% 0%, #000 30%, transparent 80%);
}
@keyframes tf-drift { from { transform: translate3d(0, 0, 0) scale(1); } to { transform: translate3d(40px, 30px, 0) scale(1.12); } }

.tf-command { position: relative; flex: none; display: flex; flex-wrap: wrap; gap: 16px; align-items: center; justify-content: space-between; margin-bottom: 8px; }

.tf-controls { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; flex: 1 1 100%; }
.tf-utils { display: flex; align-items: center; gap: 8px; margin-left: auto; }
.tf-util-btn, .tf-util-user {
  display: inline-flex; align-items: center; gap: 7px; padding: 8px 12px; border-radius: 11px;
  background: rgba(13, 30, 54, .8); border: 1px solid rgba(0, 212, 255, .16);
  color: #9db4d4; font-size: 13px; cursor: pointer; transition: all .22s ease; outline: none;
}
.tf-util-btn:hover, .tf-util-user:hover { border-color: rgba(0, 212, 255, .45); color: #e6f0ff; box-shadow: 0 0 12px rgba(0, 212, 255, .15); }
.tf-util-name { max-width: 96px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; }
.tf-scopes { display: flex; padding: 4px; border-radius: 12px; background: rgba(13, 30, 54, .8); border: 1px solid rgba(0, 212, 255, .16); }
.tf-scope {
  position: relative; border: 0; cursor: pointer; padding: 7px 14px; border-radius: 9px;
  background: transparent; color: #9db4d4; font-size: 13px; transition: all .2s;
}
.tf-scope:hover { color: #e6f0ff; }
.tf-scope.active { background: linear-gradient(135deg, rgba(0, 212, 255, .22), rgba(22, 119, 255, .28)); color: #fff; box-shadow: inset 0 0 0 1px rgba(0, 212, 255, .35); }
.tf-scope-count { margin-left: 5px; font-size: 11px; padding: 1px 6px; border-radius: 8px; background: rgba(0, 212, 255, .18); color: #7fe7ff; }

.tf-search { position: relative; display: flex; align-items: center; }
.tf-search input {
  width: 230px; padding: 9px 30px 9px 34px; border-radius: 11px; font-size: 13px;
  color: #e6f0ff; background: rgba(13, 30, 54, .8); border: 1px solid rgba(0, 212, 255, .16);
  outline: none; transition: all .2s;
}
.tf-search input::placeholder { color: #64809f; }
.tf-search input:focus { border-color: rgba(0, 212, 255, .6); box-shadow: 0 0 0 3px rgba(0, 212, 255, .12); }
.tf-search-icon { position: absolute; left: 11px; color: #64809f; }
.tf-search-clear { position: absolute; right: 8px; border: 0; background: transparent; color: #7f97b8; cursor: pointer; font-size: 15px; }

.tf-status-seg { display: flex; padding: 4px; border-radius: 12px; background: rgba(13, 30, 54, .8); border: 1px solid rgba(0, 212, 255, .16); }
.tf-seg { border: 0; cursor: pointer; padding: 7px 12px; border-radius: 9px; background: transparent; color: #9db4d4; font-size: 13px; transition: all .2s; }
.tf-seg.active { background: rgba(0, 212, 255, .16); color: #7fe7ff; box-shadow: inset 0 0 0 1px rgba(0, 212, 255, .3); }

.tf-sort { width: 128px; }
.tf-sort :deep(.el-select__wrapper) { background: rgba(13, 30, 54, .8); border: 1px solid rgba(0, 212, 255, .16); box-shadow: none; border-radius: 11px; min-height: 38px; }
.tf-sort :deep(.el-select__placeholder), .tf-sort :deep(.el-select__selected-item) { color: #9db4d4; font-size: 13px; }

.tf-create {
  display: inline-flex; align-items: center; gap: 7px; border: 0; cursor: pointer;
  padding: 7px 16px; border-radius: 10px; font-size: 14px; font-weight: 600; color: #04121f;
  background: linear-gradient(135deg, #00d4ff, #1677ff);
  box-shadow: 0 6px 20px rgba(0, 180, 255, .35); transition: all .2s;
}
.tf-create:hover { transform: translateY(-2px); box-shadow: 0 10px 26px rgba(0, 180, 255, .5); }
.tf-create:active { transform: translateY(0); }

.tf-kpis { position: relative; flex: none; display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; margin-bottom: 8px; }
.tf-kpi {
  position: relative; display: flex; align-items: center; gap: 10px; overflow: hidden;
  padding: 8px 14px; border-radius: 14px; cursor: pointer; text-align: left;
  background: linear-gradient(150deg, rgba(18, 38, 66, .9), rgba(11, 24, 44, .9));
  border: 1px solid rgba(0, 212, 255, .12); color: #e6f0ff; transition: all .22s;
}
.tf-kpi:hover { transform: translateY(-3px); border-color: var(--kpi-color); box-shadow: 0 10px 26px rgba(0, 0, 0, .35); }
.tf-kpi.active { border-color: var(--kpi-color); box-shadow: 0 0 0 1px var(--kpi-color), 0 10px 26px rgba(0, 0, 0, .35); }
.tf-kpi-icon { width: 32px; height: 32px; display: grid; place-items: center; border-radius: 10px; color: var(--kpi-color); background: color-mix(in srgb, var(--kpi-color) 16%, transparent); }
.tf-kpi-body { display: flex; flex-direction: column; }
.tf-kpi-value { font-size: 20px; font-weight: 700; line-height: 1.1; color: var(--kpi-color); }
.tf-kpi-label { font-size: 11px; color: #8fa8c8; margin-top: 1px; }
.tf-kpi-bar { position: absolute; left: 0; top: 0; bottom: 0; width: 3px; background: linear-gradient(180deg, var(--kpi-color), transparent); }

.tf-board { position: relative; flex: 1; min-height: 0; }
.tf-scroll { height: 100%; overflow-y: auto; scrollbar-width: none; -ms-overflow-style: none; outline: none; border-radius: 12px; }
.tf-scroll::-webkit-scrollbar { width: 0; height: 0; }
.tf-scroll:focus-visible { box-shadow: 0 0 0 2px rgba(0, 212, 255, .35) inset; }
.tf-board-fade {
  position: absolute; left: 0; right: 0; bottom: 0; height: 34px; pointer-events: none;
  background: linear-gradient(180deg, transparent, rgba(9, 19, 36, .88));
}
.tf-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(330px, 1fr)); gap: 10px 14px; }

.tf-card {
  position: relative; overflow: hidden; cursor: pointer; border-radius: 18px;
  padding: 14px 16px 11px; display: flex; flex-direction: column; gap: 8px;
  background: linear-gradient(160deg, rgba(19, 40, 70, .92), rgba(10, 22, 40, .94));
  border: 1px solid rgba(0, 212, 255, .12);
  transition: transform .22s, border-color .22s, box-shadow .22s;
  animation: tf-rise .5s cubic-bezier(.2, .7, .3, 1) both;
  animation-delay: calc(var(--i) * 55ms);
}
@keyframes tf-rise { from { opacity: 0; transform: translateY(16px); } to { opacity: 1; transform: translateY(0); } }
.tf-card:hover { transform: translateY(-5px); border-color: rgba(0, 212, 255, .45); box-shadow: 0 16px 36px rgba(0, 0, 0, .45), 0 0 24px rgba(0, 212, 255, .12); }
.tf-card.mine { border-color: rgba(0, 212, 255, .4); }
.tf-card.done { opacity: .82; }
.tf-card-edge { position: absolute; left: 0; top: 0; bottom: 0; width: 3px; }
.tf-card.prio-1 .tf-card-edge { background: linear-gradient(180deg, #38bdf8, transparent); }
.tf-card.prio-2 .tf-card-edge { background: linear-gradient(180deg, #f59e0b, transparent); }
.tf-card.prio-3 .tf-card-edge { background: linear-gradient(180deg, #ef4444, transparent); }
.tf-card-sheen { position: absolute; inset: 0; background: linear-gradient(115deg, transparent 30%, rgba(255, 255, 255, .06) 45%, transparent 60%); transform: translateX(-120%); transition: transform .6s; pointer-events: none; }
.tf-card:hover .tf-card-sheen { transform: translateX(120%); }

.tf-card-top { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.tf-no { font-family: 'SFMono-Regular', Consolas, monospace; font-size: 11px; color: #6f8db0; letter-spacing: .4px; }
.tf-status { display: inline-flex; align-items: center; gap: 6px; font-size: 11px; padding: 3px 9px; border-radius: 999px; }
.tf-status.live { color: #ffd28a; background: rgba(245, 158, 11, .14); border: 1px solid rgba(245, 158, 11, .35); }
.tf-status.ok { color: #86efac; background: rgba(34, 197, 94, .14); border: 1px solid rgba(34, 197, 94, .35); }
.tf-dot { width: 6px; height: 6px; border-radius: 50%; background: currentColor; }
.tf-status.live .tf-dot { animation: tf-pulse 1.6s ease-in-out infinite; }
@keyframes tf-pulse { 0%, 100% { box-shadow: 0 0 0 0 rgba(245, 158, 11, .5); } 50% { box-shadow: 0 0 0 5px rgba(245, 158, 11, 0); } }

.tf-title { margin: 0; font-size: 16px; font-weight: 600; line-height: 1.35; color: #f2f7ff; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.tf-desc { margin: 0; font-size: 12px; color: #8fa8c8; line-height: 1.5; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; min-height: 18px; }

.tf-chain { display: flex; align-items: flex-start; gap: 4px; padding: 8px 10px 7px; border-radius: 12px; background: rgba(6, 16, 30, .55); border: 1px solid rgba(0, 212, 255, .08); }
.tf-node { position: relative; display: flex; flex-direction: column; align-items: center; gap: 4px; min-width: 44px; }
.tf-avatar { width: 30px; height: 30px; border-radius: 50%; display: grid; place-items: center; font-size: 11px; font-weight: 700; color: #04121f; }
.tf-avatar.sm { width: 22px; height: 22px; font-size: 9px; }
.tf-more { background: rgba(0, 212, 255, .15); color: #7fe7ff; box-shadow: none; }
.tf-node-name { font-size: 10px; color: #9db4d4; max-width: 56px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tf-node-tag { position: absolute; top: -7px; right: -6px; font-size: 9px; padding: 1px 5px; border-radius: 6px; background: #00d4ff; color: #04121f; font-weight: 700; }
.tf-node-tag.creator { background: rgba(22, 119, 255, .85); color: #fff; }
.tf-node.current .tf-avatar { animation: tf-glow 1.8s ease-in-out infinite; }
@keyframes tf-glow { 0%, 100% { box-shadow: 0 0 0 0 rgba(0, 212, 255, .55); } 50% { box-shadow: 0 0 0 6px rgba(0, 212, 255, 0); } }
.tf-node.finished .tf-avatar { filter: saturate(.7); }
.tf-link { flex: 1; min-width: 14px; height: 30px; display: flex; align-items: center; }
.tf-link svg { width: 100%; height: 8px; }
.tf-link path { stroke: rgba(0, 212, 255, .5); stroke-width: 1.4; fill: none; stroke-dasharray: 4 3; animation: tf-flow 1.2s linear infinite; }
@keyframes tf-flow { to { stroke-dashoffset: -7; } }
/* 已完成任务：链路连线静止（不再流动），描边弱化表示流程已落定 */
.tf-card.done .tf-link path { animation: none; stroke: rgba(0, 212, 255, .28); }

.tf-meta { display: flex; align-items: center; gap: 12px; font-size: 11px; color: #7f97b8; }
.tf-meta .el-icon { vertical-align: -2px; margin-right: 3px; }
.tf-atts { display: inline-flex; align-items: center; color: #7fe7ff; font-variant-numeric: tabular-nums; }
.tf-due.overdue { color: #f87171; }
.tf-due em { font-style: normal; margin-left: 4px; padding: 1px 5px; border-radius: 6px; background: rgba(239, 68, 68, .18); color: #fca5a5; }
.tf-time { margin-left: auto; }

.tf-actions { display: flex; gap: 8px; margin-top: 0; }
.tf-btn {
  display: inline-flex; align-items: center; gap: 5px; border: 0; cursor: pointer;
  padding: 6px 13px; border-radius: 10px; font-size: 12px; font-weight: 600; transition: all .18s;
}
.tf-btn.ghost { background: rgba(0, 212, 255, .08); color: #7fe7ff; border: 1px solid rgba(0, 212, 255, .25); }
.tf-btn.ghost:hover { background: rgba(0, 212, 255, .18); }
.tf-btn.amber { background: rgba(245, 158, 11, .16); color: #ffd28a; border: 1px solid rgba(245, 158, 11, .4); }
.tf-btn.amber:hover { background: rgba(245, 158, 11, .28); }
.tf-btn.green { background: rgba(34, 197, 94, .16); color: #86efac; border: 1px solid rgba(34, 197, 94, .4); }
.tf-btn.green:hover { background: rgba(34, 197, 94, .28); }
.tf-btn.primary { background: linear-gradient(135deg, #00d4ff, #1677ff); color: #04121f; }
.tf-btn.primary:hover { box-shadow: 0 6px 18px rgba(0, 180, 255, .4); }
.tf-btn:disabled { opacity: .5; cursor: not-allowed; }

.tf-prio { position: absolute; top: 16px; right: -26px; transform: rotate(38deg); font-size: 10px; font-weight: 700; padding: 2px 32px; letter-spacing: 1px; }
.tf-prio.p1 { background: rgba(56, 189, 248, .85); color: #04121f; }
.tf-prio.p2 { background: rgba(245, 158, 11, .9); color: #241300; }
.tf-prio.p3 { background: rgba(239, 68, 68, .9); color: #fff; }

.tf-skeleton { pointer-events: none; }
.sk-line { height: 12px; border-radius: 6px; background: linear-gradient(90deg, rgba(0, 212, 255, .08), rgba(0, 212, 255, .2), rgba(0, 212, 255, .08)); background-size: 200% 100%; animation: tf-shimmer 1.4s linear infinite; }
.sk-line.w40 { width: 40%; } .sk-line.w80 { width: 80%; } .sk-line.w60 { width: 60%; } .sk-line.w50 { width: 50%; }
.sk-chain { display: flex; gap: 10px; }
.sk-dot { width: 30px; height: 30px; border-radius: 50%; background: rgba(0, 212, 255, .12); animation: tf-shimmer 1.4s linear infinite; }
@keyframes tf-shimmer { to { background-position: -200% 0; } }

.tf-empty { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px; height: 100%; padding: 20px 0; }
.tf-empty-orbit { width: 150px; height: 150px; }
.orbit-ring { fill: none; stroke: rgba(0, 212, 255, .3); stroke-width: 1; stroke-dasharray: 6 6; animation: tf-spin 24s linear infinite; transform-origin: 100px 100px; }
.orbit-ring.r2 { animation-duration: 16s; animation-direction: reverse; }
.orbit-dot { fill: #00d4ff; }
.orbit-dot.d1 { animation: tf-spin 8s linear infinite; transform-origin: 100px 100px; }
.orbit-dot.d2 { fill: #1677ff; animation: tf-spin 12s linear infinite reverse; transform-origin: 100px 100px; }
.orbit-core { fill: rgba(0, 212, 255, .25); stroke: #00d4ff; }
@keyframes tf-spin { to { transform: rotate(360deg); } }
.tf-empty-title { margin: 0; font-size: 16px; font-weight: 600; }
.tf-empty-sub { margin: 0 0 8px; font-size: 12px; color: #7f97b8; }

.tf-pager { position: relative; flex: none; display: flex; justify-content: flex-end; margin-top: 12px; }
.tf-pager :deep(.el-pagination) { --el-pagination-bg-color: rgba(13, 30, 54, .8); --el-pagination-text-color: #9db4d4; --el-pagination-button-color: #9db4d4; --el-pagination-hover-color: #7fe7ff; }
.tf-pager :deep(.el-pager li), .tf-pager :deep(button) { background: rgba(13, 30, 54, .8); color: #9db4d4; border-radius: 8px; }
.tf-pager :deep(.el-pager li.is-active) { background: linear-gradient(135deg, #00d4ff, #1677ff); color: #04121f; }
.tf-pager :deep(.el-select__wrapper) { background: rgba(13, 30, 54, .8); box-shadow: none; border: 1px solid rgba(0, 212, 255, .16); }
.tf-pager :deep(.el-pagination__total) { color: #7f97b8; }

.tf-transfer-head { display: flex; gap: 12px; align-items: center; margin-bottom: 16px; padding: 12px; border-radius: 12px; background: rgba(0, 212, 255, .06); border: 1px solid rgba(0, 212, 255, .15); }
.tf-transfer-title { margin: 0; font-weight: 600; color: #f2f7ff; }
.tf-transfer-sub { margin: 3px 0 0; font-size: 12px; color: #8fa8c8; }
.tf-hint { margin-top: 4px; font-size: 12px; color: #7f97b8; line-height: 1.4; }

.tf-detail-loading { display: grid; place-items: center; height: 260px; }
.tf-spinner { width: 34px; height: 34px; border-radius: 50%; border: 3px solid rgba(0, 212, 255, .2); border-top-color: #00d4ff; animation: tf-spin 1s linear infinite; }
.tf-detail { display: flex; flex-direction: column; gap: 18px; }
.tf-detail-hero { position: relative; padding: 16px; border-radius: 16px; background: linear-gradient(150deg, rgba(0, 212, 255, .1), rgba(22, 119, 255, .08)); border: 1px solid rgba(0, 212, 255, .2); }
.tf-detail-hero.prio-3 { border-color: rgba(239, 68, 68, .35); }
.tf-detail-tags { display: flex; gap: 8px; align-items: center; margin-bottom: 10px; }
.tf-detail-tags .tf-prio { position: static; transform: none; padding: 3px 10px; border-radius: 8px; }
.tf-detail-hero h2 { margin: 0; font-size: 19px; line-height: 1.4; color: #f2f7ff; }
.tf-detail-desc { margin: 8px 0 0; font-size: 13px; color: #9db4d4; line-height: 1.6; white-space: pre-wrap; }
.tf-detail-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
.tf-field { padding: 10px 12px; border-radius: 12px; background: rgba(6, 16, 30, .55); border: 1px solid rgba(0, 212, 255, .08); }
.tf-field label { display: block; font-size: 11px; color: #6f8db0; margin-bottom: 4px; }
.tf-field span { font-size: 13px; color: #e6f0ff; }
.tf-field span.hl { color: #7fe7ff; font-weight: 600; }
.tf-field span.overdue { color: #f87171; }
.tf-section h4 { margin: 0 0 10px; font-size: 13px; color: #7fe7ff; letter-spacing: .5px; }
.tf-people { display: flex; flex-wrap: wrap; gap: 8px; }
.tf-person { display: inline-flex; align-items: center; gap: 6px; padding: 4px 10px 4px 4px; border-radius: 999px; background: rgba(0, 212, 255, .08); border: 1px solid rgba(0, 212, 255, .18); font-size: 12px; }
.tf-muted { color: #6f8db0; font-size: 13px; }

.tf-timeline { position: relative; display: flex; flex-direction: column; gap: 0; padding-left: 4px; }
.tf-step { position: relative; display: flex; gap: 12px; padding-bottom: 18px; }
.tf-step::before { content: ''; position: absolute; left: 11px; top: 24px; bottom: 0; width: 2px; background: linear-gradient(180deg, rgba(0, 212, 255, .4), rgba(0, 212, 255, .08)); }
.tf-step.last::before { display: none; }
.tf-step-node { position: relative; z-index: 1; width: 24px; height: 24px; flex: none; display: grid; place-items: center; border-radius: 50%; background: rgba(0, 212, 255, .15); border: 1px solid rgba(0, 212, 255, .5); color: #7fe7ff; }
.tf-step.transfer .tf-step-node { background: rgba(245, 158, 11, .15); border-color: rgba(245, 158, 11, .5); color: #ffd28a; }
.tf-step.finish .tf-step-node { background: rgba(34, 197, 94, .15); border-color: rgba(34, 197, 94, .5); color: #86efac; }
.tf-step-body { flex: 1; padding: 10px 12px; border-radius: 12px; background: rgba(6, 16, 30, .55); border: 1px solid rgba(0, 212, 255, .08); }
.tf-step-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 4px; }
.tf-step-action { font-size: 12px; font-weight: 700; color: #7fe7ff; }
.tf-step.transfer .tf-step-action { color: #ffd28a; }
.tf-step.finish .tf-step-action { color: #86efac; }
.tf-step-time { font-size: 11px; color: #6f8db0; }
.tf-step-actor { margin: 0; font-size: 13px; color: #e6f0ff; }
.tf-step-actor i { font-style: normal; color: #00d4ff; margin: 0 4px; }
.tf-step-remark { margin: 6px 0 0; padding: 6px 10px; border-radius: 8px; background: rgba(0, 212, 255, .06); font-size: 12px; color: #9db4d4; white-space: pre-wrap; }
.tf-detail-actions { display: flex; justify-content: flex-end; gap: 10px; padding-top: 14px; border-top: 1px solid rgba(0, 212, 255, .12); }

.tf-page ::-webkit-scrollbar { width: 8px; height: 8px; }
.tf-page ::-webkit-scrollbar-track { background: rgba(6, 16, 30, .6); }
.tf-page ::-webkit-scrollbar-thumb { background: rgba(0, 212, 255, .3); border-radius: 4px; }
.tf-page ::-webkit-scrollbar-thumb:hover { background: rgba(0, 212, 255, .5); }

@media (max-width: 1100px) { .tf-kpis { grid-template-columns: repeat(2, 1fr); } }
@media (max-width: 720px) {
  .tf-page { padding: 14px 14px 12px; }
  .tf-kpis { grid-template-columns: 1fr 1fr; gap: 10px; }
  .tf-grid { grid-template-columns: 1fr; }
  .tf-search input { width: 100%; }
  .tf-controls { width: 100%; }
  .tf-util-name { display: none; }
}
@media (max-height: 800px) {
  .tf-command { margin-bottom: 6px; }
  .tf-kpis { margin-bottom: 6px; }
  .tf-kpi { padding: 6px 12px; }
  .tf-kpi-icon { width: 28px; height: 28px; border-radius: 9px; }
  .tf-kpi-value { font-size: 18px; }
  .tf-kpi-label { font-size: 10px; }
}
@media (prefers-reduced-motion: reduce) {
  .tf-aurora, .tf-link path, .tf-node.current .tf-avatar, .tf-status.live .tf-dot, .orbit-ring, .orbit-dot, .tf-card { animation: none !important; }
}
</style>

<style>
/* 弹窗 / 抽屉 / 确认框：深色科技风（teleport 到 body，需全局样式） */
.tf-dialog, .tf-drawer {
  --el-bg-color: #0d1e36;
  --el-bg-color-overlay: #0d1e36;
  --el-text-color-primary: #e6f0ff;
  --el-text-color-regular: #9db4d4;
  --el-border-color: rgba(0, 212, 255, .2);
  --el-border-color-light: rgba(0, 212, 255, .14);
  --el-fill-color-blank: #0a1830;
  --el-fill-color-light: rgba(0, 212, 255, .06);
  background: linear-gradient(160deg, #10233f, #0a1830) !important;
  border: 1px solid rgba(0, 212, 255, .2);
  color: #e6f0ff;
}
.tf-dialog { border-radius: 18px !important; }
.tf-dialog .el-dialog__title, .tf-drawer .el-drawer__title { color: #f2f7ff; font-weight: 700; }
.tf-dialog .el-dialog__headerbtn .el-dialog__close, .tf-drawer .el-drawer__close-btn { color: #7f97b8; }
.tf-form .el-form-item__label { color: #9db4d4; }
.tf-form .el-input__wrapper, .tf-form .el-textarea__inner, .tf-form .el-select__wrapper {
  background: rgba(6, 16, 30, .7) !important;
  box-shadow: 0 0 0 1px rgba(0, 212, 255, .18) inset !important;
  color: #e6f0ff;
}
.tf-form .el-input__inner, .tf-form .el-textarea__inner { color: #e6f0ff; }
.tf-form .el-input__inner::placeholder, .tf-form .el-textarea__inner::placeholder { color: #64809f; }
.tf-form .el-select__placeholder, .tf-form .el-select__selected-item { color: #9db4d4; }
.tf-prio-picker { display: flex; gap: 8px; }
.tf-prio-opt { border: 1px solid rgba(0, 212, 255, .2); background: rgba(6, 16, 30, .6); color: #9db4d4; padding: 7px 18px; border-radius: 10px; cursor: pointer; font-size: 13px; transition: all .18s; }
.tf-prio-opt.p1.active { background: rgba(56, 189, 248, .2); border-color: #38bdf8; color: #7dd3fc; }
.tf-prio-opt.p2.active { background: rgba(245, 158, 11, .2); border-color: #f59e0b; color: #ffd28a; }
.tf-prio-opt.p3.active { background: rgba(239, 68, 68, .2); border-color: #ef4444; color: #fca5a5; }
.tf-drawer .el-drawer__body { padding: 20px 22px; }
.tf-drawer ::-webkit-scrollbar { width: 8px; }
.tf-drawer ::-webkit-scrollbar-track { background: rgba(6, 16, 30, .6); }
.tf-drawer ::-webkit-scrollbar-thumb { background: rgba(0, 212, 255, .3); border-radius: 4px; }
.tf-msgbox {
  --el-bg-color: #0d1e36;
  --el-text-color-primary: #e6f0ff;
  --el-text-color-regular: #9db4d4;
  --el-border-color-light: rgba(0, 212, 255, .2);
  background: linear-gradient(160deg, #10233f, #0a1830) !important;
  border: 1px solid rgba(0, 212, 255, .25);
  border-radius: 16px !important;
}
.tf-msgbox .el-message-box__title, .tf-msgbox .el-message-box__message { color: #e6f0ff; }
/* 页内顶栏下拉（语言/账号）：深色玻璃 */
.tf-popper.el-popper { background: #0d1e36; border: 1px solid rgba(0, 212, 255, .22); box-shadow: 0 12px 32px rgba(0, 0, 0, .5); }
.tf-popper.el-popper .el-popper__arrow::before { background: #0d1e36 !important; border-color: rgba(0, 212, 255, .22) !important; }
.tf-popper .el-dropdown-menu { background: transparent; padding: 6px; }
.tf-popper .el-dropdown-menu__item { color: #9db4d4; border-radius: 8px; }
.tf-popper .el-dropdown-menu__item:not(.is-disabled):hover, .tf-popper .el-dropdown-menu__item:not(.is-disabled):focus { background: rgba(0, 212, 255, .12); color: #7fe7ff; }
.tf-popper .el-dropdown-menu__item.locale-active { color: #00d4ff; }
/* 附件组件深色适配：结构/交互与其他模块一致，仅配色随指挥台深色面 */
.tf-dialog .att-manager .att-upload .el-upload-dragger,
.tf-drawer .att-manager .att-upload .el-upload-dragger {
  background: rgba(6, 16, 30, .7); border-color: rgba(0, 212, 255, .25);
}
.tf-dialog .att-manager .att-upload .el-upload-dragger:hover,
.tf-drawer .att-manager .att-upload .el-upload-dragger:hover {
  border-color: #00d4ff; background: rgba(0, 212, 255, .06); box-shadow: 0 4px 14px rgba(0, 212, 255, .12);
}
.tf-dialog .att-manager .att-upload .el-upload-dragger.is-dragover,
.tf-drawer .att-manager .att-upload .el-upload-dragger.is-dragover {
  border-color: #00d4ff; background: rgba(0, 212, 255, .1);
}
.tf-dialog .att-manager .att-drop-text b, .tf-drawer .att-manager .att-drop-text b { color: #e6f0ff; }
.tf-dialog .att-manager .att-drop-text i, .tf-drawer .att-manager .att-drop-text i { color: #7f97b8; }
.tf-dialog .att-manager .att-item, .tf-drawer .att-manager .att-item {
  background: rgba(13, 30, 54, .85); border-color: rgba(0, 212, 255, .16);
}
.tf-dialog .att-manager .att-item:hover, .tf-drawer .att-manager .att-item:hover {
  border-color: rgba(0, 212, 255, .5); box-shadow: 0 5px 14px rgba(0, 0, 0, .35);
}
.tf-dialog .att-manager .att-name, .tf-drawer .att-manager .att-name { color: #e6f0ff; }
.tf-dialog .att-manager .att-thumb, .tf-drawer .att-manager .att-thumb {
  border-color: rgba(0, 212, 255, .2); background: rgba(6, 16, 30, .6);
}
.tf-dialog .att-manager .att-size, .tf-drawer .att-manager .att-size,
.tf-dialog .att-manager .att-empty, .tf-drawer .att-manager .att-empty,
.tf-dialog .att-manager .att-count, .tf-drawer .att-manager .att-count { color: #7f97b8; }
/* 纵向滚动条统一「静置隐形、悬停细青线」：抽屉/弹窗/附件列表杜绝浏览器默认白色滚动条 */
.tf-drawer .el-drawer__body,
.el-overlay-dialog:has(.tf-dialog),
.tf-dialog .att-manager .att-list,
.tf-drawer .att-manager .att-list {
  scrollbar-width: thin;
  scrollbar-color: transparent transparent;
}
.tf-drawer .el-drawer__body:hover,
.el-overlay-dialog:has(.tf-dialog):hover,
.tf-dialog .att-manager .att-list:hover,
.tf-drawer .att-manager .att-list:hover {
  scrollbar-color: rgba(0, 212, 255, .35) transparent;
}
.tf-drawer .el-drawer__body::-webkit-scrollbar,
.el-overlay-dialog:has(.tf-dialog)::-webkit-scrollbar,
.tf-dialog .att-manager .att-list::-webkit-scrollbar,
.tf-drawer .att-manager .att-list::-webkit-scrollbar { width: 5px; height: 5px; }
.tf-drawer .el-drawer__body::-webkit-scrollbar-track,
.el-overlay-dialog:has(.tf-dialog)::-webkit-scrollbar-track,
.tf-dialog .att-manager .att-list::-webkit-scrollbar-track,
.tf-drawer .att-manager .att-list::-webkit-scrollbar-track { background: transparent; }
.tf-drawer .el-drawer__body::-webkit-scrollbar-thumb,
.el-overlay-dialog:has(.tf-dialog)::-webkit-scrollbar-thumb,
.tf-dialog .att-manager .att-list::-webkit-scrollbar-thumb,
.tf-drawer .att-manager .att-list::-webkit-scrollbar-thumb { background: transparent; border-radius: 3px; }
.tf-drawer .el-drawer__body:hover::-webkit-scrollbar-thumb,
.el-overlay-dialog:has(.tf-dialog):hover::-webkit-scrollbar-thumb,
.tf-dialog .att-manager .att-list:hover::-webkit-scrollbar-thumb,
.tf-drawer .att-manager .att-list:hover::-webkit-scrollbar-thumb { background: rgba(0, 212, 255, .3); }
.tf-drawer .el-drawer__body::-webkit-scrollbar-thumb:hover,
.el-overlay-dialog:has(.tf-dialog)::-webkit-scrollbar-thumb:hover,
.tf-dialog .att-manager .att-list::-webkit-scrollbar-thumb:hover,
.tf-drawer .att-manager .att-list::-webkit-scrollbar-thumb:hover { background: rgba(0, 212, 255, .55); }
/* 窄屏弹窗不超出视口 */
@media (max-width: 640px) { .tf-dialog { width: calc(100vw - 32px) !important; } }
/* 详情抽屉窄屏满宽，避免固定 600px 横向溢出（新任务弹窗「立即查看」的移动端落点） */
@media (max-width: 640px) { .tf-drawer { width: 100vw !important; } }
</style>
