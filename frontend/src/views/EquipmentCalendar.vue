<template>
  <div class="dep-calendar-page">
    <!-- 页头 -->
    <div class="dc-header">
      <div class="dc-header-left">
        <div class="dc-title-icon">📅</div>
        <div>
          <div class="dc-title-row">
            <h2 class="dc-title">{{ $t('设备折旧日历') }}</h2>
            <el-popover placement="bottom-start" :width="460" trigger="hover">
              <template #reference>
                <el-icon class="dc-help-icon"><QuestionFilled /></el-icon>
              </template>
              <div class="dc-rules">
                <h4>{{ $t('折旧计算规则') }}</h4>
                <p><b>{{ $t('1. 设备分类') }}</b>{{ $t('：分「起重机」（汽车吊、履带吊、越野吊、塔式起重机）和「非起重机」（其他设备）两类，适用不同折旧比例。') }}</p>
                <p><b>{{ $t('2. 月折旧额 = 设备原价 × 1/当月所属年限的分母') }}</b>{{ $t('，分母如下：') }}</p>
                <table class="dc-rules-table">
                  <tr><th>{{ $t('使用年限') }}</th><th>{{ $t('第1年') }}</th><th>{{ $t('第2年') }}</th><th>{{ $t('第3年') }}</th><th>{{ $t('第4年') }}</th><th>{{ $t('第5年') }}</th><th>{{ $t('第6年') }}</th></tr>
                  <tr><td>{{ $t('起重机') }}</td><td>30</td><td>36</td><td>42</td><td>48</td><td>72</td><td>72</td></tr>
                  <tr><td>{{ $t('非起重机') }}</td><td>28</td><td>32</td><td>36</td><td>72</td><td>72</td><td>72</td></tr>
                </table>
                <p class="dc-rules-note">{{ $t('第 6 年之后固定按最后一年的分母（72）继续计算。例：原价 Rp 600,000 的起重机，第 1 年月折旧 = 600,000 × 1/30 = Rp 20,000。') }}</p>
                <p><b>{{ $t('3. 当前折旧价') }}</b> {{ $t('= 原价 ×（1 − 累计折旧率），最低不低于原价的 5%（到达底线后每月折旧成本仍继续计算）。') }}</p>
                <p><b>{{ $t('4. 成本归属') }}</b>{{ $t('按日历分摊折旧，提交 admin 确认或满 72 小时后入账。') }}</p>
              </div>
            </el-popover>
          </div>
          <div class="dc-subtitle">{{ $t('按日历将设备折旧成本归属到各项目') }}</div>
        </div>
      </div>
      <el-button type="success" size="large" @click="handleDepreciationAllocate" :loading="allocating">
        <el-icon style="margin-right: 4px"><DataAnalysis /></el-icon>{{ $t('生成折旧成本归属') }}
      </el-button>
    </div>

    <!-- 筛选栏 -->
    <el-card class="dc-filter-card" shadow="never">
      <el-form :inline="true">
        <el-form-item :label="$t('月份')">
          <el-date-picker v-model="selectedMonth" type="month" :placeholder="$t('选择月份')" value-format="YYYY-MM" style="width: 150px" @change="onMonthChange" />
        </el-form-item>
        <el-form-item :label="$t('设备')">
          <el-select v-model="selectedEquipmentId" :placeholder="$t('请选择设备')" filterable style="width: 260px" @change="onEquipmentChange">
            <el-option v-for="eq in equipmentList" :key="eq.id" :label="`${eq.equipment_name}（${eq.equipment_id}）`" :value="eq.id" />
          </el-select>
        </el-form-item>
        <el-form-item>
          <el-button type="primary" plain @click="copyFromCurrentProject" :disabled="!selectedEquipmentId">
            <el-icon style="margin-right: 4px"><MagicStick /></el-icon>{{ $t('从当前项目自动填充') }}
          </el-button>
        </el-form-item>
      </el-form>
    </el-card>

    <!-- 日历 -->
    <el-card class="dc-calendar-card" shadow="never" v-if="selectedEquipmentId">
      <template #header>
        <div class="dc-card-header">
          <div class="dc-card-title">
            <el-icon class="dc-card-icon"><Calendar /></el-icon>
            {{ currentEquipmentName }} · {{ selectedMonth }}
          </div>
          <el-button type="primary" @click="saveCalendar" :loading="saving">
            <el-icon style="margin-right: 4px"><Check /></el-icon>{{ $t('保存日历') }}
          </el-button>
        </div>
      </template>

      <!-- 概览条 -->
      <div class="dc-overview">
        <div class="dc-overview-item">
          <div class="dc-overview-num">{{ calendarData.totalDays || daysInSelectedMonth }}</div>
          <div class="dc-overview-label">{{ $t('本月天数') }}</div>
        </div>
        <div class="dc-overview-item">
          <div class="dc-overview-num assigned">{{ assignedDays }}</div>
          <div class="dc-overview-label">{{ $t('已分配') }}</div>
        </div>
        <div class="dc-overview-item">
          <div class="dc-overview-num unassigned">{{ unassignedDays }}</div>
          <div class="dc-overview-label">{{ $t('待分配') }}</div>
        </div>
        <div class="dc-overview-item">
          <div class="dc-overview-num money">Rp {{ formatNum(calendarData.monthlyDepreciation) }}</div>
          <div class="dc-overview-label">{{ $t('月折旧额') }}</div>
        </div>
      </div>

      <!-- 项目图例 -->
      <div class="dc-legend" v-if="legendProjects.length > 0">
        <span v-for="lp in legendProjects" :key="lp.key" class="dc-legend-item">
          <span class="dc-legend-dot" :style="{ background: lp.color }"></span>
          {{ lp.name }}<span class="dc-legend-days">{{ $t('{n}天', { n: lp.days }) }}</span>
        </span>
        <span class="dc-legend-item" v-if="unassignedDays > 0">
          <span class="dc-legend-dot dc-legend-dot-none"></span>{{ $t('待分配') }}<span class="dc-legend-days">{{ $t('{n}天', { n: unassignedDays }) }}</span>
        </span>
      </div>

      <!-- 日历网格 -->
      <div class="dc-grid">
        <div class="dc-weekday" v-for="(day, i) in weekdays" :key="day" :class="{ 'weekend-head': i === 0 || i === 6 }">{{ day }}</div>
        <div
          class="dc-day"
          v-for="cell in calendarCells"
          :key="cell.key"
          :class="{ 'empty': !cell.date, 'weekend': cell.isWeekend, 'today': cell.isToday }"
        >
          <div v-if="cell.date" class="dc-day-content" @click="showDayDialog(cell.date)">
            <div class="dc-day-top">
              <span class="dc-day-number">{{ cell.day }}</span>
              <span v-if="cell.isToday" class="dc-today-badge">{{ $t('今天') }}</span>
            </div>
            <span class="dc-day-project" :class="cell.projectName ? '' : 'unassigned'" :style="cell.projectName ? { background: projectColor(cell.projectName) + '1a', color: projectColor(cell.projectName), borderColor: projectColor(cell.projectName) + '55' } : {}">
              {{ cell.projectName || $t('待分配') }}
            </span>
          </div>
        </div>
      </div>

      <!-- 月度归属统计 -->
      <div class="dc-month-summary" v-if="calendarData.monthlyDepreciation > 0 && calendarData.daysPerProject?.length">
        <div class="dc-month-summary-title">{{ $t('月度折旧成本归属') }}</div>
        <AdaptiveTable stripe :data="calendarData.daysPerProject" size="small" border>
          <el-table-column prop="projectName" :label="$t('项目')" min-width="180">
            <template #default="{ row }">
              <span class="dc-legend-dot" :style="{ background: projectColor(row.projectName), marginRight: '6px' }"></span>
              {{ row.projectName }}
            </template>
          </el-table-column>
          <el-table-column prop="days" :label="$t('天数')" width="100" align="center" />
          <el-table-column prop="cost" :label="$t('折旧成本')" width="180" align="right">
            <template #default="{ row }"><span class="dc-money">Rp {{ formatNumFull(row.cost) }}</span></template>
          </el-table-column>
        </AdaptiveTable>
        <div class="dc-month-summary-total">
          {{ $t('月折旧总额：') }}<span class="dc-money">Rp {{ formatNum(calendarData.monthlyDepreciation) }}</span>
        </div>
      </div>
    </el-card>

    <!-- 空状态提示 -->
    <el-card v-else class="dc-empty-card" shadow="never">
      <el-empty :description="$t('请选择设备查看折旧日历')" :image-size="90" />
    </el-card>

    <!-- 全部设备折旧汇总 -->
    <el-card class="dc-summary-card" shadow="never">
      <template #header>
        <div class="dc-card-header">
          <div class="dc-card-title">
            <el-icon class="dc-card-icon"><DataAnalysis /></el-icon>
            {{ $t('{month} 全部设备折旧汇总', { month: selectedMonth }) }}
          </div>
          <div class="dc-summary-badge">
            <span class="dc-summary-badge-total">{{ $t('合计') }} Rp {{ formatNum(depreciationSummary.totalDepreciation) }}</span>
            <span class="dc-summary-badge-count">{{ $t('{n} 台设备', { n: depreciationSummary.equipmentCount }) }}</span>
          </div>
        </div>
      </template>
      <AdaptiveTable stripe :data="depreciationSummary.details" size="small" border show-summary :summary-method="getSummary">
        <el-table-column prop="equipmentName" :label="$t('设备')" min-width="180" show-overflow-tooltip />
        <el-table-column :label="$t('类型')" width="100" align="center">
          <template #default="{ row }">
            <el-tag :type="row.isCrane ? 'warning' : 'info'" size="small" effect="light">
              {{ row.isCrane ? $t('起重机') : $t('非起重机') }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column prop="totalPrice" :label="$t('设备原价 (Rp)')" width="150" align="right">
          <template #default="{ row }">Rp {{ formatNumFull(row.totalPrice) }}</template>
        </el-table-column>
        <el-table-column :label="$t('使用年限')" width="140" align="center">
          <template #default="{ row }">
            <span>{{ $t('第 {n} 年', { n: row.yearOfLife }) }}</span>
            <span class="dc-sub-text">{{ $t('（{n} 个月）', { n: row.monthsElapsed }) }}</span>
          </template>
        </el-table-column>
        <el-table-column prop="monthlyDepreciation" :label="$t('月折旧额 (Rp)')" width="140" align="right">
          <template #default="{ row }">
            <span class="dc-dep-amount">Rp {{ formatNumFull(row.monthlyDepreciation) }}</span>
          </template>
        </el-table-column>
        <el-table-column prop="formula" :label="$t('计算公式')" min-width="320" show-overflow-tooltip>
          <template #default="{ row }">
            <span class="dc-formula">{{ row.formula }}</span>
          </template>
        </el-table-column>
      </AdaptiveTable>
    </el-card>
  </div>
</template>

<script setup lang="ts">
import AdaptiveTable from '../components/AdaptiveTable.vue'
import { useI18n } from 'vue-i18n'
const { t } = useI18n()
import { ref, computed, onMounted } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import axios from 'axios'
import { Calendar, Check, MagicStick, DataAnalysis, QuestionFilled } from '@element-plus/icons-vue'
import { formatMoneyShort, formatMoneyFull } from '../utils/money'

const equipmentList = ref<any[]>([])
const selectedEquipmentId = ref<number | null>(null)
const selectedMonth = ref(new Date().toISOString().slice(0, 7))
const saving = ref(false)
const allocating = ref(false)

const calendarData = ref<any>({
  days: [],
  monthlyDepreciation: 0,
  daysPerProject: [],
  totalDays: 0
})

const depreciationSummary = ref<any>({
  totalDepreciation: 0,
  equipmentCount: 0,
  details: []
})

const projectMap = ref<any[]>([])

const weekdays = computed(() => [t('日'), t('一'), t('二'), t('三'), t('四'), t('五'), t('六')])

const currentEquipmentName = computed(() => {
  const eq = equipmentList.value.find(e => e.id === selectedEquipmentId.value)
  return eq ? `${eq.equipment_name}（${eq.equipment_id}）` : ''
})

const daysInSelectedMonth = computed(() => {
  if (!selectedMonth.value) return 0
  const [year, month] = selectedMonth.value.split('-').map(Number)
  return new Date(year, month, 0).getDate()
})

const assignedDays = computed(() => calendarData.value.days?.length || 0)
const unassignedDays = computed(() => Math.max(daysInSelectedMonth.value - assignedDays.value, 0))

const formatNum = (v: any) => formatMoneyShort(v)
const formatNumFull = (v: any) => formatMoneyFull(v)

// 项目配色
const PROJECT_COLORS = ['#409eff', '#67c23a', '#e6a23c', '#f56c6c', '#7262fd', '#3aa7d8', '#0d8a5a', '#c76097', '#8a6d3b', '#5b8ff9']
const projectColor = (name: string) => {
  if (!name) return '#c0c4cc'
  let sum = 0
  for (let i = 0; i < name.length; i++) sum += name.charCodeAt(i)
  return PROJECT_COLORS[sum % PROJECT_COLORS.length]
}

const legendProjects = computed(() => {
  const map = new Map<string, { key: string; name: string; days: number; color: string }>()
  for (const d of calendarData.value.days || []) {
    const name = d.project_name || t('未分配')
    const key = d.project_id == null ? 'null' : String(d.project_id)
    if (!map.has(key)) map.set(key, { key, name, days: 0, color: projectColor(name) })
    map.get(key)!.days++
  }
  return Array.from(map.values()).sort((a, b) => b.days - a.days)
})

const todayStr = (() => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
})()

