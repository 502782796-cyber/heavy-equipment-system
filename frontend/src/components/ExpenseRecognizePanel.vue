<template>
  <div class="erp-panel">
    <!-- 头部：图标 + 标题 + 清空 -->
    <div class="erp-head">
      <div class="erp-ico"><el-icon :size="18"><MagicStick /></el-icon></div>
      <div class="erp-titles">
        <div class="erp-title">{{ $t('智能识别') }}<span class="erp-badge">{{ $t('一键归类') }}</span></div>
        <div class="erp-sub">{{ $t('粘贴整段报销信息，自动归类到上方表单') }}</div>
      </div>
      <el-button type="primary" size="small" class="erp-run" :disabled="!text.trim()" @click="doRecognize">
        <el-icon style="margin-right: 4px"><MagicStick /></el-icon>{{ $t('一键识别并填充') }}
      </el-button>
      <el-button link type="primary" :disabled="!text && !result" @click="doClear">{{ $t('清空') }}</el-button>
    </div>

    <!-- 粘贴区 -->
    <el-input
      v-model="text"
      type="textarea"
      :rows="3"
      resize="vertical"
      :placeholder="$t('将报销信息整段粘贴到此处，例如：\n费用日期：2026-11-20\n所属项目：桑卡拉项目\n费用类型：油品采购\n金额：Rp 1.500.000\n说明：采购柴油用于设备加油')"
      class="erp-input"
    />
    <div class="erp-hint">{{ $t('支持中文 / English / Bahasa Indonesia') }}</div>

    <!-- 识别结果：逐字段命中状态 -->
    <div v-if="result" class="erp-hits">
      <div class="erp-section-title">{{ $t('识别结果') }}</div>
      <div class="erp-chips">
        <div
          v-for="f in fieldDefs"
          :key="f.key"
          class="erp-chip"
          :class="isHit(f.key) ? 'ok' : 'miss'"
        >
          <span class="erp-chip-label">{{ $t(f.label) }}</span>
          <span class="erp-chip-value" :title="String(displayValue(f.key))">{{ displayValue(f.key) }}</span>
          <el-icon class="erp-chip-ico" :size="13"><Check v-if="isHit(f.key)" /><Close v-else /></el-icon>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { ElMessage } from 'element-plus'
import { MagicStick, Check, Close } from '@element-plus/icons-vue'
import { recognizeExpense, type RecognizeCtx, type RecognizeResult } from '../utils/expenseRecognize'

const { t } = useI18n()

const props = defineProps<{
  typeOptions: string[]
  categoryOptions: string[]
  projects: { id: number | string; project_name: string }[]
  /** 字典 parent_value 构建的类型→类别归属映射 */
  typeCategoryMap?: Record<string, string>
}>()

const emit = defineEmits<{ (e: 'fill', fields: Record<string, any>): void }>()

const text = ref('')
const result = ref<RecognizeResult | null>(null)

const ctx = computed<RecognizeCtx>(() => ({
  typeOptions: props.typeOptions || [],
  categoryOptions: props.categoryOptions || [],
  projects: props.projects || [],
  typeCategoryMap: props.typeCategoryMap || {}
}))

const fieldDefs = [
  { key: 'expense_date', label: '费用日期' },
  { key: 'expense_category', label: '支出类别' },
  { key: 'expense_type', label: '费用类型' },
  { key: 'amount', label: '报销金额' },
  { key: 'project_id', label: '所属项目' },
  { key: 'description', label: '费用说明' }
]

function isHit(key: string): boolean {
  const v = result.value?.fields[key]
  return v !== undefined && v !== null && v !== ''
}

function displayValue(key: string): string {
  if (!isHit(key)) return t('未识别')
  const v = result.value!.fields[key]
  if (key === 'amount') return 'Rp ' + Number(v).toLocaleString()
  if (key === 'project_id') {
    const p = (props.projects || []).find(x => x.id === v)
    return p ? p.project_name : String(v)
  }
  const s = String(v)
  if (key === 'expense_type' || key === 'expense_category') return t(s)
  return s.length > 26 ? s.slice(0, 26) + '…' : s
}

function doRecognize() {
  if (!text.value.trim()) {
    ElMessage.warning(t('请先粘贴报销信息'))
    return
  }
  const r = recognizeExpense(text.value, ctx.value)
  result.value = r
  emit('fill', r.fields)
  const n = Object.keys(r.fields).length
  if (n > 0) ElMessage.success(t('已识别并填充 {n} 项信息', { n }))
  else ElMessage.warning(t('未识别到有效信息，请检查粘贴内容或手动填写'))
}

function doClear() {
  text.value = ''
  result.value = null
}
</script>

<style scoped>
.erp-panel {
  margin-top: 2px;
  padding: 10px 14px;
  border: 1px solid #d6e4ff;
  border-radius: 10px;
  background: linear-gradient(135deg, #f0f6ff 0%, #f8fbff 55%, #f2f9f4 100%);
}
.erp-head { display: flex; align-items: center; gap: 8px; margin-bottom: 8px; }
.erp-ico {
  width: 30px; height: 30px; border-radius: 8px; flex-shrink: 0;
  display: flex; align-items: center; justify-content: center;
  color: #fff; background: linear-gradient(135deg, #1677ff, #69b1ff);
  box-shadow: 0 2px 6px rgba(22, 119, 255, 0.3);
}
.erp-titles { flex: 1; min-width: 0; }
.erp-title { font-size: 13.5px; font-weight: 700; color: #1d39c4; display: flex; align-items: center; gap: 8px; }
.erp-badge {
  font-size: 11px; font-weight: 600; color: #1677ff;
  background: rgba(22, 119, 255, 0.1); border: 1px solid rgba(22, 119, 255, 0.3);
  padding: 0 6px; border-radius: 4px; line-height: 17px;
}
.erp-sub { font-size: 11.5px; color: #8c9ab5; margin-top: 1px; }
.erp-run { flex-shrink: 0; }
.erp-input :deep(.el-textarea__inner) {
  font-size: 12.5px; line-height: 1.7; border-radius: 8px;
  background: #fff; box-shadow: 0 0 0 1px #d6e4ff inset;
}
.erp-input :deep(.el-textarea__inner:focus) { box-shadow: 0 0 0 1px #1677ff inset; }
.erp-hint { font-size: 11px; color: #9aa7bf; margin-top: 4px; }
.erp-section-title {
  font-size: 12px; font-weight: 700; color: #44546a;
  margin: 8px 0 6px; display: flex; align-items: center; gap: 6px;
}
.erp-chips { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; }
.erp-chip {
  display: flex; align-items: center; gap: 6px; min-width: 0;
  padding: 4px 8px; border-radius: 7px; background: #fff;
  border: 1px solid #e4eaf4; font-size: 12px;
}
.erp-chip.ok { border-color: rgba(103, 194, 58, 0.45); background: rgba(103, 194, 58, 0.06); }
.erp-chip.miss { border-style: dashed; }
.erp-chip-label { color: #8c9ab5; flex-shrink: 0; }
.erp-chip-value {
  flex: 1; min-width: 0; font-weight: 600; color: #303133;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.erp-chip.miss .erp-chip-value { color: #b6bfcf; font-weight: 400; }
.erp-chip-ico { flex-shrink: 0; }
.erp-chip.ok .erp-chip-ico { color: #67c23a; }
.erp-chip.miss .erp-chip-ico { color: #c0c4cc; }
</style>