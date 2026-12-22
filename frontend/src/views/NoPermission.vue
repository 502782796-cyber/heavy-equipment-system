<template>
  <div class="no-permission">
    <el-empty :image-size="120">
      <template #description>
        <p class="main-text">{{ $t('您的账号暂未配置任何菜单权限') }}</p>
        <p class="sub-text">{{ $t('请联系管理员在「人员档案 → 权限」中为您配置可见功能') }}</p>
      </template>
      <el-button type="primary" @click="handleLogout">{{ $t('退出登录') }}</el-button>
    </el-empty>
  </div>
</template>

<script setup lang="ts">
import { useRouter } from 'vue-router'
import { useUserStore } from '../stores/user'

const router = useRouter()
const userStore = useUserStore()

const handleLogout = () => {
  userStore.logout()
  router.push('/login')
}
</script>

<style scoped>
.no-permission {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 60vh;
}
.main-text {
  font-size: 16px;
  font-weight: 600;
  color: #303133;
  margin: 0 0 6px;
}
.sub-text {
  font-size: 13px;
  color: #909399;
  margin: 0;
}
</style>
