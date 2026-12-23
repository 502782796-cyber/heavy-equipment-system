<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { View, CircleCheck } from '@element-plus/icons-vue'
import ReviewAmount from './ReviewAmount.vue'

interface Allocation {
  equipmentId?: number
  equipmentCode?: string
  equipmentName?: string
  monthlyDepreciation?: number
  personnelId?: number
  employeeCode?: string
  employeeName?: string
  monthlySalary?: number
  deduction?: number
  deductionDays?: number
  noCalendar?: boolean
  projectId: number
  projectName: string
  assignedDays: number
  idle?: boolean
  amount: number
  original?: { amount: number; monthlyAmount: number; deduction?: number }
}
interface Row {
  index: number
  source: Allocation
  amount: number | null
  deduction: number | null
}
interface Group {
  id: number
  code: string
  name: string
  monthly: number | null
  basis: number | null
  lines: Row[]
}
const props = defineProps<{
  review: { cost_type: string; year_month: string; total: number; lines: Allocation[] }
  editable: boolean
  busy: boolean
}>()
const emit = defineEmits<{ confirm: [payload: {total: number; edits: object[]}] }>()
const { t } = useI18n()
const visible = ref(false)
const salary = props.review.cost_type === 'personnel_salary'
const [year, month] = props.review.year_month.split('-').map(Number)
const daysInMonth = new Date(year, month, 0).getDate()
const title = computed(() => t(salary ? '人员费用明细' : '设备折旧明细'))
const totalLabel = computed(() => t(salary ? '人员费用归属总额' : '折旧归属总额'))
const basisLabel = computed(() => t(salary ? '月度总费用' : '月折旧总价'))
const money = (value: number | null) => value == null ? '—' : value.toLocaleString('zh-CN', { maximumFractionDigits: 2 })
const round = (value: number) => Math.round(value * 100) / 100
const projectCount = new Set(props.review.lines.map(line => line.projectId)).size

// 编辑顺序与显示排序分离，提交时使用快照中的原始行号。
function makeGroups() {
  const result = new Map<number, Group>()
  props.review.lines.forEach((line, index) => {
    const id = (salary ? line.personnelId : line.equipmentId) ?? -(index + 1)
    if (!result.has(id)) {
      const basis = (salary ? line.monthlySalary : line.monthlyDepreciation) ?? null
      result.set(id, {
        id, code: (salary ? line.employeeCode : line.equipmentCode) || (id > 0 ? String(id) : '—'),
        name: (salary ? line.employeeName : line.equipmentName) || '—',
        basis, monthly: basis, lines: []
      })
    }
    result.get(id)!.lines.push({ index, source: line, amount: line.amount, deduction: line.deduction ?? 0 })
  })
  return [...result.values()].sort((a,b) => a.code.localeCompare(b.code, 'zh-CN', { numeric: true }))
}
const groups = ref(makeGroups())
const reset = () => { groups.value = makeGroups() }
function setMonthly(group: Group, value: number | null) {
  group.monthly = value
  if (value == null) return
  for (const row of group.lines) {
    const leave = row.source.deductionDays || 0
    row.deduction = round(value / daysInMonth * leave)
    row.amount = round(value / daysInMonth * (row.source.assignedDays - leave))
  }
}
function setDeduction(group: Group, row: Row, value: number | null) {
  row.deduction = value
  if (group.monthly != null && value != null) row.amount = round(group.monthly / daysInMonth * row.source.assignedDays - value)
}
const result = computed(() => {
  const edits = []
  const projects = new Map<number, number>()
  let cents = 0, monthlyCents = 0, deductionCents = 0
  let invalid = false
  for (const group of groups.value) {
    if (group.monthly == null && group.basis != null) invalid = true
    monthlyCents += Math.round((group.monthly || 0) * 100)
    for (const row of group.lines) {
      const { source, amount, deduction, index } = row
      if (amount == null || deduction == null || (amount < 0 && source.amount >= 0)) invalid = true
      const part = Math.round((amount || 0) * 100)
      projects.set(source.projectId, (projects.get(source.projectId) || 0) + part)
      cents += part
      deductionCents += Math.round((deduction || 0) * 100)
      const monthlyChanged = group.monthly !== group.basis
      const deductionChanged = salary && deduction !== (source.deduction ?? 0)
      if (monthlyChanged || deductionChanged || amount !== source.amount) {
        edits.push({ index, amount, monthlyAmount: monthlyChanged ? group.monthly : undefined, deduction: deductionChanged ? deduction : undefined })
      }
    }
  }
  if ([...projects.values()].some(n => n < 0 || n >= 1e15)) invalid = true
  return { edits, invalid, total: invalid ? null : cents / 100, monthly: monthlyCents / 100, deduction: deductionCents / 100 }
})
function confirm() {
  if (!props.editable || props.busy || result.value.total == null) return
  emit('confirm', { total: result.value.total, edits: result.value.edits })
}
</script>

