<script setup lang="ts">
import { onBeforeUnmount, onMounted, shallowRef, useAttrs } from 'vue'
import { ElTable, type TableInstance } from 'element-plus'

defineOptions({ inheritAttrs: false })
const attrs = useAttrs()
const table = shallowRef<TableInstance>()
const hints = new WeakMap<object, number>()
let frame = 0
let measuredWidth = 0
let resize: ResizeObserver
let changes: MutationObserver

// Keep the header, fixed columns and body in the same Element Plus layout.
function fitColumns(root: HTMLElement, instance: TableInstance) {
  const columns = instance.columns
  const width = root.clientWidth
  if (!columns.length || !width) return
  const dense = width / columns.length < 80
  root.toggleAttribute('data-dense', dense)
  const font = width / columns.length < 100 ? 12 : width < 1350 ? 13 : 14
  const pad = dense ? 2 : width / columns.length < 110 ? 3 : 5
  root.style.setProperty('--fit-font', font + 'px')
  root.style.setProperty('--fit-pad', pad + 'px')
  const ctx = document.createElement('canvas').getContext('2d')!
  ctx.font = font + 'px ' + getComputedStyle(root).fontFamily
  const measure = (text: string) => Math.ceil(ctx.measureText(text.trim()).width)
  const costSummary = root.closest('.cost-summary') && columns.some(c => c.property === 'category')
  const projectReport = root.classList.contains('project-report-table')
  const sizes = columns.map(col => {
    if (!hints.has(col)) hints.set(col, Number(col.width || col.minWidth) || 80)
    const hint = hints.get(col)!
    if (['selection', 'index', 'expand'].includes(col.type)) {
      return { floor: 36, min: 36, ideal: 40, weight: 0 }
    }
    const cells = root.getElementsByClassName(col.id)
    const heading = cells[0]
    const month = heading?.querySelector('.mhead')
    const label = col.label || (dense && month ? month.textContent?.replace('(Rp)', '') : heading?.textContent) || ''
    const extra = col.sortable ? 25 : heading?.querySelector('.el-icon') ? 18 : 0
    const header = month && dense ? 37 : Math.ceil(measure(label) * 1.07) + extra
    let content = 0
    let controls = 0
    let numeric = true
    // Bound measurement cost on unpaginated reports.
    for (let i = 0; i < Math.min(cells.length, 41); i++) {
      const cell = cells[i]
      if (cell.tagName !== 'TD' || (cell as HTMLTableCellElement).colSpan > 1) continue
      const text = cell.textContent?.trim() || ''
      content = Math.max(content, measure(text))
      if (text && !/^(Rp\s*)?[-+\d,.:/%\s]+$/.test(text)) numeric = false
      const buttons = cell.querySelectorAll<HTMLElement>('.el-button, .el-switch, .el-rate')
      if (buttons.length && !cell.querySelector('.proj-drill')) {
        let total = 0
        buttons.forEach(b => { total += b.offsetWidth + 6 })
        controls = Math.max(controls, total)
      }
      if (cell.querySelector('.el-tag')) content = Math.max(content, measure(text) + 16)
      if (cell.querySelector('.el-rate')) controls = Math.max(controls, 124)
      if (cell.querySelector('.el-input, .el-select')) controls = Math.max(controls, Math.min(90, hint))
    }
    const space = pad * 2 + 5
    if (numeric) content = Math.ceil(content * 1.07)
    content = Math.max(header, content)
    const ideal = Math.max(controls + space, Math.min(content + space, Math.max(160, hint * 1.35)), Math.min(100, hint * 0.68))
    const min = Math.min(ideal, Math.max(controls + space, 40, Math.min(76, header + space), numeric ? Math.min(140, content + space) : 0))
    // Reserve both project columns before distributing space to amounts.
    if (projectReport && col.fixed) {
      const daily = columns.length > 25
      let floor = 50 // Element Plus tooltip minimum
      if (col.property === 'parent_name') {
        const budget = Math.floor(width * (daily ? 0.12 : 0.15))
        floor = Math.min(budget, hint, Math.max(88, content + space))
      } else if (col.property === 'project_name') {
        floor = Math.min(hint, Math.floor(width * (daily ? 0.13 : 0.16)))
      }
      return { floor, min: Math.max(min, floor), ideal: Math.max(ideal, floor), weight: 1 }
    }
    // Merged expense categories and the inline details link need space even in the 12-month view.
    if (costSummary && col.fixed) {
      const floor = col.property === 'total' ? 84 : hint
      return { floor, min: Math.max(min, floor), ideal: Math.max(ideal, floor), weight: 1 }
    }
    const floor = projectReport && (width < 900 || columns.length > 25) ? 16 : columns.length > 25 ? 24 : 34
    return { floor: Math.max(floor, controls + space), min, ideal, weight: controls ? 0.15 : Math.min(hint, 220) / 100 }
  })
  // Equal design widths stay equal (e.g. equipment progress and status).
  const progress = columns.findIndex(c => c.columnKey === 'paymentProgress')
  if (progress >= 0 && columns[progress + 1] && hints.get(columns[progress]) === hints.get(columns[progress + 1])) {
    const a = sizes[progress], b = sizes[progress + 1]
    a.ideal = b.ideal = Math.max(a.ideal, b.ideal)
    a.min = b.min = Math.max(a.min, b.min)
  }
  const total = (key: keyof typeof sizes[number]) => sizes.reduce((sum, s) => sum + s[key], 0)
  // On dense monthly reports, compress text before reducing usable control widths.
  const minimum = total('min')
  if (minimum > width) {
    const floor = total('floor')
    const factor = Math.max(0, (width - floor) / (minimum - floor || 1))
    for (const s of sizes) s.min = s.floor + (s.min - s.floor) * factor
  }
  const min = total('min'), ideal = total('ideal'), weight = total('weight') || 1
  const ratio = Math.max(0, (width - min) / (ideal - min || 1))
  const widths = sizes.map(s => Math.floor(width >= ideal
    ? s.ideal + (width - ideal) * s.weight / weight
    : s.min + (s.ideal - s.min) * ratio))
  // Distribute rounding remainders without widening utility columns.
  let left = width - widths.reduce((a, b) => a + b, 0)
  for (const i of widths.keys()) {
    if (left <= 0) break
    if (progress >= 0 && (i === progress || i === progress + 1)) continue
    widths[i]++
    left--
  }
  if (columns.some((col, i) => col.width !== widths[i])) {
    columns.forEach((col, i) => { col.width = widths[i] })
    instance.doLayout()
  }
}

