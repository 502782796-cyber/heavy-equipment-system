<template>
  <!-- 设备详情对话框 -->
  <el-dialog v-model="showDetailDialog" :title="$t('📄 设备详情')" width="850px" class="detail-dialog" append-to-body>
    <el-descriptions :column="2" border v-if="detailData">
      <el-descriptions-item :label="$t('设备编码')">{{ detailData.equipment_id }}</el-descriptions-item>
      <el-descriptions-item :label="$t('设备类型')">{{ dictText(detailData.equipment_type_name) }}</el-descriptions-item>
      <el-descriptions-item :label="$t('型号')">{{ detailData.model || '-' }}</el-descriptions-item>
      <el-descriptions-item :label="$t('品牌')">{{ detailData.brand || '-' }}</el-descriptions-item>
      <el-descriptions-item :label="$t('车辆识别代号')">{{ detailData.vin_number || '-' }}</el-descriptions-item>
      <el-descriptions-item :label="$t('发动机编号')">{{ detailData.engine_number || '-' }}</el-descriptions-item>
      <el-descriptions-item :label="$t('底盘号')">{{ detailData.chassis_number || '-' }}</el-descriptions-item>
      <el-descriptions-item :label="$t('规格')">{{ detailData.tonnage || '-' }}</el-descriptions-item>
      <el-descriptions-item :label="$t('生产年份')">{{ detailData.production_year || '-' }}</el-descriptions-item>
      <el-descriptions-item :label="$t('签收日期')">{{ detailData.purchase_date ? dayjs(detailData.purchase_date).format('YYYY-MM-DD') : '-' }}</el-descriptions-item>
      <el-descriptions-item :label="$t('使用日期')">{{ detailData.usage_start_date ? dayjs(detailData.usage_start_date).format('YYYY-MM-DD') : '-' }}</el-descriptions-item>
      <el-descriptions-item :label="$t('状态更新日期')">{{ detailData.status_update_date ? dayjs(detailData.status_update_date).format('YYYY-MM-DD') : '-' }}</el-descriptions-item>
      <el-descriptions-item :label="$t('所属区域')">{{ detailData.belonging_area || '-' }}</el-descriptions-item>
      <el-descriptions-item :label="$t('所属项目')">{{ detailData.current_project_name || '-' }}</el-descriptions-item>
      <el-descriptions-item :label="$t('折旧归属')">
        <el-button size="small" type="primary" @click="openDepreciationCalendarFromDetail">
          {{ $t('📅 查看折旧日历') }}
        </el-button>
      </el-descriptions-item>
      <el-descriptions-item :label="$t('当前折旧价 (Rp)')">{{ detailData.current_depreciation_value != null ? 'Rp ' + Number(detailData.current_depreciation_value).toLocaleString() : '-' }}</el-descriptions-item>
      <el-descriptions-item :label="$t('设备总价 (Rp)')">{{ detailData.total_price ? 'Rp ' + detailData.total_price.toLocaleString() : '-' }}</el-descriptions-item>
      <el-descriptions-item :label="$t('采购合同编号')">{{ detailData.purchase_contract_no || '-' }}</el-descriptions-item>
      <el-descriptions-item :label="$t('首付金额 (Rp)')">{{ detailData.down_payment ? 'Rp ' + Number(detailData.down_payment).toLocaleString() : '-' }}</el-descriptions-item>
      <el-descriptions-item :label="$t('还款方式')">{{ detailData.repayment_method || '-' }}</el-descriptions-item>
      <el-descriptions-item :label="$t('每期付款金额 (Rp)')">{{ detailData.monthly_payment != null ? 'Rp ' + Number(detailData.monthly_payment).toLocaleString() : '-' }}</el-descriptions-item>
      <el-descriptions-item :label="$t('设备分期数')">{{ detailData.installment_periods != null ? detailData.installment_periods : '-' }}</el-descriptions-item>
      <el-descriptions-item :label="$t('已还总额')">{{ detailData.total_paid > 0 ? 'Rp ' + Number(detailData.total_paid).toLocaleString() : '-' }}</el-descriptions-item>
      <el-descriptions-item :label="$t('还款日历')">
        <el-button size="small" type="primary" @click="openRepaymentCalendarFromDetail">
          {{ $t('📅 查看还款日历') }}
        </el-button>
      </el-descriptions-item>
      <el-descriptions-item :label="$t('状态')">
        <el-tag :type="statusType(detailData.status)" size="small" effect="plain">{{ statusLabel(detailData.status) }}</el-tag>
      </el-descriptions-item>
      <el-descriptions-item :label="$t('备注')" :span="2">{{ detailData.remarks || '-' }}</el-descriptions-item>
    </el-descriptions>

    <template #footer>
      <el-button @click="showDetailDialog = false">{{ $t('关闭') }}</el-button>
    </template>
  </el-dialog>

  <!-- 折旧日历对话框 -->
  <el-dialog v-model="showDepreciationCalendar" width="960px" class="depr-calendar-dialog" top="4vh" append-to-body>
    <template #header>
      <div class="depr-dialog-header">
        <span class="depr-dialog-title">{{ $t('📅 设备折旧日历') }}</span>
        <el-popover placement="bottom-start" :width="460" trigger="hover">
          <template #reference>
            <el-icon class="depr-help-icon"><QuestionFilled /></el-icon>
          </template>
          <div class="depr-rules">
            <h4>{{ $t('折旧计算规则') }}</h4>
            <p><b>{{ $t('1. 设备分类') }}</b>{{ $t('：分「起重机」（汽车吊、履带吊、越野吊、塔式起重机）和「非起重机」（其他设备）两类，适用不同折旧比例。') }}</p>
            <p><b>{{ $t('2. 月折旧额 = 设备原价 × 1/当月所属年限的分母') }}</b>{{ $t('，分母如下：') }}</p>
            <table class="depr-rules-table">
              <tr><th>{{ $t('使用年限') }}</th><th>{{ $t('第1年') }}</th><th>{{ $t('第2年') }}</th><th>{{ $t('第3年') }}</th><th>{{ $t('第4年') }}</th><th>{{ $t('第5年') }}</th><th>{{ $t('第6年') }}</th></tr>
              <tr><td>{{ $t('起重机') }}</td><td>30</td><td>36</td><td>42</td><td>48</td><td>72</td><td>72</td></tr>
              <tr><td>{{ $t('非起重机') }}</td><td>28</td><td>32</td><td>36</td><td>72</td><td>72</td><td>72</td></tr>
            </table>
            <p class="depr-rules-note">{{ $t('第 6 年之后固定按最后一年的分母（72）继续计算。例：原价 Rp 600,000 的起重机，第 1 年月折旧 = 600,000 × 1/30 = Rp 20,000。') }}</p>
            <p><b>{{ $t('3. 当前折旧价') }}</b> {{ $t('= 原价 ×（1 − 累计折旧率），最低不低于原价的 5%（到达底线后每月折旧成本仍继续计算）。') }}</p>
            <p><b>{{ $t('4. 成本归属') }}</b>{{ $t('：按日历上每天的项目归属天数，将当月折旧额分摊到各项目；点击「生成折旧成本归属」后写入支出明细。') }}</p>
          </div>
        </el-popover>
      </div>
    </template>
    <div v-if="currentCalendarEquipment">
      <div class="depr-calendar-header">
        <span class="depr-equip-name">{{ currentCalendarEquipment.equipment_name }}（{{ currentCalendarEquipment.equipment_id }}）</span>
        <el-date-picker v-model="calendarMonth" type="month" :placeholder="$t('选择月份')" value-format="YYYY-MM" style="width: 150px" @change="onCalendarMonthChange" />
      </div>

      <div class="depr-overview">
        <div class="depr-overview-item">
          <div class="depr-overview-num">{{ deprDaysInMonth }}</div>
          <div class="depr-overview-label">{{ $t('本月天数') }}</div>
        </div>
        <div class="depr-overview-item">
          <div class="depr-overview-num assigned">{{ deprAssignedDays }}</div>
          <div class="depr-overview-label">{{ $t('已分配') }}</div>
        </div>
        <div class="depr-overview-item">
          <div class="depr-overview-num unassigned">{{ deprUnassignedDays }}</div>
          <div class="depr-overview-label">{{ $t('待分配') }}</div>
        </div>
        <div class="depr-overview-item">
          <div class="depr-overview-num money">Rp {{ formatMoney(deprCalendarData.monthlyDepreciation) }}</div>
          <div class="depr-overview-label">{{ $t('月折旧额') }}</div>
        </div>
      </div>

      <div class="depr-legend" v-if="deprLegend.length > 0">
        <span v-for="lp in deprLegend" :key="lp.key" class="depr-legend-item">
          <span class="depr-legend-dot" :style="{ background: lp.color }"></span>
          {{ lp.name }}<span class="depr-legend-days">{{ $t('{n}天', { n: lp.days }) }}</span>
        </span>
        <span class="depr-legend-item" v-if="deprUnassignedDays > 0">
          <span class="depr-legend-dot depr-legend-dot-none"></span>{{ $t('待分配') }}<span class="depr-legend-days">{{ $t('{n}天', { n: deprUnassignedDays }) }}</span>
        </span>
      </div>

      <div class="depr-calendar-grid">
        <div class="depr-weekday" v-for="(day, i) in weekdays" :key="day" :class="{ 'weekend-head': i === 0 || i === 6 }">{{ day }}</div>
        <div class="depr-day" v-for="cell in calendarCells" :key="cell.date || cell.emptyKey" :class="{ 'empty': !cell.date, 'weekend': cell.isWeekend, 'today': cell.isToday }">
          <div v-if="cell.date" class="day-inner">
            <div class="day-top">
              <span class="day-num">{{ cell.day }}</span>
              <span v-if="cell.isToday" class="today-badge">{{ $t('今天') }}</span>
            </div>
            <span
              class="day-proj"
              :title="cell.projectName || $t('待分配')"
              :class="cell.projectName ? '' : 'proj-unassigned'"
              :style="cell.projectName ? { background: projectColor(cell.projectName) + '1a', color: projectColor(cell.projectName), borderColor: projectColor(cell.projectName) + '55' } : {}"
            >{{ cell.projectName || $t('待分配') }}</span>
          </div>
        </div>
      </div>

      <div class="depr-bottom" v-if="deprCalendarData.totalDays > 0">
        <div class="depr-summary">
          <h4>{{ $t('月度项目归属统计') }}</h4>
          <AdaptiveTable stripe :data="deprCalendarData.daysPerProject" size="small" border style="width: 100%">
            <el-table-column prop="projectName" :label="$t('项目')" min-width="120">
              <template #default="{ row }">
                <span class="depr-legend-dot" :style="{ background: projectColor(row.projectName), marginRight: '6px' }"></span>
                {{ row.projectName }}
              </template>
            </el-table-column>
            <el-table-column prop="days" :label="$t('天数')" width="60" align="center" />
            <el-table-column v-if="deprCalendarData.monthlyDepreciation > 0" :label="$t('折旧成本')" width="130" align="right">
              <template #default="{ row }"><span class="depr-money">Rp {{ formatMoney(row.cost) }}</span></template>
            </el-table-column>
          </AdaptiveTable>
          <div class="depr-total" v-if="deprCalendarData.monthlyDepreciation > 0">
            {{ $t('月折旧总额：') }}<span class="depr-money">Rp {{ formatMoney(deprCalendarData.monthlyDepreciation) }}</span>
          </div>
        </div>
        <div class="depr-formula" v-if="deprCalendarData.depreciationFormula">
          <h4>{{ $t('折旧计算') }}</h4>
          <el-descriptions :column="1" border size="small">
            <el-descriptions-item :label="$t('折旧类型')">
              <el-tag :type="deprCalendarData.isCrane ? 'warning' : 'info'" size="small" effect="light">{{ deprCalendarData.isCrane ? $t('起重机') : $t('非起重机') }}</el-tag>
            </el-descriptions-item>
            <el-descriptions-item :label="$t('使用年限')">{{ $t('第 {y} 年（已使用 {m} 个月）', { y: deprCalendarData.yearOfLife, m: deprCalendarData.monthsElapsed }) }}</el-descriptions-item>
            <el-descriptions-item :label="$t('计算公式')">
              <span class="formula-text">{{ deprCalendarData.depreciationFormula }}</span>
            </el-descriptions-item>
          </el-descriptions>
        </div>
      </div>
      <div class="depr-summary depr-empty" v-else>
        <el-empty :description="$t('当月暂无日历数据')" :image-size="80" />
      </div>
    </div>
    <template #footer>
      <el-button @click="showDepreciationCalendar = false">{{ $t('关闭') }}</el-button>
    </template>
  </el-dialog>

  <!-- 还款日历对话框 -->
  <RepaymentCalendarDialog ref="repayCalendarRef" />
