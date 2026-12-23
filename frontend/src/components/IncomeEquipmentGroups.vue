<template>
  <section class="group-panel" :class="{ expanded }" :aria-label="$t('设备分组')" @keydown.esc="expanded = false">
    <header class="group-head">
      <h3>{{ $t('设备分组') }}</h3>
      <el-input
        v-model="search" clearable class="group-search" :prefix-icon="Search"
        :placeholder="$t('搜索类型或型号')" :aria-label="$t('搜索类型或型号')"
      />
      <button type="button" class="expand-groups" :title="expandLabel" :aria-label="expandLabel" @click="expanded = !expanded">
        <el-icon :size="16"><component :is="expanded ? ScaleToOriginal : FullScreen" /></el-icon>
        <span>{{ expandLabel }}</span>
      </button>
    </header>

    <div ref="list" class="group-list">
      <table :aria-label="$t('设备分组')" :style="{ '--row-height': rowHeight + 'px' }">
        <colgroup><col class="type-col" /><col /><col class="qty-col" /></colgroup>
        <thead ref="head">
          <tr><th>{{ $t('设备类型') }}</th><th>{{ $t('规格型号') }}</th><th>{{ $t('台数') }}</th></tr>
        </thead>
        <tbody>
          <tr v-for="g in visible" :key="g.type + '|' + g.model" class="group-row">
            <td>
              <div class="eq-name" :title="g.label">
                <i :style="{ background: g.color }"></i><span>{{ g.label }}</span>
              </div>
            </td>
            <td><span class="spec-cell" :title="g.model">{{ g.model || '—' }}</span></td>
            <td><strong class="qty-cell">{{ g.count }}</strong></td>
          </tr>
        </tbody>
      </table>
      <div v-if="!filtered.length" class="empty-note">{{ $t(search ? '没有匹配的设备分组' : '暂无数据') }}</div>
    </div>

    <footer class="group-footer">
      <span aria-live="polite">{{ $t('共 {n} 组', { n: filtered.length }) }} · <b>{{ units }} {{ $t('台') }}</b></span>
      <el-pagination
        v-model:current-page="page" :total="filtered.length" :page-size="pageSize" :pager-count="5"
        layout="prev, pager, next" size="small" hide-on-single-page
      />
    </footer>
  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { FullScreen, ScaleToOriginal, Search } from '@element-plus/icons-vue'

const { t } = useI18n()
const props = defineProps<{
  groups: { type: string; label: string; model: string; count: number; color: string }[]
}>()
const expanded = defineModel<boolean>('expanded', { required: true })
const selectedType = defineModel<string>('selectedType', { required: true })
const expandLabel = computed(() => t(expanded.value ? '还原布局' : '放大查看'))
const query = ref('')
// 从构成图选中类型时精确匹配，编辑搜索框后恢复按类型或型号模糊查找。
const search = computed({
  get: () => selectedType.value ? t(selectedType.value) : query.value,
  set(value: string) {
    selectedType.value = ''
    query.value = value
  }
})
const filtered = computed(() => {
  if (selectedType.value) return props.groups.filter(g => g.type === selectedType.value)
  const term = query.value.trim().toLowerCase()
  if (!term) return props.groups
  return props.groups.filter(g => [g.label, g.type, g.model].some(s => s.toLowerCase().includes(term)))
})
const units = computed(() => filtered.value.reduce((sum, g) => sum + g.count, 0))

const list = ref<HTMLElement>()
const head = ref<HTMLElement>()
const page = ref(1)
const pageSize = ref(8)
const rowHeight = ref(36)
const visible = computed(() => filtered.value.slice((page.value - 1) * pageSize.value, page.value * pageSize.value))
watch(selectedType, type => { if (type) query.value = '' })
watch(filtered, () => { page.value = 1 })

// 面板由父级网格分配高度。按实际剩余空间排整行，放大/还原时保留原页首行。
function fitRows() {
  if (!list.value?.clientHeight || !head.value) return
  const available = list.value.clientHeight - head.value.offsetHeight
  const size = Math.max(1, Math.floor(available / (expanded.value ? 44 : 36)))
  const first = (page.value - 1) * pageSize.value
  pageSize.value = size
  page.value = Math.floor(first / size) + 1
  rowHeight.value = Math.floor(available / size)
}
let observer: ResizeObserver
onMounted(() => {
  observer = new ResizeObserver(fitRows)
  observer.observe(list.value!)
  observer.observe(head.value!)
})
onBeforeUnmount(() => observer.disconnect())
</script>

<style scoped>
.group-panel {
  container-type: inline-size;
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
  padding: 12px 14px 10px;
  border: 1px solid var(--rule);
  border-radius: 10px;
  color: var(--ink);
}
.group-head, .group-footer, .expand-groups, .eq-name {
  display: flex;
  align-items: center;
  gap: 8px;
}
.group-head h3 { flex: none; margin: 0 auto 0 0; font-size: 15px; }
.group-search { width: min(50%, 250px); }
.group-search :deep(.el-input__wrapper) { border-radius: 7px; font-size: 13px; }
.expand-groups {
  justify-content: center;
  gap: 5px;
  min-width: 32px;
  min-height: 32px;
  padding: 0 8px;
  border: 1px solid #cfdef2;
  background: #f4f8fe;
  color: #3468ae;
  border-radius: 7px;
  font-size: 13px;
  cursor: pointer;
}
.expand-groups:hover { background: #e6f0ff; }
.group-list { flex: 1; min-height: 185px; contain: size; }
table {
  width: 100%;
  border-spacing: 0;
  table-layout: fixed;
  font-size: 14px;
  text-align: center;
  --grid: #d5e1ee;
}
.type-col { width: 31%; }
.qty-col { width: 16%; }
th, td {
  box-sizing: border-box;
  padding: 0 6px;
  border: 0 solid var(--grid);
  border-width: 0 1px 1px 0;
}
th:first-child, td:first-child { border-left-width: 1px; }
th {
  height: 34px;
  border-top-width: 1px;
  color: #435d79;
  font-size: 13px;
  font-weight: 600;
  background: #eff5fb;
}
th:first-child { border-top-left-radius: 7px; }
th:last-child { border-top-right-radius: 7px; }
td { height: var(--row-height); }
.group-row:nth-child(even) { background: #f8fafd; }
.group-row:hover { background: #edf5ff; }
.eq-name { justify-content: center; font-weight: 600; gap: 6px; }
.eq-name i { flex: none; width: 8px; height: 8px; border-radius: 50%; }
.eq-name span, .spec-cell {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow: hidden;
  overflow-wrap: anywhere;
  line-height: 17px;
}
.spec-cell { color: #354f6b; }
.qty-cell { font: 700 15px Arial, sans-serif; color: #355fa1; }
.expanded table, .expanded .qty-cell { font-size: 16px; }
.expanded .eq-name span, .expanded .spec-cell { line-height: 20px; }
.expanded th { height: 40px; font-size: 15px; }
.empty-note { margin: 34px auto; text-align: center; color: var(--muted); font-size: 14px; }
.group-footer { min-height: 26px; justify-content: space-between; flex-wrap: wrap; font-size: 13px; color: var(--muted); }
.group-footer b { color: var(--ink); }
.group-footer :deep(.el-pagination) { padding: 0; }
@container (max-width: 410px) {
  .expand-groups span { display: none; }
  .group-search { min-width: 0; }
  .type-col { width: 32%; }
  .qty-col { width: 18%; }
  th, td { padding-inline: 3px; }
  table { font-size: 13px; }
  .group-footer { font-size: 12px; gap: 4px; }
}
</style>