<template>
  <div class="dep-review">
    <div>
      <span>{{ totalLabel }} · {{ review.year_month }}</span>
      <b>Rp {{ money(result.total) }}</b>
      <small v-if="result.edits.length">{{ $t('修改尚未提交') }}</small>
    </div>
    <button class="dep-open" type="button" @click="visible = true">
      <el-icon><View /></el-icon>{{ $t('查看明细') }}
    </button>
  </div>
  <div v-if="editable" class="review-actions">
    <button class="post" :disabled="busy || result.invalid" @click="confirm">
      <el-icon><CircleCheck /></el-icon>{{ $t('确认入账') }}
    </button>
  </div>
  <el-dialog v-model="visible" append-to-body destroy-on-close align-center class="tf-dialog"
    width="min(1140px, 96vw)" :title="title + ' · ' + review.year_month">
    <div class="dep-stats">
      <span>{{ $t(salary ? '人员' : '设备') }} <b>{{ groups.length }}</b></span>
      <span>{{ $t('项目') }} <b>{{ projectCount }}</b></span>
      <small v-if="result.edits.length">{{ $t('修改尚未提交') }}</small>
      <span>{{ totalLabel }} <b>Rp {{ money(result.total) }}</b></span>
    </div>
    <div class="dep-grid" tabindex="0">
      <table :aria-label="title">
        <thead>
          <tr>
            <th>{{ $t(salary ? '工号' : '设备编码') }}</th>
            <th>{{ $t(salary ? '姓名' : '设备名称') }}</th>
            <th>{{ basisLabel }} (Rp)</th>
            <th>{{ $t('归属项目') }}</th>
            <th>{{ $t('归属天数') }}</th>
            <th v-if="salary">{{ $t('请假扣款') }} (Rp)</th>
            <th>{{ $t('归属金额') }} (Rp)</th>
          </tr>
        </thead>
        <tbody v-for="group in groups" :key="group.id">
          <tr v-for="(line, i) in group.lines" :key="line.index">
            <template v-if="i === 0">
              <th :rowspan="group.lines.length" scope="rowgroup">{{ group.code }}</th>
              <td :rowspan="group.lines.length">{{ group.name }}</td>
              <td :rowspan="group.lines.length" class="amount basis">
                <ReviewAmount :value="group.monthly" :original="line.source.original?.monthlyAmount ?? group.basis"
                  :editable="editable && group.basis != null" :label="group.code + ' ' + basisLabel" @change="setMonthly(group, $event)" />
              </td>
            </template>
            <td>{{ line.source.projectName }}
              <small v-if="line.source.idle">{{ $t('闲置') }}</small>
              <small v-if="line.source.noCalendar">{{ $t('无日历') }}</small>
            </td>
            <td>{{ line.source.assignedDays ?? '—' }}</td>
            <td v-if="salary" class="amount deduction">
              <ReviewAmount :value="line.deduction" :original="line.source.original?.deduction ?? line.source.deduction"
                :editable="editable" :label="group.code + ' ' + line.source.projectName + ' ' + $t('请假扣款')"
                @change="setDeduction(group, line, $event)" />
            </td>
            <td class="amount assigned">
              <ReviewAmount :value="line.amount" :original="line.source.original?.amount ?? line.source.amount"
                :editable="editable && line.source.amount >= 0" :label="group.code + ' ' + line.source.projectName + ' ' + $t('归属金额')"
                @change="line.amount = $event" />
            </td>
          </tr>
        </tbody>
        <tfoot>
          <tr>
            <th colspan="2">{{ $t('合计') }}</th>
            <td class="amount">{{ money(result.monthly) }}</td>
            <td colspan="2">{{ totalLabel }}</td>
            <td v-if="salary" class="amount">{{ money(result.deduction) }}</td>
            <td class="amount assigned">{{ money(result.total) }}</td>
          </tr>
        </tfoot>
      </table>
    </div>
    <div v-if="editable" class="review-actions">
      <p v-if="result.invalid" class="error">{{ $t('请检查金额，最多两位小数，项目合计不能为负。') }}</p>
      <p v-else>{{ $t('修改月度金额会按天数重新分摊。以归属金额入账，未提交的修改不会保存。') }}</p>
      <button class="dep-open" :disabled="busy || !result.edits.length" @click="reset">{{ $t('恢复原值') }}</button>
      <button class="post" :disabled="busy || result.invalid" @click="confirm">{{ $t('确认入账') }}</button>
    </div>
  </el-dialog>