</template>

<script setup lang="ts">
import AdaptiveTable from './AdaptiveTable.vue'
import { ref, computed } from 'vue'
import { useI18n } from 'vue-i18n'
import dayjs from 'dayjs'
import axios from 'axios'
import { ElMessage } from 'element-plus'
import { QuestionFilled } from '@element-plus/icons-vue'
import { equipmentApi } from '../api'
import { formatMoneyShort } from '../utils/money'
import { dictText, dictLabel } from '../utils/dictText'
import RepaymentCalendarDialog from './RepaymentCalendarDialog.vue'

const { t } = useI18n()

const showDetailDialog = ref(false)
const detailData = ref<any>(null)

const showDepreciationCalendar = ref(false)
const currentCalendarEquipment = ref<any>(null)
const calendarMonth = ref(new Date().toISOString().slice(0, 7))
const deprCalendarData = ref<any>({ days: [], monthlyDepreciation: 0, depreciationFormula: '', isCrane: false, monthsElapsed: 0, yearOfLife: 0, daysPerProject: [], totalDays: 0 })
const weekdays = computed(() => [t('日'), t('一'), t('二'), t('三'), t('四'), t('五'), t('六')])

const PROJECT_COLORS = ['#409eff', '#67c23a', '#e6a23c', '#f56c6c', '#7262fd', '#3aa7d8', '#0d8a5a', '#c76097', '#8a6d3b', '#5b8ff9']
const projectColor = (name: string) => {
  if (!name) return '#c0c4cc'
  let sum = 0
  for (let i = 0; i < name.length; i++) sum += name.charCodeAt(i)
  return PROJECT_COLORS[sum % PROJECT_COLORS.length]
}