function fitRows(root: HTMLElement) {
  const body = root.querySelector<HTMLElement>('.el-table__body')
  const count = body?.querySelectorAll(':scope > tbody > tr.el-table__row:not([style*="display: none"])').length
  if (!count) {
    root.removeAttribute('data-fit-rows')
    return
  }
  const main = root.closest<HTMLElement>('.el-main')
  let available = parseFloat(String(attrs.maxHeight ?? attrs['max-height'] ?? ''))
  const standalone = main && !root.closest('.el-dialog, .el-drawer, .el-table__expanded-cell')
  if (attrs.height) available = root.clientHeight
  else if (standalone && !Number.isFinite(available) && (main.querySelector('.el-pagination') || root.closest('.inventory-page, .dicts'))) {
    // Measure the space after the table too, including the pager and card padding.
    let bottom = 0
    for (let node: HTMLElement | null = root; node && node !== main; node = node.parentElement) {
      const parent = node.parentElement!
      if (parent === main) bottom += parseFloat(getComputedStyle(main).paddingBottom)
      else bottom += Math.max(0, parent.getBoundingClientRect().bottom - node.getBoundingClientRect().bottom)
    }
    available = main.getBoundingClientRect().bottom - main.scrollTop - root.getBoundingClientRect().top - bottom
  }
  if (!Number.isFinite(available)) return
  const head = root.querySelector<HTMLElement>('.el-table__header-wrapper')?.offsetHeight || 0
  const foot = root.querySelector<HTMLElement>('.el-table__footer-wrapper')?.offsetHeight || 0
  const height = Math.max(window.innerHeight < 700 ? 18 : 19, Math.min(40, Math.floor((available - head - foot - 3) / count)))
  root.style.setProperty('--fit-row', height + 'px')
  if (root.classList.contains('project-report-table')) {
    root.style.setProperty('--parent-lines', String(Math.max(1, Math.floor((height - 1) / 14))))
  }
  root.setAttribute('data-fit-rows', '')
}

function schedule() {
  if (frame) return
  frame = requestAnimationFrame(() => {
    frame = 0
    const instance = table.value
    const root = instance?.$el as HTMLElement
    if (!instance || !root?.clientWidth) return
    if (measuredWidth !== root.clientWidth) {
      measuredWidth = root.clientWidth
      fitColumns(root, instance)
    }
    fitRows(root)
  })
}

function showFullText(event: MouseEvent) {
  const cell = (event.target as Element).closest<HTMLElement>('.project-report-table .num-cell:not(.alloc-cell), .cell')
  if (!cell || cell.matches('.el-tooltip') || cell.querySelector('.due-amount, button, input, [title]')) return
  if (cell.scrollWidth > cell.clientWidth) cell.title = cell.textContent?.trim() || ''
  else cell.removeAttribute('title')
}

onMounted(() => {
  const root: HTMLElement = table.value!.$el
  resize = new ResizeObserver(schedule)
  resize.observe(root)
  const main = root.closest('.el-main')
  if (main) resize.observe(main)
  const header = root.querySelector('.el-table__header-wrapper')
  if (header) resize.observe(header)
  changes = new MutationObserver(() => {
    measuredWidth = 0
    schedule()
  })
  changes.observe(root, { childList: true, characterData: true, subtree: true })
  schedule()
})
onBeforeUnmount(() => {
  cancelAnimationFrame(frame)
  changes?.disconnect()
  resize?.disconnect()
})
</script>

<template>
  <ElTable ref="table" v-bind="attrs" class="adaptive-table" @mouseover="showFullText">
    <template v-for="(_, name) in $slots" #[name]="props">
      <slot :name="name" v-bind="props || {}" />
    </template>
  </ElTable>
</template>
