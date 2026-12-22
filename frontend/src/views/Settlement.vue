<template>
  <div class="settlement-page">
    <!-- 顶部：项目 / 填报日期 / 计费方式提示 / 生成结算单 -->
    <div class="toolbar">
      <div class="tb-row">
        <div class="tb-field">
          <span class="tb-label">{{ $t('项目') }}</span>
          <el-select
            v-model="selectedProject"
            :placeholder="$t('请选择项目')"
            clearable
            style="width: 220px"
            @change="onProjectChange"
            filterable
          >
            <el-option
              v-for="p in projectList"
              :key="p.id"
              :label="p.project_name"
              :value="p.id"
            />
          </el-select>
        </div>

        <div class="tb-field">
          <span class="tb-label">{{ $t('填报日期') }}</span>
          <el-popover
            trigger="click"
            :width="320"
            placement="bottom-start"
            :visible="showPicker"
            @hide="showPicker = false"
          >
            <template #reference>
              <el-input
                v-model="selectedDate"
                :placeholder="$t('选择日期')"
                style="width: 168px"
                readonly
                @click="showPicker = true"
              >
                <template #prefix>
                  <el-icon><Calendar /></el-icon>
                </template>
              </el-input>
            </template>
            <div class="popover-calendar">
              <div class="calendar-nav">
                <span class="calendar-month-label">{{ calendarYearMonth }}</span>
                <div class="calendar-nav-btns">
                  <el-button size="small" text @click="prevMonth">{{ $t('上个月') }}</el-button>
                  <el-button size="small" text @click="selectThisMonth">{{ $t('本月') }}</el-button>
                  <el-button size="small" text @click="nextMonth">{{ $t('下个月') }}</el-button>
                </div>
              </div>
              <div class="calendar-progress">
                <div class="progress-track">
                  <div class="progress-fill" :style="{ width: monthFillPercent + '%' }"></div>
                </div>
                <span class="progress-text">{{ $t('已填 {n}/{total} 天', { n: monthFilledDays, total: monthWorkDays }) }}</span>
              </div>
              <el-calendar v-model="calendarValue" class="settlement-calendar">
                <template #header>
                  <div style="height:0;overflow:hidden"></div>
                </template>
                <template #date-cell="{ data }">
                  <div
                    class="calendar-day"
                    :class="{
                      'is-selected': data.day === selectedDate,
                      'is-today': data.day === todayStr,
                      'is-disabled': isFutureOrBeforeStart(data.day)
                    }"
                    @click="onDayClick(data.day)"
                  >
                    <div class="day-number">{{ data.day.split('-').slice(2).join('') }}</div>
                    <div class="dot-container">
                      <span
                        v-if="dayState(data.day)"
                        class="dot"
                        :class="dayState(data.day)"
                        :title="dayStateTitle(data.day)"
                      ></span>
                    </div>
                  </div>
                </template>
              </el-calendar>
              <div class="calendar-legend">
                <span><i class="dot green"></i>{{ $t('已提交') }}</span>
                <span><i class="dot orange"></i>{{ $t('部分提交') }}</span>
                <span><i class="dot red"></i>{{ $t('未填报') }}</span>
              </div>
            </div>
          </el-popover>
        </div>

        <!-- 计费方式提示：起步价计时额外显示项目开始日的「日」作为起步价起点 -->
        <div v-if="selectedProject" class="tb-pricing">
          <el-tag size="small" effect="light" round :type="rentalMode === 'time' ? 'warning' : 'success'">
            {{ $t('计费方式') }}：{{ pricingModeLabel }}
          </el-tag>
          <span class="pricing-detail num">{{ pricingDetailText }}</span>
          <span v-if="monthlySettleDay" class="settle-anchor">
            <el-icon><AlarmClock /></el-icon>
            {{ $t('起步价起点：{d} 日', { d: monthlySettleDay }) }}
            <el-tooltip placement="top" :content="anchorHelpText">
              <el-icon class="anchor-help"><QuestionFilled /></el-icon>
            </el-tooltip>
          </span>
        </div>

        <!-- 右上角：生成结算单（先弹期间选择弹窗） -->
        <el-button
          class="generate-btn"
          type="danger"
          :disabled="!selectedProject"
          @click="openPeriodDialog"
        >
          <el-icon><Document /></el-icon>{{ $t('生成结算单') }}
        </el-button>
      </div>
    </div>

    <!-- 三表格：左 当日填报 / 中 当日产值 / 右 月度项目产值 -->
    <div class="tri-container">
      <!-- 左侧：当日填报 -->
      <div class="panel tri-left" :class="{ 'is-compact': compact }">
        <div class="panel-head">
          <span class="panel-title"><el-icon class="panel-icon"><Tickets /></el-icon>{{ $t('当日填报') }}</span>
          <span class="date-chip num">{{ selectedDate || $t('未选择日期') }}</span>
          <el-tag v-if="selectedDate" size="small" effect="light" round :type="daySubmitted ? 'success' : 'info'">
            {{ daySubmitted ? $t('已提交') : $t('未提交') }}
          </el-tag>
          <span class="panel-sub">{{ $t('当日合计：') }}<b class="num">{{ dayUsageText }}</b></span>
        </div>
        <div class="table-wrap">
          <el-table border
            :data="pagedEquipmentList"
            v-loading="loading"
            stripe
            class="fixed-row-table"
            height="100%"
          >
            <el-table-column prop="equipment_code" :label="$t('设备编号')" :width="compact ? 84 : 100" />
            <el-table-column prop="model" :label="$t('型号')" :min-width="compact ? 92 : 120" show-overflow-tooltip />
            <el-table-column :label="$t('状态')" :width="compact ? 70 : 76">
              <template #default="{ row }">
                <el-select v-model="row.settlement_status" size="small" style="width: 100%" @change="onStatusChange(row)">
                  <el-option v-for="s in statusOptions" :key="s.value" :label="statusLabel(s.value)" :value="s.value" />
                </el-select>
              </template>
            </el-table-column>
            <el-table-column :label="workLabel" :width="workWidth">
              <template #default="{ row }">
                <template v-if="!isWorkingStatus(row.settlement_status)">
                  <span style="color: #909399; font-size: 12px;">{{ statusLabel(row.settlement_status) }}</span>
                </template>
                <template v-else-if="rentalMode === 'time'">
                  <el-input-number
                    v-model="row.work_hours"
                    :min="0"
                    :max="24"
                    :precision="2"
                    :step="0.5"
                    size="small"
                    controls-position="right"
                    :style="{ width: compact ? '56px' : '58px' }"
                  />
                  <span style="margin-left: 4px; font-size: 12px; color: #909399;">h</span>
                </template>
                <template v-else>
                  <el-input-number
                    v-model="row.work_quantity"
                    :min="0"
                    :precision="2"
                    :step="1"
                    size="small"
                    controls-position="right"
                    :style="{ width: compact ? '64px' : '100px' }"
                  />
                  <span style="margin-left: 4px; font-size: 12px; color: #909399;">{{ workUnit }}</span>
                </template>
              </template>
            </el-table-column>
            <el-table-column :label="$t('备注')" :min-width="compact ? 66 : 110">
              <template #default="{ row }">
                <el-input v-model="row.remarks" size="small" :placeholder="$t('备注')" clearable />
              </template>
            </el-table-column>
          </el-table>
        </div>
        <div class="bottom-bar">
          <span class="page-total">{{ $t('共 {n} 条', { n: equipmentList.length }) }}</span>
          <el-pagination
            size="small"
            :current-page="topPage"
            :page-size="pageSize"
            :total="equipmentList.length"
            layout="prev, pager, next"
            @current-change="topPage = $event"
          />
          <el-button
            type="primary"
            @click="handleSubmit"
            :disabled="!equipmentList.length || !selectedProject || !selectedDate"
          >
            <el-icon><Check /></el-icon>{{ $t('提交结算') }}
          </el-button>
        </div>
      </div>

      <!-- 中间：当日产值（提交后生成，仅已提交记录计入合计） -->
      <div class="panel tri-mid">
        <div class="panel-head">
          <span class="panel-title"><el-icon class="panel-icon is-amber"><Coin /></el-icon>{{ $t('当日产值') }}</span>
          <span class="date-chip num">{{ selectedDate || $t('未选择日期') }}</span>
        </div>
        <div class="table-wrap">
          <el-table border
            :data="daySummary.data"
            v-loading="dayLoading"
            stripe
            class="fixed-row-table"
            height="100%"
            :empty-text="$t('提交当日工作后生成当日产值')"
          >
            <el-table-column prop="equipment_code" :label="$t('设备编号')" min-width="80" align="center" />
            <el-table-column :label="$t('当日用量')" min-width="72" align="center">
              <template #default="{ row }">
                <template v-if="isWorkingStatus(row.equipment_status)">{{ usageText(row.work_hours, row.work_quantity) }}</template>
                <span v-else class="muted-text">{{ statusLabel(row.equipment_status) }}</span>
              </template>
            </el-table-column>
            <el-table-column :label="$t('产值 (Rp)')" min-width="96" align="center">
              <template #default="{ row }">
                <span v-if="Number(row.submitted) === 1" class="amount-text">{{ formatAmount(row.amount) }}</span>
                <span v-else class="muted-text">{{ $t('未提交') }}</span>
              </template>
            </el-table-column>
          </el-table>
        </div>
        <div class="right-bottom-bar">
          <div class="total-label">
            {{ $t('总金额：') }}
            <span class="total-value num">{{ formatAmount(daySummary.grand_total) }}</span>
          </div>
          <span class="page-total">{{ $t('共 {n} 条', { n: daySummary.data.length }) }}</span>
        </div>
      </div>

      <!-- 右侧：月度项目产值（默认当月，可切换前面月份） -->
      <div class="panel tri-right">
        <div class="panel-head">
          <span class="panel-title"><el-icon class="panel-icon is-green"><TrendCharts /></el-icon>{{ $t('月度项目产值') }}</span>
          <div class="month-switch">
            <el-button size="small" text :icon="ArrowLeft" @click="prevViewMonth" />
            <span class="month-switch-label num">{{ viewMonth }}</span>
            <el-button size="small" text :icon="ArrowRight" :disabled="!canNextMonth" @click="nextViewMonth" />
          </div>
        </div>
        <div class="table-wrap">
          <el-table
            :data="monthSummary.data"
            v-loading="monthLoading"
            stripe
            border
            class="fixed-row-table"
            height="100%"
            :empty-text="$t('暂无数据')"
          >
            <el-table-column prop="equipment_code" :label="$t('设备编号')" min-width="78" align="center" />
            <el-table-column :label="$t('当月用量')" min-width="74" align="center">
              <template #default="{ row }">{{ usageText(row.total_hours, row.total_quantity) }}</template>
            </el-table-column>
            <el-table-column :label="$t('填报天数')" min-width="68" align="center">
              <template #default="{ row }">{{ row.days_count }}</template>
            </el-table-column>
            <el-table-column :label="$t('产值 (Rp)')" min-width="92" align="center">
              <template #default="{ row }">
                <span class="amount-text">{{ formatAmount(row.total_amount) }}</span>
              </template>
            </el-table-column>
          </el-table>
        </div>
        <div class="right-bottom-bar">
          <div class="total-label">
            {{ $t('总金额：') }}
            <span class="total-value num">{{ formatAmount(monthSummary.grand_total) }}</span>
          </div>
          <span class="page-total">{{ $t('共 {n} 条', { n: monthSummary.data.length }) }}</span>
        </div>
      </div>
    </div>

    <!-- 生成结算单前先选定结算期间 -->
    <el-dialog
      v-model="periodVisible"
      :title="$t('选择结算期间')"
      width="540px"
      :close-on-click-modal="false"
      class="period-dialog"
    >
      <div class="period-quick">
        <el-button size="small" :disabled="!pending.start_date" @click="applyPendingRange">{{ $t('未结算区间') }}</el-button>
        <el-button size="small" @click="applyThisMonth">{{ $t('本月') }}</el-button>
        <el-button size="small" @click="applyLastMonth">{{ $t('上月') }}</el-button>
      </div>
      <div class="period-fields">
        <div class="tb-field">
          <span class="tb-label">{{ $t('开始日期') }}</span>
          <el-date-picker
            v-model="periodForm.start"
            type="date"
            value-format="YYYY-MM-DD"
            :clearable="false"
            :disabled-date="disableFutureDate"
            style="width: 160px"
          />
        </div>
        <div class="tb-field">
          <span class="tb-label">{{ $t('结束日期') }}</span>
          <el-date-picker
            v-model="periodForm.end"
            type="date"
            value-format="YYYY-MM-DD"
            :clearable="false"
            :disabled-date="disableFutureDate"
            style="width: 160px"
          />
        </div>
      </div>
      <div class="period-dialog-hint">
        <span v-if="periodDialogDays > 0" class="period-hint num">
          {{ periodForm.start }} ~ {{ periodForm.end }} · {{ $t('共 {n} 天', { n: periodDialogDays }) }}
        </span>
        <span v-else class="period-warn">{{ $t('开始日期不能晚于结束日期') }}</span>
        <span v-if="lastSettledEnd" class="period-hint">{{ $t('上次结算至 {date}', { date: lastSettledEnd }) }}</span>
        <span v-if="monthlySettleDay" class="period-hint settle-anchor">
          <el-icon><AlarmClock /></el-icon>{{ $t('起步价起点：{d} 日', { d: monthlySettleDay }) }}
          <el-tooltip placement="top" :content="anchorHelpText">
            <el-icon class="anchor-help"><QuestionFilled /></el-icon>
          </el-tooltip>
        </span>
      </div>
      <template #footer>
        <el-button @click="periodVisible = false">{{ $t('关闭') }}</el-button>
        <el-button type="danger" :disabled="periodDialogDays <= 0" @click="confirmPeriod">
          <el-icon><Document /></el-icon>{{ $t('生成结算单') }}
        </el-button>
      </template>
    </el-dialog>

    <!-- 结算单预览对话框 -->
    <el-dialog
      v-model="previewVisible"
      :title="previewTitle"
      width="95%"
      top="3vh"
      :close-on-click-modal="false"
      destroy-on-close
      class="settlement-preview-dialog"
    >
      <!-- 结算单头部信息 -->
      <div class="preview-header">
        <div class="preview-row">
          <div class="preview-field">
            <label>{{ $t('承租单位：') }}</label>
            <el-input v-model="previewForm.customer" style="width: 300px" :placeholder="$t('输入承租单位名称')" />
          </div>
          <div class="preview-field">
            <label>{{ $t('币种：') }}</label>
            <el-select v-model="previewForm.currency" style="width: 140px">
              <el-option label="Rupiah" value="Rupiah" />
              <el-option label="USD" value="USD" />
              <el-option label="CNY" value="CNY" />
            </el-select>
          </div>
          <div class="preview-field">
            <label>{{ $t('日期：') }}</label>
            <el-date-picker v-model="previewForm.date" type="date" value-format="YYYY-MM-DD" style="width: 160px" />
          </div>
          <div class="preview-field">
            <label>{{ $t('结算期间：') }}</label>
            <span class="period-badge num">{{ previewForm.period_start }} ~ {{ previewForm.period_end }}</span>
            <span class="period-days">（{{ $t('共 {n} 天', { n: previewPeriodDays }) }}）</span>
          </div>
        </div>
        <div class="preview-row">
          <div class="preview-field">
            <label>{{ $t('税率 (PPN)：') }}</label>
            <el-input-number v-model="previewForm.ppnRate" :min="0" :max="100" :step="1" :precision="0" style="width: 100px" />
            <span style="margin-left: 4px;">%</span>
          </div>
          <div class="preview-field">
            <label>{{ $t('税率 (PPH)：') }}</label>
            <el-input-number v-model="previewForm.pphRate" :min="0" :max="100" :step="1" :precision="0" style="width: 100px" />
            <span style="margin-left: 4px;">%</span>
          </div>
        </div>
      </div>

      <!-- 结算单表格 -->
      <el-table stripe
        :data="previewTableData"
        border
        class="preview-table"
        height="400"
        :header-cell-style="{ background: '#f5f7fa', color: '#606266', fontWeight: '600', textAlign: 'center' }"
        :cell-style="{ textAlign: 'center' }"
      >
        <el-table-column :label="$t('序号 No')" width="80" align="center">
          <template #default="{ row, $index }">
            <span v-if="row.type !== 'equipment'"></span>
            <span v-else>{{ $index + 1 }}</span>
          </template>
        </el-table-column>
        <el-table-column :label="$t('设备名称 Unit Name')" width="150" show-overflow-tooltip>
          <template #default="{ row }">
            <template v-if="row.type === 'header' || row.type === 'total'">
              <span :style="row.type === 'total' ? 'font-weight: 700;' : ''">{{ row.unit_name }}</span>
            </template>
            <el-input v-else v-model="row.unit_name" size="small" />
          </template>
        </el-table-column>
        <el-table-column :label="$t('型号 Type')" width="120">
          <template #default="{ row }">
            <template v-if="row.type === 'header' || row.type === 'total'">
              <span :style="row.type === 'total' ? 'font-weight: 700;' : ''">{{ row.type_text }}</span>
            </template>
            <el-input v-else v-model="row.type_text" size="small" />
          </template>
        </el-table-column>
        <el-table-column :label="$t('数量 Qty')" width="70" align="center">
          <template #default="{ row }">
            <template v-if="row.type === 'header' || row.type === 'total'">
              <span :style="row.type === 'total' ? 'font-weight: 700;' : ''">{{ row.qty }}</span>
            </template>
            <el-input-number v-else v-model="row.qty" :min="0" size="small" controls-position="right" style="width: 60px" />
          </template>
        </el-table-column>
        <el-table-column :label="$t('租赁时期 Period')" width="140" show-overflow-tooltip>
          <template #default="{ row }">
            <template v-if="row.type === 'header' || row.type === 'total'">
              <span :style="row.type === 'total' ? 'font-weight: 700;' : ''">{{ row.period }}</span>
            </template>
            <el-input v-else v-model="row.period" size="small" />
          </template>
        </el-table-column>
        <el-table-column :label="unitPriceLabel" width="180" align="right">
          <template #default="{ row }">
            <template v-if="row.type === 'header' || row.type === 'total'">
              <span :style="row.type === 'total' ? 'font-weight: 700;' : ''">{{ row.unit_price }}</span>
            </template>
            <span v-else style="font-size: 12px; color: #606266; text-align: center; display: block;">{{ row.unit_price }}</span>
          </template>
        </el-table-column>
        <el-table-column :label="totalUsageLabel" width="130" align="right">
          <template #default="{ row }">
            <template v-if="row.type === 'header' || row.type === 'total'">
              <span :style="row.type === 'total' ? 'font-weight: 700;' : ''">{{ row.total_usage }}</span>
            </template>
            <el-input-number v-else v-model="row.total_usage" :min="0" :precision="2" size="small" controls-position="right" style="width: 110px" @change="recalcRow(row)" />
          </template>
        </el-table-column>
        <el-table-column :label="$t('金额 Amount')" width="140" align="right">
          <template #default="{ row }">
            <template v-if="row.type === 'sub'">
              <span style="font-weight: 700;">{{ formatNumber(row.amount) }}</span>
            </template>
            <template v-else-if="row.type === 'header' || row.type === 'total' || row.type === 'grand'">
              <!-- PPN / PPH / Total Amount 三行不显示金额 -->
              <span></span>
            </template>
            <span v-else style="font-size: 13px; color: #303133; text-align: center; display: block;">{{ formatNumber(row.amount) }}</span>
          </template>
        </el-table-column>
        <el-table-column :label="$t('小计 Sub-Total')" width="150" align="right">
          <template #default="{ row }">
            <template v-if="row.type === 'sub' || row.type === 'grand'">
              <span :class="{ 'sub-total-text': row.type === 'sub', 'grand-total-text': row.type === 'grand' }">
                {{ formatNumber(row.sub_total) }}
              </span>
            </template>
            <el-input-number v-else-if="row.type === 'equipment'" v-model="row.sub_total" :min="0" :precision="2" size="small" controls-position="right" style="width: 130px" @change="recalcTotals" />
            <span v-else style="font-size: 13px; color: #303133; text-align: center; display: block;">{{ formatNumber(row.sub_total) }}</span>
          </template>
        </el-table-column>
      </el-table>

      <!-- 预览操作按钮 -->
      <div class="preview-actions">
        <span class="export-hint">
          {{ $t('导出包含「结算单」与「逐日明细」两个工作表') }} · {{ $t('导出即结算，未结算起点自动推进') }}
        </span>
        <el-button @click="previewVisible = false">{{ $t('关闭') }}</el-button>
        <el-button type="success" @click="exportToExcel">
          <el-icon><Download /></el-icon>{{ $t('导出 Excel') }}
        </el-button>
      </div>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { useI18n } from 'vue-i18n'
