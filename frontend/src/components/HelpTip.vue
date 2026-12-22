<template>
  <el-popover
    :width="width"
    :placement="placement"
    trigger="hover"
    :show-after="120"
    popper-class="help-tip-popper"
  >
    <template #reference>
      <el-icon class="help-tip-icon"><QuestionFilled /></el-icon>
    </template>
    <div style="font-size: 12px; line-height: 18px; color: #606266">
      <div v-if="title" style="font-weight: 600; margin-bottom: 4px">{{ title }}</div>
      <div>{{ content }}</div>
    </div>
  </el-popover>
</template>

<script setup lang="ts">
import { QuestionFilled } from '@element-plus/icons-vue'

withDefaults(defineProps<{
  content: string
  title?: string
  width?: number
  placement?: 'top' | 'top-start' | 'top-end' | 'bottom' | 'bottom-start' | 'bottom-end' | 'left' | 'right'
}>(), {
  title: '',
  width: 280,
  placement: 'top'
})
</script>

<style scoped>
/* 帮助问号图标：跟在标签/表头文字后面，悬停变色 */
.help-tip-icon {
  font-size: 14px;
  color: #a8abb2;
  cursor: help;
  vertical-align: -2px;
  margin-left: 4px;
  transition: color 0.15s;
}

.help-tip-icon:hover {
  color: #409eff;
}
</style>