const calendarCells = computed(() => {
  if (!selectedMonth.value) return []
  const [year, month] = selectedMonth.value.split('-').map(Number)
  const firstDay = new Date(year, month - 1, 1)
  const daysInMonth = new Date(year, month, 0).getDate()
  const startWeekday = firstDay.getDay()

  const cells: any[] = []
  for (let i = 0; i < startWeekday; i++) {
    cells.push({ key: `empty-${i}`, date: '', day: 0, isWeekend: false, isToday: false, projectName: '' })
  }
  for (let day = 1; day <= daysInMonth; day++) {
    const date = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
    const dayOfWeek = new Date(year, month - 1, day).getDay()
    const dayData = calendarData.value.days.find((d: any) => d.log_date === date)
    cells.push({
      key: date,
      date,
      day,
      isWeekend: dayOfWeek === 0 || dayOfWeek === 6,
      isToday: date === todayStr,
      projectName: dayData ? dayData.project_name : null
    })
  }
  return cells
})

function isDateSelected(date: string): boolean {
  return !!date && calendarData.value.days.some((d: any) => d.log_date === date)
}

async function loadEquipmentList() {
  try {
    const token = localStorage.getItem('token')
    const res = await axios.get('/api/equipment', {
      headers: { Authorization: `Bearer ${token}` },
      params: { page_size: 1000 }
    })
    equipmentList.value = res.data.data || []
  } catch (e) {
    console.error('加载设备列表失败:', e)
  }
}

