<template>
  <div ref="screenRef" class="bigscreen" :class="{ 'is-fs': isFs }">
    <!-- 顶栏 -->
    <div class="bs-topbar">
      <div class="bs-brand">
        <div class="bs-logo">
          <el-icon :size="22"><DataBoard /></el-icon>
        </div>
        <div>
          <h1>{{ $t('可视化大屏') }}</h1>
          <div class="bs-sub">PROJECT VISUALIZATION SCREEN · INDONESIA</div>
        </div>
      </div>
      <div class="bs-top-right">
        <div class="bs-tr-item">
          <span class="bs-lbl">{{ $t('数据更新') }}</span>
          <span class="bs-val"><i class="bs-dot"></i>{{ updateTime }}</span>
        </div>
        <div class="bs-tr-item">
          <span class="bs-lbl">{{ currentDate }}</span>
          <span class="bs-val num">{{ currentTime }}</span>
        </div>
        <button class="bs-btn" @click="loadData">{{ $t('刷新') }}</button>
        <button class="bs-btn" @click="toggleFullscreen">
          {{ isFs ? $t('退出全屏') : $t('全屏展示') }}
        </button>
        <span class="bs-top-divider"></span>
        <el-dropdown trigger="click" @command="handleLocaleChange">
          <span class="bs-locale">
            <span>{{ currentLocaleName }}</span>
            <el-icon><ArrowDown /></el-icon>
          </span>
          <template #dropdown>
            <el-dropdown-menu>
              <el-dropdown-item v-for="l in LOCALES" :key="l.code" :command="l.code" :class="{ 'bs-locale-active': locale === l.code }">
                {{ l.name }}
              </el-dropdown-item>
            </el-dropdown-menu>
          </template>
        </el-dropdown>
        <div class="bs-user">
          <div class="bs-user-avatar">
            <el-icon><UserFilled /></el-icon>
          </div>
          <div class="bs-user-detail">
            <span class="bs-user-name">{{ userStore.displayName }}</span>
            <span class="bs-user-role">{{ roleLabel }}</span>
          </div>
          <el-dropdown @command="handleCommand" trigger="click">
            <el-icon class="bs-dd"><ArrowDown /></el-icon>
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
    </div>

    <!-- 资产条（点击数字查看明细） -->
    <div class="bs-asset-bar">
      <div
        v-for="a in assetCards"
        :key="a.key"
        class="bs-a-card clickable"
        :class="{ 'is-alert': a.alert && a.value > 0, 'is-todo': a.todo, 'has-todo': a.todo && a.value > 0, 'is-long': String(a.value).length >= 7 }"
        :style="{ '--c': a.color }"
        :title="a.todo ? $t('点击进入任务派发') : $t('点击查看明细')"
        @click="openAssetDetail(a)"
      >
        <div class="bs-a-l">{{ a.label }}</div>
        <div class="bs-a-v num">{{ a.value }}<span class="bs-a-u" v-if="a.unit">{{ a.unit }}</span></div>
        <el-icon v-if="a.todo" class="bs-a-go" :size="12"><Right /></el-icon>
      </div>
    </div>

    <!-- 主舞台 -->
    <div class="bs-stage">
      <!-- 左栏 -->
      <div class="bs-col-left">
        <div class="bs-panel">
          <div class="bs-panel-title">{{ $t('项目总览') }}<span class="en">PROJECTS</span></div>
          <div class="bs-kpi-grid">
            <div class="bs-kpi c-brand">
              <div class="bs-k-label">{{ $t('在建项目') }}</div>
              <div class="bs-k-val num">{{ ov.projects?.ongoing || 0 }}<span class="bs-k-u">{{ $t('个') }}</span></div>
            </div>
            <div class="bs-kpi c-cyan">
              <div class="bs-k-label">{{ $t('现场人员') }}</div>
              <div class="bs-k-val num">{{ ov.projects?.onsite_personnel || 0 }}<span class="bs-k-u">{{ $t('人') }}</span></div>
            </div>
            <div class="bs-kpi c-red">
              <div class="bs-k-label">{{ $t('合同总额') }}</div>
              <div class="bs-k-val num">{{ fmt(ov.projects?.contract_total) }}<span class="bs-k-u">Rp</span></div>
            </div>
            <div class="bs-kpi c-blue">
              <div class="bs-k-label">{{ $t('项目经理') }}</div>
              <div class="bs-k-val num">{{ ov.projects?.manager_count || 0 }}<span class="bs-k-u">{{ $t('人') }}</span></div>
            </div>
          </div>
        </div>

        <div class="bs-panel">
          <div class="bs-panel-title">{{ $t('收入总览') }}<span class="en">OUTPUT</span></div>
          <div class="bs-income-list">
            <div
              v-for="c in incomeCards"
              :key="c.key"
              class="bs-inc-card"
              :style="{ '--c': c.color }"
              :title="$t('点击金额查看各项目收入明细')"
              @click="openIncomeDetail(c)"
            >
              <div class="bs-inc-top">
                <span class="bs-inc-label">{{ c.label }}</span>
                <span class="bs-inc-period num">{{ c.period }}</span>
              </div>
              <div class="bs-inc-val num">{{ fmtFull(c.total) }}<span class="bs-inc-u">Rp</span></div>
              <div class="bs-inc-foot">
                <span class="bs-inc-hint">{{ $t('点击查看明细') }}</span>
                <span class="bs-inc-arrow">→</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- 中栏地图 -->
      <div class="bs-col-map bs-panel">
        <div class="bs-panel-title">
          {{ $t('印尼项目分布地图') }}<span class="en">PROJECT MAP</span>
        </div>
        <div id="bsMap" class="bs-map"></div>
        <div class="bs-map-tip">{{ $t('点击地图标记查看项目详情') }}</div>
      </div>

      <!-- 右栏图表 -->
      <div class="bs-col-right">
        <div class="bs-panel bs-chart-box">
          <div class="bs-panel-title">{{ $t('收支趋势') }}<span class="en">12 MONTHS</span></div>
          <div ref="trendChartRef" class="bs-chart-dom"></div>
        </div>
        <div class="bs-panel bs-chart-box bs-chart-sm">
          <div class="bs-panel-title">{{ $t('设备状态分布') }}<span class="en">EQUIPMENT</span></div>
          <div ref="equipChartRef" class="bs-chart-dom"></div>
        </div>
        <div class="bs-panel bs-chart-box bs-chart-lg">
          <div class="bs-panel-title">{{ $t('设备类型 TOP') }}<span class="en">CATEGORY</span></div>
          <div ref="catChartRef" class="bs-chart-dom"></div>
        </div>
      </div>

      <!-- 底部表格 -->
      <div class="bs-col-table bs-panel">
        <div class="bs-table-head">
          <div class="bs-panel-title" style="margin-bottom:0">{{ $t('项目明细') }}<span class="en">PROJECTS</span></div>
          <input v-model="keyword" class="bs-search" :placeholder="$t('搜索项目名称/编号/地址')" />
          <div class="bs-filter-tabs">
            <span class="bs-ftab" :class="{ active: statusFilter === 'all' }" @click="statusFilter = 'all'">{{ $t('全部') }}</span>
            <span
              v-for="s in statusChips"
              :key="s.value"
              class="bs-ftab"
              :class="{ active: statusFilter === s.value }"
              @click="statusFilter = s.value"
            >{{ s.label }}</span>
          </div>
        </div>
        <div class="bs-table-wrap">
          <table>
            <thead>
              <tr>
                <th>{{ $t('项目编号') }}</th>
                <th>{{ $t('项目名称') }}</th>
                <th>{{ $t('母项目') }}</th>
                <th>{{ $t('所属岛屿') }}</th>
                <th>{{ $t('项目地址') }}</th>
                <th>{{ $t('状态') }}</th>
                <th>{{ $t('设备数') }}</th>
                <th>{{ $t('人员数') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="p in filteredProjects"
                :key="p.id"
                :class="{ sel: selected?.id === p.id }"
                @click="openDetail(p)"
              >
                <td>{{ p.project_id }}</td>
                <td class="bs-td-name">{{ p.project_name }}</td>
                <td>{{ p.parent_name || '-' }}</td>
                <td>
                  <span v-if="p.region" class="bs-region-tag" :style="{ color: regionColor(p.region), borderColor: regionColor(p.region) }">{{ $t(p.region) }}</span>
                  <span v-else>-</span>
                </td>
                <td class="bs-td-addr">{{ p.project_address || '-' }}</td>
                <td><span class="bs-badge" :class="statusCls(p.status)">{{ statusLabel(p.status) }}</span></td>
                <td class="num">{{ p.equipment_count }}</td>
                <td class="num">{{ p.personnel_count }}</td>
              </tr>
              <tr v-if="!filteredProjects.length">
                <td colspan="8" class="bs-empty">{{ $t('暂无数据') }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>

    <!-- 资产明细弹窗 -->
    <div class="bs-mask" :class="{ show: !!assetDetail }" @click.self="assetDetail = null">
      <div class="bs-modal bs-modal-wide" v-if="assetDetail">
        <div class="bs-modal-head">
          <div>
            <h2>{{ $t(assetDetail.title) }} · {{ $t('明细') }}</h2>
            <div class="bs-modal-loc">
              <span class="bs-badge b-op num">{{ assetDetail.rows.length }}</span>
            </div>
          </div>
          <button class="bs-close" @click="assetDetail = null">×</button>
        </div>
        <div class="bs-modal-body">
          <!-- 告警设备明细：顶部提示规则条（两类阈值 + 重度/一般色阶） -->
          <div class="bs-rule-bar" v-if="assetDetail.rules">
            <span class="bs-rule-t">{{ $t('告警规则') }}</span>
            <span class="bs-rule" style="--c:#f43f5e"><i></i><b>{{ $t('闲置告警') }}</b>{{ $t('闲置告警规则') }}</span>
            <span class="bs-rule" style="--c:#ef5350"><i></i><b>{{ $t('故障告警') }}</b>{{ $t('故障告警规则') }}</span>
            <span class="bs-rule-sev"><i class="hi"></i>{{ $t('重度') }}：{{ $t('闲置>30天 / 故障>15天') }}<i class="mid"></i>{{ $t('一般') }}：{{ $t('其余超阈值天数') }}</span>
          </div>
          <div class="bs-detail-wrap" v-loading="detailLoading">
            <table class="bs-eq-table bs-detail-table">
              <thead>
                <tr>
                  <th v-for="c in assetDetail.columns" :key="c" :class="colClass(c)">{{ $t(c) }}</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="(r, i) in assetDetail.rows" :key="i">
                  <td v-for="(c, ci) in assetDetail.columns" :key="ci" :class="[colClass(c), { num: isNumCell(r[c]) }, dayClass(c, r[c], r), typeClass(c, r[c])]">{{ c === '告警类型' ? $t(r[c]) : fmtCell(r[c], c) }}</td>
                </tr>
                <tr v-if="!assetDetail.rows.length">
                  <td :colspan="assetDetail.columns.length" class="bs-empty">{{ $t('暂无数据') }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>

    <!-- 产值总览下钻弹窗：昨日/当月/当年各项目产值明细（进行中项目无产值列 0） -->
    <div class="bs-mask" :class="{ show: !!incomeDetail }" @click.self="closeIncomeDetail">
      <div class="bs-modal bs-modal-wide" v-if="incomeDetail">
        <div class="bs-modal-head">
          <div>
            <h2>{{ incomeDetail.title }} · {{ $t('产值明细') }}</h2>
            <div class="bs-modal-loc">
              <span class="bs-badge b-op num">{{ incomeDetail.rows.length }}</span>
              <span class="num" style="margin-left:8px">{{ incomeDetail.period }}</span>
              <span style="margin-left:8px">{{ $t('合计') }}: <b class="num" style="color:#ffc84d">Rp {{ fmtFull(incomeDetail.total) }}</b></span>
            </div>
          </div>
          <button class="bs-close" @click="closeIncomeDetail">×</button>
        </div>
        <div class="bs-modal-body">
          <div class="bs-detail-wrap" v-loading="incomeLoading">
            <table class="bs-eq-table bs-detail-table">
              <thead>
                <tr>
                  <th class="c-code">{{ $t('项目编号') }}</th>
                  <th class="c-pname">{{ $t('项目名称') }}</th>
                  <th class="c-cnt">{{ $t('记录数') }}</th>
                  <th class="c-money">{{ $t('收入金额 (Rp)') }}</th>
                  <th class="c-trend">{{ $t('趋势图') }}</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="(r, i) in incomeDetail.rows" :key="i">
                  <td class="c-code">{{ r.project_code }}</td>
                  <td class="c-pname" :title="r.is_platform ? $t('平台收入') : r.project_name">{{ r.is_platform ? $t('平台收入') : r.project_name }}</td>
                  <td class="c-cnt num">{{ r.cnt }}</td>
                  <td class="c-money num" :class="{ 'v-zero': !Number(r.amount) }">{{ fmtFull(r.amount) }}</td>
                  <td class="c-trend"><button class="bs-trend-btn" @click="openIncomeTrend(r)">{{ $t('查看') }}</button></td>
                </tr>
                <tr v-if="!incomeDetail.rows.length">
                  <td colspan="5" class="bs-empty">{{ $t('暂无数据') }}</td>
                </tr>
              </tbody>
              <tfoot v-if="incomeDetail.rows.length">
                <tr>
                  <td colspan="3">{{ $t('合计') }}</td>
                  <td class="c-money num">{{ fmtFull(incomeDetail.total) }}</td>
                  <td class="c-trend"></td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      </div>
    </div>

    <!-- 产值趋势弹窗：单项目收入/支出/盈利折线（默认盈利，可多选）；当月卡按月、当年卡按年、昨日卡按日并可切月 -->
    <div class="bs-mask bs-mask-top" :class="{ show: !!incomeTrend }" @click.self="closeIncomeTrend">
      <div class="bs-modal bs-modal-wide" v-if="incomeTrend">
        <div class="bs-modal-head">
          <div>
            <h2>{{ incomeTrend.is_platform ? $t('平台收入') : incomeTrend.project_name }} · {{ $t('产值趋势') }} · {{ trendModeLabel }}</h2>
            <div class="bs-modal-loc">
              <span class="bs-badge b-op num">{{ incomeTrend.rows.length }}{{ trendUnitLabel }}</span>
              <span style="margin-left:8px">{{ $t('收入') }}: <b class="num" style="color:#2dd4bf">Rp {{ fmtFull(incomeTrend.total) }}</b></span>
              <span style="margin-left:8px">{{ $t('支出') }}: <b class="num" style="color:#ef5350">Rp {{ fmtFull(incomeTrend.cost_total) }}</b></span>
              <span style="margin-left:8px">{{ $t('盈利') }}: <b class="num" :style="{ color: Number(incomeTrend.profit_total) < 0 ? '#f43f5e' : '#ffc84d' }">Rp {{ fmtFull(incomeTrend.profit_total) }}</b></span>
            </div>
          </div>
          <button class="bs-close" @click="closeIncomeTrend">×</button>
        </div>
        <div class="bs-modal-body">
          <div class="bs-month-bar">
            <template v-if="trendMode === 'day'">
              <button class="bs-month-btn" :disabled="!canPrevMonth" @click="shiftMonth(-1)" :title="$t('上一月')">‹</button>
              <span class="bs-month-txt num">{{ incomeTrend.month }}</span>
              <button class="bs-month-btn" :disabled="!canNextMonth" @click="shiftMonth(1)" :title="$t('下一月')">›</button>
            </template>
            <template v-else-if="trendMode === 'month'">
              <button class="bs-month-btn" :disabled="!canPrevYear" @click="shiftYear(-1)" :title="$t('上一年')">‹</button>
              <span class="bs-month-txt num">{{ incomeTrend.year }}</span>
              <button class="bs-month-btn" :disabled="!canNextYear" @click="shiftYear(1)" :title="$t('下一年')">›</button>
            </template>
            <!-- 折线口径：默认仅盈利，可叠加收入/支出（至少保留一条） -->
            <div class="bs-metric-chips">
              <button v-for="s in trendSeriesDefs" :key="s.key" class="bs-metric-chip"
                :class="{ on: trendMetrics[s.key] }" :style="{ '--c': s.color }" @click="toggleMetric(s.key)">
                <i></i>{{ s.label }}
              </button>
            </div>
            <span class="bs-month-range num">{{ trendRangeText }}</span>
          </div>
          <!-- 图表容器只能由 ECharts 管控，空态遮罩必须放在外层，避免 Vue 与 ECharts 争抢子节点 -->
          <div class="bs-trend-body" v-loading="trendLoading">
            <div class="bs-trend-chart" ref="dayChartRef"></div>
            <div v-if="!trendLoading && trendEmpty" class="bs-chart-empty">{{ $t('暂无收支数据') }}</div>
          </div>
        </div>
      </div>
    </div>

    <!-- 项目详情弹窗：开始月至今的月度收入/支出/盈利表 -->
    <div class="bs-mask" :class="{ show: !!selected }" @click.self="selected = null">
      <div class="bs-modal" v-if="selected">
        <div class="bs-modal-head">
          <div>
            <h2>{{ selected.project_name }}</h2>
            <div class="bs-modal-loc">
              <span class="bs-badge" :class="statusCls(selected.status)">{{ statusLabel(selected.status) }}</span>
              <span class="bs-badge b-op num" style="margin-left:8px">{{ selected.project_id }}</span>
              <span style="margin-left:8px">{{ $t('所属岛屿') }}：{{ selected.region ? $t(selected.region) : '-' }}</span>
              <span class="bs-hstat" style="--c:#4a9eff"><i></i>{{ $t('设备数') }} <b class="num">{{ selected.equipment_count }}</b></span>
              <span class="bs-hstat" style="--c:#a78bfa"><i></i>{{ $t('人员数') }} <b class="num">{{ selected.personnel_count }}</b></span>
              <span class="num" style="margin-left:8px" v-if="projectMonthly">{{ projectMonthly.start_month }} ~ {{ projectMonthly.end_month }}</span>
            </div>
          </div>
          <button class="bs-close" @click="selected = null">×</button>
        </div>
        <div class="bs-modal-body">
          <div class="bs-detail-wrap" v-loading="projectMonthlyLoading">
            <table class="bs-eq-table bs-detail-table">
              <thead>
                <tr>
                  <th class="c-month">{{ $t('月份') }}</th>
                  <th class="c-money">{{ $t('收入 (Rp)') }}</th>
                  <th class="c-money">{{ $t('支出 (Rp)') }}</th>
                  <th class="c-money">{{ $t('盈利 (Rp)') }}</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="r in projectMonthly?.rows || []" :key="r.month">
                  <td class="c-month num">{{ r.month }}</td>
                  <td class="c-money num">{{ fmtFull(r.income) }}</td>
                  <td class="c-money num">{{ fmtFull(r.cost) }}</td>
                  <td class="c-money num" :class="r.profit > 0 ? 'v-up' : r.profit < 0 ? 'v-down' : 'v-zero'">{{ fmtFull(r.profit) }}</td>
                </tr>
                <tr v-if="!projectMonthlyLoading && !(projectMonthly?.rows || []).length">
                  <td colspan="4" class="bs-empty">{{ $t('暂无数据') }}</td>
                </tr>
              </tbody>
              <tfoot v-if="(projectMonthly?.rows || []).length">
                <tr>
                  <td class="c-month">{{ $t('合计') }}</td>
                  <td class="c-money num">{{ fmtFull(projectMonthly.totals.income) }}</td>
                  <td class="c-money num">{{ fmtFull(projectMonthly.totals.cost) }}</td>
                  <td class="c-money num" :class="projectMonthly.totals.profit > 0 ? 'v-up' : projectMonthly.totals.profit < 0 ? 'v-down' : 'v-zero'">{{ fmtFull(projectMonthly.totals.profit) }}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, onBeforeUnmount, nextTick, watch } from 'vue'
import { DataBoard, Right } from '@element-plus/icons-vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import * as echarts from 'echarts'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { reportApi, repaymentApi, taskFlowApi } from '../api'
import { formatMoneyShort } from '../utils/money'
import { useUserStore } from '../stores/user'
import { setLocale, LOCALES } from '../i18n'

const { t, locale } = useI18n()
const router = useRouter()
const userStore = useUserStore()

const currentLocaleName = computed(() => LOCALES.find(l => l.code === locale.value)?.name || '中文')
const handleLocaleChange = (code: string) => setLocale(code)

const roleLabel = computed(() => {
  const roleMap: Record<string, string> = {
    admin: t('系统管理员'),
    project_manager: t('项目经理'),
    equipment_admin: t('设备管理员'),
    operator: t('操作员'),
    finance: t('财务人员'),
    personnel: t('普通员工'),
  }
  const role = (userStore.userInfo as any)?.role || ''
  return roleMap[role] || role
})

const handleCommand = (command: string) => {
  if (command === 'logout') {
    userStore.logout()
    ElMessage.success(t('已退出登录'))
    router.push('/login')
  }
}

const screenRef = ref<HTMLElement>()
const isFs = ref(false)
const loading = ref(false)
const updateTime = ref('-')
const currentTime = ref('')
const currentDate = ref('')

const ov = ref<any>({})
const repay = ref<any>({})
const todoCount = ref(0)
const projects = ref<any[]>([])
const monthlyTrend = ref<any[]>([])
const categoryStats = ref<any[]>([])
const incomeStats = ref<any>({})

const keyword = ref('')
const statusFilter = ref<'all' | number>('all')
const selected = ref<any>(null)
const projectMonthly = ref<any>(null)
const projectMonthlyLoading = ref(false)
// 地图标记点击：拉取该项目开始月至今的月度收入/支出/盈利
const openProject = async (p: any) => {
  selected.value = p
  projectMonthly.value = null
  projectMonthlyLoading.value = true
  try {
    const res: any = await reportApi.getBigscreenProjectMonthly(p.id)
    projectMonthly.value = res.data || null
  } catch (e) {
    console.error('加载项目月度收支失败', e)
    projectMonthly.value = null
  } finally {
    projectMonthlyLoading.value = false
  }
}

const fmt = (v: any) => formatMoneyShort(v)
// 收入金额完整千分位（最多两位小数），大屏卡片与下钻明细同口径
const fmtFull = (v: any) => (Number(v) || 0).toLocaleString('zh-CN', { maximumFractionDigits: 2 })

/* ============ 时钟 ============ */
let clockTimer: any = null
const tickClock = () => {
  const d = new Date()
  const p = (n: number) => String(n).padStart(2, '0')
  currentTime.value = `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
  const week = ['日', '一', '二', '三', '四', '五', '六'][d.getDay()]
  currentDate.value = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} 星期${week}`
}

/* ============ 状态/颜色 ============ */
const STATUS_COLOR: Record<number, string> = { 1: '#2dd4bf', 2: '#4a9eff', 3: '#f5a623' }
const statusLabel = (s: number) => (s === 1 ? t('进行中') : s === 2 ? t('已完成') : t('已暂停'))
const statusCls = (s: number) => (s === 1 ? 'b-op' : s === 2 ? 'b-sb' : 'b-mt')

const REGION_COLORS: Record<string, string> = {
  '爪哇': '#f5a623', '苏门答腊': '#2dd4bf', '加里曼丹': '#4a9eff', '苏拉威西': '#a78bfa',
  '巴厘岛': '#ff7eb3', '马鲁古': '#ffc84d', '巴布亚': '#ef5350', '廖内群岛': '#5eead4',
  '邦加勿里洞': '#93c5fd', '努沙登加拉': '#fda4af', '未分配': '#7a8699'
}
const regionColor = (r: string) => REGION_COLORS[r] || '#93a5bb'

/* ============ 产值总览：昨日/当月/当年三卡，点击下钻各项目明细 ============ */
const incomeCards = computed(() => [
  { key: 'yesterday', label: t('昨日总收入'), color: '#2dd4bf', total: Number(incomeStats.value.yesterday || 0), period: incomeStats.value.yesterday_date || '' },
  { key: 'month', label: t('当月总收入'), color: '#4a9eff', total: Number(incomeStats.value.month || 0), period: incomeStats.value.cur_month || '' },
  { key: 'year', label: t('当年总收入'), color: '#ffc84d', total: Number(incomeStats.value.year || 0), period: String(incomeStats.value.cur_year || '') },
])

const incomeDetail = ref<any>(null)
const incomeLoading = ref(false)

/* 产值明细「趋势」：单项目逐日收入/支出/盈利 + 月份切换 */
const incomeTrend = ref<any>(null)
const trendLoading = ref(false)
const dayChartRef = ref<HTMLElement>()
let dayChart: echarts.ECharts | null = null

// 折线口径：默认只看盈利，可叠加收入/支出（至少保留一条）
const TREND_SERIES = [
  { key: 'profit', label: '盈利', color: '#ffc84d' },
  { key: 'income', label: '收入', color: '#2dd4bf' },
  { key: 'cost', label: '支出', color: '#ef5350' }
]
const trendMetrics = ref<Record<string, boolean>>({ profit: true, income: false, cost: false })
const trendSeriesDefs = computed(() => TREND_SERIES.map(s => ({ ...s, label: t(s.label) })))
const toggleMetric = (key: string) => {
  if (trendMetrics.value[key] && Object.values(trendMetrics.value).filter(Boolean).length === 1) return
  trendMetrics.value[key] = !trendMetrics.value[key]
  renderDayChart()
}

// 默认月份：明细期间所在月（年卡/昨日卡均取所在月），无则当月
const periodMonth = () => {
  const p = String(incomeDetail.value?.period || '')
  const hit = p.match(/\d{4}-\d{2}/)
  if (hit) return hit[0]
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

const canPrevMonth = computed(() => !!incomeTrend.value && incomeTrend.value.mode === 'day' && incomeTrend.value.month > incomeTrend.value.min_month)
const canNextMonth = computed(() => !!incomeTrend.value && incomeTrend.value.mode === 'day' && incomeTrend.value.month < incomeTrend.value.max_month)
// 按月粒度：可切换年份（项目起始年 ~ 当前年）
const canPrevYear = computed(() => !!incomeTrend.value && incomeTrend.value.mode === 'month' && !!incomeTrend.value.min_year && String(incomeTrend.value.year) > String(incomeTrend.value.min_year))
const canNextYear = computed(() => !!incomeTrend.value && incomeTrend.value.mode === 'month' && !!incomeTrend.value.max_year && String(incomeTrend.value.year) < String(incomeTrend.value.max_year))

// 趋势粒度跟随下钻的产值卡：当月→按月、当年→按年、昨日→逐日（可切月）
const trendMode = computed<'day' | 'month' | 'year'>(() => {
  const m = incomeTrend.value?.mode
  return m === 'month' || m === 'year' ? m : 'day'
})
const trendModeLabel = computed(() => t(trendMode.value === 'day' ? '按日' : trendMode.value === 'month' ? '按月' : '按年'))
const trendUnitLabel = computed(() => t(trendMode.value === 'day' ? '天' : trendMode.value === 'month' ? '个月' : '年'))
const trendRangeText = computed(() => {
  const d = incomeTrend.value
  if (!d) return ''
  return trendMode.value === 'day' ? `${d.min_month} ~ ${d.max_month}` : `${d.start} ~ ${d.end}`
})
// 期间内收入与支出均为 0（如昨日无产值项目）：图表无意义，显示空态
const trendEmpty = computed(() => {
  const rows = incomeTrend.value?.rows || []
  return rows.length === 0 || rows.every((r: any) => !Number(r.amount) && !Number(r.cost))
})

const renderDayChart = () => {
  if (!dayChartRef.value || !incomeTrend.value) return
  // 全 0 无意义数据：销毁图表，只留空态文案（切到有数据的期间时重新 init）
  if (trendEmpty.value) {
    dayChart?.dispose()
    dayChart = null
    return
  }
  dayChart = dayChart || echarts.init(dayChartRef.value)
  const rows = incomeTrend.value.rows || []
  const mode = trendMode.value
  // 横轴：逐日为日、按月为 MM、按年为 YYYY（tooltip 里展示完整期间）
  const xLabel = (d: string) => mode === 'day' ? String(d).slice(8) : mode === 'month' ? String(d).slice(5) : String(d)
  const val = (r: any, key: string) => key === 'income' ? Number(r.amount || 0) : Number(r[key] || 0)
  const series = TREND_SERIES.filter(s => trendMetrics.value[s.key]).map(s => ({
    name: t(s.label), type: 'line', smooth: 0.2, showSymbol: true, symbolSize: 4,
    data: rows.map((r: any) => val(r, s.key)),
    itemStyle: { color: s.color },
    lineStyle: { width: 2, color: s.color, shadowBlur: 8, shadowColor: s.color }
  }))
  dayChart.setOption({
    grid: { left: 58, right: 14, top: 24, bottom: 22 },
    tooltip: {
      trigger: 'axis', backgroundColor: 'rgba(15,22,32,.95)', borderColor: '#2f4158',
      textStyle: { color: '#eaf1f9', fontSize: 11 },
      formatter: (ps: any) => {
        const arr = Array.isArray(ps) ? ps : [ps]
        const idx = arr[0]?.dataIndex ?? 0
        const title = rows[idx]?.date || arr[0]?.axisValue || ''
        return [`<b style="color:#eaf1f9">${title}</b>`]
          .concat(arr.map((p: any) => `${p.marker}${p.seriesName}: Rp ${fmtFull(p.value)}`))
          .join('<br/>')
      }
    },
    xAxis: {
      type: 'category', boundaryGap: mode !== 'day', data: rows.map((r: any) => xLabel(r.date)),
      ...DARK_AXIS, splitLine: { show: false }
    },
    yAxis: { type: 'value', ...DARK_AXIS, axisLabel: { color: '#93a5bb', fontSize: 10, formatter: (v: number) => fmt(v) } },
    series
  }, true)
  dayChart.resize()
}

const disposeDayChart = () => {
  dayChart?.dispose()
  dayChart = null
}

const loadIncomeTrend = async () => {
  const cur = incomeTrend.value
  if (!cur) return
  trendLoading.value = true
  try {
    if (cur.mode === 'day') {
      const res: any = await reportApi.getBigscreenIncomeDaily({
        project_id: cur.project_id, month: cur.month, is_platform: cur.is_platform ? 1 : 0
      })
      const d = res.data || {}
      incomeTrend.value = {
        ...cur,
        project_name: d.project_name || cur.project_name,
        rows: d.rows || [], total: Number(d.total || 0), cnt: Number(d.cnt || 0),
        cost_total: Number(d.cost_total || 0), profit_total: Number(d.profit_total || 0),
        min_month: d.min_month || cur.min_month, max_month: d.max_month || cur.max_month
      }
    } else {
      // 按月/按年：与产值卡的期间粒度一致（按月可切换年份，按年展示全区间）
      const res: any = await reportApi.getBigscreenIncomeTrend({
        project_id: cur.project_id, granularity: cur.mode, year: cur.year, is_platform: cur.is_platform ? 1 : 0
      })
      const d = res.data || {}
      incomeTrend.value = {
        ...cur,
        project_name: d.project_name || cur.project_name,
        rows: d.rows || [], total: Number(d.total || 0), cnt: Number(d.cnt || 0),
        cost_total: Number(d.cost_total || 0), profit_total: Number(d.profit_total || 0),
        start: d.start || '', end: d.end || '',
        year: d.year || cur.year, min_year: d.min_year || cur.min_year, max_year: d.max_year || cur.max_year
      }
    }
  } catch (e) {
    console.error('加载产值趋势失败', e)
    incomeTrend.value = { ...cur, rows: [], total: 0, cnt: 0, cost_total: 0, profit_total: 0 }
  } finally {
    trendLoading.value = false
    nextTick(renderDayChart)
  }
}

const openIncomeTrend = (row: any) => {
  // 粒度跟随打开明细的产值卡：当月→按月、当年→按年、昨日→逐日；每次打开重置为仅盈利
  const cardKey = incomeDetail.value?.key
  const mode: 'day' | 'month' | 'year' = cardKey === 'month' ? 'month' : cardKey === 'year' ? 'year' : 'day'
  trendMetrics.value = { profit: true, income: false, cost: false }
  incomeTrend.value = {
    project_id: row.project_id, project_code: row.project_code,
    project_name: row.is_platform ? t('平台收入') : row.project_name,
    is_platform: row.is_platform ? 1 : 0, mode,
    month: periodMonth(), rows: [], total: 0, cnt: 0, cost_total: 0, profit_total: 0,
    min_month: periodMonth(), max_month: periodMonth(), start: '', end: '',
    year: String(new Date().getFullYear()), min_year: '', max_year: ''
  }
  loadIncomeTrend()
}

const shiftYear = (delta: number) => {
  if (!incomeTrend.value || incomeTrend.value.mode !== 'month') return
  if (delta < 0 && !canPrevYear.value) return
  if (delta > 0 && !canNextYear.value) return
  const next = String(Number(incomeTrend.value.year) + delta)
  incomeTrend.value = { ...incomeTrend.value, year: next, rows: [], total: 0, cnt: 0, cost_total: 0, profit_total: 0 }
  loadIncomeTrend()
}

const shiftMonth = (delta: number) => {
  if (!incomeTrend.value) return
  if (delta < 0 && !canPrevMonth.value) return
  if (delta > 0 && !canNextMonth.value) return
  const [y, m] = incomeTrend.value.month.split('-').map(Number)
  const d = new Date(y, m - 1 + delta, 1)
  incomeTrend.value = { ...incomeTrend.value, month: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`, rows: [], total: 0, cnt: 0, cost_total: 0, profit_total: 0 }
  loadIncomeTrend()
}

const closeIncomeTrend = () => {
  incomeTrend.value = null
  disposeDayChart()
}

const closeIncomeDetail = () => {
  closeIncomeTrend()
  incomeDetail.value = null
}

const openIncomeDetail = async (card: any) => {
  incomeDetail.value = { title: card.label, key: card.key, period: card.period, rows: [], total: 0 }
  incomeLoading.value = true
  try {
    const res: any = await reportApi.getBigscreenIncomeDetail(card.key)
    const d = res.data || {}
    incomeDetail.value = { title: card.label, key: card.key, period: card.period, rows: d.rows || [], total: Number(d.total || 0) }
  } catch (e) {
    console.error('加载收入明细失败', e)
    incomeDetail.value = null
  } finally {
    incomeLoading.value = false
  }
}

const assetCards = computed(() => [
  { key: 'total', labelKey: '设备总数', label: t('设备总数'), value: ov.value.equipment?.total || 0, color: '#4a9eff', unit: t('台') },
  { key: 'duty', labelKey: '出勤设备', label: t('出勤设备'), value: ov.value.equipment?.duty_count || 0, color: '#22c55e', unit: t('台') },
  { key: 'idle', labelKey: '闲置设备', label: t('闲置设备'), value: ov.value.equipment?.idle_count || 0, color: '#94a3b8', unit: t('台') },
  // 告警设备：闲置超 10 天 + 故障超 5 天合并计数，点击下钻合并明细与提示规则
  { key: 'alert', labelKey: '告警设备', label: t('告警设备'), value: Number(ov.value.equipment?.alert_idle || 0) + Number(ov.value.equipment?.alert_fault || 0), color: '#f43f5e', unit: t('台'), alert: true },
  { key: 'fault_repair', labelKey: '故障待修', label: t('故障待修'), value: ov.value.equipment?.fault_maintenance_count || 0, color: '#ef5350', unit: t('台') },
  { key: 'repair_waiting', labelKey: '维修待件', label: t('维修待件'), value: ov.value.equipment?.repair_waiting_count || 0, color: '#f59e0b', unit: t('台') },
  { key: 'scrapped', labelKey: '报废设备', label: t('报废设备'), value: ov.value.equipment?.scrapped_count || 0, color: '#6b7280', unit: t('台') },
  // 设备还款：当月/下月到期的未还期次合计（数据来自 /repayment/overview 汇总），点击下钻待还设备列表
  { key: 'due_cur', labelKey: '当月待还', label: t('当月待还'), value: fmt(repay.value.current_month_due), color: '#e6a23c', unit: 'Rp' },
  { key: 'due_next', labelKey: '下月待还', label: t('下月待还'), value: fmt(repay.value.next_month_due), color: '#7262fd', unit: 'Rp' },
  // 待办任务：任务派发模块入口，数字=待我处理的任务数，点击跳转任务看板
  { key: 'todo', labelKey: '待办任务', label: t('待办任务'), value: todoCount.value, color: '#00d4ff', unit: t('件'), todo: true },
])

/* ============ 资产条下钻明细 ============ */
const assetDetail = ref<any>(null)
const detailLoading = ref(false)

const openAssetDetail = async (card: any) => {
  // 待办任务卡：不下钻明细，直接跳转任务派发看板
  if (card.key === 'todo') {
    router.push('/task-flows')
    return
  }
  assetDetail.value = { title: card.label, columns: [], rows: [], rules: card.key === 'alert' }
  detailLoading.value = true
  try {
    // 设备还款卡片：下钻当月/下月待还设备列表
    if (card.key === 'due_cur' || card.key === 'due_next') {
      const res: any = await repaymentApi.getDueDetail({ month: card.key === 'due_cur' ? 'current' : 'next' })
      assetDetail.value = {
        title: `${card.label} ${res.month || ''}`.trim(),
        columns: res.columns || [],
        rows: res.rows || []
      }
      return
    }
    const res: any = await reportApi.getBigscreenDetail(card.key)
    const d = res.data || {}
    assetDetail.value = { title: card.label || d.title || card.labelKey, columns: d.columns || [], rows: d.rows || [], rules: card.key === 'alert' }
  } catch (e) {
    console.error('加载明细失败', e)
    assetDetail.value = null
  } finally {
    detailLoading.value = false
  }
}

const isNumCell = (v: any) => typeof v === 'number' || /^-?\d+(\.\d+)?$/.test(String(v ?? ''))

// 明细表列宽：按列名校定（型号码缩限省略号，期数与金额留足宽度）
const COL_CLASS: Record<string, string> = {
  设备编号: 'c-code', 设备名称: 'c-name', 型号: 'c-model', 设备类型: 'c-type', 状态: 'c-status',
  还款方式: 'c-method', 所属项目: 'c-project', 期次: 'c-period', 待还金额: 'c-money',
  购置日期: 'c-date', '原值 (Rp)': 'c-money', '月折旧 (Rp)': 'c-money',
  项目编号: 'c-code', 项目名称: 'c-name', 所属岛屿: 'c-short', 项目地址: 'c-project',
  设备数: 'c-short', 人员数: 'c-short', 工号: 'c-code', 姓名: 'c-name', 部门: 'c-type',
  职位: 'c-type', 联系电话: 'c-method',
  '告警类型': 'c-type', '连续天数': 'c-days', '当前所在位置': 'c-loc'
}
const colClass = (c: string) => COL_CLASS[c] || ''
// 告警天数色阶：按告警类型取阈值（闲置 >30 / 故障 >15 玫红，其余琥珀）
const dayClass = (c: string, v: any, row?: any) => c === '连续天数'
  ? ((row?.['告警类型'] === '闲置告警' ? Number(v) > 30 : Number(v) > 15) ? 'v-alert-hi' : 'v-alert-mid') : ''
// 告警类型列着色：闲置玫红 / 故障真红
const typeClass = (c: string, v: any) => c === '告警类型' ? (v === '闲置告警' ? 'v-type-idle' : 'v-type-fault') : ''
const fmtCell = (v: any, col = '') => {
  if (v === null || v === undefined || v === '') return '-'
  if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(v)) return v.slice(0, 10)
  const isMoney = /Rp|金额/.test(col)
  const n = typeof v === 'number' ? v : (/^-?\d+(\.\d+)?$/.test(String(v)) ? Number(v) : NaN)
  if (!Number.isNaN(n) && Math.abs(n) >= 1000 && (isMoney || typeof v === 'number')) {
    return n.toLocaleString('zh-CN', { maximumFractionDigits: 2 })
  }
  return String(v)
}

const statusChips = computed(() => [
  { value: 1, label: t('进行中'), color: STATUS_COLOR[1], count: ov.value.projects?.ongoing || 0 },
  { value: 2, label: t('已完成'), color: STATUS_COLOR[2], count: ov.value.projects?.completed || 0 },
  { value: 3, label: t('已暂停'), color: STATUS_COLOR[3], count: ov.value.projects?.paused || 0 },
])

const filteredProjects = computed(() => {
  let list = projects.value
  if (statusFilter.value !== 'all') list = list.filter(p => p.status === statusFilter.value)
  const kw = keyword.value.trim().toLowerCase()
  if (kw) {
    list = list.filter(p =>
      (p.project_name || '').toLowerCase().includes(kw) ||
      (p.project_id || '').toLowerCase().includes(kw) ||
      (p.project_address || '').toLowerCase().includes(kw)
    )
  }
  return list
})

/* ============ 地图 ============ */
let map: L.Map | null = null
let markerLayer: L.LayerGroup | null = null

const initMap = () => {
  if (map) return
  map = L.map('bsMap', { zoomControl: true, attributionControl: true, minZoom: 4, maxZoom: 16 })
    .setView([-2.3, 118.5], 5)
  L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
    attribution: 'Tiles &copy; Esri &mdash; Source: Esri, Maxar, Earthstar Geographics, NASA',
    maxZoom: 16
  }).addTo(map)
  markerLayer = L.layerGroup().addTo(map)
}

const renderMarkers = () => {
  if (!map || !markerLayer) return
  markerLayer.clearLayers()
  for (const p of filteredProjects.value) {
    const lat = Number(p.lat), lng = Number(p.lng)
    if (!lat || !lng) continue
    const color = STATUS_COLOR[p.status] || '#93a5bb'
    const icon = L.divIcon({
      className: '',
      html: `<div class="pk-marker" style="--c:${color}">
               <div class="pk-pulse"></div><div class="pk-dot"></div>
               <div class="pk-label"><b>${p.project_name}</b></div>
             </div>`,
      iconSize: [22, 22],
      iconAnchor: [11, 11]
    })
    const marker = L.marker([lat, lng], { icon })
    marker.bindTooltip(
      `<div style="font-weight:700;color:#ffc84d;margin-bottom:4px">${p.project_name}</div>
       <div>${t('所属岛屿')}：${p.region ? t(p.region) : '-'} · ${t('设备数')} ${p.equipment_count} · ${t('人员数')} ${p.personnel_count}</div>`,
      { direction: 'top', offset: [0, -12] }
    )
    marker.on('click', () => { openProject(p) })
    markerLayer!.addLayer(marker)
  }
}

watch([filteredProjects], () => renderMarkers())

/* ============ 图表 ============ */
const trendChartRef = ref<HTMLElement>()
const equipChartRef = ref<HTMLElement>()
const catChartRef = ref<HTMLElement>()
let trendChart: echarts.ECharts | null = null
let equipChart: echarts.ECharts | null = null
let catChart: echarts.ECharts | null = null

const DARK_AXIS = {
  axisLine: { lineStyle: { color: '#253346' } },
  axisLabel: { color: '#93a5bb', fontSize: 10 },
  splitLine: { lineStyle: { color: 'rgba(37,51,70,.5)' } }
}

const renderCharts = () => {
  // 收支趋势
  if (trendChartRef.value) {
    trendChart = trendChart || echarts.init(trendChartRef.value)
    const months = monthlyTrend.value.map(m => String(m.month).slice(2))
    trendChart.setOption({
      grid: { left: 44, right: 10, top: 26, bottom: 20 },
      tooltip: { trigger: 'axis', backgroundColor: 'rgba(15,22,32,.95)', borderColor: '#2f4158', textStyle: { color: '#eaf1f9', fontSize: 11 },
        valueFormatter: (v: any) => 'Rp ' + fmt(v) },
      legend: { data: [t('收入'), t('支出')], textStyle: { color: '#93a5bb', fontSize: 10 }, top: 0, itemWidth: 12, itemHeight: 8 },
      xAxis: { type: 'category', data: months, ...DARK_AXIS, splitLine: { show: false } },
      yAxis: { type: 'value', ...DARK_AXIS, axisLabel: { color: '#93a5bb', fontSize: 10, formatter: (v: number) => fmt(v) } },
      series: [
        { name: t('收入'), type: 'bar', data: monthlyTrend.value.map(m => Number(m.income)), itemStyle: { color: '#2dd4bf', borderRadius: [2, 2, 0, 0] }, barMaxWidth: 8 },
        { name: t('支出'), type: 'line', smooth: true, data: monthlyTrend.value.map(m => Number(m.cost)), itemStyle: { color: '#ef5350' }, lineStyle: { width: 2 }, symbolSize: 5 }
      ]
    })
  }
  // 设备状态
  if (equipChartRef.value) {
    equipChart = equipChart || echarts.init(equipChartRef.value)
    const e = ov.value.equipment || {}
    equipChart.setOption({
      tooltip: { trigger: 'item', backgroundColor: 'rgba(15,22,32,.95)', borderColor: '#2f4158', textStyle: { color: '#eaf1f9', fontSize: 11 } },
      legend: { orient: 'vertical', right: 4, top: 'center', textStyle: { color: '#93a5bb', fontSize: 10 }, itemWidth: 10, itemHeight: 10 },
      series: [{
        type: 'pie', radius: ['48%', '72%'], center: ['34%', '52%'],
        label: { show: false },
        itemStyle: { borderColor: '#0f1620', borderWidth: 2 },
        data: [
          { name: t('使用中'), value: Number(e.using_count || 0), itemStyle: { color: '#2dd4bf' } },
          { name: t('闲置中'), value: Number(e.idle_count || 0), itemStyle: { color: '#a78bfa' } },
          { name: t('故障维修'), value: Number(e.maintenance_count || 0), itemStyle: { color: '#ef5350' } },
          { name: t('报废'), value: Number(e.scrapped_count || 0), itemStyle: { color: '#7a8699' } }
        ]
      }]
    })
  }
  // 设备类型 TOP
  if (catChartRef.value) {
    catChart = catChart || echarts.init(catChartRef.value)
    const cats = [...categoryStats.value].reverse()
    catChart.setOption({
      grid: { left: 8, right: 34, top: 4, bottom: 4, containLabel: true },
      tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' }, backgroundColor: 'rgba(15,22,32,.95)', borderColor: '#2f4158', textStyle: { color: '#eaf1f9', fontSize: 11 } },
      xAxis: { type: 'value', ...DARK_AXIS },
      yAxis: { type: 'category', data: cats.map(c => c.category), ...DARK_AXIS, splitLine: { show: false }, axisLabel: { color: '#93a5bb', fontSize: 10, interval: 0 } },
      series: [{
        type: 'bar', data: cats.map(c => Number(c.total)), barMaxWidth: 10,
        label: { show: true, position: 'right', color: '#ffc84d', fontSize: 10 },
        itemStyle: { borderRadius: [0, 3, 3, 0], color: new echarts.graphic.LinearGradient(0, 0, 1, 0, [
          { offset: 0, color: '#d9820f' }, { offset: 1, color: '#ffc84d' }
        ]) }
      }]
    })
  }
}

const resizeAll = () => {
  trendChart?.resize(); equipChart?.resize(); catChart?.resize(); dayChart?.resize()
  map?.invalidateSize()
}

/* ============ 全屏 ============ */
const toggleFullscreen = async () => {
  try {
    if (!document.fullscreenElement) {
      await screenRef.value?.requestFullscreen()
    } else {
      await document.exitFullscreen()
    }
  } catch { /* ignore */ }
}
const onFsChange = () => {
  isFs.value = !!document.fullscreenElement
  nextTick(() => setTimeout(resizeAll, 100))
}

/* ============ 数据加载 ============ */
let refreshTimer: any = null
const loadData = async () => {
  loading.value = true
  try {
    // 大屏总览、设备还款汇总与待我处理任务数并行拉取（还款/任务只取汇总，分页参数取最小）
    const [res, repayRes, todoRes]: any[] = await Promise.all([
      reportApi.getBigscreen(),
      repaymentApi.getOverview({ page: 1, page_size: 1 }).catch(() => null),
      taskFlowApi.getList({ page: 1, page_size: 1 }).catch(() => null)
    ])
    // 还款接口返回 { year, page, summary, data }（axios 拦截器已取出 response.data），汇总在顶层 summary
    repay.value = repayRes?.summary || {}
    todoCount.value = Number(todoRes?.pending_count) || 0
    const d = res.data || {}
    ov.value = d.overview || {}
    projects.value = (d.projects || []).map((p: any) => ({
      ...p,
      income: Number(p.income || 0),
      cost: Number(p.cost || 0)
    }))
    incomeStats.value = d.income_stats || {}
    monthlyTrend.value = d.monthly_trend || []
    categoryStats.value = d.category_stats || []
    const now = new Date()
    updateTime.value = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`
    await nextTick()
    initMap()
    renderMarkers()
    renderCharts()
  } catch (e) {
    console.error('加载大屏数据失败', e)
  } finally {
    loading.value = false
  }
}

const onWinResize = () => resizeAll()

onMounted(() => {
  tickClock()
  clockTimer = setInterval(tickClock, 1000)
  loadData()
  refreshTimer = setInterval(loadData, 60000)
  window.addEventListener('resize', onWinResize)
  document.addEventListener('fullscreenchange', onFsChange)
})

onBeforeUnmount(() => {
  clearInterval(clockTimer)
  clearInterval(refreshTimer)
  window.removeEventListener('resize', onWinResize)
  document.removeEventListener('fullscreenchange', onFsChange)
  trendChart?.dispose(); equipChart?.dispose(); catChart?.dispose()
  map?.remove()
  map = null
})
</script>

<style scoped>
.bigscreen {
  --bs-bg: #0a0f16;
  --bs-bg2: #0f1620;
  --bs-panel: #141d2a;
  --bs-panel2: #1a2534;
  --bs-line: #253346;
  --bs-line2: #2f4158;
  --bs-txt: #eaf1f9;
  --bs-txt2: #93a5bb;
  --bs-txt3: #60738a;
  --bs-brand: #f5a623;
  --bs-brand2: #ffc84d;
  height: 100vh;
  margin: -20px;
  padding: 0;
  background:
    radial-gradient(1200px 500px at 50% -10%, rgba(245, 166, 35, .05), transparent),
    var(--bs-bg);
  color: var(--bs-txt);
  display: flex;
  flex-direction: column;
  overflow: hidden;
  font-size: 14px;
}
.bigscreen.is-fs { height: 100vh; margin: 0; }
.num { font-variant-numeric: tabular-nums; }

/* ===== 顶栏 ===== */
.bs-topbar {
  height: 56px; flex-shrink: 0; display: flex; align-items: center; justify-content: space-between;
  padding: 0 18px; background: linear-gradient(180deg, #16202e 0%, #0f1620 100%);
  border-bottom: 1px solid var(--bs-line); position: relative; z-index: 20;
}
.bs-topbar::after {
  content: ""; position: absolute; left: 50%; bottom: -1px; transform: translateX(-50%);
  width: 460px; height: 2px; background: linear-gradient(90deg, transparent, var(--bs-brand), transparent);
}
.bs-brand { display: flex; align-items: center; gap: 10px; }
.bs-logo {
  width: 36px; height: 36px; border-radius: 8px; display: flex; align-items: center; justify-content: center;
  background: linear-gradient(135deg, #f5a623, #d9820f); color: #10151c;
  box-shadow: 0 0 18px rgba(245, 166, 35, .35);
}
.bs-brand h1 { font-size: 17px; font-weight: 700; letter-spacing: 1px; color: var(--bs-txt); line-height: 1.2; }
.bs-sub { font-size: 10px; color: var(--bs-txt2); letter-spacing: 2px; }
.bs-top-right { display: flex; align-items: center; gap: 14px; }
.bs-tr-item { display: flex; flex-direction: column; align-items: flex-end; line-height: 1.3; }
.bs-lbl { font-size: 10px; color: var(--bs-txt3); }
.bs-val { font-size: 13px; color: var(--bs-txt); font-weight: 600; }
.bs-dot {
  display: inline-block; width: 7px; height: 7px; border-radius: 50%; background: #2dd4bf;
  margin-right: 6px; box-shadow: 0 0 8px #2dd4bf;
}
.bs-btn {
  background: var(--bs-panel2); border: 1px solid var(--bs-line); color: var(--bs-txt);
  padding: 6px 14px; border-radius: 6px; font-size: 12px; cursor: pointer; transition: all .15s; white-space: nowrap;
}
.bs-btn:hover { border-color: var(--bs-brand); color: var(--bs-brand2); }
.bs-top-divider { width: 1px; height: 26px; background: var(--bs-line2); }
.bs-locale {
  display: flex; align-items: center; gap: 5px; cursor: pointer; font-size: 12px;
  color: var(--bs-txt2); padding: 5px 8px; border-radius: 6px; outline: none; transition: background .2s;
}
.bs-locale:hover { background: rgba(255, 255, 255, .06); color: var(--bs-txt); }
.bs-locale-active { color: var(--bs-brand2); font-weight: 600; }
.bs-user { display: flex; align-items: center; gap: 8px; cursor: pointer; }
.bs-user-avatar {
  width: 30px; height: 30px; border-radius: 50%;
  background: linear-gradient(135deg, #f5a623, #d9820f);
  display: flex; align-items: center; justify-content: center; color: #10151c; font-size: 15px;
  box-shadow: 0 0 10px rgba(245, 166, 35, .35);
}
.bs-user-detail { display: flex; flex-direction: column; gap: 1px; }
.bs-user-name { font-size: 12px; font-weight: 600; color: var(--bs-txt); line-height: 1.2; }
.bs-user-role { font-size: 10px; color: var(--bs-txt3); line-height: 1.2; }
.bs-dd { font-size: 13px; color: var(--bs-txt3); cursor: pointer; transition: color .2s; }
.bs-dd:hover { color: var(--bs-brand2); }

/* ===== 资产条 ===== */
.bs-asset-bar {
  display: grid; grid-template-columns: repeat(10, 1fr); gap: 8px; padding: 8px 10px;
  background: var(--bs-bg2); border-bottom: 1px solid var(--bs-line); flex-shrink: 0;
}
.bs-a-card {
  background: linear-gradient(135deg, rgba(30, 42, 58, .8), rgba(15, 22, 32, .9));
  border: 1px solid var(--bs-line); border-radius: 8px; padding: 8px 10px;
  position: relative; overflow: hidden; transition: transform .2s, border-color .2s;
}
.bs-a-card:hover { transform: translateY(-2px); border-color: var(--bs-line2); }
.bs-a-card.clickable { cursor: pointer; }
.bs-a-card.clickable:hover { border-color: var(--c); box-shadow: 0 8px 20px rgba(0, 0, 0, .4); }
.bs-a-card::before {
  content: ""; position: absolute; left: 0; top: 0; bottom: 0; width: 3px;
  background: var(--c); box-shadow: 0 0 10px var(--c);
}
.bs-a-l { font-size: 11px; color: var(--bs-txt2); }
.bs-a-v { font-size: 21px; font-weight: 700; margin-top: 2px; line-height: 1; color: var(--c); text-shadow: 0 0 16px var(--c); }
.bs-a-u { font-size: 10px; color: var(--bs-txt3); margin-left: 2px; font-weight: 400; }
/* 长金额（如 346.23M）缩小字号：大屏内容区限宽，卡片宽度固定，避免数值截断 */
.bs-a-card.is-long .bs-a-v { font-size: 18px; }
/* 告警卡：标签后呼吸警示点 + 金额辉光脉冲，仅计数 >0 时激活 */
.bs-a-card.is-alert .bs-a-l::after {
  content: ""; display: inline-block; width: 6px; height: 6px; border-radius: 50%;
  background: var(--c); box-shadow: 0 0 8px var(--c); margin-left: 6px; vertical-align: middle;
  animation: bsAlertBlink 1.6s ease-in-out infinite;
}
.bs-a-card.is-alert .bs-a-v { animation: bsAlertPulse 2.4s ease-in-out infinite; }
.bs-a-card.is-alert { border-color: rgba(244, 63, 94, .45); }
@keyframes bsAlertBlink { 0%, 100% { opacity: 1; } 50% { opacity: .25; } }
@keyframes bsAlertPulse {
  0%, 100% { text-shadow: 0 0 16px var(--c); }
  50% { text-shadow: 0 0 26px var(--c), 0 0 46px rgba(244, 63, 94, .55); }
}
/* 待办任务卡：青色入口卡，计数 >0 时呼吸点提示，右上角进入箭头 */
.bs-a-card.is-todo {
  border-color: rgba(0, 212, 255, .35);
  background: linear-gradient(135deg, rgba(0, 212, 255, .14), rgba(15, 22, 32, .9));
}
.bs-a-card.is-todo:hover { box-shadow: 0 8px 22px rgba(0, 212, 255, .28); }
.bs-a-card.has-todo .bs-a-l::after {
  content: ""; display: inline-block; width: 6px; height: 6px; border-radius: 50%;
  background: var(--c); box-shadow: 0 0 8px var(--c); margin-left: 6px; vertical-align: middle;
  animation: bsAlertBlink 1.6s ease-in-out infinite;
}
.bs-a-card.has-todo .bs-a-v { animation: bsTodoPulse 2.4s ease-in-out infinite; }
@keyframes bsTodoPulse {
  0%, 100% { text-shadow: 0 0 16px var(--c); }
  50% { text-shadow: 0 0 26px var(--c), 0 0 46px rgba(0, 212, 255, .5); }
}
.bs-a-go { position: absolute; right: 8px; top: 9px; color: var(--c); opacity: .7; transition: transform .2s, opacity .2s; }
.bs-a-card.is-todo:hover .bs-a-go { transform: translateX(3px); opacity: 1; }

/* ===== 舞台 ===== */
.bs-stage {
  flex: 1; min-height: 0; display: grid;
  grid-template-columns: 280px 1fr 320px;
  grid-template-rows: 1fr 210px;
  gap: 10px; padding: 10px;
}
.bs-panel {
  background: linear-gradient(180deg, rgba(30, 42, 58, .6) 0%, rgba(15, 22, 32, .8) 100%);
  border: 1px solid var(--bs-line); border-radius: 10px; padding: 12px;
  position: relative; overflow: hidden; transition: border-color .2s;
}
.bs-panel:hover { border-color: var(--bs-line2); }
.bs-panel::before {
  content: ""; position: absolute; top: 0; left: 0; width: 100%; height: 2px;
  background: linear-gradient(90deg, var(--bs-brand), transparent 60%); opacity: .6;
}
.bs-panel-title {
  font-size: 13px; font-weight: 700; color: var(--bs-txt); display: flex; align-items: center;
  gap: 8px; margin-bottom: 10px; letter-spacing: 1px;
}
.bs-panel-title::before { content: ""; width: 4px; height: 14px; background: var(--bs-brand); border-radius: 2px; }
.bs-panel-title .en { font-size: 10px; color: var(--bs-txt3); font-weight: 400; letter-spacing: 1.5px; margin-left: auto; }

/* 左栏 */
.bs-col-left { display: flex; flex-direction: column; gap: 10px; overflow-y: auto; min-height: 0; }
/* 收入总览面板撑满左栏剩余高度：下边缘与中栏地图对齐 */
.bs-col-left > .bs-panel:last-child { flex: 1; min-height: 0; display: flex; flex-direction: column; }
.bs-kpi-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.bs-kpi { background: var(--bs-panel2); border: 1px solid var(--bs-line); border-radius: 8px; padding: 9px 11px 7px; }
.bs-k-label { font-size: 11px; color: var(--bs-txt2); }
.bs-k-val { font-size: 20px; font-weight: 700; line-height: 1.2; margin-top: 3px; text-shadow: 0 0 14px currentColor; }
.bs-k-u { font-size: 11px; font-weight: 400; margin-left: 3px; color: var(--bs-txt3); text-shadow: none; }
.bs-kpi.c-brand .bs-k-val { color: var(--bs-brand); }
.bs-kpi.c-cyan .bs-k-val { color: #2dd4bf; }
.bs-kpi.c-blue .bs-k-val { color: #4a9eff; }
.bs-kpi.c-red .bs-k-val { color: #ef5350; }

.bs-income-list { flex: 1; min-height: 0; display: flex; flex-direction: column; gap: 8px; }
.bs-inc-card {
  flex: 1; min-height: 62px; display: flex; flex-direction: column;
  background: linear-gradient(135deg, rgba(30, 42, 58, .85), rgba(15, 22, 32, .92));
  border: 1px solid var(--bs-line); border-radius: 8px; padding: 9px 12px 8px;
  position: relative; overflow: hidden; cursor: pointer;
  transition: transform .18s, border-color .18s, box-shadow .18s;
}
.bs-inc-card::before {
  content: ""; position: absolute; left: 0; top: 0; bottom: 0; width: 3px;
  background: var(--c); box-shadow: 0 0 10px var(--c);
}
/* 右下角同色晕光：高卡不显空旷，色彩取自各期间主色 */
.bs-inc-card::after {
  content: ""; position: absolute; right: -34px; bottom: -46px; width: 150px; height: 150px;
  background: radial-gradient(circle, var(--c) 0%, transparent 70%); opacity: .12; pointer-events: none;
}
.bs-inc-card:hover { transform: translateY(-2px); border-color: var(--c); box-shadow: 0 8px 20px rgba(0, 0, 0, .4); }
.bs-inc-top { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
.bs-inc-label { font-size: 11px; color: var(--bs-txt2); letter-spacing: .5px; }
.bs-inc-period {
  font-size: 10px; color: var(--bs-txt3); border: 1px solid var(--bs-line);
  border-radius: 4px; padding: 1px 6px; white-space: nowrap;
}
.bs-inc-val {
  font-size: 20px; font-weight: 700; line-height: 1.25; margin: auto 0;
  color: var(--c); text-shadow: 0 0 16px var(--c); white-space: nowrap;
}
.bs-inc-u { font-size: 11px; color: var(--bs-txt3); margin-left: 3px; font-weight: 400; text-shadow: none; }
.bs-inc-foot { display: flex; align-items: center; justify-content: space-between; margin-top: 2px; }
.bs-inc-hint { font-size: 10px; color: var(--bs-txt3); transition: color .18s; }
.bs-inc-arrow { font-size: 12px; color: var(--c); transition: transform .18s; }
.bs-inc-card:hover .bs-inc-arrow { transform: translateX(3px); }
.bs-inc-card:hover .bs-inc-hint { color: var(--bs-txt2); }

/* 中栏地图 */
.bs-col-map { display: flex; flex-direction: column; min-height: 0; }
.bs-map { flex: 1; min-height: 0; border-radius: 8px; background: #061018; z-index: 1; }
.bs-map-tip {
  position: absolute; left: 14px; bottom: 14px; font-size: 11px; color: var(--bs-txt3);
  background: rgba(12, 17, 24, .7); padding: 5px 9px; border-radius: 6px;
  border: 1px solid var(--bs-line); z-index: 500; pointer-events: none;
}

/* 右栏 */
.bs-col-right { display: flex; flex-direction: column; gap: 10px; overflow-y: auto; min-height: 0; }
.bs-chart-box { flex: 1; min-height: 150px; display: flex; flex-direction: column; }
.bs-chart-sm { flex: 0.72; min-height: 118px; }
.bs-chart-lg { flex: 1.55; min-height: 200px; }
.bs-chart-dom { flex: 1; min-height: 0; }

/* 底部表格 */
.bs-col-table { grid-column: 1 / -1; display: flex; flex-direction: column; overflow: hidden; }
.bs-table-head { display: flex; align-items: center; gap: 10px; margin-bottom: 8px; }
.bs-search {
  background: var(--bs-panel2); border: 1px solid var(--bs-line); border-radius: 6px;
  padding: 5px 10px; color: var(--bs-txt); font-size: 12px; width: 220px; outline: none;
}
.bs-search:focus { border-color: var(--bs-brand); }
.bs-search::placeholder { color: var(--bs-txt3); }
.bs-filter-tabs { display: flex; gap: 6px; margin-left: auto; }
.bs-ftab {
  font-size: 11px; padding: 4px 10px; border-radius: 5px; cursor: pointer;
  background: var(--bs-panel2); color: var(--bs-txt2); border: 1px solid var(--bs-line); transition: all .15s;
}
.bs-ftab:hover { color: var(--bs-brand2); border-color: var(--bs-brand); }
.bs-ftab.active {
  background: var(--bs-brand); color: #10151c; border-color: var(--bs-brand);
  font-weight: 700; box-shadow: 0 0 12px rgba(245, 166, 35, .3);
}
.bs-table-wrap { flex: 1; overflow: auto; }
.bs-col-table table :is(th, td),
.bs-detail-table tr :is(th, td) {
  border: 1px solid var(--bs-line2);
  text-align: center;
  line-height: 20px;
  padding-block: 4px;
}
.bs-col-table tbody tr:nth-child(even):not(.sel):not(:hover),
.bs-detail-table tbody tr:nth-child(even) { background: rgba(255, 255, 255, .025); }
.bs-col-table table { width: 100%; border-collapse: collapse; font-size: 12px; }
.bs-col-table thead th {
  padding-inline: 10px; color: var(--bs-txt3); font-weight: 500; font-size: 11px;
  position: sticky; top: 0; background: var(--bs-panel); z-index: 2; white-space: nowrap;
}
.bs-col-table tbody td { padding-inline: 10px; color: var(--bs-txt2); white-space: nowrap; }
.bs-col-table tbody tr { cursor: pointer; transition: background .12s, box-shadow .12s; }
.bs-col-table tbody tr:hover { background: rgba(245, 166, 35, .08); box-shadow: inset 3px 0 0 var(--bs-brand); }
.bs-col-table tbody tr.sel { background: rgba(245, 166, 35, .14); }
.bs-td-name { color: var(--bs-txt); font-weight: 600; }
.bs-td-addr { max-width: 260px; overflow: hidden; text-overflow: ellipsis; }
.bs-badge { display: inline-block; padding: 2px 8px; border-radius: 10px; font-size: 11px; font-weight: 600; }
.b-op { background: rgba(45, 212, 191, .15); color: #2dd4bf; }
.b-sb { background: rgba(74, 158, 255, .15); color: #4a9eff; }
.b-mt { background: rgba(245, 166, 35, .15); color: #ffc84d; }
.bs-region-tag {
  display: inline-block; padding: 1px 8px; border: 1px solid; border-radius: 10px; font-size: 11px;
}
.bs-empty { text-align: center; color: var(--bs-txt3); padding: 20px 0; }

/* ===== 详情弹窗 ===== */
.bs-mask {
  position: fixed; inset: 0; background: rgba(5, 8, 12, .65); z-index: 3050;
  display: none; align-items: center; justify-content: center; backdrop-filter: blur(3px);
}
.bs-mask.show { display: flex; }
.bs-modal {
  width: 640px; max-width: 94vw; max-height: 86vh; overflow: auto;
  background: var(--bs-panel); border: 1px solid var(--bs-line2); border-radius: 12px;
  box-shadow: 0 8px 28px rgba(0, 0, 0, .45);
}
.bs-modal-wide { width: min(940px, 92vw); }
.bs-detail-wrap { max-height: 60vh; overflow: auto; border: 1px solid var(--bs-line); border-radius: 8px; }
.bs-detail-table { table-layout: fixed; width: 100%; }
.bs-detail-table thead th {
  padding-inline: 10px; color: var(--bs-txt3); font-weight: 500; font-size: 11px;
  position: sticky; top: 0; background: var(--bs-panel2); z-index: 2; white-space: nowrap;
}
.bs-detail-table tbody td { padding-inline: 10px; color: var(--bs-txt2); font-size: 12px; white-space: nowrap; }
.bs-detail-table tbody td.num { color: var(--bs-txt); }
/* 列宽按盒模型计算（含内边距），避免宽度累加超过弹窗导致横向滚动 */
.bs-detail-table th, .bs-detail-table td { box-sizing: border-box; }
.bs-detail-table tbody tr:hover td { background: rgba(255, 255, 255, .03); }
/* 列宽：全列定宽（合计≈弹窗可用宽），型号限宽省略号，避免任何列背后出现大片空白 */
.bs-detail-table .c-code { width: 96px; }
.bs-detail-table .c-name { width: 110px; }
.bs-detail-table .c-model { width: 195px; }
.bs-detail-table .c-type { width: 84px; }
.bs-detail-table .c-status { width: 80px; }
.bs-detail-table .c-method { width: 76px; }
.bs-detail-table .c-project { width: 115px; }
.bs-detail-table .c-money { width: 150px; }
.bs-detail-table .c-period { width: 64px; padding-left: 6px; padding-right: 6px; }
.bs-detail-table .c-short { width: 90px; }
.bs-detail-table .c-days { width: 96px; }
.bs-detail-table .c-month { width: 90px; }
.bs-detail-table td.num.v-up { color: #2dd4bf; font-weight: 700; }
.bs-detail-table td.num.v-down { color: #f43f5e; font-weight: 700; }
.bs-detail-table td.num.v-zero { color: var(--bs-txt3); }
.bs-detail-table .c-loc { width: 220px; }
.bs-detail-table th.c-days, .bs-detail-table td.c-days { text-align: center; }
.bs-detail-table td.num.v-alert-hi { color: #f43f5e; font-weight: 700; }
.bs-detail-table td.num.v-alert-mid { color: #f59e0b; font-weight: 700; }
/* 告警类型列：闲置玫红 / 故障真红，与规则条圆点同色 */
.bs-detail-table td.v-type-idle { color: #f43f5e; font-weight: 600; }
.bs-detail-table td.v-type-fault { color: #ef5350; font-weight: 600; }
.bs-detail-table .c-date { width: 110px; }
.bs-detail-table .c-pname { width: 240px; }
.bs-detail-table .c-cnt { width: 64px; text-align: center; }
.bs-detail-table tfoot td {
  position: sticky; bottom: 0; background: var(--bs-panel2);
  border-top: 1px solid var(--bs-line2); color: var(--bs-txt); font-weight: 700;
}
.bs-detail-table .c-model, .bs-detail-table .c-name, .bs-detail-table .c-project,
.bs-detail-table .c-type, .bs-detail-table .c-method, .bs-detail-table .c-pname,
.bs-detail-table .c-loc {
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.bs-detail-table th.c-period, .bs-detail-table td.c-period { text-align: center; }
/* 产值明细「趋势」列：查看按钮 + 叠加在其上的逐日趋势弹窗 */
.bs-detail-table .c-trend { width: 88px; text-align: center; }
.bs-detail-table .c-week { width: 84px; text-align: center; }
.bs-trend-btn {
  font-size: 11px; padding: 2px 10px; border-radius: 4px; cursor: pointer;
  background: rgba(74, 158, 255, .12); color: #4a9eff; border: 1px solid rgba(74, 158, 255, .45);
  transition: all .15s;
}
.bs-trend-btn:hover { background: rgba(74, 158, 255, .22); color: #93c5fd; border-color: #4a9eff; }
/* 趋势弹窗叠在产值明细弹窗之上 */
.bs-mask-top { z-index: 3060; }
.bs-month-bar { display: flex; align-items: center; gap: 8px; margin-bottom: 10px; }
.bs-month-btn {
  width: 24px; height: 24px; line-height: 1; border-radius: 5px; cursor: pointer; font-size: 15px;
  background: var(--bs-panel2); color: var(--bs-txt2); border: 1px solid var(--bs-line); transition: all .15s;
}
.bs-month-btn:hover:not(:disabled) { color: var(--bs-brand2); border-color: var(--bs-brand); }
.bs-month-btn:disabled { opacity: .35; cursor: not-allowed; }
.bs-month-txt { font-size: 14px; font-weight: 700; color: var(--bs-txt); letter-spacing: .5px; }
.bs-month-range { margin-left: auto; font-size: 11px; color: var(--bs-txt3); }
.bs-trend-body { flex: 1; min-height: 0; height: clamp(320px, 56vh, 560px); position: relative; }
.bs-trend-chart { position: absolute; inset: 0; }
.bs-chart-empty { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; font-size: 12px; color: var(--bs-txt3); pointer-events: none; }
/* 折线口径切换：默认盈利亮起，可叠加收入/支出 */
.bs-metric-chips { display: flex; gap: 6px; margin-left: 12px; }
.bs-metric-chip {
  display: inline-flex; align-items: center; gap: 5px; font-size: 11px; padding: 3px 10px;
  border-radius: 12px; cursor: pointer; background: var(--bs-panel2);
  border: 1px solid var(--bs-line); color: var(--bs-txt3); transition: all .15s;
}
.bs-metric-chip i { width: 6px; height: 6px; border-radius: 50%; background: var(--c); opacity: .4; transition: all .15s; }
.bs-metric-chip:hover { color: var(--bs-txt2); border-color: var(--c); }
.bs-metric-chip.on { color: var(--c); border-color: var(--c); box-shadow: 0 0 10px -4px var(--c); }
.bs-metric-chip.on i { opacity: 1; box-shadow: 0 0 8px var(--c); }
.bs-modal-head {
  padding: 16px 20px; border-bottom: 1px solid var(--bs-line); display: flex;
  justify-content: space-between; align-items: flex-start;
  background: linear-gradient(135deg, rgba(245, 166, 35, .1), transparent);
}
.bs-modal-head h2 { font-size: 17px; font-weight: 700; color: var(--bs-txt); }
.bs-modal-loc { font-size: 12px; color: var(--bs-txt2); margin-top: 5px; }
/* 弹窗头部设备/人员计数：同色辉光点 + 加粗数字，保留原五宫格的关键读数 */
.bs-hstat { display: inline-flex; align-items: center; gap: 5px; margin-left: 10px; font-size: 12px; color: var(--bs-txt2); white-space: nowrap; }
.bs-hstat i { width: 6px; height: 6px; border-radius: 50%; background: var(--c); box-shadow: 0 0 8px var(--c); }
.bs-hstat b { color: var(--c); font-size: 14px; text-shadow: 0 0 10px var(--c); }
.bs-close { cursor: pointer; color: var(--bs-txt2); font-size: 22px; line-height: 1; border: none; background: none; }
.bs-close:hover { color: var(--bs-txt); }
.bs-modal-body { padding: 16px 20px; }
/* 告警规则提示条：两类阈值 chip + 重度/一般色阶图例 */
.bs-rule-bar {
  display: flex; flex-wrap: wrap; align-items: center; gap: 6px 14px;
  padding: 8px 12px; margin-bottom: 10px; font-size: 11px; color: var(--bs-txt2);
  background: rgba(30, 42, 58, .55); border: 1px solid var(--bs-line); border-radius: 8px;
}
.bs-rule-t { font-weight: 700; color: var(--bs-txt); letter-spacing: 1px; }
.bs-rule { display: inline-flex; align-items: center; gap: 6px; }
.bs-rule i { width: 6px; height: 6px; border-radius: 50%; background: var(--c); box-shadow: 0 0 8px var(--c); }
.bs-rule b { color: var(--c); font-weight: 600; }
.bs-rule-sev { margin-left: auto; display: inline-flex; align-items: center; gap: 6px; }
.bs-rule-sev i { width: 6px; height: 6px; border-radius: 50%; }
.bs-rule-sev i.hi { background: #f43f5e; box-shadow: 0 0 8px #f43f5e; }
.bs-rule-sev i.mid { background: #f59e0b; box-shadow: 0 0 8px #f59e0b; margin-left: 8px; }
.bs-eq-table { width: 100%; border-collapse: collapse; font-size: 12px; }
.bs-eq-table td { padding-inline: 8px; color: var(--bs-txt2); }
.bs-eq-table td:first-child { color: var(--bs-txt3); width: 110px; }
/* 月度表首列（月份）不受信息表首列灰字/定宽影响 */
.bs-detail-table td.c-month { color: var(--bs-txt2); width: 90px; }
.bs-detail-table tfoot td:first-child { color: var(--bs-txt); width: 90px; }

/* 滚动条 */
.bigscreen ::-webkit-scrollbar { width: 6px; height: 6px; }
.bigscreen ::-webkit-scrollbar-track { background: transparent; }
.bigscreen ::-webkit-scrollbar-thumb { background: #2a3a4e; border-radius: 3px; }
.bigscreen ::-webkit-scrollbar-thumb:hover { background: var(--bs-brand); }

@media (max-width: 1440px) {
  .bs-a-card { padding: 8px 6px; }
  .bs-a-l { font-size: 10px; }
  .bs-a-v { font-size: 17px; }
  /* 长金额（如 346.23M）在窄视口缩小字号，避免数值被卡片截断 */
  .bs-a-card.is-long .bs-a-v { font-size: 15px; }
}

@media (max-width: 1280px) {
  .bs-stage { grid-template-columns: 240px 1fr 280px; }
  .bs-asset-bar { grid-template-columns: repeat(5, 1fr); }
  .bs-a-l { font-size: 10px; }
  .bs-a-v { font-size: 18px; }
  .bs-a-card.is-long .bs-a-v { font-size: 16px; }
  .bs-inc-val { font-size: 17px; }
}

/* 高视口：收入卡拉高后放大金额与标签，保持大屏读数张力 */
@media (min-height: 900px) and (min-width: 1281px) {
  .bs-inc-card { padding: 12px 14px; }
  .bs-inc-label { font-size: 12px; }
  .bs-inc-val { font-size: 26px; }
  .bs-inc-hint { font-size: 10px; }
}

/* 低视口（笔记本 768 高）：压缩左栏与底部表格高度，保证收入三卡整屏可见不被滚动裁切 */
@media (max-height: 860px) {
  .bs-stage { grid-template-rows: 1fr 176px; }
  .bs-panel { padding: 10px; }
  .bs-panel-title { margin-bottom: 8px; font-size: 12px; }
  .bs-kpi { padding: 6px 9px 5px; }
  .bs-k-label { font-size: 10px; }
  .bs-k-val { font-size: 16px; }
  .bs-income-list { gap: 6px; }
  .bs-inc-card { padding: 6px 10px 5px; min-height: 56px; }
  .bs-inc-label { font-size: 10px; }
  .bs-inc-val { font-size: 16px; margin: 2px 0; }
  .bs-inc-foot { margin-top: 1px; }
  .bs-inc-hint { font-size: 9px; }
}
</style>

<!-- Leaflet 标记与 tooltip 挂载在 body 下，需全局样式 -->
<style>
.pk-marker { position: relative; width: 22px; height: 22px; cursor: pointer; filter: drop-shadow(0 0 6px var(--c)); pointer-events: none; }
.pk-dot {
  position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%);
  width: 13px; height: 13px; border-radius: 50%; background: var(--c);
  box-shadow: 0 0 10px var(--c); border: 2px solid #fff; z-index: 2; pointer-events: none;
}
.pk-pulse {
  position: absolute; left: 50%; top: 50%; width: 13px; height: 13px;
  transform: translate(-50%, -50%); border-radius: 50%; background: var(--c);
  opacity: .55; animation: pkpulse 2s ease-out infinite; pointer-events: none;
}
@keyframes pkpulse {
  0% { transform: translate(-50%, -50%) scale(1); opacity: .6; }
  100% { transform: translate(-50%, -50%) scale(4); opacity: 0; }
}
.pk-label {
  position: absolute; left: 16px; top: -6px; white-space: nowrap; font-size: 11px; color: #fff;
  background: rgba(12, 17, 24, .75); padding: 2px 7px; border-radius: 4px;
  border: 1px solid #243142; z-index: 2; pointer-events: none;
}
.pk-label b { color: var(--c); font-weight: 600; }
.bigscreen .leaflet-container { background: #061018; font-family: inherit; }
.bigscreen .leaflet-control-attribution { background: rgba(12, 17, 24, .7) !important; color: #5d6f84 !important; font-size: 10px; }
.bigscreen .leaflet-control-attribution a { color: #8fa1b5 !important; }
.bigscreen .leaflet-tooltip {
  background: rgba(15, 22, 32, .95) !important; border: 1px solid #2f4158 !important;
  border-radius: 8px !important; box-shadow: 0 4px 16px rgba(0, 0, 0, .4) !important;
  padding: 8px 12px !important; color: #93a5bb; font-size: 12px;
}
.bigscreen .leaflet-tooltip:before { display: none !important; }
.bigscreen .leaflet-control-zoom { border: none !important; box-shadow: none !important; }
.bigscreen .leaflet-control-zoom a {
  background: rgba(20, 28, 40, .9) !important; color: #e8eef6 !important; border: 1px solid #243142 !important;
}
</style>
