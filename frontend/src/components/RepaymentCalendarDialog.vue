<template>
  <el-dialog
    v-model="visible"
    width="1160px"
    top="4vh"
    append-to-body
    class="rc-dialog"
    :show-close="false"
    :close-on-click-modal="false"
  >
    <template #header>
      <div class="rc-head">
        <div class="rc-head-main">
          <span class="rc-head-icon"><el-icon><Calendar /></el-icon></span>
          <div class="rc-head-text">
            <div class="rc-title">{{ $t('还款日历') }}</div>
            <div class="rc-sub">
              <span class="rc-eqname">{{ eqName || '-' }}</span>
              <span class="rc-eqcode">{{ eqCode }}</span>
              <span v-if="eqModel" class="rc-eqmodel">{{ eqModel }}</span>
            </div>
          </div>
        </div>
        <div class="rc-head-side">
          <span v-if="data" class="rc-chip" :class="data.settled ? 'ok' : 'bad'">
            {{ data.settled ? $t('已结清') : $t('未结清') }}
          </span>
          <span v-if="overduePeriods > 0" class="rc-chip warn">
            {{ $t('逾期 {n} 期', { n: overduePeriods }) }}
          </span>
          <el-popover placement="bottom-end" :width="480" trigger="hover">
            <template #reference>
              <el-icon class="rc-help"><QuestionFilled /></el-icon>
            </template>
            <div class="rc-rules">
              <h4>{{ $t('还款日历说明') }}</h4>
              <p>{{ $t('计划由设备档案实时推导，不单独存储，修改档案后日历自动更新。') }}</p>
              <p><b>{{ $t('首付') }}</b>{{ $t('：在签收当月支付，先于各分期冲抵。') }}</p>
              <p><b>{{ $t('分期') }}</b>{{ $t('：按月付每 1 个月一期，按季付每 3 个月一期；期数优先取「设备分期数」，缺失时按（设备总价 − 首付）÷ 每期付款金额向上取整；末期金额补齐尾差。') }}</p>
              <p><b>{{ $t('已还总额') }}</b>{{ $t('：先冲抵首付，再按期次顺序冲抵，允许单期部分还款。') }}</p>
              <p class="rc-rules-note">{{ $t('「到期未还」含部分还款后仍有欠额的往期；期数与逾期金额口径与「还款管理」总览一致。') }}</p>
            </div>
          </el-popover>
          <button class="rc-close" type="button" :aria-label="$t('关闭')" @click="visible = false">✕</button>
        </div>
      </div>
    </template>

    <div ref="bodyRef" class="rc-body" v-loading="loading && !!data">
      <!-- 加载失败 -->
      <div v-if="errorMsg" class="rc-state">
        <el-empty :description="errorMsg" :image-size="90">
          <el-button type="primary" :icon="Refresh" @click="load">{{ $t('重试') }}</el-button>
        </el-empty>
      </div>

      <!-- 首次加载骨架 -->
      <div v-else-if="!data" class="rc-skeleton">
        <div class="rc-sk-meta"></div>
        <div class="rc-sk-cards"><i v-for="n in 6" :key="n"></i></div>
        <div class="rc-sk-track"></div>
        <div class="rc-sk-grid"><i v-for="n in 12" :key="n"></i></div>
      </div>

      <template v-else>
        <!-- 档案要素 -->
        <div class="rc-meta">
          <div class="rc-meta-item">
            <span class="rc-meta-label">{{ $t('签收日期') }}</span>
            <span class="rc-meta-value">{{ purchaseDateText }}</span>
          </div>
          <div class="rc-meta-item">
            <span class="rc-meta-label">{{ $t('还款方式') }}</span>
            <span class="rc-meta-value">{{ eq.repayment_method ? $t(eq.repayment_method) : '-' }}</span>
          </div>
          <div class="rc-meta-item">
            <span class="rc-meta-label">{{ $t('每期付款金额') }}</span>
            <span class="rc-meta-value money">Rp {{ short(eq.monthly_payment) }}</span>
          </div>
          <div class="rc-meta-item">
            <span class="rc-meta-label">{{ $t('设备分期数') }}</span>
            <span class="rc-meta-value">{{ summary.total_periods || '-' }}</span>
          </div>
          <div class="rc-meta-item">
            <span class="rc-meta-label">{{ $t('采购合同编号') }}</span>
            <span class="rc-meta-value">{{ eq.purchase_contract_no || '-' }}</span>
          </div>
          <div class="rc-meta-item wide">
            <span class="rc-meta-label">{{ $t('计划区间') }}</span>
            <span class="rc-meta-value range">{{ summary.first_month || '-' }} → {{ summary.last_month || '-' }}</span>
          </div>
        </div>

        <!-- 概览卡 -->
        <div class="rc-cards">
          <div class="rc-card" v-for="c in cards" :key="c.label" :style="{ '--c': c.color, '--tint': tint(c.color, 0.1) }">
            <span class="rc-card-icon"><el-icon><component :is="c.icon" /></el-icon></span>
            <div class="rc-card-body">
              <div class="rc-card-value" :title="c.full || c.value">{{ c.value }}</div>
              <div class="rc-card-label" :title="$t(c.label)">{{ $t(c.label) }}</div>
              <div class="rc-card-sub" :title="c.sub">{{ c.sub }}</div>
            </div>
          </div>
        </div>

        <!-- 还款进度轨 -->
        <div class="rc-progress">
          <div class="rc-track">
            <div class="rc-track-fill" :class="{ settled: data.settled }" :style="{ width: progress + '%' }">
              <span class="rc-track-shine"></span>
            </div>
            <el-tooltip v-if="downPct > 0 && downPct < 100" placement="top"
              :content="$t('首付') + ' Rp ' + full(summary.down_payment) + ' (' + downPct + '%)'">
              <span class="rc-track-down" :style="{ left: downPct + '%' }"></span>
            </el-tooltip>
            <span v-if="progress >= 12 && progress <= 88" class="rc-track-pct" :style="{ left: progress + '%' }">{{ progress }}%</span>
          </div>
          <div class="rc-track-legend">
            <span class="rc-progress-num">{{ $t('还款进度') }} <b>{{ progress }}%</b></span>
            <span><i class="dot paid"></i>{{ $t('已还') }} <b>Rp {{ full(summary.total_paid) }}</b></span>
            <span><i class="dot total"></i>{{ $t('设备总价') }} <b>Rp {{ full(summary.total_price) }}</b></span>
            <span><i class="dot owed"></i>{{ $t('剩余欠款') }} <b>Rp {{ full(summary.remaining_amount) }}</b></span>
            <span v-if="summary.down_remaining > 0" class="warn"><i class="dot down"></i>{{ $t('首付') }}{{ $t('剩余未还') }} <b>Rp {{ full(summary.down_remaining) }}</b></span>
          </div>
        </div>

        <!-- 无分期计划提示 -->
        <div v-if="!data.has_plan" class="rc-noplan">
          <span class="rc-noplan-icon"><el-icon><Warning /></el-icon></span>
          <div class="rc-noplan-text">
            <div class="rc-noplan-title">{{ $t('暂无还款计划') }}</div>
            <p v-if="data.fully_downpaid">{{ $t('首付已覆盖设备总价，无需分期还款。') }}</p>
            <template v-else-if="data.missing_fields && data.missing_fields.length">
              <p>{{ $t('补全以下字段后即可生成还款计划：') }}</p>
              <div class="rc-noplan-fields">
                <span v-for="f in data.missing_fields" :key="f" class="rc-field-chip">{{ $t(FIELD_LABEL[f] || f) }}</span>
              </div>
            </template>
            <p v-else>{{ $t('该设备为全款采购，无分期还款计划。') }}</p>
          </div>
        </div>

        <template v-if="periods.length">
          <!-- 唯一滚动区：工具栏吸顶 + 图例 + 日历/列表，其余区域固定不滚 -->
          <div class="rc-scroll">
          <!-- 工具栏 -->
          <div class="rc-toolbar">
            <div class="rc-seg">
              <button type="button" :class="{ on: view === 'calendar' }" @click="view = 'calendar'">
                <el-icon><Calendar /></el-icon>{{ $t('日历视图') }}
              </button>
              <button type="button" :class="{ on: view === 'list' }" @click="view = 'list'">
                <el-icon><List /></el-icon>{{ $t('明细列表') }}
              </button>
            </div>
            <el-select v-model="yearFilter" size="small" class="rc-sel-year" :placeholder="$t('全部年份')">
              <el-option :label="$t('全部年份')" value="all" />
              <el-option v-for="y in years" :key="y" :label="String(y)" :value="String(y)" />
            </el-select>
            <el-select v-model="statusFilter" size="small" class="rc-sel-status" :placeholder="$t('全部状态')">
              <el-option :label="$t('全部状态')" value="all" />
              <el-option v-for="s in STATUS_ORDER" :key="s" :label="$t(STATUS_META[s].key)" :value="s" />
            </el-select>
            <el-button size="small" :icon="Aim" @click="locateCurrent">{{ $t('定位当前期') }}</el-button>
            <el-button size="small" :icon="Download" @click="exportCsv">{{ $t('导出CSV') }}</el-button>
            <el-button size="small" :icon="Refresh" circle :title="$t('刷新')" @click="load" />
            <span class="rc-count">{{ $t('共 {n} 期', { n: filteredPeriods.length }) }}</span>
          </div>

          <!-- 状态图例（可点击筛选） -->
          <div class="rc-legend">
            <button
              v-for="s in STATUS_ORDER"
              :key="s"
              type="button"
              class="rc-legend-item"
              :class="{ on: statusFilter === s, off: statusCounts[s] === 0 }"
              :style="{ '--c': STATUS_META[s].color, '--tint': tint(STATUS_META[s].color, 0.12) }"
              @click="toggleStatus(s)"
            >
              <i class="rc-legend-dot"></i>{{ $t(STATUS_META[s].key) }}<b>{{ statusCounts[s] }}</b>
            </button>
            <span class="rc-legend-hint">{{ $t('悬浮期次查看明细') }}</span>
          </div>

          <!-- 日历视图：逐年一行 12 个月格，完整覆盖首期至末期 -->
          <div v-if="view === 'calendar'" class="rc-years">
            <div v-if="!yearBlocks.length" class="rc-state small">
              <el-empty :description="$t('当前筛选无匹配期次')" :image-size="70" />
            </div>
            <section v-for="(yb, i) in yearBlocks" :key="yb.year" class="rc-year" :style="{ '--d': Math.min(i, 8) * 45 + 'ms' }">
              <div class="rc-year-id">
                <span class="rc-year-num">{{ yb.year }}</span>
                <span class="rc-year-count">{{ $t('共 {n} 期', { n: yb.count }) }}</span>
              </div>
              <div class="rc-grid">
                <template v-for="cell in yb.cells" :key="cell.month">
                  <el-tooltip v-if="cell.p" placement="top" :show-after="100" :offset="9">
                    <template #content>
                      <div class="rc-tip">
                        <div class="rc-tip-head"><b>{{ cell.month }}</b><span>{{ cell.badge }}</span></div>
                        <div class="rc-tip-row"><i>{{ $t('应还金额') }}</i><b>Rp {{ full(cell.p.amount) }}</b></div>
                        <div class="rc-tip-row"><i>{{ $t('已还金额') }}</i><b class="ok">Rp {{ full(cell.p.paid) }}</b></div>
                        <div class="rc-tip-row"><i>{{ $t('剩余未还') }}</i><b :class="cell.p.remaining > 0 ? 'bad' : 'ok'">Rp {{ full(cell.p.remaining) }}</b></div>
                        <div class="rc-tip-row"><i>{{ $t('状态') }}</i><b :style="{ color: cell.color }">{{ $t(STATUS_META[cell.bucket].key) }}</b></div>
                        <div class="rc-tip-bar">
                          <i :style="{ width: cell.paidPct + '%', background: cell.color }"></i>
                          <span>{{ $t('该期已还 {n}%', { n: cell.paidPct }) }}</span>
                        </div>
                      </div>
                    </template>
                    <div
                      class="rc-cell has"
                      :class="{ dim: !cell.match, current: cell.p.is_current, overdue: cell.bucket === 'overdue', down: cell.p.kind === 'down' }"
                      :style="{ '--c': cell.color, '--tint': cell.tint, '--tint2': cell.tint2 }"
                      :data-pkey="cell.key"
                      :aria-label="cellAria(cell)"
                      tabindex="0"
                    >
                      <span class="rc-month">{{ cell.monthLabel }}</span>
                      <span class="rc-month-num">{{ cell.monthNo }}</span>
                      <span class="rc-pnum">{{ cell.p.kind === 'down' ? $t('首付简') : cell.p.period }}</span>
                      <i class="rc-mini"><b :style="{ width: cell.paidPct + '%' }"></b></i>
                    </div>
                  </el-tooltip>
                  <div v-else class="rc-cell empty" :aria-label="cell.monthLabel + ' · ' + $t('无期次')">
                    <span class="rc-month">{{ cell.monthLabel }}</span>
                    <span class="rc-month-num">{{ cell.monthNo }}</span>
                    <i class="rc-empty-dot"></i>
                  </div>
                </template>
              </div>
              <div class="rc-year-side">
                <div class="rc-year-stats">
                  <span><i :title="$t('本年应还')">{{ $t('本年应还') }}</i><b :title="'Rp ' + full(yb.due)">Rp {{ short(yb.due) }}</b></span>
                  <span><i :title="$t('本年已还')">{{ $t('本年已还') }}</i><b class="ok" :title="'Rp ' + full(yb.paid)">Rp {{ short(yb.paid) }}</b></span>
                  <span><i :title="$t('本年待还')">{{ $t('本年待还') }}</i><b class="warn" :title="'Rp ' + full(yb.remaining)">Rp {{ short(yb.remaining) }}</b></span>
                </div>
                <div class="rc-year-progress">
                  <div class="rc-year-bar"><i :style="{ width: yb.pct + '%' }"></i></div>
                  <span class="rc-year-pct">{{ yb.pct }}%</span>
                </div>
              </div>
            </section>
          </div>

          <!-- 明细列表视图 -->
          <div v-else class="rc-list">
            <AdaptiveTable
              :data="filteredPeriods"
              size="small"
              border
              class="rc-table"
              :row-class-name="rowClass"
            >
              <el-table-column :label="$t('期次')" width="118">
                <template #default="{ row }">
                  <span class="rc-badge" :class="{ down: row.kind === 'down' }">{{ badgeOf(row) }}</span>
                </template>
              </el-table-column>
              <el-table-column prop="month" :label="$t('应还月份')" width="104" />
              <el-table-column :label="$t('应还金额')" min-width="132" align="right">
                <template #default="{ row }"><span class="rc-num">Rp {{ full(row.amount) }}</span></template>
              </el-table-column>
              <el-table-column :label="$t('已还金额')" min-width="132" align="right">
                <template #default="{ row }"><span class="rc-num ok">Rp {{ full(row.paid) }}</span></template>
              </el-table-column>
              <el-table-column :label="$t('剩余未还')" min-width="132" align="right">
                <template #default="{ row }">
                  <span class="rc-num" :class="row.remaining > 0 ? 'bad' : ''">Rp {{ full(row.remaining) }}</span>
                </template>
              </el-table-column>
              <el-table-column :label="$t('状态')" width="126" align="center">
                <template #default="{ row }">
                  <span class="rc-state-tag" :style="{ '--c': STATUS_META[bucket(row)].color, '--tint': tint(STATUS_META[bucket(row)].color, 0.12) }">
                    <i></i>{{ $t(STATUS_META[bucket(row)].key) }}
                  </span>
                </template>
              </el-table-column>
              <el-table-column :label="$t('累计已还')" min-width="132" align="right">
                <template #default="{ row }"><span class="rc-num muted">Rp {{ full(row.cumulative_paid) }}</span></template>
              </el-table-column>
              <template #empty>
                <div class="rc-table-empty">{{ $t('当前筛选无匹配期次') }}</div>
              </template>
            </AdaptiveTable>
            <div class="rc-list-total">
              <span>{{ $t('合计') }}</span>
              <span>{{ $t('应还金额') }} <b>Rp {{ full(listTotals.amount) }}</b></span>
              <span>{{ $t('已还金额') }} <b class="ok">Rp {{ full(listTotals.paid) }}</b></span>
              <span>{{ $t('剩余未还') }} <b class="bad">Rp {{ full(listTotals.remaining) }}</b></span>
            </div>
          </div>
          </div>

        </template>
      </template>
    </div>

    <template #footer>
      <div class="rc-foot">
        <span class="rc-foot-note">{{ $t('计划由设备档案实时推导，不单独存储，修改档案后日历自动更新。') }}</span>
        <el-button @click="visible = false">{{ $t('关闭') }}</el-button>
      </div>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import AdaptiveTable from './AdaptiveTable.vue'