async function loadCalendar() {
  if (!selectedEquipmentId.value || !selectedMonth.value) return
  try {
    const token = localStorage.getItem('token')
    const res = await axios.get(
      `/api/equipment-calendar/equipment/${selectedEquipmentId.value}/calendar/${selectedMonth.value}`,
      { headers: { Authorization: `Bearer ${token}` } }
    )
    calendarData.value = res.data.data || { days: [], monthlyDepreciation: 0, daysPerProject: [], totalDays: 0 }
  } catch (e) {
    console.error('加载日历失败:', e)
  }
}

async function loadDepreciationSummary() {
  if (!selectedMonth.value) return
  try {
    const token = localStorage.getItem('token')
    const res = await axios.get(
      `/api/equipment-calendar/depreciation-summary/${selectedMonth.value}`,
      { headers: { Authorization: `Bearer ${token}` } }
    )
    depreciationSummary.value = res.data.data || { totalDepreciation: 0, equipmentCount: 0, details: [] }
  } catch (e) {
    console.error('加载折旧汇总失败:', e)
  }
}

function getSummary(param: any) {
  const { columns, data } = param
  const sums: string[] = []
  columns.forEach((column: any, index: number) => {
    if (index === 0) {
      sums[index] = t('合计')
      return
    }
    if (column.property === 'monthlyDepreciation') {
      const total = data.reduce((sum: number, row: any) => sum + (row.monthlyDepreciation || 0), 0)
      sums[index] = 'Rp ' + formatNumFull(total)
    } else {
      sums[index] = ''
    }
  })
  return sums
}