const todayStr = (() => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
})()

const formatMoney = (v: any) => formatMoneyShort(v)

const deprDaysInMonth = computed(() => {
  if (!calendarMonth.value) return 0
  const [year, month] = calendarMonth.value.split('-').map(Number)
  return new Date(year, month, 0).getDate()
})
const deprAssignedDays = computed(() => deprCalendarData.value.days?.length || 0)
const deprUnassignedDays = computed(() => Math.max(deprDaysInMonth.value - deprAssignedDays.value, 0))
const deprLegend = computed(() => {
  const map = new Map<string, { key: string; name: string; days: number; color: string }>()
  for (const d of deprCalendarData.value.days || []) {
    const name = d.project_name || t('闲置')
    const key = d.project_id == null ? 'null' : String(d.project_id)
    if (!map.has(key)) map.set(key, { key, name, days: 0, color: projectColor(name) })
    map.get(key)!.days++
  }
  return Array.from(map.values()).sort((a, b) => b.days - a.days)
})

const calendarCells = computed(() => {
  if (!calendarMonth.value) return []
  const [year, month] = calendarMonth.value.split('-').map(Number)
  const firstDay = new Date(year, month - 1, 1)
  const lastDate = new Date(year, month, 0)
  const daysInMonth = lastDate.getDate()
  const startWeekday = firstDay.getDay()
  const cells: any[] = []
  for (let i = 0; i < startWeekday; i++) {
    cells.push({ emptyKey: `e-${i}`, date: '', day: 0, isWeekend: false, isToday: false, projectName: '' })
  }
  for (let day = 1; day <= daysInMonth; day++) {
    const date = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
    const dateObj = new Date(year, month - 1, day)
    const dayOfWeek = dateObj.getDay()
    const dayData = deprCalendarData.value.days.find((d: any) => {
      const ld = d.log_date
      if (!ld) return false
      const ldStr = typeof ld === 'string' ? ld.substring(0, 10) : ld
      return ldStr === date
    })
    cells.push({ date, day, isWeekend: dayOfWeek === 0 || dayOfWeek === 6, isToday: date === todayStr, projectName: dayData ? dayData.project_name : null })
  }
  return cells
})