const { t } = useI18n()
import { ref, computed, onMounted, onBeforeUnmount, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { formatMoneyShort } from '../utils/money'
import { Check, Calendar, Document, Download, Tickets, TrendCharts, Coin, AlarmClock, ArrowLeft, ArrowRight, QuestionFilled } from '@element-plus/icons-vue'
import dayjs from 'dayjs'
import { settlementApi, dictApi } from '../api'
import { dictText } from '../utils/dictText'

const projectList = ref<any[]>([])
const selectedProject = ref<number | null>(null)
const selectedDate = ref<string | null>(null)
const equipmentList = ref<any[]>([])
const loading = ref(false)
const rentalMode = ref<string>('time')
const submittedDates = ref<string[]>([])
const calendarValue = ref(new Date())
const showPicker = ref(false)

// 当月每日填报状态：date -> { records, submitted, work_hours, work_quantity }
const monthStatus = ref<Record<string, any>>({})
// 未结算周期汇总（也是结算单数据源）：金额按整段总量一次性计价
const rangeSummary = ref<any>({ rows: [], monthly: [], grand_total: 0, total_hours: 0, total_quantity: 0 })
const rangeLoading = ref(false)
// 未结算区间信息（起点 / 未结算天数 / 上次结算截止日）
const pending = ref<any>({
  start_date: null,
  end_date: dayjs().format('YYYY-MM-DD'),
  unsettled_days: 0,
  last_settled_end: null,
  first_record_date: null,
  report_count: 0,
  has_data: false,
  settled_up: false
})
// 预览时一并导出的逐日明细
const previewDaily = ref<any[]>([])

// 项目计价信息
const projectPricing = ref({
  base_hours: 200,
  base_price: 0,
  overtime_rate: 0,
  unit_price: 0
})
// 项目开始日期（起步价计时：开始日的「日」为起步价起点）
const projectStartDate = ref<string | null>(null)

// 当日产值（提交后生成，仅已提交记录计入合计）
const daySummary = ref<any>({ data: [], grand_total: 0 })
const dayLoading = ref(false)

// 月度项目产值（右表，默认当月，可切换前面月份）
const monthSummary = ref<any>({ data: [], grand_total: 0 })
const monthLoading = ref(false)
const viewMonth = ref<string>(dayjs().format('YYYY-MM'))

// 结算期间选择弹窗（生成结算单前先弹出）
const periodVisible = ref(false)
const periodForm = ref({ start: '', end: '' })

// 分页
const pageSize = 15
const topPage = ref(1)

const todayStr = computed(() => dayjs().format('YYYY-MM-DD'))

const monthStart = computed(() => {
  return dayjs(calendarValue.value).startOf('month').format('YYYY-MM-DD')
})

const calendarYearMonth = computed(() => {
  const y = dayjs(calendarValue.value).year()
  const m = dayjs(calendarValue.value).month() + 1
  return t('{y}年{m}月', { y, m })
})

// ---------- 结算区间（起点自动取未结算最早一天；生成前在弹窗选定期间） ----------
const periodStart = computed<string | null>(() => pending.value.start_date || null)
const lastSettledEnd = computed<string | null>(() => pending.value.last_settled_end || null)

// 计费方式提示：起步价计时 / 按吨 / 按方 + 计价明细
const pricingModeLabel = computed(() => {
  if (rentalMode.value === 'ton') return t('按吨计费')
  if (rentalMode.value === 'square') return t('按方计费')
  return t('起步价计时')
})

const pricingDetailText = computed(() => {
  const p = projectPricing.value
  if (rentalMode.value === 'time') {
    return t('起步 {price}/{hours}h · 超时 {rate}/h', { price: p.base_price, hours: p.base_hours, rate: p.overtime_rate })
  }
  return t('单价 {price}/{unit}', { price: p.unit_price, unit: workUnit.value })
})

// 起步价计时：取项目开始日期的「日」作为起步价起点（每个结算月的起始日）
const monthlySettleDay = computed(() => {
  if (rentalMode.value !== 'time' || !projectStartDate.value) return null
  return dayjs(projectStartDate.value).date()
})

// 问号提示：起步价起点设定为项目开始时间
const anchorHelpText = computed(() => t('起步价起点设定为项目开始时间（{date}），取开始日期的「日」作为每个结算月的起始日。', { date: projectStartDate.value || '-' }))

// 右表月份切换：不可超过当月
const canNextMonth = computed(() => viewMonth.value < dayjs().format('YYYY-MM'))

// 期间弹窗天数（开始晚于结束视为无效）
const periodDialogDays = computed(() => {
  const { start, end } = periodForm.value
  if (!start || !end || start > end) return 0
  return dayjs(end).diff(dayjs(start), 'day') + 1
})

// 用量展示（工时或工作量，随项目租赁模式）
const usageText = (hours: any, qty: any) =>
  rentalMode.value === 'time'
    ? `${(Number(hours) || 0).toFixed(2)} h`
    : `${(Number(qty) || 0).toFixed(2)} ${workUnit.value}`

// 当月填报进度：未来日期不计入分母
const monthWorkDays = computed(() => {
  const base = dayjs(calendarValue.value)
  const isCurMonth = base.format('YYYY-MM') === dayjs().format('YYYY-MM')
  return isCurMonth ? dayjs().date() : base.daysInMonth()
})

const monthFilledDays = computed(() => {
  const prefix = dayjs(calendarValue.value).format('YYYY-MM')
  return Object.keys(monthStatus.value).filter(d => d.startsWith(prefix) && d <= todayStr.value).length
})

const monthFillPercent = computed(() => {
  const total = monthWorkDays.value || 1
  return Math.min(100, Math.round((monthFilledDays.value / total) * 100))
})

const unitPriceLabel = computed(() => {
  if (rentalMode.value === 'time') return t('租赁单价/h') + '\nRents/h'
  if (rentalMode.value === 'ton') return t('租赁单价/吨') + '\nRents/ton'
  if (rentalMode.value === 'square') return t('租赁单价/方') + '\nRents/m³'
  return t('租赁单价') + '\nRents'
})

const totalUsageLabel = computed(() => {
  if (rentalMode.value === 'time') return t('总使用工时') + '\nTotal Usage h'
  if (rentalMode.value === 'ton') return t('总使用量') + '\nTotal Usage ton'
  if (rentalMode.value === 'square') return t('总使用量') + '\nTotal Usage m³'
  return t('总使用量') + '\nTotal Usage'
})

const workLabel = computed(() => {
  if (rentalMode.value === 'time') return t('工作小时数（列头）')
  if (rentalMode.value === 'ton') return t('工作量（吨）')
  if (rentalMode.value === 'square') return t('工作量（方）')
  return t('工作量')
})

// 笔记本宽度的三栏并排区间（1281~1440px 且非矮屏）：收紧左表列宽，避免备注列被裁切
const compact = ref(false)
const syncCompact = () => {
  compact.value = window.innerWidth > 1280 && window.innerWidth <= 1440 && window.innerHeight > 640
}

const workWidth = computed(() => {
  if (rentalMode.value === 'time') return compact.value ? 76 : 88
  return compact.value ? 88 : 150
})

const workUnit = computed(() => {
  if (rentalMode.value === 'time') return 'h'
  if (rentalMode.value === 'ton') return t('吨')
  if (rentalMode.value === 'square') return t('方')
  return ''
})

// 当日 / 本月用量合计与填报状态
const dayUsageText = computed(() => {
  const sum = equipmentList.value.reduce((acc: number, row: any) => {
    if (!isWorkingStatus(row.settlement_status)) return acc
    return acc + (rentalMode.value === 'time' ? Number(row.work_hours) || 0 : Number(row.work_quantity) || 0)
  }, 0)
  return rentalMode.value === 'time' ? `${sum.toFixed(2)} h` : `${sum.toFixed(2)} ${workUnit.value}`
})

const daySubmitted = computed(
  () => equipmentList.value.length > 0 && equipmentList.value.every((row: any) => Number(row.submitted) === 1)
)

// 日历格子状态：绿=当日全部提交，橙=有记录未全提交，红=应填未填
// 日历会渲染相邻月份的日期，非当前月与未来日期不显示填报状态
const dayState = (day: string) => {
  if (day < monthStart.value || day > todayStr.value) return ''
  const st = monthStatus.value[day]
  if (st && Number(st.records) > 0) {
    return Number(st.submitted) >= Number(st.records) ? 'green' : 'orange'
  }
  if (submittedDates.value.includes(day)) return 'green'
  return 'red'
}

const dayStateTitle = (day: string) => {
  const st = monthStatus.value[day]
  if (st && Number(st.records) > 0) return t('{n} 台设备，已提交 {m} 台', { n: st.records, m: st.submitted })
  return dayState(day) === 'red' ? t('未填报') : ''
}

const isFutureOrBeforeStart = (day: string) => dayjs(day).isAfter(dayjs(), 'day') || day < monthStart.value

// 期间弹窗：不可选未来日期
const disableFutureDate = (d: Date) => dayjs(d).isAfter(dayjs(), 'day')

// 生成结算单：先弹出期间选择，默认未结算起点 ~ 今天
const openPeriodDialog = () => {
  if (!selectedProject.value) {
    ElMessage.warning(t('请先选择项目'))
    return
  }
  periodForm.value = {
    start: periodStart.value || dayjs().startOf('month').format('YYYY-MM-DD'),
    end: todayStr.value
  }
  periodVisible.value = true
}

const applyPendingRange = () => {
  if (!pending.value.start_date) return
  periodForm.value = { start: pending.value.start_date, end: todayStr.value }
}

const applyThisMonth = () => {
  periodForm.value = { start: dayjs().startOf('month').format('YYYY-MM-DD'), end: todayStr.value }
}

const applyLastMonth = () => {
  const last = dayjs().subtract(1, 'month')
  periodForm.value = { start: last.startOf('month').format('YYYY-MM-DD'), end: last.endOf('month').format('YYYY-MM-DD') }
}

const confirmPeriod = () => {
  const { start, end } = periodForm.value
  if (!start || !end || start > end) {
    ElMessage.warning(t('开始日期不能晚于结束日期'))
    return
  }
  periodVisible.value = false
  generateReport(start, end)
}

// 未结算区间：起点由后端按「上一张结算单截止日次日」推导，从未结算过则取项目最早填报日
const loadPendingPeriod = async () => {
  if (!selectedProject.value) {
    pending.value = {
      start_date: null,
      end_date: dayjs().format('YYYY-MM-DD'),
      unsettled_days: 0,
      last_settled_end: null,
      first_record_date: null,
      report_count: 0,
      has_data: false,
      settled_up: false
    }
    return
  }
  try {
    const res: any = await settlementApi.getPendingPeriod({ project_id: selectedProject.value })
    pending.value = { ...pending.value, ...(res.data || {}) }
    if (pending.value.settled_up) {
      ElMessage.info(t('已结算至 {date}，暂无未结算数据', { date: pending.value.last_settled_end || '-' }))
    }
  } catch (err) {
    console.error('获取未结算区间失败', err)
  }
}

const pagedEquipmentList = computed(() => {
  const start = (topPage.value - 1) * pageSize
  return equipmentList.value.slice(start, start + pageSize)
})

const formatAmount = (amount: number) => {
  if (!amount || amount === 0) return 'Rp 0'
  return `Rp ${formatMoneyShort(amount)}`
}

const onDayClick = (day: string) => {
  if (dayjs(day).isAfter(dayjs(), 'day')) return
  selectedDate.value = day
  showPicker.value = false
  topPage.value = 1
  if (selectedProject.value) {
    loadEquipment()
    loadMonthStatus()
    loadDaySummary()
  }
}

// ---------- 设备状态：与「系统管理 → 字典管理」的设备状态完全一致 ----------
const DEFAULT_STATUSES = ['闲置中', '使用正常', '故障维修', '维修待件', '报废']
const dictStatusOptions = ref<{ value: string; label: string }[]>([])

// 选项、顺序、名称全部以字典为准（字典停用的状态不出现）
const statusOptions = computed(() =>
  dictStatusOptions.value.length
    ? dictStatusOptions.value
    : DEFAULT_STATUSES.map(v => ({ value: v, label: v }))
)

async function loadDictOptions() {
  try {
    const res: any = await dictApi.getOptions()
    const list = res.data?.equipment_status || []
    if (list.length) dictStatusOptions.value = list.map((i: any) => ({ value: i.value, label: i.label }))
  } catch (e) {
    console.error('加载字典选项失败:', e)
  }
}

// 显示字典里的名称，字典里没有的历史值（如 normal / maintenance）原样显示
const statusLabel = (status: string) => {
  if (!status) return status
  const item = statusOptions.value.find(o => o.value === status)
  return dictText(item ? item.label : status)
}

// 只有「使用正常」需要填工时/工作量，其它状态（含字典新增的状态）都不填
const isWorkingStatus = (status: string) => status === '使用正常'

const onStatusChange = (row: any) => {
  if (!isWorkingStatus(row.settlement_status)) {
    row.work_hours = 0
    row.work_quantity = 0
  }
}

const prevMonth = () => {
  calendarValue.value = dayjs(calendarValue.value).subtract(1, 'month').toDate()
  if (selectedProject.value) {
    loadMonthStatus()
  }
}

const selectThisMonth = () => {
  calendarValue.value = new Date()
  selectedDate.value = todayStr.value
  topPage.value = 1
  if (selectedProject.value) {
    loadEquipment()
    loadMonthStatus()
    loadDaySummary()
  }
}

const nextMonth = () => {
  calendarValue.value = dayjs(calendarValue.value).add(1, 'month').toDate()
  if (selectedProject.value) {
    loadMonthStatus()
  }
}

const loadProjects = async () => {
  try {
    const res: any = await settlementApi.getProjects()
    projectList.value = res.data || []
    return true
  } catch (e) {
    ElMessage.error(t('加载项目列表失败'))
    return false
  }
}

const onProjectChange = async () => {
  // 切换项目后默认定位到当天
  selectedDate.value = todayStr.value
  equipmentList.value = []
  submittedDates.value = []
  calendarValue.value = new Date()
  topPage.value = 1
  monthStatus.value = {}
  rangeSummary.value = { rows: [], monthly: [], grand_total: 0, total_hours: 0, total_quantity: 0 }
  daySummary.value = { data: [], grand_total: 0 }
  monthSummary.value = { data: [], grand_total: 0 }
  viewMonth.value = dayjs().format('YYYY-MM')
  projectStartDate.value = null
  pending.value = {
    start_date: null,
    end_date: dayjs().format('YYYY-MM-DD'),
    unsettled_days: 0,
    last_settled_end: null,
    first_record_date: null,
    report_count: 0,
    has_data: false,
    settled_up: false
  }

  if (!selectedProject.value) {
    selectedDate.value = null
    return
  }

  try {
    const res: any = await settlementApi.getProjectMode({ project_id: selectedProject.value })
    rentalMode.value = res.data?.rental_mode || 'time'
    projectStartDate.value = res.data?.start_date || null
    // 保存项目计价信息
    projectPricing.value = {
      base_hours: parseFloat(res.data?.base_hours) || 200,
      base_price: parseFloat(res.data?.base_price) || 0,
      overtime_rate: parseFloat(res.data?.overtime_rate) || 0,
      unit_price: parseFloat(res.data?.unit_price) || 0
    }
  } catch (e) {
    ElMessage.error(t('获取项目租赁模式失败'))
  }

  try {
    const res: any = await settlementApi.getSubmittedDates({ project_id: selectedProject.value })
    submittedDates.value = (res.data || []).map((d: any) => dayjs(d).format('YYYY-MM-DD'))
  } catch (e) {
    console.error('获取已填报日期失败', e)
  }

  // 租赁模式就绪后再加载当天设备 / 当日产值 / 月度产值
  loadEquipment()
  loadMonthStatus()
  loadDaySummary()
  loadMonthSummary()
  await loadPendingPeriod()
}

const loadEquipment = async () => {
  if (!selectedProject.value || !selectedDate.value) {
    ElMessage.warning(t('请选择项目和日期'))
    return
  }

  loading.value = true
  topPage.value = 1
  try {
    const res: any = await settlementApi.getEquipment({
      project_id: selectedProject.value,
      date: selectedDate.value
    })
    equipmentList.value = res.data || []
  } catch (e: any) {
    ElMessage.error(e.response?.data?.error || t('加载设备列表失败'))
    equipmentList.value = []
  } finally {
    loading.value = false
  }
}

// 当月每日填报状态（日历圆点 + 填报进度）
const loadMonthStatus = async () => {
  if (!selectedProject.value) {
    monthStatus.value = {}
    return
  }
  const y = dayjs(calendarValue.value).year()
  const m = dayjs(calendarValue.value).month() + 1
  try {
    const res: any = await settlementApi.getMonthStatus({ project_id: selectedProject.value, year: y, month: m })
    const map: Record<string, any> = {}
    for (const it of res.data || []) map[it.date] = it
    monthStatus.value = map
  } catch (err) {
    console.error('获取当月填报状态失败', err)
    monthStatus.value = {}
  }
}

// 当日产值：提交后按设备对当天计价（仅已提交记录计入合计）
const loadDaySummary = async () => {
  if (!selectedProject.value || !selectedDate.value) {
    daySummary.value = { data: [], grand_total: 0 }
    return
  }
  dayLoading.value = true
  try {
    const res: any = await settlementApi.getDaySummary({ project_id: selectedProject.value, date: selectedDate.value })
    daySummary.value = { data: res.data || [], grand_total: res.grand_total || 0 }
  } catch (err) {
    console.error('获取当日产值失败', err)
    daySummary.value = { data: [], grand_total: 0 }
  } finally {
    dayLoading.value = false
  }
}

// 月度项目产值：右表默认当月，可切换前面月份
const loadMonthSummary = async () => {
  if (!selectedProject.value) {
    monthSummary.value = { data: [], grand_total: 0 }
    return
  }
  monthLoading.value = true
  try {
    const [y, m] = viewMonth.value.split('-').map(Number)
    const res: any = await settlementApi.getMonthlySummary({ project_id: selectedProject.value, year: y, month: m })
    monthSummary.value = { data: res.data || [], grand_total: res.grand_total || 0 }
  } catch (err) {
    console.error('获取月度产值失败', err)
    monthSummary.value = { data: [], grand_total: 0 }
  } finally {
    monthLoading.value = false
  }
}

const prevViewMonth = () => {
  viewMonth.value = dayjs(viewMonth.value + '-01').subtract(1, 'month').format('YYYY-MM')
  loadMonthSummary()
}

const nextViewMonth = () => {
  if (!canNextMonth.value) return
  viewMonth.value = dayjs(viewMonth.value + '-01').add(1, 'month').format('YYYY-MM')
  loadMonthSummary()
}

const handleSubmit = async () => {
  if (equipmentList.value.length === 0) {
    ElMessage.warning(t('没有设备数据'))
    return
  }

  for (const eq of equipmentList.value) {
    if (eq.settlement_status === '使用正常') {
      if (rentalMode.value === 'time' && (!eq.work_hours || eq.work_hours <= 0)) {
        ElMessage.warning(`设备 ${eq.equipment_code} 请填写工作小时数（或设为维修状态）`)
        return
      }
      if (rentalMode.value === 'time' && Number(eq.work_hours) > 24) {
        ElMessage.warning(t('设备 {code} 每天工作小时数不能超过24小时', { code: eq.equipment_code }))
        return
      }
      if ((rentalMode.value === 'ton' || rentalMode.value === 'square') && (!eq.work_quantity || eq.work_quantity <= 0)) {
        ElMessage.warning(`设备 ${eq.equipment_code} 请填写工作量（或设为维修状态）`)
        return
      }
    }
  }

  await ElMessageBox.confirm(t('确认提交当天的结算数据？'), t('提示'), { type: 'warning' })

  try {
    const res: any = await settlementApi.submit({
      project_id: selectedProject.value,
      date: selectedDate.value,
      records: equipmentList.value
    })
    ElMessage.success(res.message || t('提交成功'))

    const res2: any = await settlementApi.getSubmittedDates({ project_id: selectedProject.value })
    submittedDates.value = (res2.data || []).map((d: any) => dayjs(d).format('YYYY-MM-DD'))

    // 提交后同步刷新：当日表格（submitted 标记）、日历状态、当日产值、月度产值、未结算天数
    await loadEquipment()
    loadMonthStatus()
    loadDaySummary()
    if (selectedDate.value && selectedDate.value.slice(0, 7) === viewMonth.value) loadMonthSummary()
    loadPendingPeriod()
  } catch (e: any) {
    ElMessage.error(e.response?.data?.error || t('提交失败'))
  }
}

// ============ 结算单预览 ============

const previewVisible = ref(false)
const previewTableData = ref<any[]>([])
const previewForm = ref({
  customer: '',
  currency: 'Rupiah',
  date: dayjs().format('YYYY-MM-DD'),
  period_start: dayjs().startOf('month').format('YYYY-MM-DD'),
  period_end: dayjs().format('YYYY-MM-DD'),
  ppnRate: 11,
  pphRate: 2
})

const previewTitle = computed(
  () => `${t('结算单预览')} · ${previewForm.value.period_start} ~ ${previewForm.value.period_end}`
)

const previewPeriodDays = computed(() => {
  const { period_start, period_end } = previewForm.value
  if (!period_start || !period_end) return 0
  return dayjs(period_end).diff(dayjs(period_start), 'day') + 1
})

// 获取当前选中的项目名称
const currentProjectName = computed(() => {
  const p = projectList.value.find(p => p.id === selectedProject.value)
  return p ? p.project_name : ''
})

function buildPreviewData() {
  const periodText = `${previewForm.value.period_start} ~ ${previewForm.value.period_end}`
  const pricing = projectPricing.value

  // 设备行数据：取区间汇总，金额已由后端按整段总量一次性套用项目计价公式
  const rows: any[] = (rangeSummary.value.rows || []).map((item: any) => {
    const totalUsage = rentalMode.value === 'time'
      ? (item.total_hours || 0)
      : (item.total_quantity || 0)
    const amount = Number(item.total_amount) || 0

    let unitPriceDisplay = ''
    if (rentalMode.value === 'time') {
      const baseHours = pricing.base_hours || 200
      unitPriceDisplay = `${pricing.base_price}/${baseHours}h, ${t('超时')}${pricing.overtime_rate}/h`
    } else {
      unitPriceDisplay = `${pricing.unit_price || 0}`
    }

    return {
      type: 'equipment',
      unit_name: item.equipment_code || '',
      type_text: item.model || '',
      qty: 1,
      period: periodText,
      unit_price: unitPriceDisplay,
      total_usage: totalUsage,
      amount: amount,
      sub_total: amount
    }
  })

  // 小计行
  const subTotal = rows.reduce((sum, r) => sum + r.sub_total, 0)
  rows.push({
    type: 'sub',
    unit_name: 'Sub Total',
    type_text: '',
    qty: '',
    period: '',
    unit_price: '',
    total_usage: '',
    amount: subTotal,
    sub_total: subTotal
  })

  // PPN 行
  const ppnAmount = subTotal * (previewForm.value.ppnRate / 100)
  rows.push({
    type: 'total',
    unit_name: `${previewForm.value.ppnRate}% PPN`,
    type_text: '',
    qty: '',
    period: '',
    unit_price: '',
    total_usage: '',
    amount: ppnAmount,
    sub_total: ppnAmount
  })

  // PPH 行
  const pphAmount = subTotal * (previewForm.value.pphRate / 100)
  rows.push({
    type: 'total',
    unit_name: `${previewForm.value.pphRate}% PPH`,
    type_text: '',
    qty: '',
    period: '',
    unit_price: '',
    total_usage: '',
    amount: pphAmount,
    sub_total: pphAmount
  })

  // Total Amount 行
  const totalAmount = subTotal + ppnAmount - pphAmount
  rows.push({
    type: 'grand',
    unit_name: 'Total Amount',
    type_text: '',
    qty: '',
    period: '',
    unit_price: '',
    total_usage: '',
    amount: totalAmount,
    sub_total: totalAmount
  })

  previewTableData.value = rows
}

function recalcRow(row: any) {
  const pricing = projectPricing.value
  const totalUsage = parseFloat(row.total_usage) || 0

  if (rentalMode.value === 'time') {
    const baseHours = pricing.base_hours || 200
    const basePrice = pricing.base_price || 0
    const overtimeRate = pricing.overtime_rate || 0

    if (totalUsage < baseHours && totalUsage > 0) {
      // 未达起步工时按比例折算，与后端区间/月度汇总同口径
      row.amount = Math.round((basePrice / baseHours) * totalUsage * 100) / 100
      row.unit_price = `${basePrice}/${baseHours}h, ${t('超时')}${overtimeRate}/h`
    } else if (totalUsage >= baseHours) {
      row.amount = basePrice + (totalUsage - baseHours) * overtimeRate
      row.unit_price = `${basePrice}/${baseHours}h, ${t('超时')}${overtimeRate}/h`
    } else {
      row.amount = 0
      row.unit_price = '-'
    }
  } else {
    const up = pricing.unit_price || 0
    row.amount = totalUsage * up
    row.unit_price = `${up}`
  }
  row.sub_total = row.amount
  recalcTotals()
}

function recalcTotals() {
  const equipRows = previewTableData.value.filter(r => r.type === 'equipment')
  const subTotal = equipRows.reduce((sum, r) => sum + (r.sub_total || 0), 0)
  // 金额 Amount 列的小计：始终为设备“金额”列的合计，不随小计列的手动修改而变动
  const amountTotal = equipRows.reduce((sum, r) => sum + (r.amount || 0), 0)

  // 更新 sub total 行
  const subRow = previewTableData.value.find(r => r.type === 'sub')
  if (subRow) {
    // 金额 Amount 列保持为设备金额合计（不变）
    subRow.amount = amountTotal
    // 小计 Sub-Total 列跟随设备小计列的修改
    subRow.sub_total = subTotal
  }

  // 更新 PPN
  const ppnRow = previewTableData.value.find(r => r.unit_name?.includes('PPN'))
  if (ppnRow) {
    const rate = parseFloat(ppnRow.unit_name) || 11
    ppnRow.amount = subTotal * (rate / 100)
    ppnRow.sub_total = ppnRow.amount
  }

  // 更新 PPH
  const pphRow = previewTableData.value.find(r => r.unit_name?.includes('PPH'))
  if (pphRow) {
    const rate = parseFloat(pphRow.unit_name) || 2
    pphRow.amount = subTotal * (rate / 100)
    pphRow.sub_total = pphRow.amount
  }

  // 更新 Total
  const ppnVal = ppnRow ? ppnRow.amount : 0
  const pphVal = pphRow ? pphRow.amount : 0
  const totalRow = previewTableData.value.find(r => r.type === 'grand')
  if (totalRow) {
    totalRow.amount = subTotal + ppnVal - pphVal
    totalRow.sub_total = totalRow.amount
  }
}

function formatNumber(n: number | string) {
  if (!n || n === '') return '-'
  const num = parseFloat(n as string)
  if (isNaN(num)) return n
  return num.toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

// 按选定期间生成结算单（期间弹窗确认 / 归档单重新导出共用）
async function generateReport(s: string, e: string, overrides?: { customer?: string; ppn?: number; pph?: number }) {
  if (!selectedProject.value) {
    ElMessage.warning(t('请先选择项目'))
    return
  }

  // 预览与逐日明细都按结算区间取数，跨月导出使用同一份数据
  rangeLoading.value = true
  try {
    const [sumRes, detailRes]: any = await Promise.all([
      settlementApi.getRangeSummary({ project_id: selectedProject.value, start_date: s, end_date: e }),
      settlementApi.getDailyDetail({ project_id: selectedProject.value, start_date: s, end_date: e })
    ])
    rangeSummary.value = {
      rows: sumRes.data || [],
      monthly: sumRes.monthly || [],
      grand_total: sumRes.grand_total || 0,
      total_hours: sumRes.total_hours || 0,
      total_quantity: sumRes.total_quantity || 0
    }
    if (!rangeSummary.value.rows.length) {
      ElMessage.warning(t('该区间没有结算数据'))
      return
    }
    previewDaily.value = detailRes.data || []

    // 设置预览表单默认值（重新导出时沿用归档单的承租单位与税率）
    previewForm.value.customer = overrides?.customer || currentProjectName.value
    previewForm.value.date = dayjs().format('YYYY-MM-DD')
    previewForm.value.period_start = s
    previewForm.value.period_end = e
    previewForm.value.ppnRate = overrides?.ppn ?? 11
    previewForm.value.pphRate = overrides?.pph ?? 2

    buildPreviewData()
    previewVisible.value = true
  } catch (err: any) {
    ElMessage.error(err.response?.data?.error || t('获取结算数据失败'))
  } finally {
    rangeLoading.value = false
  }
}

// 监听预览表单变化，重新计算 PPN/PPH
watch(() => [previewForm.value.ppnRate, previewForm.value.pphRate], () => {
  if (!previewVisible.value) return
  // 更新 PPN 行
  const ppnRow = previewTableData.value.find(r => r.unit_name?.includes('PPN'))
  if (ppnRow) {
    ppnRow.unit_name = `${previewForm.value.ppnRate}% PPN`
  }
  // 更新 PPH 行
  const pphRow = previewTableData.value.find(r => r.unit_name?.includes('PPH'))
  if (pphRow) {
    pphRow.unit_name = `${previewForm.value.pphRate}% PPH`
  }
  recalcTotals()
}, { deep: true })

// ============ 导出 Excel ============

async function exportToExcel() {
  try {
    const XLSX = await import('xlsx-js-style')

    // 期间标签：20261101-20261130（sheet 名与文件名均带起止日期，跨月同样适用）
    const rangeLabel = `${previewForm.value.period_start.replace(/-/g, '')}-${previewForm.value.period_end.replace(/-/g, '')}`
    const dateStr = previewForm.value.date

    // 根据租赁模式动态生成表头
    let priceHeader: string
    let usageHeader: string
    if (rentalMode.value === 'time') {
      priceHeader = t('租赁单价/h') + '\nRents/h'
      usageHeader = t('总使用工时') + '\nTotal Usage h'
    } else if (rentalMode.value === 'ton') {
      priceHeader = t('租赁单价/吨') + '\nRents/ton'
      usageHeader = t('总使用量') + '\nTotal Usage ton'
    } else if (rentalMode.value === 'square') {
      priceHeader = t('租赁单价/方') + '\nRents/m³'
      usageHeader = t('总使用量') + '\nTotal Usage m³'
    } else {
      priceHeader = t('租赁单价') + '\nRents'
      usageHeader = t('总使用量') + '\nTotal Usage'
    }

    // 用二维数组构建 Excel 数据，保证 !ref 自动正确
    const aoa: any[][] = []

    // Row 0: 标题
    aoa.push([t('搅拌车泵车租赁结算单') + '\n(Mixer Pumptruck Rent fees)'])

    // Row 1: 头部信息
    aoa.push([
      t('承租单位') + `/Customer: ${previewForm.value.customer}`,
      '', '', '', '',
      t('币种') + `/Currency: ${previewForm.value.currency}`,
      '', '', '',
      t('日期') + `/Date：${dateStr}`
    ])

    // Row 2: 空行
    aoa.push(['', '', '', '', '', '', '', '', '', ''])

    // Row 3: 表头
    aoa.push([
      t('序号') + 'No',
      t('设备名称') + '          Unit Name',
      t('型号') + ' Type',
      t('数量') + ' Qty',
      t('租赁时期') + ' Period',
      '',
      priceHeader,
      usageHeader,
      t('金额') + '\nAmount',
      t('小计') + '\nSub-Total'
    ])

    // Row 4: 空行
    aoa.push(['', '', '', '', '', '', '', '', '', ''])

    // Row 5+: 数据行
    let seqNo = 1
    previewTableData.value.forEach((row) => {
      if (row.type === 'sub') {
        // Sub Total 行：金额(col8)=设备金额合计，小计(col9)=设备小计合计
        aoa.push(['Sub Total', '', '', '', '', '', '', '', row.amount, row.sub_total])
      } else if (row.type === 'total') {
        // PPN / PPH 行：金额列留空，数值放小计列(col9)
        aoa.push([row.unit_name, '', '', '', '', '', '', '', '', row.sub_total])
      } else if (row.type === 'grand') {
        // Total Amount 行：金额列留空，数值放小计列(col9)
        aoa.push([row.unit_name, '', '', '', '', '', '', '', '', row.sub_total])
      } else {
        aoa.push([
          seqNo,
          row.unit_name,
          row.type_text,
          row.qty,
          row.period,
          '',
          row.unit_price,
          row.total_usage,
          row.amount,
          row.sub_total
        ])
        seqNo++
      }
    })

    // 从 aoa 创建 sheet
    const ws = XLSX.utils.aoa_to_sheet(aoa)

    // 设置列宽
    ws['!cols'] = [
      { wch: 8 },   // 序号
      { wch: 22 },  // 设备名称
      { wch: 16 },  // 型号
      { wch: 8 },   // 数量
      { wch: 28 },  // 租赁时期
      { wch: 8 },   // 空列（合并用）
      { wch: 18 },  // 租赁单价
      { wch: 18 },  // 总使用工时
      { wch: 18 },  // 金额
      { wch: 18 }   // 小计
    ]

    // 合并单元格
    ws['!merges'] = [
      { s: { r: 0, c: 0 }, e: { r: 0, c: 8 } },    // A1:I1 标题
      { s: { r: 1, c: 0 }, e: { r: 1, c: 4 } },    // A2:E2 承租单位
      { s: { r: 1, c: 5 }, e: { r: 1, c: 7 } },    // F2:H2 币种
      { s: { r: 3, c: 4 }, e: { r: 3, c: 5 } },    // E4:F4 表头合并
    ]

    // 数据行合并 (从 Row 5 = index 5)
    let dataRowIdx = 5
    previewTableData.value.forEach((row) => {
      if (row.type === 'sub' || row.type === 'total' || row.type === 'grand') {
        // 汇总行标签合并到第8列(col7)，数值留在金额(col8)/小计(col9)列
        ws['!merges'].push({ s: { r: dataRowIdx, c: 0 }, e: { r: dataRowIdx, c: 7 } })
      }
      dataRowIdx++
    })

    // 定义全边框样式（细黑线）
    const fullBorder = {
      top: { style: 'thin', color: { rgb: '000000' } },
      bottom: { style: 'thin', color: { rgb: '000000' } },
      left: { style: 'thin', color: { rgb: '000000' } },
      right: { style: 'thin', color: { rgb: '000000' } }
    }

    // 数据区域范围：从表头行（row 3）到最后一行，A 列到 J 列
    const lastRow = aoa.length - 1
    const firstDataRow = 3  // 表头行
    for (let r = firstDataRow; r <= lastRow; r++) {
      for (let c = 0; c <= 9; c++) {
        const cellRef = XLSX.utils.encode_cell({ r, c })
        if (!ws[cellRef]) {
          // 空单元格也创建并加上边框
          ws[cellRef] = { t: 's', v: '' }
        }
        // 合并边框与现有样式
        const existingStyle = ws[cellRef].s || {}
        ws[cellRef].s = { ...existingStyle, border: fullBorder }
      }
    }

    // 添加样式：表头加粗
    for (let c = 0; c < 10; c++) {
      const cellRef = XLSX.utils.encode_cell({ r: 3, c })
      if (ws[cellRef]) {
        ws[cellRef].s = { font: { bold: true }, alignment: { horizontal: 'center', vertical: 'center', wrapText: true } }
      }
    }

    // 标题行样式
    if (ws['A1']) {
      ws['A1'].s = { font: { bold: true, sz: 14 }, alignment: { horizontal: 'center', vertical: 'center', wrapText: true } }
    }

    // Sub Total 和 Total Amount 行加粗
    let boldRowIdx = 5
    previewTableData.value.forEach((row) => {
      if (row.type === 'sub' || row.type === 'grand') {
        const cellA = XLSX.utils.encode_cell({ r: boldRowIdx, c: 0 })
        const cellI = XLSX.utils.encode_cell({ r: boldRowIdx, c: 8 })  // 金额列
        const cellJ = XLSX.utils.encode_cell({ r: boldRowIdx, c: 9 })  // 小计列
        if (ws[cellA]) ws[cellA].s = { ...ws[cellA].s, font: { bold: true } }
        if (ws[cellI]) ws[cellI].s = { ...ws[cellI].s, font: { bold: true }, numFmt: '#,##0.00' }
        if (ws[cellJ]) ws[cellJ].s = { ...ws[cellJ].s, font: { bold: true }, numFmt: '#,##0.00' }
      }
      boldRowIdx++
    })

    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, rangeLabel)

    // 逐日明细页：跨月结算时用于核对每天的状态、工时与工作量
    if (previewDaily.value.length) {
      const detailAoa: any[][] = [[
        t('日期'), t('设备编号'), t('型号'), t('状态'),
        t('工时'), t('工作量'), t('备注')
      ]]
      previewDaily.value.forEach((d: any) => {
        detailAoa.push([
          d.date,
          d.equipment_code,
          d.model || '',
          statusLabel(d.equipment_status) || '',
          d.work_hours ?? '',
          d.work_quantity ?? '',
          d.remarks || ''
        ])
      })
      const wsDetail = XLSX.utils.aoa_to_sheet(detailAoa)
      wsDetail['!cols'] = [
        { wch: 12 }, { wch: 16 }, { wch: 16 }, { wch: 12 }, { wch: 10 }, { wch: 10 }, { wch: 30 }
      ]
      for (let r = 0; r < detailAoa.length; r++) {
        for (let c = 0; c < 7; c++) {
          const ref = XLSX.utils.encode_cell({ r, c })
          if (!wsDetail[ref]) wsDetail[ref] = { t: 's', v: '' }
          wsDetail[ref].s = {
            border: fullBorder,
            ...(r === 0 ? { font: { bold: true }, alignment: { horizontal: 'center', vertical: 'center' } } : {})
          }
        }
      }
      XLSX.utils.book_append_sheet(wb, wsDetail, t('逐日明细').slice(0, 28))
    }

    // 文件名带起止日期，跨月结算一目了然
    const fileName = `${t('设备租赁合同结算单')}_${rangeLabel}_${previewForm.value.customer}.xlsx`
    XLSX.writeFile(wb, fileName)

    // 导出即结算：服务端按区间总量重算金额归档，未结算起点自动推进到截止日次日
    try {
      await settlementApi.saveReport({
        project_id: selectedProject.value,
        period_start: previewForm.value.period_start,
        period_end: previewForm.value.period_end,
        ppn_rate: previewForm.value.ppnRate,
        pph_rate: previewForm.value.pphRate,
        customer: previewForm.value.customer,
        file_name: fileName
      })
      await loadPendingPeriod()
      loadMonthSummary()
      loadDaySummary()
      ElMessage.success(
        t('结算单已导出：') + fileName +
        (periodStart.value ? ' · ' + t('未结算起点更新为 {date}', { date: periodStart.value }) : '')
      )
    } catch (err: any) {
      console.error('归档结算单失败:', err)
      ElMessage.warning(t('结算单已导出：') + fileName + ' · ' + t('归档失败，未结算起点未变更'))
    }
  } catch (e: any) {
    console.error('导出失败:', e)
    ElMessage.error(t('导出 Excel 失败：') + e.message)
  }
}

onMounted(async () => {
  syncCompact()
  window.addEventListener('resize', syncCompact)
  loadDictOptions()
  const loaded = await loadProjects()
  // 进页默认加载第一个项目 + 当天日期
  // 人员账号的项目列表已由后端按归属过滤，此处取首个即为其所属项目
  if (projectList.value.length > 0) {
    selectedProject.value = projectList.value[0].id
    await onProjectChange()
  } else if (loaded) {
    ElMessage.warning(t('您暂未分配所属项目，请联系管理员'))
  }
})

onBeforeUnmount(() => {
  window.removeEventListener('resize', syncCompact)
})
</script>

<style scoped>
.settlement-page {
  /* 顶部导航 60px + 主区上下内边距 40px，避免出现多余的纵向滚动条 */
  height: calc(100vh - 100px);
  display: flex;
  flex-direction: column;
  overflow: hidden;
  padding: 0 16px 12px;
}

.toolbar {
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 12px 14px;
  margin-bottom: 12px;
  background: #fff;
  border: 1px solid #ebeef5;
  border-radius: 12px;
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.04);
}

