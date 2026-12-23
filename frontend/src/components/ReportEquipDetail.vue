<template>
  <div v-if="row && row.project_id != null" class="equip-detail-wrap">
    <div v-loading="detail?.loading" class="equip-detail-inner">
      <div class="equip-detail-title">{{ $t('设备明细') }} · {{ row.project_name }} · {{ year }}</div>
      <AdaptiveTable stripe
        v-if="detail?.rows?.length"
        :data="detail.rows"
        size="small"
        border
        show-summary
        :summary-method="summaries"
        class="equip-detail-table"
      >
        <el-table-column prop="equipment_code" :label="$t('设备编码')" width="110" show-overflow-tooltip />
        <el-table-column prop="equipment_name" :label="$t('设备名称')" min-width="120" show-overflow-tooltip />
        <el-table-column prop="model" :label="$t('型号')" width="110" show-overflow-tooltip />
        <el-table-column prop="type_name" :label="$t('设备类型')" width="90" show-overflow-tooltip :formatter="dictCell" />
        <el-table-column prop="tonnage" :label="$t('规格')" width="64" />
        <el-table-column prop="on_site_days" :label="$t('在场天数')" width="76" align="right" />
        <el-table-column prop="settle_days" :label="$t('结算天数')" width="76" align="right" />
        <el-table-column prop="maintenance_days" :label="$t('维修天数')" width="76" align="right" />
        <el-table-column prop="work_hours" :label="$t('工作小时数')" width="88" align="right" />
        <el-table-column prop="work_quantity" :label="$t('工作量')" width="76" align="right" />
        <el-table-column prop="settle_income" :label="`${$t('结算收入')} (Rp)`" min-width="105" align="right">
          <template #default="{ row: r }">{{ fmt(r.settle_income) }}</template>
        </el-table-column>
        <el-table-column prop="depreciation" :label="`${$t('折旧成本')} (Rp)`" min-width="105" align="right">
          <template #default="{ row: r }">{{ fmt(r.depreciation) }}</template>
        </el-table-column>
        <el-table-column prop="direct_cost" :label="`${$t('直接支出')} (Rp)`" min-width="105" align="right">
          <template #default="{ row: r }">{{ fmt(r.direct_cost) }}</template>
        </el-table-column>
        <el-table-column prop="total_cost" :label="`${$t('合计支出')} (Rp)`" min-width="105" align="right">
          <template #default="{ row: r }">{{ fmt(r.total_cost) }}</template>
        </el-table-column>
        <el-table-column prop="profit" :label="`${$t('盈利')} (Rp)`" min-width="105" align="right">
          <template #default="{ row: r }">
            <span :class="(Number(r.profit) || 0) >= 0 ? 'profit-text' : 'loss-text'">{{ fmt(r.profit) }}</span>
          </template>
        </el-table-column>
      </AdaptiveTable>
      <div v-else-if="!detail?.loading" class="equip-empty">{{ $t('暂无设备明细数据') }}</div>
    </div>
  </div>
</template>

<script setup lang="ts">
import AdaptiveTable from './AdaptiveTable.vue'
import { useI18n } from 'vue-i18n'
import { dictText } from '../utils/dictText'

// 设备类型的字典多语言显示
const dictCell = (_row: any, _col: any, value: any) => dictText(value)

const { t } = useI18n()

const props = defineProps<{
  row: any
  year: number
  detail?: { loading: boolean; rows: any[]; totals: any } | null
}>()

const fmt = (v: any) => {
  const n = Number(v) || 0
  if (n === 0) return '-'
  return n.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

const money = (v: any) => {
  const n = Number(v) || 0
  return n.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

const summaries = ({ columns }: any) => {
  const totals = props.detail?.totals
  return columns.map((col: any) => {
    if (!col.property) return ''
    if (col.property === 'equipment_code') return t('合计')
    const v = totals?.[col.property]
    if (v == null) return ''
    return ['settle_income', 'depreciation', 'direct_cost', 'total_cost', 'profit'].includes(col.property) ? money(v) : String(v)
  })
}
</script>

<script lang="ts">
export default { name: 'ReportEquipDetail', inheritAttrs: false }
</script>

<style scoped>
.equip-detail-wrap {
  max-width: calc(100vw - 230px);
}

.equip-detail-inner {
  padding: 8px 10px;
  min-height: 48px;
}

.equip-detail-title {
  font-size: 12px;
  font-weight: 600;
  color: #606266;
  margin-bottom: 6px;
}

.equip-detail-table :deep(.el-table__footer .cell) {
  font-weight: 600;
}

.equip-empty {
  font-size: 12px;
  color: #909399;
  padding: 8px 0;
}

.profit-text { color: #67c23a; }
.loss-text { color: #f56c6c; }
</style>
