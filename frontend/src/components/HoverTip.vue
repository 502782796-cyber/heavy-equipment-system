<template>
  <!-- 共享悬浮提示：整页只挂载一个 tooltip，由单元格调用 show/hide 驱动（避免表格每格一个 el-tooltip 造成卡顿） -->
  <el-tooltip
    :visible="visible"
    :virtual-ref="triggerEl"
    virtual-triggering
    :placement="placement"
  >
    <template #content>
      <div v-for="(line, i) in lines" :key="i">{{ line }}</div>
    </template>
  </el-tooltip>
</template>

<script setup lang="ts">
import { ref, shallowRef, onBeforeUnmount } from 'vue'

type TipContent = string | string[]

const props = withDefaults(defineProps<{
  placement?: string
  // 悬浮多久后显示（ms）：鼠标快速划过单元格时不会逐格弹出
  delay?: number
}>(), {
  placement: 'top',
  delay: 300
})

const visible = ref(false)
const triggerEl = shallowRef<HTMLElement>()
const lines = ref<string[]>([])
let timer: ReturnType<typeof setTimeout> | undefined

// content 支持传函数：仅在真正显示时才计算提示文本
const show = (el: HTMLElement, content: TipContent | (() => TipContent)) => {
  clearTimeout(timer)
  timer = setTimeout(() => {
    const c = typeof content === 'function' ? content() : content
    lines.value = Array.isArray(c) ? c : [c]
    triggerEl.value = el
    visible.value = true
  }, props.delay)
}

const hide = () => {
  clearTimeout(timer)
  visible.value = false
}

onBeforeUnmount(() => clearTimeout(timer))

defineExpose({ show, hide })
</script>