.tb-row {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}

.tb-field {
  display: flex;
  align-items: center;
  gap: 8px;
}

.tb-label {
  font-size: 13px;
  color: #606266;
  white-space: nowrap;
}

/* 计费方式提示（起步价计时额外带起步价起点） */
.tb-pricing {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.pricing-detail {
  font-size: 12px;
  color: #606266;
  white-space: nowrap;
}

.settle-anchor {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 8px;
  font-size: 12px;
  font-weight: 600;
  color: #b88230;
  background: #fdf6ec;
  border: 1px solid #faecd8;
  border-radius: 6px;
  white-space: nowrap;
}

/* 起步价起点问号标识（hover 显示设定说明） */
.anchor-help {
  margin-left: 2px;
  font-size: 14px;
  color: #c9a063;
  cursor: help;
  transition: color 0.15s;
}

.anchor-help:hover {
  color: #b88230;
}

.period-hint {
  font-size: 12px;
  color: #909399;
  white-space: nowrap;
}

.period-badge {
  padding: 2px 8px;
  font-size: 12px;
  font-weight: 600;
  color: #1677ff;
  background: #eef5ff;
  border-radius: 6px;
  white-space: nowrap;
}

.period-days {
  font-size: 12px;
  color: #909399;
}

.generate-btn {
  margin-left: auto;
}

.date-chip {
  padding: 2px 8px;
  font-size: 12px;
  font-weight: 600;
  color: #1677ff;
  background: #eef5ff;
  border-radius: 6px;
  white-space: nowrap;
}

/* 日历填报进度 */
.calendar-progress {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 4px 10px 6px;
}

.progress-track {
  flex: 1;
  height: 5px;
  background: #f0f2f5;
  border-radius: 4px;
  overflow: hidden;
}

.progress-fill {
  height: 100%;
  background: #67c23a;
  border-radius: 4px;
  transition: width 0.2s;
}

.progress-text {
  font-size: 11px;
  color: #909399;
  white-space: nowrap;
}

.calendar-legend {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 6px 10px 2px;
  border-top: 1px solid #f0f2f5;
  font-size: 11px;
  color: #909399;
}

.calendar-legend span {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.calendar-legend .dot {
  display: inline-block;
}

.dot.orange {
  background-color: #e6a23c;
}

/* 右表月份切换 */
.month-switch {
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: 2px;
}

.month-switch .el-button {
  padding: 4px;
  min-height: auto;
}

.month-switch-label {
  min-width: 64px;
  text-align: center;
  font-size: 13px;
  font-weight: 700;
  color: #303133;
}

.export-hint {
  margin-right: auto;
  font-size: 12px;
  color: #909399;
}

.fixed-row-table :deep(.el-table__body td),
.fixed-row-table :deep(.el-table__header th) {
  height: 40px !important;
  padding: 4px 0 !important;
}

.fixed-row-table :deep(.el-table__row) {
  height: 40px !important;
}

.tri-container {
  flex: 1;
  display: flex;
  gap: 12px;
  min-height: 0;
}

.panel {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  padding: 10px 12px;
  background: #fff;
  border: 1px solid #ebeef5;
  border-radius: 12px;
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.04);
}

/* 左：当日填报（列多，占最大弹性宽度；窄屏备注列可横向滚动触及） */
.tri-left {
  flex: 1.4 1 0;
  min-width: 400px;
}

/* 中：当日产值（三列窄表） */
.tri-mid {
  flex: 0.9 1 0;
  min-width: 260px;
}

/* 右：月度项目产值（四列 + 月份切换） */
.tri-right {
  flex: 1.1 1 0;
  min-width: 300px;
}

/* 中/右表金额列收紧字号，保证笔记本宽度下数值完整可读 */
.tri-mid .amount-text,
.tri-right .amount-text {
  font-size: 12px;
}

.muted-text {
  color: #c0c4cc;
  font-size: 12px;
}

.panel-head {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  gap: 8px;
  padding-bottom: 8px;
  margin-bottom: 8px;
  border-bottom: 1px solid #f0f2f5;
}

.panel-title {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 14px;
  font-weight: 600;
  color: #303133;
  white-space: nowrap;
}

.panel-icon {
  font-size: 16px;
  color: #409eff;
}

.panel-icon.is-green {
  color: #67c23a;
}

.panel-icon.is-amber {
  color: #e6a23c;
}

.panel-sub {
  margin-left: auto;
  font-size: 12px;
  color: #909399;
  white-space: nowrap;
}

.table-wrap {
  flex: 1;
  min-height: 0;
}

/* 表头单行显示（中/英/印尼语切换不换行）；单元格左右内边距收紧，给列宽腾出空间 */
.table-wrap :deep(.el-table__header .cell) {
  font-size: 12px;
  white-space: nowrap;
}

.table-wrap :deep(.el-table__cell > .cell) {
  padding-left: 8px;
  padding-right: 8px;
}

/* 紧凑列宽下单元格内边距再收紧，保证输入框与表头完整显示 */
.tri-left.is-compact :deep(.el-table__cell > .cell) {
  padding-left: 4px;
  padding-right: 4px;
}

/* 状态列收窄后：去掉下拉箭头并压缩内边距，让状态文字尽量完整显示（完整选项在展开的菜单里） */
.tri-left :deep(.el-select__wrapper) {
  padding: 0 4px;
  min-height: 24px;
}

.tri-left :deep(.el-select__suffix) {
  display: none;
}

/* 工作小时数列收窄后：缩小数字输入框内部左右内边距，保证数值可见 */
.tri-left :deep(.el-input-number .el-input__wrapper) {
  padding-left: 2px;
  padding-right: 2px;
}

.tri-left :deep(.el-input-number.is-controls-right .el-input__inner) {
  padding-left: 0;
  padding-right: 20px;
}

.bottom-bar {
  flex-shrink: 0;
  height: 32px;
  margin-top: 8px;
  display: flex;
  align-items: center;
  gap: 12px;
}

.right-bottom-bar {
  flex-shrink: 0;
  height: 32px;
  margin-top: 8px;
  display: flex;
  align-items: center;
  gap: 12px;
}

/* 总金额靠左，条数靠右 */
.total-label {
  flex-shrink: 0;
}

.right-bottom-bar .page-total {
  margin-left: auto;
}

.generate-btn {
  flex-shrink: 0;
}

.page-total {
  font-size: 12px;
  color: #909399;
  white-space: nowrap;
}

.total-label {
  font-size: 13px;
  color: #606266;
  display: flex;
  align-items: center;
  gap: 4px;
  white-space: nowrap;
}

.total-value {
  font-size: 15px;
  font-weight: 700;
  color: #f56c6c;
  white-space: nowrap;
}

.amount-text {
  white-space: nowrap;
  font-weight: 600;
  color: #e6a23c;
}

/* 结算期间选择弹窗 */
.period-quick {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 14px;
}

.period-fields {
  display: flex;
  align-items: center;
  gap: 20px;
  flex-wrap: wrap;
}

.period-dialog-hint {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
  margin-top: 12px;
}

.period-warn {
  font-size: 12px;
  color: #f56c6c;
}

/* 窄屏 / 矮屏：三表堆叠、页面整体滚动，避免表格被压没 */
@media (max-width: 1280px), (max-height: 640px) {
  .settlement-page {
    height: auto;
    overflow: visible;
  }

  .tri-container {
    flex-direction: column;
  }

  .tri-left,
  .tri-mid,
  .tri-right {
    flex: none;
    min-width: 0;
    height: 380px;
  }
}

/* 结算单预览 */
.preview-header {
  padding: 12px 0;
  border-bottom: 1px solid #ebeef5;
  margin-bottom: 12px;
}

.preview-row {
  display: flex;
  align-items: center;
  gap: 24px;
  margin-bottom: 8px;
  flex-wrap: wrap;
}

.preview-field {
  display: flex;
  align-items: center;
  gap: 6px;
}

.preview-field label {
  font-size: 13px;
  font-weight: 600;
  color: #606266;
  white-space: nowrap;
}

.preview-table {
  margin-bottom: 12px;
}

.preview-table :deep(.el-table__body td) {
  padding: 4px 0 !important;
}

.sub-total-text {
  font-weight: 600;
  color: #409eff;
}

.grand-total-text {
  font-weight: 700;
  color: #f56c6c;
  font-size: 14px;
}

.preview-actions {
  display: flex;
  justify-content: flex-end;
  gap: 12px;
  padding-top: 12px;
  border-top: 1px solid #ebeef5;
}

/* 日历 */
.popover-calendar {
  padding: 0;
}

.calendar-nav {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 6px 10px;
  border-bottom: 1px solid #ebeef5;
}

.calendar-month-label {
  font-size: 13px;
  font-weight: 600;
  color: #303133;
  white-space: nowrap;
}

.calendar-nav-btns {
  display: flex;
  gap: 0;
  white-space: nowrap;
}

.calendar-nav-btns .el-button {
  color: #409eff;
  font-size: 12px;
  padding: 2px 6px;
  min-height: auto;
}

.settlement-calendar :deep(.el-calendar__header) {
  display: none !important;
}

.settlement-calendar :deep(.el-calendar__body) {
  padding: 4px 8px 8px;
}

.settlement-calendar :deep(.el-calendar-table) {
  border-spacing: 0;
}

.settlement-calendar :deep(.el-calendar-table thead th) {
  font-size: 11px;
  font-weight: 600;
  color: #909399;
  padding: 2px 0;
}

.settlement-calendar :deep(.el-calendar-table td) {
  border: none;
  vertical-align: top;
  padding: 0;
  height: 28px;
}

.settlement-calendar :deep(.el-calendar-table td .el-calendar-day) {
  padding: 0;
  height: auto;
}

.settlement-calendar :deep(.el-calendar-table td.is-selected) {
  background-color: #ecf5ff;
}

.settlement-calendar :deep(.el-calendar-table td.is-today) {
  background-color: #f0f9ff;
}

.calendar-day {
  height: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 1px 0;
  cursor: pointer;
  transition: background-color 0.15s;
  min-height: 24px;
  border-radius: 2px;
}

.calendar-day:hover:not(.is-disabled) {
  background-color: #f5f7fa;
}

.calendar-day.is-selected {
  background-color: #409eff !important;
}

.calendar-day.is-selected .day-number {
  color: #fff !important;
  font-weight: 700;
}

.calendar-day.is-selected .dot {
  background-color: #fff !important;
}

.calendar-day.is-disabled {
  cursor: not-allowed;
  opacity: 0.4;
}

.calendar-day.is-today:not(.is-selected) .day-number {
  color: #409eff;
  font-weight: 700;
}

.day-number {
  font-size: 12px;
  color: #303133;
  line-height: 14px;
}

.dot-container {
  margin-top: 0;
  display: flex;
  justify-content: center;
  gap: 2px;
  height: 6px;
}

.dot {
  width: 4px;
  height: 4px;
  border-radius: 50%;
}

.dot.green {
  background-color: #67c23a;
}

.dot.red {
  background-color: #f56c6c;
}
</style>