import { ref, computed, nextTick } from 'vue'
import { useI18n } from 'vue-i18n'
import dayjs from 'dayjs'
import { ElMessage } from 'element-plus'
import {
  Calendar, List, QuestionFilled, Refresh, Download, Aim, Warning,
  Money, CircleCheck, Wallet, Histogram, Timer
} from '@element-plus/icons-vue'
import { repaymentApi } from '../api'
import { formatMoneyShort, formatMoneyFull } from '../utils/money'

const { t } = useI18n()

const visible = ref(false)
const loading = ref(false)
const errorMsg = ref('')
const data = ref<any>(null)
const seed = ref<any>(null)
const equipId = ref(0)
const bodyRef = ref<HTMLElement | null>(null)

const view = ref<'calendar' | 'list'>('calendar')
const yearFilter = ref('all')
const statusFilter = ref('all')

// 状态口径：往期仍有欠额（含部分还款）统一归入「到期未还」，与还款管理总览一致
const STATUS_META: Record<string, { color: string; key: string }> = {
  paid: { color: '#22C55E', key: '已还' },
  partial: { color: '#7262FD', key: '部分已还' },
  overdue: { color: '#EF4444', key: '到期未还' },
  due: { color: '#F59E0B', key: '本月应还' },
  future: { color: '#8BA3C7', key: '未到期' }
}
const STATUS_ORDER = ['paid', 'partial', 'overdue', 'due', 'future']
const FIELD_LABEL: Record<string, string> = {
  total_price: '设备总价',
  purchase_date: '签收日期',
  monthly_payment: '每期付款金额',
  repayment_method: '还款方式'
}