</template>
<style scoped>
.dep-review, .dep-stats, .dep-open { display: flex; align-items: center; gap: 8px; }
.dep-review { justify-content: space-between; padding: 14px 16px; border: 1px solid #274560; border-radius: 12px; background: #0b1b31; font-size: 13px; color: #b1c7de; }
.dep-review b { display: block; margin-top: 5px; font-size: 21px; color: #99e4cf; }
.dep-open { background: #103149; color: #8ee5fa; border: 1px solid #285a73; border-radius: 8px; padding: 8px 12px; cursor: pointer; white-space: nowrap; }
.dep-open:hover { background: #174461; }
.dep-stats { flex-wrap: wrap; gap: 8px 24px; margin: 0 0 14px; color: #abc2d9; font-size: 13px; }
.dep-stats b { color: #e0efff; margin-left: 5px; }
.dep-stats span:last-child { margin-left: auto; }
.dep-stats span:last-child b { color: #99e4cf; font-size: 16px; }
.dep-grid { max-height: min(62vh, calc(100vh - 240px)); overflow: auto; border: 1px solid #2b4763; border-radius: 10px; scrollbar-color: #3c617e #0e2037; scroll-padding-block: 48px; }
table { width: 100%; min-width: 710px; border-spacing: 0; font-size: 13px; color: #d3e3f3; font-variant-numeric: tabular-nums; }
th, td { text-align: center; padding: 10px 8px; line-height: 18px; border-right: 1px solid #233d57; border-bottom: 1px solid #233d57; overflow-wrap: anywhere; }
tr > :last-child { border-right: none; }
thead, tfoot { position: sticky; z-index: 1; background: #19344f; color: #e1effa; font-weight: 600; }
thead { top: 0; }
thead th, td small { white-space: nowrap; }
td.amount:has(.changed input) { padding-block: 4px; }
tfoot { bottom: 0; box-shadow: 0 -1px #395675; }
tbody th { font-weight: 500; color: #9dd2ed; }
tbody:nth-child(even) { background: #10263f; }
tbody:hover { background: #173451; }
.amount { white-space: nowrap; }
.assigned { color: #99e4cf; font-weight: 600; }
small { color: #e0bd86; }
.amount { min-width: 128px; }
.review-actions { margin-top: 14px; display: flex; align-items: center; justify-content: flex-end; gap: 10px; }
.review-actions p { margin: 0 auto 0 0; font-size: 12px; color: #aac2dc; }
.review-actions .error { color: #ff9e9e; }
.post { padding: 8px 15px; background: #12433e; color: #9bedd4; border: 1px solid #297d6c; border-radius: 8px; font-size: 14px; cursor: pointer; display: flex; align-items: center; gap: 6px; white-space: nowrap; }
.post:hover { background: #17574c; }
button:disabled { opacity: .5; cursor: not-allowed; }
@media (max-width: 650px) { .review-actions { flex-wrap: wrap; } }
</style>