function onEquipmentChange() {
  loadCalendar()
}

function onMonthChange() {
  loadCalendar()
  loadDepreciationSummary()
}

async function copyFromCurrentProject() {
  if (!selectedEquipmentId.value || !selectedMonth.value) return

  const eq = equipmentList.value.find(e => e.id === selectedEquipmentId.value)
  if (!eq) return

  const projectIds = [{ day: 1, projectId: eq.current_project_id }]
  await saveCalendarData(projectIds)
}

async function showDayDialog(date: string) {
  const dayData = calendarData.value.days.find((d: any) => d.log_date === date)
  const currentProjectId = dayData ? dayData.project_id : null

  const options = [{ label: t('闲置'), value: null }, ...projectMap.value.map((p: any) => ({ label: p.project_name, value: p.id }))]

  try {
    const { value: selectedProjectId } = await ElMessageBox.prompt(
      t('设置 {date} 的归属项目', { date }),
      t('设置归属'),
      {
        confirmButtonText: t('确定'),
        cancelButtonText: t('取消'),
        inputType: 'select',
        inputValue: currentProjectId,
        inputOptions: Object.fromEntries(options.map(o => [String(o.value), o.label]))
      }
    )
  } catch {
    // cancelled
  }
}

async function saveCalendar() {
  if (!selectedEquipmentId.value || !selectedMonth.value) return

  const eq = equipmentList.value.find(e => e.id === selectedEquipmentId.value)
  if (!eq) return

  const [year, month] = selectedMonth.value.split('-').map(Number)
  const lastDate = new Date(year, month, 0)
  const daysInMonth = lastDate.getDate()

  const projectIds = []
  for (let day = 1; day <= daysInMonth; day++) {
    projectIds.push({ day, projectId: eq.current_project_id })
  }

  await saveCalendarData(projectIds)
}