const short = (v: any) => formatMoneyShort(v)
const full = (v: any) => formatMoneyFull(v)
const tint = (hex: string, a: number) => {
  const h = hex.replace('#', '')
  const r = parseInt(h.slice(0, 2), 16), g = parseInt(h.slice(2, 4), 16), b = parseInt(h.slice(4, 6), 16)
  return `rgba(${r}, ${g}, ${b}, ${a})`
}
const bucket = (p: any) => (p.is_overdue ? 'overdue' : p.status)
const keyOf = (p: any) => `${p.kind}-${p.period}`
const round2 = (n: number) => Math.round(n * 100) / 100

const eq = computed<any>(() => data.value?.equipment || seed.value || {})
const summary = computed<any>(() => data.value?.summary || {})
const periods = computed<any[]>(() => data.value?.periods || [])
const eqName = computed(() => eq.value.equipment_name || '')
const eqCode = computed(() => eq.value.equipment_id || '')
const eqModel = computed(() => [eq.value.brand, eq.value.model].filter(Boolean).join(' '))
const purchaseDateText = computed(() => (eq.value.purchase_date ? dayjs(eq.value.purchase_date).format('YYYY-MM-DD') : '-'))
const progress = computed(() => Number(summary.value.progress) || 0)
const downPct = computed(() => {
  const total = Number(summary.value.total_price) || 0
  const down = Number(summary.value.down_payment) || 0
  return total > 0 ? Math.min(Math.round((down / total) * 100), 100) : 0
})
const overduePeriods = computed(() => Number(summary.value.overdue_periods) || 0)
const monthLabels = computed(() => {
  const arr = String(t('月份缩写')).split(',')
  return arr.length === 12 ? arr : Array.from({ length: 12 }, (_, i) => String(i + 1))
})

const badgeOf = (p: any) => (p.kind === 'down' ? t('首付') : t('第 {n} 期', { n: p.period }))

// 月格已缩小为热图方块，完整金额与状态改由悬浮卡片与无障碍标签承载
const cellAria = (cell: any) => {
  const p = cell.p
  return [
    `${cell.month} · ${cell.badge}`,
    `${t('应还金额')} Rp ${full(p.amount)}`,
    `${t('已还金额')} Rp ${full(p.paid)}`,
    `${t('剩余未还')} Rp ${full(p.remaining)}`,
    `${t('状态')} ${t(STATUS_META[cell.bucket].key)}`
  ].join(' · ')
}

