<template>
  <div class="tv-list">
    <div v-for="(item, idx) in rows" :key="idx" class="tv-row">
      <el-select v-model="item.kind" :placeholder="$t('差旅类型')" @change="resetFields(item)">
        <el-option v-for="kind in travelKinds" :key="kind" :label="$t(kind)" :value="kind" />
      </el-select>
      <div class="tv-fields">
        <template v-if="item.kind === '住宿'">
          <el-date-picker v-model="item.start_date" type="date" :placeholder="$t('住宿开始日期')" value-format="YYYY-MM-DD" />
          <el-date-picker v-model="item.end_date" type="date" :placeholder="$t('住宿结束日期')" value-format="YYYY-MM-DD" />
        </template>
        <template v-else-if="item.kind === '机票'">
          <el-input v-model="item.departure" :placeholder="$t('出发地点')" maxlength="100" />
          <el-input v-model="item.arrival" :placeholder="$t('到达地点')" maxlength="100" />
        </template>
        <el-input v-else-if="item.kind === '其他'" v-model="item.description" :placeholder="$t('请填写事由说明')" maxlength="200" />
        <span v-else>{{ $t('请先选择差旅类型') }}</span>
      </div>
      <el-input-number v-model="item.amount" :min="0" :precision="2" :controls="false" :placeholder="$t('金额 (Rp)')" />
      <el-button link type="danger" :disabled="rows.length <= 1" :aria-label="$t('删除')" @click="rows.splice(idx, 1)">
        <el-icon><Delete /></el-icon>
      </el-button>
    </div>
    <div class="tv-foot">
      <el-button type="primary" link @click="rows.push(newTravelItem())"><el-icon><Plus /></el-icon>{{ $t('添加事由') }}</el-button>
      <span>{{ $t('合计：') }}<strong>Rp {{ travelTotal(rows).toLocaleString() }}</strong></span>
    </div>
  </div>
</template>

<script setup lang="ts">
import { Delete, Plus } from '@element-plus/icons-vue'
import { newTravelItem, travelKinds, travelTotal, type TravelItem } from '../utils/travelExpense'

const rows = defineModel<TravelItem[]>({ required: true })
function resetFields(item: TravelItem) {
  Object.assign(item, newTravelItem(), { kind: item.kind, amount: item.amount })
}
</script>

<style scoped>
.tv-list { width: 100%; display: grid; gap: 8px; container-type: inline-size; }
.tv-row {
  display: grid;
  grid-template-columns: minmax(96px, 18%) minmax(0, 1fr) minmax(120px, 23%) 20px;
  align-items: center;
  gap: 8px;
  padding: 8px;
  border-radius: 8px;
  border: 1px solid #dce6f2;
  background: #f6f9fc;
}
.tv-fields { display: flex; gap: 8px; align-items: center; font-size: 12px; color: #637790; }
.tv-row :deep(.el-input-number), .tv-fields :deep(.el-input) { min-width: 0; width: 100%; }
.tv-foot { display: flex; align-items: center; justify-content: space-between; color: #526983; font-size: 13px; }
.tv-foot strong { color: #2367bf; font-size: 14px; }
@container (max-width: 595px) {
  .tv-row { grid-template-columns: 1fr 1fr 20px; }
  .tv-fields { grid-row: 2; grid-column: 1 / -1; flex-wrap: wrap; }
  .tv-fields :deep(.el-input) { flex: 1 1 138px; }
}
</style>