async function saveCalendarData(projectIds: any[]) {
  saving.value = true
  try {
    const token = localStorage.getItem('token')
    await axios.post(
      `/api/equipment-calendar/equipment/${selectedEquipmentId.value}/calendar/batch`,
      { yearMonth: selectedMonth.value, projectIds },
      { headers: { Authorization: `Bearer ${token}` } }
    )
    ElMessage.success(t('日历保存成功'))
    await loadCalendar()
  } catch (e) {
    ElMessage.error(t('保存日历失败'))
  } finally {
    saving.value = false
  }
}

async function handleDepreciationAllocate() {
  try {
    await ElMessageBox.confirm(t('提交本月折旧给 admin 确认？满 72 小时未确认将自动入账。'), t('提示'), { type: 'warning' })

    allocating.value = true
    const token = localStorage.getItem('token')
    const res = await axios.post(
      '/api/equipment-calendar/depreciation-allocate',
      { yearMonth: selectedMonth.value },
      { headers: { Authorization: `Bearer ${token}` } }
    )

    const data = res.data
    ElMessage.success(data.message)

    if (data.summary && data.summary.length > 0) {
      const summaryText = data.summary.map((s: any) => `${s.projectName}: Rp ${formatNumFull(s.totalAmount)}`).join('\n')
      ElMessageBox.alert(summaryText, t('各项目折旧成本汇总'), { confirmButtonText: t('知道了') })
    }

    // 刷新折旧汇总
    await loadDepreciationSummary()
  } catch (e) {
    if (e !== 'cancel') {
      ElMessage.error(t('生成折旧成本失败'))
    }
  } finally {
    allocating.value = false
  }
}

