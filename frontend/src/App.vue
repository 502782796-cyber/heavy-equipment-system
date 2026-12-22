<template>
  <el-config-provider :locale="epLocale">
    <router-view />
  </el-config-provider>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import zhCn from 'element-plus/es/locale/lang/zh-cn'
import en from 'element-plus/es/locale/lang/en'
import id from 'element-plus/es/locale/lang/id'

const { locale } = useI18n()
const epLocale = computed(() => {
  if (locale.value === 'en') return en
  if (locale.value === 'id') return id
  return zhCn
})
</script>

<style>
* {
  margin: 0;
  padding: 0;
  box-sizing: border-box;
}

#app {
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif;
  -webkit-font-smoothing: antialiased;
  -moz-osx-font-smoothing: grayscale;
  height: 100vh;
  color: var(--color-text-primary);
}

.el-menu {
  border-right: none !important;
}

/* 卡片统一圆角 */
.el-card {
  border-radius: 12px !important;
  border-color: var(--color-border) !important;
}

/* 按钮圆角 */
.el-button--primary {
  border-radius: 8px;
}

/* 输入框圆角 */
.el-input__wrapper {
  border-radius: 8px !important;
}

/* 表格头部背景 */
.el-table th.el-table__cell {
  background-color: #F5F8FF !important;
  color: var(--color-text-secondary);
}

/* 对话框圆角 */
.el-dialog {
  border-radius: 16px !important;
}

/* Tag 圆角 */
.el-tag {
  border-radius: 6px;
}
</style>