const cards = computed(() => {
  const s = summary.value
  const next = s.next_period
  // 卡片值紧凑显示：10 万~100 万取整（精确值见悬浮提示），避免长金额被裁切
  const money = (v: any) => {
    const n = Number(v) || 0
    if (!(n > 0)) return 'Rp 0'
    if (n >= 1e5 && n < 1e6) return 'Rp ' + Math.round(n).toLocaleString('zh-CN')
    return 'Rp ' + short(n)
  }
  return [
    { label: '设备总价', value: money(s.total_price), full: 'Rp ' + full(s.total_price), sub: t('首付') + ' Rp ' + short(s.down_payment), color: '#1677FF', icon: Money },
    { label: '已还总额', value: money(s.total_paid), full: 'Rp ' + full(s.total_paid), sub: t('还款进度') + ' ' + progress.value + '%', color: '#22C55E', icon: CircleCheck },
    { label: '剩余欠款', value: money(s.remaining_amount), full: 'Rp ' + full(s.remaining_amount), sub: t('分期总额') + ' Rp ' + short(s.financed_amount), color: '#F59E0B', icon: Wallet },
    { label: '已还期数', value: `${s.paid_periods || 0} / ${s.total_periods || 0}`, full: '', sub: t('部分已还') + ' ' + (s.partial_periods || 0), color: '#7262FD', icon: Histogram },
    { label: '当前逾期', value: money(s.overdue_amount), full: 'Rp ' + full(s.overdue_amount), sub: t('逾期 {n} 期', { n: s.overdue_periods || 0 }), color: '#EF4444', icon: Warning },
    { label: '下一期待还', value: next ? 'Rp ' + short(next.remaining) : '—', full: next ? 'Rp ' + full(next.remaining) : '', sub: next ? `${next.month} · ${next.kind === 'down' ? t('首付') : t('第 {n} 期', { n: next.period })}` : t('暂无数据'), color: '#00B8D9', icon: Timer }
  ]
})

// 完整年份跨度：首期所在年至末期所在年，逐年展示（含无期次的年份）
const years = computed<number[]>(() => {
  if (!periods.value.length) return []
  const first = Math.floor(periods.value[0].month_index / 12)
  const last = Math.floor(periods.value[periods.value.length - 1].month_index / 12)
  const arr: number[] = []
  for (let y = first; y <= last; y++) arr.push(y)
  return arr
})

const inYear = (p: any) => yearFilter.value === 'all' || String(Math.floor(p.month_index / 12)) === yearFilter.value
const match = (p: any) => inYear(p) && (statusFilter.value === 'all' || bucket(p) === statusFilter.value)
const yearScoped = computed(() => periods.value.filter(inYear))
const filteredPeriods = computed(() => periods.value.filter(match))

const statusCounts = computed(() => {
  const m: Record<string, number> = { paid: 0, partial: 0, overdue: 0, due: 0, future: 0 }
  for (const p of yearScoped.value) m[bucket(p)] = (m[bucket(p)] || 0) + 1
  return m
})

const yearBlocks = computed(() => {
  const list = yearFilter.value === 'all' ? years.value : years.value.filter(y => String(y) === yearFilter.value)
  return list.map(y => {
    const ps = periods.value.filter(p => Math.floor(p.month_index / 12) === y)
    let due = 0, paid = 0, remaining = 0
    for (const p of ps) { due += p.amount; paid += p.paid; remaining += p.remaining }
    const cells: any[] = []
    for (let m = 0; m < 12; m++) {
      const idx = y * 12 + m
      const p = ps.find(x => x.month_index === idx) || null
      const monthLabel = monthLabels.value[m] || String(m + 1)
      if (!p) { cells.push({ month: m + 1, monthNo: m + 1, monthLabel, p: null }); continue }
      const b = bucket(p)
      const color = STATUS_META[b]?.color || '#8BA3C7'
      cells.push({
        month: `${y}-${String(m + 1).padStart(2, '0')}`,
        monthNo: m + 1,
        monthLabel,
        p,
        key: keyOf(p),
        bucket: b,
        color,
        tint: tint(color, 0.07),
        tint2: tint(color, 0.16),
        match: match(p),
        badge: badgeOf(p),
        paidPct: p.amount > 0 ? Math.min(Math.round((p.paid / p.amount) * 100), 100) : 0
      })
    }
    return { year: y, cells, count: ps.length, due: round2(due), paid: round2(paid), remaining: round2(remaining), pct: due > 0 ? Math.min(Math.round((paid / due) * 100), 100) : 0 }
  })
})

const listTotals = computed(() => {
  let amount = 0, paid = 0, remaining = 0
  for (const p of filteredPeriods.value) { amount += p.amount; paid += p.paid; remaining += p.remaining }
  return { amount: round2(amount), paid: round2(paid), remaining: round2(remaining) }
})

function toggleStatus(s: string) {
  statusFilter.value = statusFilter.value === s ? 'all' : s
}
function rowClass({ row }: any) {
  return row.is_current ? 'rc-row-current' : ''
}

async function load() {
  if (!equipId.value) return
  loading.value = true
  errorMsg.value = ''
  try {
    const res: any = await repaymentApi.getSchedule(equipId.value)
    data.value = res
  } catch (e: any) {
    errorMsg.value = e?.response?.data?.error || t('加载还款日历失败')
  } finally {
    loading.value = false
  }
}

// 定位当前期：重置筛选 → 滚动到可视区域并短暂高亮
async function locateCurrent() {
  const ps = periods.value
  if (!ps.length) { ElMessage.warning(t('无可定位的期次')); return }
  const next = summary.value.next_period
  const target = ps.find(p => p.is_current)
    || (next ? ps.find(p => p.kind === next.kind && p.period === next.period) : null)
    || ps[ps.length - 1]
  yearFilter.value = 'all'
  statusFilter.value = 'all'
  view.value = 'calendar'
  await nextTick()
  await nextTick()
  const el = bodyRef.value?.querySelector(`[data-pkey="${keyOf(target)}"]`) as HTMLElement | null
  if (!el) return
  el.scrollIntoView({ behavior: 'smooth', block: 'center' })
  el.classList.add('rc-locate')
  window.setTimeout(() => el.classList.remove('rc-locate'), 1600)
}

function exportCsv() {
  const rows = filteredPeriods.value
  if (!rows.length) { ElMessage.warning(t('当前筛选无匹配期次')); return }
  const cell = (v: any) => {
    const s = String(v ?? '')
    return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s
  }
  const head = [t('期次'), t('类型'), t('应还月份'), t('应还金额'), t('已还金额'), t('剩余未还'), t('状态'), t('累计应还'), t('累计已还')]
  const lines = [head.map(cell).join(',')]
  for (const p of rows) {
    lines.push([
      badgeOf(p), p.kind === 'down' ? t('首付') : t('分期'), p.month,
      p.amount, p.paid, p.remaining, t(STATUS_META[bucket(p)].key), p.cumulative_due, p.cumulative_paid
    ].map(cell).join(','))
  }
  const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `${eqCode.value || 'equipment'}_repayment_${dayjs().format('YYYYMMDD')}.csv`
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
  ElMessage.success(t('导出成功'))
}

// 对外暴露：传入设备行对象（需含 id）打开还款日历
function open(equip: any) {
  const id = Number(equip?.id)
  if (!id) { ElMessage.warning(t('请先选择或编辑设备')); return }
  seed.value = equip
  equipId.value = id
  data.value = null
  errorMsg.value = ''
  yearFilter.value = 'all'
  statusFilter.value = 'all'
  view.value = 'calendar'
  visible.value = true
  load()
}

defineExpose({ open })
</script><style>
/* ===== 弹窗外壳 ===== */
.rc-dialog {
  max-width: 94vw;
  max-height: 92vh;
  display: flex;
  flex-direction: column;
  border-radius: 14px;
  overflow: hidden;
  box-shadow: 0 24px 70px rgba(10, 22, 40, 0.28);
}
.rc-dialog .el-dialog__header { padding: 0; margin-right: 0; flex: none; }
.rc-dialog .el-dialog__body { padding: 0; flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; }
.rc-dialog .el-dialog__footer { padding: 0; flex: none; }