onMounted(async () => {
  await loadEquipmentList()
  await loadDepreciationSummary()
  // 加载项目列表
  try {
    const token = localStorage.getItem('token')
    const res = await axios.get('/api/project', { headers: { Authorization: `Bearer ${token}` } })
    projectMap.value = res.data.data || []
  } catch (e) {
    console.error('加载项目列表失败:', e)
  }
})
</script>

<style scoped>
.dep-calendar-page {
  padding: 0;
}

/* ===== 页头 ===== */
.dc-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 16px;
}

.dc-header-left {
  display: flex;
  align-items: center;
  gap: 12px;
}

.dc-title-icon {
  width: 44px;
  height: 44px;
  border-radius: 10px;
  background: linear-gradient(135deg, #409eff 0%, #7262fd 100%);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 22px;
  box-shadow: 0 4px 12px rgba(64, 158, 255, 0.3);
}

.dc-title {
  font-size: 20px;
  font-weight: 600;
  color: #1f2329;
  margin: 0;
  line-height: 1.3;
}

.dc-title-row {
  display: flex;
  align-items: center;
  gap: 6px;
}

.dc-help-icon {
  font-size: 16px;
  color: #909399;
  cursor: pointer;
  transition: color 0.15s;
}

.dc-help-icon:hover {
  color: #409eff;
}

/* 折旧规则提示框 */
.dc-rules h4 {
  margin: 0 0 8px 0;
  font-size: 14px;
  color: #1f2329;
}

.dc-rules p {
  margin: 6px 0;
  font-size: 12px;
  color: #606266;
  line-height: 1.6;
}

.dc-rules-table {
  width: 100%;
  border-collapse: collapse;
  margin: 6px 0;
  font-size: 12px;
}

.dc-rules-table th,
.dc-rules-table td {
  border: 1px solid var(--table-grid-color);
  padding: 4px 8px;
  text-align: center;
}

.dc-rules-table th {
  background: #f5f7fa;
  color: #303133;
  font-weight: 600;
}

.dc-rules-table td {
  color: #606266;
}

.dc-rules-note {
  color: #909399;
}

.dc-subtitle {
  font-size: 13px;
  color: #909399;
}

/* ===== 卡片通用 ===== */
.dc-filter-card {
  margin-bottom: 16px;
  border-radius: 8px;
}

.dc-filter-card :deep(.el-card__body) {
  padding: 16px 16px 0;
}

.dc-calendar-card,
.dc-summary-card,
.dc-empty-card {
  border-radius: 8px;
  margin-bottom: 16px;
}

.dc-card-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.dc-card-title {
  display: flex;
  align-items: center;
  gap: 8px;
  font-weight: 600;
  font-size: 15px;
  color: #1f2329;
}

.dc-card-icon {
  color: #409eff;
  font-size: 18px;
}

/* ===== 概览条 ===== */
.dc-overview {
  display: flex;
  gap: 12px;
  margin-bottom: 16px;
}

.dc-overview-item {
  flex: 1;
  background: #f7f9fc;
  border: 1px solid #eef1f6;
  border-radius: 8px;
  padding: 12px 16px;
  text-align: center;
}

.dc-overview-num {
  font-size: 22px;
  font-weight: 700;
  color: #303133;
  line-height: 1.2;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.dc-overview-num.assigned { color: #67c23a; }
.dc-overview-num.unassigned { color: #e6a23c; }
.dc-overview-num.money { color: #409eff; font-size: 18px; }

.dc-overview-label {
  font-size: 12px;
  color: #909399;
  margin-top: 4px;
}

/* ===== 图例 ===== */
.dc-legend {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 16px;
  margin-bottom: 14px;
  padding: 10px 14px;
  background: #fafbfc;
  border: 1px solid #eef1f6;
  border-radius: 8px;
}

.dc-legend-item {
  display: inline-flex;
  align-items: center;
  font-size: 13px;
  color: #606266;
}

.dc-legend-dot {
  display: inline-block;
  width: 10px;
  height: 10px;
  border-radius: 50%;
  margin-right: 6px;
}

.dc-legend-dot-none {
  background: #fff;
  border: 1.5px dashed #c0c4cc;
}

.dc-legend-days {
  color: #909399;
  font-size: 12px;
  margin-left: 4px;
}

/* ===== 日历网格 ===== */
.dc-grid {
  display: grid;
  grid-template-columns: repeat(7, 1fr);
  gap: 6px;
}

.dc-weekday {
  text-align: center;
  font-size: 13px;
  font-weight: 600;
  padding: 8px 0;
  color: #606266;
  background: #f5f7fa;
  border-radius: 6px;
}

.dc-weekday.weekend-head {
  color: #f56c6c;
  background: #fef0f0;
}

.dc-day {
  min-height: 86px;
  border: 1px solid #e8ecf2;
  border-radius: 8px;
  background: #fff;
  padding: 6px;
  transition: all 0.18s ease;
}

.dc-day.weekend {
  background: #fafafa;
}

.dc-day.today {
  border: 1.5px solid #409eff;
  box-shadow: 0 0 0 3px rgba(64, 158, 255, 0.12);
}

.dc-day.empty {
  background: transparent;
  border-color: transparent;
}

.dc-day-content {
  height: 100%;
  cursor: pointer;
  border-radius: 6px;
  padding: 4px;
  display: flex;
  flex-direction: column;
  transition: background 0.18s;
}

.dc-day-content:hover {
  background: #ecf5ff;
}

.dc-day-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.dc-day-number {
  font-weight: 600;
  font-size: 14px;
  color: #303133;
}

.dc-today-badge {
  font-size: 10px;
  color: #409eff;
  background: #ecf5ff;
  border-radius: 4px;
  padding: 1px 5px;
}

.dc-day-project {
  display: block;
  margin-top: auto;
  font-size: 11px;
  line-height: 1.4;
  padding: 3px 6px;
  border-radius: 5px;
  border: 1px solid transparent;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  text-align: center;
}

.dc-day-project.unassigned {
  color: #c0c4cc;
  border: 1px dashed #dcdfe6;
  background: #fafafa;
}

/* ===== 月度归属 ===== */
.dc-month-summary {
  margin-top: 18px;
  padding: 14px 16px;
  background: #f7f9fc;
  border: 1px solid #eef1f6;
  border-radius: 8px;
}

.dc-month-summary-title {
  font-weight: 600;
  font-size: 14px;
  color: #303133;
  margin-bottom: 10px;
}

.dc-month-summary-total {
  margin-top: 10px;
  text-align: right;
  font-size: 14px;
  color: #303133;
}

.dc-money {
  white-space: nowrap;
  color: #409eff;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

/* ===== 汇总表 ===== */
.dc-summary-badge {
  display: flex;
  align-items: center;
  gap: 10px;
}

.dc-summary-badge-total {
  font-size: 16px;
  font-weight: 700;
  color: #409eff;
  font-variant-numeric: tabular-nums;
}

.dc-summary-badge-count {
  font-size: 12px;
  color: #909399;
  background: #f5f7fa;
  padding: 2px 8px;
  border-radius: 10px;
}

.dc-dep-amount {
  font-weight: 600;
  color: #409eff;
  font-variant-numeric: tabular-nums;
}

.dc-formula {
  font-size: 12px;
  color: #606266;
  font-family: 'JetBrains Mono', 'Courier New', monospace;
}

.dc-sub-text {
  font-size: 11px;
  color: #909399;
  margin-left: 2px;
}
</style>
