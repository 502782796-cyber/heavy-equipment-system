import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import { authApi } from '../api'
import { CONTROLLED_MENU_PATHS, VISIBLE_MENU_PATHS } from '../config/menus'

export const useUserStore = defineStore('user', () => {
  const token = ref(localStorage.getItem('token') || '')
  const userInfo = ref<any>(null)

  // 页面刷新时从 localStorage 恢复用户信息
  try {
    const savedUserInfo = localStorage.getItem('userInfo')
    if (savedUserInfo) {
      userInfo.value = JSON.parse(savedUserInfo)
    }
  } catch {
    // ignore
  }

  function saveUserInfo(user: any) {
    userInfo.value = user
    localStorage.setItem('userInfo', JSON.stringify(user))
  }

  async function login(username: string, password: string) {
    const res: any = await authApi.login({ username, password })
    token.value = res.token
    saveUserInfo(res.user)
    localStorage.setItem('token', res.token)
    return res
  }

  // 从服务端拉取最新用户信息（含菜单权限），用于页面刷新后同步权限变更
  async function refreshUserInfo() {
    if (!token.value) return null
    try {
      const res: any = await authApi.getMe()
      saveUserInfo(res.data)
      return res.data
    } catch (e: any) {
      // 账号已被关闭 → 强制退出
      if (e?.response?.status === 403) {
        await logout()
        window.location.href = '/login'
      }
      return null
    }
  }

  async function logout() {
    if (token.value) {
      try {
        await authApi.logout()
      } catch {
        // 网络异常不阻止本地退出，未结束的会话通过心跳超时判定离线
      }
    }
    token.value = ''
    userInfo.value = null
    localStorage.removeItem('token')
    localStorage.removeItem('userInfo')
  }

  // 计算属性：统一获取显示名称（兼容 name 和 username 字段）
  const displayName = computed(() => {
    if (!userInfo.value) return ''
    return userInfo.value.name || userInfo.value.username || ''
  })

  // 菜单权限：null = 不受限（管理员），数组 = 仅可见指定菜单（人员账号）
  const menuPermissions = computed<string[] | null>(() => {
    const perms = userInfo.value?.menu_permissions
    if (perms === null || perms === undefined) return null
    if (!Array.isArray(perms)) return null
    return perms.filter((p: any) => typeof p === 'string')
  })

  // 判断某个菜单路径是否可见
  function hasMenuAccess(path: string): boolean {
    const perms = menuPermissions.value
    if (perms === null) return true // 管理员/未受限
    // 不在受控清单里的路由（如 /no-permission）始终放行
    if (!CONTROLLED_MENU_PATHS.includes(path)) return true
    return perms.includes(path)
  }

  // 第一个有权限的菜单，用于登录后落地页与无权限跳转（优先菜单中可见项，隐藏项兼容兜底）
  const firstAccessibleMenu = computed<string | null>(() => {
    const perms = menuPermissions.value
    const accessible = perms === null
      ? VISIBLE_MENU_PATHS[0] || CONTROLLED_MENU_PATHS[0] || null
      : VISIBLE_MENU_PATHS.find(p => perms.includes(p))
        || CONTROLLED_MENU_PATHS.find(p => perms.includes(p))
        || null
    return accessible
  })

  // 是否人员账号且没有任何菜单权限
  const hasNoMenus = computed(() => {
    return menuPermissions.value !== null && firstAccessibleMenu.value === null
  })

  return {
    token, userInfo, displayName, menuPermissions, firstAccessibleMenu, hasNoMenus,
    login, logout, refreshUserInfo, hasMenuAccess
  }
})
