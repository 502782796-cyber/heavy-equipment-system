<template>
  <div class="login-container">
    <div class="brand">
      <svg width="46" height="36" viewBox="0 0 46 36" fill="#ffb32a" aria-hidden="true">
        <path d="M0 32 17 3h10L10 32Zm15 0L30 6l16 26H34l-4-8-5 8Z" />
      </svg>
      DONGSHENG
    </div>

    <!-- 语言切换 -->
    <div class="locale-switch">
      <el-dropdown trigger="click" @command="handleLocaleChange">
        <button type="button" class="locale-trigger">{{ currentLocaleName }}<el-icon class="el-icon--right"><ArrowDown /></el-icon></button>
        <template #dropdown>
          <el-dropdown-menu>
            <el-dropdown-item v-for="l in LOCALES" :key="l.code" :command="l.code" :class="{ 'locale-active': locale === l.code }">
              {{ l.name }}
            </el-dropdown-item>
          </el-dropdown-menu>
        </template>
      </el-dropdown>
    </div>

    <div class="login-card">
      <div class="eyebrow" aria-hidden="true">SYSTEM ACCESS</div>
      <h1>{{ $t('东昇项目运营管理系统') }}</h1>
      <p>{{ $t('专业项目运营管理平台') }}</p>

      <!-- 表单 -->
      <el-form :model="form" :rules="rules" ref="formRef" @submit.prevent="handleLogin" class="login-form">
        <el-form-item prop="username">
          <el-input
            v-model="form.username"
            :placeholder="$t('请输入用户名或邮箱')"
            :aria-label="$t('请输入用户名或邮箱')"
            autocomplete="username"
            prefix-icon="User"
            size="large"
            class="custom-input"
          />
        </el-form-item>
        <el-form-item prop="password">
          <el-input
            v-model="form.password"
            type="password"
            :placeholder="$t('请输入密码')"
            :aria-label="$t('请输入密码')"
            autocomplete="current-password"
            prefix-icon="Lock"
            size="large"
            show-password
            class="custom-input"
          />
        </el-form-item>
        <el-form-item style="margin-bottom: 0">
          <el-button
            class="login-btn"
            size="large"
            :loading="loading"
            native-type="submit"
          >
            {{ loading ? $t('登录中...') : $t('安全登录') }}
            <el-icon v-if="!loading"><Right /></el-icon>
          </el-button>
        </el-form-item>
      </el-form>

      <!-- 强制修改密码对话框 -->
      <el-dialog v-model="showChangePassword" :title="$t('修改密码')" width="min(400px, 94vw)" :close-on-click-modal="false" append-to-body class="change-pwd-dialog">
        <el-alert type="warning" :closable="false" style="margin-bottom: 16px">
          {{ $t('首次登录需要修改密码，新密码必须为6位字母或数字') }}
        </el-alert>
        <el-form :model="passwordForm" :rules="passwordRules" ref="passwordFormRef" label-width="80px">
          <el-form-item :label="$t('新密码')" prop="newPassword">
            <el-input v-model="passwordForm.newPassword" type="password" :placeholder="$t('请输入6位新密码')" show-password />
          </el-form-item>
          <el-form-item :label="$t('确认密码')" prop="confirmPassword">
            <el-input v-model="passwordForm.confirmPassword" type="password" :placeholder="$t('再次输入新密码')" show-password />
          </el-form-item>
        </el-form>
        <template #footer>
          <div style="display: flex; justify-content: flex-end; gap: 12px;">
            <el-button @click="handleLogout">{{ $t('退出登录') }}</el-button>
            <el-button type="primary" @click="handleChangePassword" :loading="changingPassword">{{ $t('确认修改') }}</el-button>
          </div>
        </template>
      </el-dialog>
    </div>
  </div>
</template>