// 显示名以「系统管理 → 字典管理」的设备状态为准
const statusLabel = (status: string) => dictLabel('equipment_status', status, status)
const statusType = (status: string) => {
  const map: any = { '闲置中': 'info', '使用正常': 'success', '故障维修': 'warning', '维修待件': 'danger', '报废': 'danger' }
  return map[status] || 'info'
}

async function loadDepreciationCalendar() {
  if (!currentCalendarEquipment.value || !calendarMonth.value) return
  try {
    const token = localStorage.getItem('token')
    const res = await axios.get(
      `/api/equipment-calendar/equipment/${currentCalendarEquipment.value.id}/calendar/${calendarMonth.value}`,
      { headers: { Authorization: `Bearer ${token}` } }
    )
    deprCalendarData.value = res.data.data || { days: [], monthlyDepreciation: 0, depreciationFormula: '', isCrane: false, monthsElapsed: 0, yearOfLife: 0, daysPerProject: [], totalDays: 0 }
  } catch (e) {
    console.error('[折旧日历] 加载失败:', e)
  }
}

function onCalendarMonthChange() {
  loadDepreciationCalendar()
}

function openDepreciationCalendar(equip: any) {
  currentCalendarEquipment.value = equip
  calendarMonth.value = dayjs().format('YYYY-MM')
  showDepreciationCalendar.value = true
  loadDepreciationCalendar()
}