/* ===== 顶部深蓝渐变标题栏 ===== */
.rc-head {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 10px 18px;
  background: linear-gradient(115deg, #0A1628 0%, #12294A 52%, #0E3A5C 100%);
  overflow: hidden;
}
.rc-head::before {
  content: '';
  position: absolute;
  inset: 0;
  background-image: linear-gradient(rgba(255, 255, 255, 0.05) 1px, transparent 1px),
    linear-gradient(90deg, rgba(255, 255, 255, 0.05) 1px, transparent 1px);
  background-size: 26px 26px;
  -webkit-mask-image: linear-gradient(90deg, transparent, #000 65%);
  mask-image: linear-gradient(90deg, transparent, #000 65%);
  pointer-events: none;
}
.rc-head::after {
  content: '';
  position: absolute;
  right: -70px;
  top: -80px;
  width: 250px;
  height: 250px;
  background: radial-gradient(circle, rgba(0, 212, 255, 0.3), transparent 68%);
  pointer-events: none;
}
.rc-head-main { position: relative; z-index: 1; display: flex; align-items: center; gap: 11px; min-width: 0; }
.rc-head-icon {
  width: 34px; height: 34px; flex: none;
  display: grid; place-items: center;
  border-radius: 9px;
  background: linear-gradient(135deg, #1677FF, #00D4FF);
  color: #fff; font-size: 18px;
  box-shadow: 0 6px 16px rgba(22, 119, 255, 0.42);
}
.rc-head-text { min-width: 0; }
.rc-title { font-size: 16px; font-weight: 700; color: #fff; letter-spacing: 0.6px; line-height: 1.2; }
.rc-sub { display: flex; align-items: center; gap: 8px; margin-top: 3px; font-size: 12px; min-width: 0; }
.rc-eqname { color: #DCE7F5; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 320px; }
.rc-eqcode {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 11px; color: #00D4FF;
  background: rgba(0, 212, 255, 0.12);
  border: 1px solid rgba(0, 212, 255, 0.32);
  border-radius: 5px; padding: 1px 7px; white-space: nowrap;
}
.rc-eqmodel { color: #8FA6C4; font-size: 11px; white-space: nowrap; }
.rc-head-side { position: relative; z-index: 1; display: flex; align-items: center; gap: 8px; flex: none; }
.rc-chip { font-size: 11px; font-weight: 700; padding: 3px 10px; border-radius: 999px; border: 1px solid; white-space: nowrap; }
.rc-chip.ok { color: #6EE7A8; background: rgba(34, 197, 94, 0.16); border-color: rgba(34, 197, 94, 0.42); }
.rc-chip.bad { color: #FCA5A5; background: rgba(239, 68, 68, 0.16); border-color: rgba(239, 68, 68, 0.42); }
.rc-chip.warn { color: #FCD34D; background: rgba(245, 158, 11, 0.16); border-color: rgba(245, 158, 11, 0.42); }
.rc-help { font-size: 17px; color: #9FB6D4; cursor: pointer; transition: color 0.15s, transform 0.15s; }
.rc-help:hover { color: #00D4FF; transform: scale(1.12); }
.rc-close {
  width: 26px; height: 26px; border-radius: 7px;
  border: 1px solid rgba(255, 255, 255, 0.18);
  background: rgba(255, 255, 255, 0.06);
  color: #C9D8EC; font-size: 12px; line-height: 1; cursor: pointer;
  transition: all 0.15s;
}
.rc-close:hover { background: #EF4444; border-color: transparent; color: #fff; }

/* ===== 主体：固定区 + 唯一滚动区，整窗不出现页面级滚动条 ===== */
.rc-body {
  position: relative;
  --rc-cell: 46px;
  --rc-gap: 5px;
  --rc-px: 4px;
  --rc-pt: 3px;
  --rc-pb: 4px;
  --rc-mfs: 9px;
  --rc-nfs: 8px;
  --rc-pfs: 13px;
  --rc-dfs: 10px;
  --rc-mh: 3px;
  --rc-mmb: 2px;
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  padding: 8px 18px 0;
  background: #F4F7FB;
}
/* 滚动只发生在年份/列表区域，滚动条沿用主题蓝青渐变 */
.rc-scroll {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  overflow-x: hidden;
  margin: 0 -18px;
  padding: 0 18px;
  scrollbar-width: thin;
  scrollbar-color: #9FC4EE #EAF0F7;
}
.rc-scroll::-webkit-scrollbar { width: 8px; }
.rc-scroll::-webkit-scrollbar-track { background: #EAF0F7; }
.rc-scroll::-webkit-scrollbar-thumb {
  background: linear-gradient(180deg, #1677FF, #00D4FF);
  border-radius: 8px; border: 2px solid #EAF0F7;
}
.rc-scroll::-webkit-scrollbar-thumb:hover { background: linear-gradient(180deg, #0E5FD8, #00B8D9); }

/* ===== 档案要素条 ===== */
.rc-meta {
  display: flex; flex-wrap: wrap; flex: none;
  background: #fff; border: 1px solid #E2EAF4; border-radius: 10px;
  padding: 6px 4px; margin-bottom: 6px;
  box-shadow: 0 1px 2px rgba(10, 22, 40, 0.04);
}
.rc-meta-item {
  flex: 1 1 0; min-width: 118px;
  padding: 1px 14px; border-right: 1px dashed #E2EAF4;
  display: flex; flex-direction: column; gap: 1px; min-width: 0;
}
.rc-meta-item:last-child { border-right: none; }
.rc-meta-item.wide { flex: 1.35 1 0; }
.rc-meta-label { font-size: 10px; color: #8296B0; white-space: nowrap; }
.rc-meta-value { font-size: 12px; font-weight: 600; color: #12294A; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.rc-meta-value.money { color: #1677FF; font-variant-numeric: tabular-nums; }
.rc-meta-value.range { color: #0E7490; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; letter-spacing: 0.3px; }

/* ===== 概览卡（压缩高度，单行信息密度不变） ===== */
.rc-cards { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 10px; margin-bottom: 6px; flex: none; }
.rc-card {
  position: relative; display: flex; gap: 7px; align-items: flex-start;
  background: #fff; border: 1px solid #E2EAF4; border-radius: 9px;
  padding: 6px 9px 5px; overflow: hidden;
  transition: transform 0.18s ease, box-shadow 0.18s ease, border-color 0.18s ease;
}
.rc-card::before { content: ''; position: absolute; left: 0; top: 0; bottom: 0; width: 3px; background: var(--c); }
.rc-card::after { content: ''; position: absolute; right: -24px; top: -24px; width: 60px; height: 60px; border-radius: 50%; background: var(--tint); }
.rc-card:hover { transform: translateY(-2px); box-shadow: 0 8px 20px rgba(10, 22, 40, 0.1); border-color: var(--c); }
.rc-card-icon {
  position: relative; z-index: 1;
  width: 22px; height: 22px; flex: none; border-radius: 7px;
  display: grid; place-items: center;
  background: var(--tint); color: var(--c); font-size: 12px;
}
.rc-card-body { position: relative; z-index: 1; min-width: 0; }
.rc-card-value { font-size: 15px; font-weight: 800; color: var(--c); line-height: 1.2; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-variant-numeric: tabular-nums; letter-spacing: -0.2px; }
.rc-card-label { font-size: 10px; color: #5A6E8A; margin-top: 1px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.rc-card-sub { font-size: 9px; color: #93A5BD; margin-top: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

/* ===== 还款进度轨 ===== */
.rc-progress { background: #fff; border: 1px solid #E2EAF4; border-radius: 10px; padding: 7px 14px; margin-bottom: 6px; flex: none; }
.rc-track {
  position: relative; height: 12px; margin-top: 2px;
  border-radius: 999px; background: #E8EEF6;
  box-shadow: inset 0 1px 2px rgba(10, 22, 40, 0.08);
}
.rc-track-fill {
  position: absolute; left: 0; top: 0; bottom: 0; min-width: 4px;
  border-radius: 999px; overflow: hidden;
  background: linear-gradient(90deg, #1677FF, #00D4FF);
  transition: width 0.6s cubic-bezier(0.22, 0.8, 0.28, 1);
}
.rc-track-fill.settled { background: linear-gradient(90deg, #16A34A, #4ADE80); }
.rc-track-shine {
  position: absolute; inset: 0;
  background: linear-gradient(90deg, transparent, rgba(255, 255, 255, 0.55), transparent);
  transform: translateX(-100%);
  animation: rc-shine 2.8s ease-in-out infinite;
}
@keyframes rc-shine { 0% { transform: translateX(-100%); } 60%, 100% { transform: translateX(100%); } }
.rc-track-down {
  position: absolute; top: -4px; bottom: -4px; width: 2px;
  background: #0A1628; border-radius: 2px; transform: translateX(-1px); cursor: help;
}
.rc-track-down::after {
  content: ''; position: absolute; top: -5px; left: -3px;
  width: 8px; height: 8px; background: #00D4FF;
  border: 2px solid #0A1628; border-radius: 2px; transform: rotate(45deg);
}
.rc-track-pct {
  position: absolute; top: 0; line-height: 12px;
  transform: translateX(-100%); padding-right: 7px;
  font-size: 10px; font-weight: 800; color: #fff;
  font-variant-numeric: tabular-nums; white-space: nowrap;
  text-shadow: 0 1px 2px rgba(10, 22, 40, 0.35);
}
.rc-track-legend { display: flex; flex-wrap: wrap; gap: 4px 18px; margin-top: 7px; font-size: 11px; color: #6B7F99; }
.rc-track-legend b { color: #12294A; font-weight: 700; font-variant-numeric: tabular-nums; }
.rc-track-legend .dot { display: inline-block; width: 8px; height: 8px; border-radius: 2px; margin-right: 5px; vertical-align: middle; }
.rc-track-legend .dot.paid { background: #22C55E; }
.rc-track-legend .dot.total { background: #1677FF; }
.rc-track-legend .dot.owed { background: #F59E0B; }
.rc-track-legend .dot.down { background: #00D4FF; }
.rc-track-legend .warn b { color: #DC2626; }
.rc-progress-num { font-weight: 600; color: #5A6E8A; }
.rc-progress-num b { color: #1677FF; font-size: 13px; }

/* ===== 无分期计划提示 ===== */
.rc-noplan {
  display: flex; gap: 12px; align-items: flex-start; flex: none;
  background: linear-gradient(120deg, #FFFBEB, #FFF7ED);
  border: 1px solid #FDE68A; border-left: 4px solid #F59E0B;
  border-radius: 10px; padding: 12px 14px; margin-bottom: 12px;
}
.rc-noplan-icon { width: 30px; height: 30px; flex: none; border-radius: 9px; display: grid; place-items: center; background: rgba(245, 158, 11, 0.16); color: #D97706; font-size: 17px; }
.rc-noplan-title { font-size: 13px; font-weight: 700; color: #92400E; }
.rc-noplan-text p { margin: 4px 0 0; font-size: 12px; color: #A16207; line-height: 1.6; }
.rc-noplan-fields { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 7px; }
.rc-field-chip { font-size: 11px; font-weight: 600; color: #B45309; background: #fff; border: 1px dashed #F59E0B; border-radius: 6px; padding: 2px 9px; }

/* ===== 工具栏（吸顶） ===== */
.rc-toolbar {
  position: sticky; top: 0; z-index: 6;
  display: flex; flex-wrap: wrap; align-items: center; gap: 8px;
  margin: 0 -18px 6px; padding: 6px 18px;
  background: rgba(244, 247, 251, 0.94);
  backdrop-filter: blur(8px);
  border-bottom: 1px solid #E2EAF4;
}
.rc-seg { display: inline-flex; background: #E8EEF6; border-radius: 8px; padding: 2px; gap: 2px; }
.rc-seg button {
  display: inline-flex; align-items: center; gap: 5px;
  border: none; background: transparent; color: #5A6E8A;
  font-size: 12px; font-weight: 600; font-family: inherit;
  padding: 5px 11px; border-radius: 6px; cursor: pointer; transition: all 0.16s;
}
.rc-seg button.on { background: #fff; color: #1677FF; box-shadow: 0 1px 3px rgba(10, 22, 40, 0.14); }
.rc-seg button:hover:not(.on) { color: #12294A; }
.rc-sel-year { width: 134px; }
.rc-sel-status { width: 206px; }
.rc-count {
  margin-left: auto; font-size: 11px; color: #6B7F99; font-weight: 600;
  background: #fff; border: 1px solid #E2EAF4; border-radius: 999px;
  padding: 3px 11px; white-space: nowrap;
}

/* ===== 状态图例（点击筛选） ===== */
.rc-legend { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-bottom: 4px; }
.rc-legend-item {
  display: inline-flex; align-items: center; gap: 6px;
  border: 1px solid #E2EAF4; background: #fff; color: #5A6E8A;
  font-size: 11px; font-weight: 600; font-family: inherit;
  padding: 4px 10px; border-radius: 999px; cursor: pointer; transition: all 0.16s;
}
.rc-legend-item b { font-variant-numeric: tabular-nums; color: #12294A; background: #F1F5FA; border-radius: 999px; padding: 0 6px; font-size: 10px; }
.rc-legend-dot { width: 8px; height: 8px; border-radius: 50%; background: var(--c); flex: none; }
.rc-legend-item:hover { border-color: var(--c); color: var(--c); }
.rc-legend-item.on { background: var(--tint); border-color: var(--c); color: var(--c); }
.rc-legend-item.on b { background: #fff; color: var(--c); }
.rc-legend-item.off { opacity: 0.45; }
.rc-legend-hint { margin-left: auto; font-size: 11px; color: #93A5BD; }

/* ===== 年份行：年份 + 12 个月格 + 本年汇总 ===== */
.rc-years { display: flex; flex-direction: column; gap: 6px; padding-bottom: 8px; }
.rc-year {
  display: flex; align-items: center; gap: 14px;
  background: #fff; border: 1px solid #E2EAF4; border-radius: 12px;
  padding: 6px 12px; box-shadow: 0 1px 3px rgba(10, 22, 40, 0.05);
  animation: rc-rise 0.42s cubic-bezier(0.22, 0.8, 0.28, 1) both;
  animation-delay: var(--d, 0ms);
}
@keyframes rc-rise { from { opacity: 0; transform: translateY(10px); } to { opacity: 1; transform: none; } }
.rc-year-id { flex: none; width: 78px; display: flex; flex-direction: column; gap: 4px; }
.rc-year-num {
  position: relative; padding-left: 10px;
  font-size: 19px; font-weight: 800; color: #0A1628;
  letter-spacing: -0.5px; font-variant-numeric: tabular-nums; line-height: 1.1;
}
.rc-year-num::before { content: ''; position: absolute; left: 0; top: 1px; bottom: 1px; width: 3px; border-radius: 2px; background: linear-gradient(180deg, #1677FF, #00D4FF); }
.rc-year-count { align-self: flex-start; font-size: 9px; font-weight: 700; line-height: 1.2; color: #1677FF; background: rgba(22, 119, 255, 0.1); border-radius: 999px; padding: 1px 7px; white-space: nowrap; }
.rc-year-side { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: 4px; }
.rc-year-stats { display: flex; gap: 10px; }
.rc-year-stats span { flex: 1 1 0; min-width: 0; display: flex; flex-direction: column; gap: 1px; }
.rc-year-stats i { font-style: normal; font-size: 9px; line-height: 1.2; color: #93A5BD; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.rc-year-stats b { font-size: 12px; line-height: 1.2; font-weight: 700; color: #12294A; font-variant-numeric: tabular-nums; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.rc-year-stats b.ok { color: #16A34A; }
.rc-year-stats b.warn { color: #D97706; }
.rc-year-progress { display: flex; align-items: center; gap: 8px; }
.rc-year-bar { flex: 1 1 auto; min-width: 0; height: 5px; border-radius: 999px; background: #E8EEF6; overflow: hidden; }
.rc-year-bar i { display: block; height: 100%; border-radius: 999px; background: linear-gradient(90deg, #22C55E, #4ADE80); transition: width 0.5s ease; }
.rc-year-pct { flex: none; font-size: 10px; line-height: 1.2; font-weight: 700; color: #16A34A; font-variant-numeric: tabular-nums; width: 32px; text-align: right; }

/* ===== 月份格：46×46 热图方块，面积约为原方格的 1/8 ===== */
.rc-grid { display: grid; grid-template-columns: repeat(12, var(--rc-cell)); gap: var(--rc-gap); flex: none; }
.rc-cell {
  position: relative; box-sizing: border-box;
  width: var(--rc-cell); height: var(--rc-cell);
  border-radius: 7px; padding: var(--rc-pt) var(--rc-px) var(--rc-pb);
  display: flex; flex-direction: column; align-items: center; justify-content: space-between;
  overflow: hidden;
  transition: transform 0.16s ease, box-shadow 0.16s ease, opacity 0.16s ease;
}
.rc-cell.has { background: linear-gradient(165deg, var(--tint2), #fff 78%); border: 1px solid #E2EAF4; cursor: help; }
.rc-cell.has::after { content: ''; position: absolute; left: 0; right: 0; bottom: 0; height: 3px; background: var(--c); }
.rc-cell.has:hover, .rc-cell.has:focus-visible {
  transform: translateY(-2px) scale(1.12); z-index: 4; outline: none;
  box-shadow: 0 8px 18px rgba(10, 22, 40, 0.2); border-color: var(--c);
}
.rc-cell.dim { opacity: 0.26; filter: saturate(0.4); }
.rc-cell.dim:hover, .rc-cell.dim:focus-visible { opacity: 0.72; }
.rc-cell.current { border-color: #F59E0B; box-shadow: 0 0 0 2px rgba(245, 158, 11, 0.3); }
.rc-cell.overdue { animation: rc-pulse 1.9s ease-in-out infinite; }
.rc-cell.current.overdue { animation: none; }
.rc-cell.rc-locate { animation: rc-locate 1.6s ease-out both; }
@keyframes rc-pulse {
  0%, 100% { box-shadow: 0 0 0 0 rgba(239, 68, 68, 0.45); }
  50% { box-shadow: 0 0 0 4px rgba(239, 68, 68, 0); }
}
@keyframes rc-locate {
  0%, 100% { box-shadow: 0 0 0 0 rgba(22, 119, 255, 0); }
  18%, 62% { box-shadow: 0 0 0 4px rgba(22, 119, 255, 0.45); transform: scale(1.16); }
}
.rc-month { font-size: var(--rc-mfs); font-weight: 700; color: #5A6E8A; line-height: 1.1; white-space: nowrap; }
/* 极窄屏月格放不下本地化月份名时，降级为语言中立的月份序号 */
.rc-month-num { display: none; font-size: var(--rc-nfs); font-weight: 700; color: #5A6E8A; line-height: 1.1; white-space: nowrap; font-variant-numeric: tabular-nums; }
.rc-pnum { font-size: var(--rc-pfs); font-weight: 800; color: #0A1628; line-height: 1; font-variant-numeric: tabular-nums; letter-spacing: -0.3px; }
.rc-cell.down .rc-pnum { font-size: var(--rc-dfs); font-weight: 800; color: #0E7490; letter-spacing: 0; }
.rc-mini { display: block; width: 100%; height: var(--rc-mh); margin-bottom: var(--rc-mmb); border-radius: 999px; background: #E4EBF4; overflow: hidden; flex: none; }
.rc-mini b { display: block; height: 100%; background: var(--c); border-radius: 999px; }
.rc-cell.empty { border: 1px dashed #DDE6F0; background: rgba(248, 250, 253, 0.7); justify-content: center; gap: 3px; }
.rc-cell.empty .rc-month { color: #B4C2D4; }
.rc-cell.empty .rc-month-num { color: #B4C2D4; }
.rc-empty-dot { width: 4px; height: 4px; border-radius: 50%; background: #DCE4EE; flex: none; }
.rc-badge {
  font-size: 9px; font-weight: 700; color: var(--c, #1677FF);
  background: #fff; border: 1px solid currentColor; border-radius: 5px;
  padding: 0 5px; line-height: 15px; white-space: nowrap;
}
.rc-badge.down { color: #0E7490; background: rgba(0, 212, 255, 0.14); border-color: rgba(0, 184, 217, 0.45); }

/* ===== 明细列表 ===== */
.rc-list { background: #fff; border: 1px solid #E2EAF4; border-radius: 12px; padding: 10px 12px 12px; margin-bottom: 12px; }
.rc-table { width: 100%; }
.rc-table .el-table__cell { padding: 5px 0; }
.rc-table .cell { font-size: 12px; }
.rc-table th.el-table__cell { background: #F5F8FC !important; color: #5A6E8A; font-weight: 700; font-size: 11px; }
.rc-table .rc-row-current td.el-table__cell { background: rgba(245, 158, 11, 0.08); }
.rc-num { font-variant-numeric: tabular-nums; white-space: nowrap; color: #12294A; }
.rc-num.ok { color: #16A34A; }
.rc-num.bad { color: #DC2626; font-weight: 700; }
.rc-num.muted { color: #6B7F99; }
.rc-state-tag {
  display: inline-flex; align-items: center; gap: 5px;
  font-size: 11px; font-weight: 600; color: var(--c);
  background: var(--tint); border-radius: 999px; padding: 2px 9px; white-space: nowrap;
}
.rc-state-tag i { width: 6px; height: 6px; border-radius: 50%; background: var(--c); flex: none; }
.rc-list-total { display: flex; flex-wrap: wrap; gap: 5px 20px; justify-content: flex-end; margin-top: 9px; padding-top: 9px; border-top: 1px dashed #E2EAF4; font-size: 11px; color: #6B7F99; }
.rc-list-total b { color: #12294A; font-variant-numeric: tabular-nums; }
.rc-list-total b.ok { color: #16A34A; }
.rc-list-total b.bad { color: #DC2626; }
.rc-table-empty { padding: 18px; font-size: 12px; color: #93A5BD; }

/* ===== 底部 ===== */
.rc-foot { display: flex; align-items: center; justify-content: space-between; gap: 14px; padding: 8px 18px; background: #fff; border-top: 1px solid #E2EAF4; }
.rc-foot-note { font-size: 11px; color: #93A5BD; line-height: 1.5; }

/* ===== 状态与骨架 ===== */
.rc-state { padding: 26px 0 34px; display: flex; justify-content: center; flex: none; }
.rc-state.small { padding: 10px 0; }
.rc-skeleton { padding: 2px 0 18px; display: flex; flex-direction: column; gap: 12px; flex: none; }
.rc-sk-meta, .rc-sk-track, .rc-sk-cards i, .rc-sk-grid i {
  background: linear-gradient(90deg, #E9EFF6 25%, #F5F8FC 37%, #E9EFF6 63%);
  background-size: 400% 100%;
  animation: rc-shimmer 1.3s ease infinite;
  border-radius: 10px;
}
@keyframes rc-shimmer { 0% { background-position: 100% 50%; } 100% { background-position: 0 50%; } }
.rc-sk-meta { height: 44px; }
.rc-sk-track { height: 50px; }
.rc-sk-cards { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 10px; }
.rc-sk-cards i { height: 60px; }
.rc-sk-grid { display: grid; grid-template-columns: repeat(12, var(--rc-cell)); gap: var(--rc-gap); }
.rc-sk-grid i { height: var(--rc-cell); }

/* ===== 说明与提示浮层 ===== */
.rc-rules h4 { margin: 0 0 8px; font-size: 13px; color: #0A1628; }
.rc-rules p { margin: 6px 0; font-size: 12px; color: #5A6E8A; line-height: 1.65; }
.rc-rules b { color: #12294A; }
.rc-rules-note { color: #93A5BD; font-size: 11px; }
.rc-tip { min-width: 272px; font-size: 12px; line-height: 1.6; }
.rc-tip-head {
  display: flex; align-items: center; justify-content: space-between; gap: 12px;
  padding-bottom: 5px; margin-bottom: 5px; border-bottom: 1px solid rgba(255, 255, 255, 0.2);
}
.rc-tip-head b { font-size: 13px; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
.rc-tip-head span { font-size: 10px; font-weight: 700; padding: 1px 8px; border-radius: 999px; background: rgba(255, 255, 255, 0.18); white-space: nowrap; }
.rc-tip-row { display: flex; align-items: center; justify-content: space-between; gap: 16px; }
.rc-tip-row i { font-style: normal; font-size: 11px; opacity: 0.74; white-space: nowrap; }
.rc-tip-row b { font-weight: 700; font-variant-numeric: tabular-nums; white-space: nowrap; }
.rc-tip-row b.ok { color: #6EE7A8; }
.rc-tip-row b.bad { color: #FCA5A5; }
.rc-tip-bar {
  position: relative; height: 16px; margin-top: 7px; border-radius: 999px;
  background: rgba(255, 255, 255, 0.18); overflow: hidden;
  display: flex; align-items: center; justify-content: center;
}
.rc-tip-bar i { position: absolute; left: 0; top: 0; bottom: 0; opacity: 0.9; }
.rc-tip-bar span { position: relative; font-size: 10px; font-weight: 700; text-shadow: 0 1px 2px rgba(0, 0, 0, 0.45); white-space: nowrap; }

/* ===== 响应式 ===== */
@media (max-width: 1280px) {
  .rc-cards { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .rc-eqname { max-width: 200px; }
}
@media (max-width: 1180px) {
  .rc-body { --rc-cell: 40px; --rc-gap: 4px; }
  .rc-year { flex-wrap: wrap; gap: 10px; }
  .rc-year-side { flex-basis: 100%; }
}
@media (max-width: 900px) {
  .rc-dialog { max-width: 96vw; }
  .rc-body {
    --rc-cell: 34px; --rc-gap: 4px; --rc-px: 3px; --rc-pt: 2px; --rc-pb: 3px;
    --rc-mfs: 8px; --rc-nfs: 7px; --rc-pfs: 11px; --rc-dfs: 9px; --rc-mh: 2px; --rc-mmb: 1px;
  }
  .rc-cards, .rc-sk-cards { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .rc-meta-item { flex: 1 1 44%; border-right: none; }
  .rc-eqmodel { display: none; }
  .rc-legend-hint { display: none; }
}
@media (max-width: 620px) {
  .rc-body {
    --rc-cell: 26px; --rc-gap: 3px; --rc-px: 2px; --rc-pt: 1px; --rc-pb: 2px;
    --rc-mfs: 7px; --rc-nfs: 7px; --rc-pfs: 10px; --rc-dfs: 8px; --rc-mh: 2px; --rc-mmb: 1px;
  }
  .rc-cell { border-radius: 6px; }
  .rc-year-id { width: 100%; flex-direction: row; align-items: center; gap: 8px; }
  .rc-year-count { align-self: center; }
  /* 窄屏下汇总改为按内容宽自然换行，避免标签与金额被省略号截断 */
  .rc-year-stats { flex-wrap: wrap; gap: 4px 14px; }
  .rc-year-stats span { flex: 0 0 auto; }
  .rc-count { margin-left: 0; }
  .rc-head { flex-wrap: wrap; }
  .rc-eqname { max-width: 150px; }
  .rc-foot { flex-direction: column; align-items: flex-start; gap: 8px; }
}
@media (max-width: 460px) {
  .rc-body {
    --rc-cell: 20px; --rc-gap: 2px; --rc-px: 2px; --rc-pt: 1px; --rc-pb: 1px;
    --rc-nfs: 7px; --rc-pfs: 8px; --rc-dfs: 6px;
  }
  .rc-cell { border-radius: 5px; }
  .rc-month, .rc-mini { display: none; }
  .rc-month-num { display: block; }
  .rc-cell.has::after { height: 2px; }
  .rc-tip { min-width: 0; width: 80vw; }
  .rc-tip-head b { font-size: 12px; }
  .rc-tip-row { gap: 10px; }
  .rc-tip-row i { font-size: 10px; }
  .rc-tip-row b { font-size: 11px; }
}
@media (max-width: 360px) {
  .rc-body { --rc-cell: 17px; --rc-px: 1px; }
  .rc-month-num { display: none; }
}
/* 极矮视口：固定区已占满高度时退化为整体滚动，保证年份仍可达 */
@media (max-height: 640px) {
  .rc-body { overflow-y: auto; scrollbar-width: thin; scrollbar-color: #9FC4EE #EAF0F7; }
  .rc-scroll { flex: none; overflow: visible; }
}
@media (prefers-reduced-motion: reduce) {
  .rc-year, .rc-track-shine, .rc-cell.overdue, .rc-cell.rc-locate,
  .rc-sk-meta, .rc-sk-track, .rc-sk-cards i, .rc-sk-grid i { animation: none !important; }
  .rc-cell, .rc-card, .rc-track-fill, .rc-year-bar i { transition: none !important; }
}
</style>