<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import { ref, reactive, computed } from 'vue'
import { useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import { useUserStore } from '../stores/user'
import { setLocale, LOCALES } from '../i18n'

const { t, locale } = useI18n()
const currentLocaleName = computed(() => LOCALES.find(l => l.code === locale.value)?.name || '中文')
const handleLocaleChange = (code: string) => setLocale(code)

const router = useRouter()
const userStore = useUserStore()
const formRef = ref()
const loading = ref(false)

import { personnelApi } from '../api'

const form = reactive({
  username: '',
  password: ''
})

const rules = {
  username: [{ required: true, message: t('请输入用户名或邮箱'), trigger: 'blur' }],
  password: [{ required: true, message: t('请输入密码'), trigger: 'blur' }]
}

const showChangePassword = ref(false)
const changingPassword = ref(false)
const passwordFormRef = ref()
const passwordForm = reactive({
  newPassword: '',
  confirmPassword: ''
})

const passwordRules = {
  newPassword: [
    { required: true, message: t('请输入新密码'), trigger: 'blur' },
    { len: 6, message: t('密码必须为6位'), trigger: 'blur' },
    { pattern: /^[a-zA-Z0-9]+$/, message: t('密码只能包含字母和数字'), trigger: 'blur' }
  ],
  confirmPassword: [
    { required: true, message: t('请确认密码'), trigger: 'blur' },
    {
      validator: (rule: any, value: string, callback: any) => {
        if (value !== passwordForm.newPassword) {
          callback(new Error(t('两次输入的密码不一致')))
        } else {
          callback()
        }
      },
      trigger: 'blur'
    }
  ]
}

const handleLogin = async () => {
  if (loading.value || !(await formRef.value.validate().catch(() => false))) return
  loading.value = true
  try {
    const result = await userStore.login(form.username, form.password)
    
    // 检查是否需要强制修改密码
    if (result?.user?.password_changed === false) {
      showChangePassword.value = true
      ElMessage.warning(t('首次登录需要修改密码'))
    } else {
      ElMessage.success(t('登录成功'))
      // 人员账号按菜单权限落地；未配置任何权限时进入提示页
      if (userStore.hasNoMenus) {
        router.push('/no-permission')
      } else {
        router.push(userStore.firstAccessibleMenu || '/')
      }
    }
  } catch (e: any) {
    ElMessage.error(e.response?.data?.error || t('登录失败'))
  } finally {
    loading.value = false
  }
}

const handleChangePassword = async () => {
  await passwordFormRef.value.validate()
  changingPassword.value = true
  try {
    const userId = userStore.userInfo?.id
    if (!userId) {
      ElMessage.error(t('用户信息获取失败'))
      return
    }
    await personnelApi.changePassword(userId, form.password, passwordForm.newPassword)
    ElMessage.success(t('密码修改成功'))
    showChangePassword.value = false
    if (userStore.hasNoMenus) {
      router.push('/no-permission')
    } else {
      router.push(userStore.firstAccessibleMenu || '/')
    }
  } catch (e: any) {
    ElMessage.error(e.response?.data?.error || t('密码修改失败'))
  } finally {
    changingPassword.value = false
  }
}

const handleLogout = () => {
  userStore.logout()
  showChangePassword.value = false
}
</script>

<style scoped>
.login-container {
  --accent: #ffb52e;
  display: grid;
  grid-template-columns: 1fr min(430px, 43vw);
  grid-template-rows: auto 1fr;
  align-items: center;
  box-sizing: border-box;
  min-height: 100vh;
  min-height: 100dvh;
  padding: 4vh 8vw 8vh 5vw;
  gap: 36px 0;
  color: white;
  background:
    linear-gradient(90deg, transparent 32%, #06112038 54%, #061120e8),
    url('../assets/mine.jpg') 30% center / cover no-repeat #091422;
}
.brand, .locale-trigger, .eyebrow {
  display: flex;
  align-items: center;
  gap: 10px;
}
.brand {
  font: italic 900 21px Arial, sans-serif;
  letter-spacing: 1.5px;
  text-shadow: 0 2px 8px #061120;
}
.locale-switch { justify-self: end; }
.locale-trigger {
  padding: 9px 14px;
  background: #09132280;
  color: white;
  border: 1px solid #ffffff40;
  border-radius: 20px;
  cursor: pointer;
}
.locale-trigger:hover { border-color: var(--accent); }
.login-card {
  grid-column: 2;
  padding: clamp(26px, 3vw, 44px);
  border: 1px solid #ffffff30;
  border-radius: 22px;
  background: linear-gradient(140deg, #19283bdb, #08111eed);
  backdrop-filter: blur(22px);
  box-shadow: 0 26px 70px #0005;
  --el-color-primary: var(--accent);
}
.eyebrow {
  color: var(--accent);
  font: bold 12px monospace;
  letter-spacing: 2px;
}
.eyebrow::before {
  content: '';
  width: 29px;
  height: 12px;
  transform: skew(-28deg);
  background: repeating-linear-gradient(90deg, currentColor 0 6px, transparent 6px 10px);
}
h1 { margin: 18px 0 10px; font-size: clamp(23px, 2vw, 29px); line-height: 1.35; color: white; }
p { margin: 0 0 34px; color: #b2c2d5; font-size: 14px; }
.login-form .el-form-item { margin-bottom: 25px; }
.custom-input {
  --el-input-bg-color: #050e1c99;
  --el-input-text-color: white;
  --el-input-placeholder-color: #98a9bf;
  --el-input-icon-color: #b4c5da;
  --el-input-border-color: #ffffff30;
  --el-input-border-radius: 10px;
  --el-input-height: 52px;
}
.custom-input :deep(.el-icon) { font-size: 18px; }
.login-btn {
  width: 100%;
  height: 52px;
  margin-top: 6px;
  color: #1d1608;
  background: linear-gradient(105deg, #ffca56, #ff9e16);
  border: none;
  border-radius: 10px;
  font-size: 16px;
  font-weight: 700;
  box-shadow: 0 6px 24px #ffa51a24;
}
.login-btn :deep(.el-icon:last-child) { margin-left: 12px; }
.login-btn:hover { filter: brightness(1.09); }
@media (prefers-reduced-motion: no-preference) {
  .login-card { animation: enter .55s ease-out; }
  .login-btn :deep(.el-icon) { transition: transform .2s; }
  .login-btn:hover :deep(.el-icon:last-child) { transform: translateX(5px); }
}
@keyframes enter {
  from { opacity: 0; transform: translateY(16px); }
}
@media (max-width: 800px) {
  .login-container {
    grid-template-columns: minmax(0, 1fr) max-content;
    padding: 24px 5vw 42px;
    row-gap: 22vh;
    background-position: center, 30% top;
    background-size: cover, auto 76%;
  }
  .login-card { grid-column: 1 / -1; width: min(430px, 90vw); box-sizing: border-box; justify-self: center; }
  .brand { font-size: 15px; gap: 5px; letter-spacing: .5px; }
  .brand svg { width: 32px; }
  .locale-trigger { white-space: nowrap; padding: 8px; gap: 4px; }
}
</style>