function openDepreciationCalendarFromDetail() {
  if (detailData.value) openDepreciationCalendar(detailData.value)
}

// 还款日历：完整展示首付 + 第 1 期至最后一期的逐期还款情况
const repayCalendarRef = ref<InstanceType<typeof RepaymentCalendarDialog> | null>(null)

function openRepaymentCalendarFromDetail() {
  if (detailData.value) repayCalendarRef.value?.open(detailData.value)
}

// 对外暴露：根据设备 id 打开详情弹窗
async function open(id: number) {
  if (!id) return
  try {
    const res: any = await equipmentApi.getDetail(id)
    detailData.value = res.data
    showDetailDialog.value = true
  } catch (e: any) {
    ElMessage.error(t('加载设备详情失败'))
  }
}

defineExpose({ open })
</script>

<style scoped>
.detail-dialog :deep(.el-dialog__body) {
  padding: 24px 32px 12px;
}

:deep(.el-descriptions__label) {
  font-weight: 600;
  width: 120px;
}

/* 折旧日历对话框样式 */
.depr-calendar-dialog :deep(.el-dialog__header) {
  padding: 12px 20px;
  margin-right: 0;
}

.depr-dialog-header {
  display: flex;
  align-items: center;
  gap: 6px;
}

.depr-dialog-title {
  font-size: 16px;
  font-weight: 600;
  color: #1f2329;
}

.depr-help-icon {
  font-size: 16px;
  color: #909399;
  cursor: pointer;
  transition: color 0.15s;
}

.depr-help-icon:hover {
  color: #409eff;
}

.depr-rules h4 {
  margin: 0 0 8px 0;
  font-size: 14px;
  color: #1f2329;
}

.depr-rules p {
  margin: 6px 0;
  font-size: 12px;
  color: #606266;
  line-height: 1.6;
}

.depr-rules-table {
  width: 100%;
  border-collapse: collapse;
  margin: 6px 0;
  font-size: 12px;
}

.depr-rules-table th,
.depr-rules-table td {
  border: 1px solid var(--table-grid-color);
  padding: 4px 8px;
  text-align: center;
}

.depr-rules-table th {
  background: #f5f7fa;
  color: #303133;
  font-weight: 600;
}

.depr-rules-table td {
  color: #606266;
}

.depr-rules-note {
  color: #909399;
}

.depr-calendar-dialog :deep(.el-dialog__body) {
  padding: 12px 20px 12px;
}

.depr-calendar-dialog :deep(.el-dialog__footer) {
  padding: 8px 20px 12px;
}

.depr-calendar-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 10px;
}

.depr-equip-name {
  font-size: 15px;
  font-weight: 600;
  color: #1f2329;
}

.depr-overview {
  display: flex;
  gap: 8px;
  margin-bottom: 10px;
}

.depr-overview-item {
  flex: 1;
  background: #f7f9fc;
  border: 1px solid #eef1f6;
  border-radius: 6px;
  padding: 6px 10px;
  text-align: center;
}

.depr-overview-num {
  font-size: 16px;
  font-weight: 700;
  color: #303133;
  line-height: 1.2;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.depr-overview-num.assigned { color: #67c23a; }
.depr-overview-num.unassigned { color: #e6a23c; }
.depr-overview-num.money { color: #409eff; font-size: 14px; }

.depr-overview-label {
  font-size: 11px;
  color: #909399;
  margin-top: 2px;
}

.depr-legend {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 14px;
  margin-bottom: 8px;
  padding: 5px 12px;
  background: #fafbfc;
  border: 1px solid #eef1f6;
  border-radius: 6px;
}

.depr-legend-item {
  display: inline-flex;
  align-items: center;
  font-size: 12px;
  color: #606266;
}

.depr-legend-dot {
  display: inline-block;
  width: 9px;
  height: 9px;
  border-radius: 50%;
  margin-right: 5px;
}

.depr-legend-dot-none {
  background: #fff;
  border: 1.5px dashed #c0c4cc;
}

.depr-legend-days {
  color: #909399;
  font-size: 11px;
  margin-left: 4px;
}

.depr-calendar-grid {
  display: grid;
  grid-template-columns: repeat(7, 1fr);
  gap: 4px;
  margin-bottom: 10px;
}

.depr-weekday {
  text-align: center;
  font-weight: 600;
  padding: 4px;
  background: #f5f7fa;
  border-radius: 5px;
  font-size: 12px;
  color: #606266;
}

.depr-weekday.weekend-head {
  color: #f56c6c;
  background: #fef0f0;
}

.depr-day {
  min-height: 48px;
  border: 1px solid #e8ecf2;
  border-radius: 6px;
  padding: 3px;
  background: #fff;
  transition: all 0.18s ease;
}

.depr-day.empty {
  background: transparent;
  border-color: transparent;
}

.depr-day.weekend {
  background: #fafafa;
}

.depr-day.today {
  border: 1.5px solid #409eff;
  box-shadow: 0 0 0 2px rgba(64, 158, 255, 0.12);
}

.day-inner {
  height: 100%;
  padding: 1px;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.day-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.day-num {
  font-weight: 600;
  font-size: 12px;
  color: #303133;
}

.today-badge {
  font-size: 9px;
  color: #409eff;
  background: #ecf5ff;
  border-radius: 3px;
  padding: 0 4px;
}

.day-proj {
  display: block;
  margin-top: auto;
  font-size: 10px;
  line-height: 1.3;
  padding: 1px 4px;
  border-radius: 4px;
  border: 1px solid transparent;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  text-align: center;
}

.day-proj.proj-unassigned {
  color: #c0c4cc;
  border: 1px dashed #dcdfe6;
  background: #fafafa;
}

.depr-bottom {
  display: flex;
  gap: 10px;
  align-items: stretch;
}

.depr-summary {
  flex: 1.1;
  min-width: 0;
  padding: 10px 12px;
  background: #f7f9fc;
  border: 1px solid #eef1f6;
  border-radius: 6px;
}

.depr-summary h4,
.depr-formula h4 {
  margin: 0 0 8px 0;
  color: #303133;
  font-size: 13px;
}

.depr-total {
  margin-top: 8px;
  text-align: right;
  font-size: 13px;
  color: #303133;
}

.depr-money {
  white-space: nowrap;
  color: #409eff;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.depr-empty {
  padding: 16px;
}

.depr-formula {
  flex: 1;
  min-width: 0;
  padding: 10px 12px;
  background: #f0f7ff;
  border-radius: 6px;
  border: 1px solid #d0e4ff;
}

.depr-formula :deep(.el-descriptions) {
  width: 100%;
}

.formula-text {
  font-size: 12px;
  color: #606266;
  font-family: 'JetBrains Mono', 'Courier New', monospace;
  font-weight: 600;
}
</style>
