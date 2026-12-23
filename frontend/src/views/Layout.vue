<template>
  <el-container class="layout">
    <!-- 侧边栏 -->
    <el-aside :width="collapsed ? '64px' : asideWidth" class="aside" :class="{ collapsed }">
      <!-- Logo 区 -->
      <div v-if="showGroupLogo" class="logo screen-logo">
        <GroupLogo />
      </div>
      <div v-else-if="route.path !== '/bigscreen'" class="logo">
        <div class="logo-icon-wrap">
          <el-icon><OfficeBuilding /></el-icon>
        </div>
        <div v-show="!collapsed" class="logo-info">
          <span class="logo-name" :title="$t('东昇项目运营管理系统')">{{ $t('东昇项目运营管理系统') }}</span>
          <span class="logo-sub">Dongsheng Platform</span>
        </div>
      </div>

      <!-- 导航菜单 -->
      <nav class="nav-menu">
        <template v-for="node in menuTree" :key="node.key">
          <el-tooltip
            v-if="node.type === 'item'"
            :content="$t(node.item.label)"
            placement="right"
            :disabled="!collapsed"
          >
            <router-link
              :to="node.item.path"
              class="nav-item"
              :class="{ active: activeMenu === node.item.path }"
            >
              <span v-if="activeMenu === node.item.path" class="active-bar"></span>
              <el-icon class="nav-icon"><component :is="node.item.icon" /></el-icon>
              <span v-show="!collapsed" class="nav-label">{{ $t(node.item.label) }}</span>
            </router-link>
          </el-tooltip>

          <!-- 菜单分组：展开状态点击折叠/展开子菜单；收起状态悬浮弹出子菜单 -->
          <template v-else>
            <div v-if="!collapsed" class="nav-group">
              <div
                class="nav-item nav-group-title"
                :class="{ 'child-active': isGroupActive(node) }"
                @click="toggleGroup(node.key)"
              >
                <el-icon class="nav-icon"><component :is="node.icon" /></el-icon>
                <span class="nav-label">{{ $t(node.label) }}</span>
                <el-icon class="nav-arrow" :class="{ open: isGroupOpen(node.key) }"><ArrowRight /></el-icon>
              </div>
              <div v-show="isGroupOpen(node.key)" class="nav-sub">
                <router-link
                  v-for="child in node.children"
                  :key="child.path"
                  :to="child.path"
                  class="nav-item nav-sub-item"
                  :class="{ active: activeMenu === child.path }"
                >
                  <span v-if="activeMenu === child.path" class="active-bar"></span>
                  <el-icon class="nav-icon"><component :is="child.icon" /></el-icon>
                  <span class="nav-label">{{ $t(child.label) }}</span>
                </router-link>
              </div>
            </div>
            <el-popover
              v-else
              placement="right-start"
              trigger="hover"
              :show-arrow="false"
              :offset="6"
              :width="208"
              popper-class="nav-group-popper"
            >
              <template #reference>
                <div class="nav-item" :class="{ active: isGroupActive(node) }">
                  <span v-if="isGroupActive(node)" class="active-bar"></span>
                  <el-icon class="nav-icon"><component :is="node.icon" /></el-icon>
                </div>
              </template>
              <div class="nav-pop-title">{{ $t(node.label) }}</div>
              <router-link
                v-for="child in node.children"
                :key="child.path"
                :to="child.path"
                class="nav-pop-item"
                :class="{ active: activeMenu === child.path }"
              >
                <el-icon><component :is="child.icon" /></el-icon>
                <span>{{ $t(child.label) }}</span>
              </router-link>
            </el-popover>
          </template>
        </template>
      </nav>

      <!-- 底部：收起/展开按钮 + 版本信息 -->
      <div class="aside-footer">
        <div
          class="collapse-toggle"
          :title="collapsed ? $t('展开菜单') : $t('收起菜单')"
          @click="toggleCollapse"
        >
          <el-icon class="collapse-icon">
            <Expand v-if="collapsed" />
            <Fold v-else />
          </el-icon>
          <span v-show="!collapsed" class="collapse-text">{{ $t('收起菜单') }}</span>
        </div>
        <span v-show="!collapsed" class="aside-version" :title="APP_VERSION">
          <i class="ver-dot"></i>{{ APP_VERSION }} &copy; {{ APP_COPYRIGHT_YEAR }}
        </span>
      </div>
    </el-aside>

    <!-- 右侧主内容 -->
    <el-container class="main-container">
      <!-- 顶部导航（沉浸页隐藏：可视化大屏/任务派发，控件移入页内顶栏） -->
      <el-header v-if="!isImmersive" class="header">
        <div class="header-left">
          <div class="page-breadcrumb">
            <el-icon class="breadcrumb-icon"><component :is="currentMenuItem?.icon" /></el-icon>
            <span v-if="currentGroup" class="page-group">{{ $t(currentGroup.label) }}</span>
            <span v-if="currentGroup" class="page-sep">/</span>
            <span class="page-title">{{ $t(currentTitle) }}</span>
          </div>
        </div>
        <div class="header-right">
          <el-dropdown trigger="click" @command="handleLocaleChange">
            <span class="locale-trigger">
              <span>{{ currentLocaleName }}</span>
              <el-icon class="el-icon--right"><ArrowDown /></el-icon>
            </span>
            <template #dropdown>
              <el-dropdown-menu>
                <el-dropdown-item v-for="l in LOCALES" :key="l.code" :command="l.code" :class="{ 'locale-active': locale === l.code }">
                  {{ l.name }}
                </el-dropdown-item>
              </el-dropdown-menu>
            </template>
          </el-dropdown>
          <div class="user-info">
            <div class="user-avatar">
              <el-icon><UserFilled /></el-icon>
            </div>
            <div class="user-detail">
              <span class="user-name">{{ userStore.displayName }}</span>
              <span class="user-role">{{ roleLabel }}</span>
            </div>
            <el-dropdown @command="handleCommand" trigger="click">
              <el-icon class="dropdown-trigger"><ArrowDown /></el-icon>
              <template #dropdown>
                <el-dropdown-menu>
                  <el-dropdown-item command="logout">
                    <el-icon><SwitchButton /></el-icon>{{ $t('退出登录') }}
                  </el-dropdown-item>
                </el-dropdown-menu>
              </template>
            </el-dropdown>
          </div>
        </div>
      </el-header>

      <!-- 主内容（沉浸页锁定 overflow，杜绝外层纵向滚动条） -->
      <el-main class="main" :class="{ immersive: isImmersive }">
        <router-view />
      </el-main>
    </el-container>
  </el-container>
</template>

<script setup lang="ts">
import { computed, onMounted, onBeforeUnmount, provide, ref, watch } from 'vue'
import GroupLogo from '../components/GroupLogo.vue'
import { useRouter, useRoute } from 'vue-router'
import { ElMessage } from 'element-plus'
import { useI18n } from 'vue-i18n'
import { setLocale, LOCALES } from '../i18n'
import { useUserStore } from '../stores/user'
import { MENU_ITEMS, MENU_GROUPS, type MenuItem } from '../config/menus'
import { APP_VERSION, APP_COPYRIGHT_YEAR } from '../config/app'
import { loadDictTexts } from '../utils/dictText'
import { startActivityHeartbeat } from '../utils/userActivity'
import { startTaskNotify } from '../utils/taskNotify'

const router = useRouter()
const route = useRoute()
const userStore = useUserStore()
const { t, locale } = useI18n()

const currentLocaleName = computed(() => LOCALES.find(l => l.code === locale.value)?.name || '中文')
const handleLocaleChange = (code: string) => setLocale(code)

// 侧边栏收起/展开（状态持久化，刷新后保持）
const COLLAPSE_KEY = 'sidebar_collapsed'
// 历史版本误将语言与侧栏收起共用 '***' 键名互相覆盖（语言每次启动被重置），清理脏键
localStorage.removeItem('***')
const collapsed = ref(localStorage.getItem(COLLAPSE_KEY) === '1')
// 大屏仅在侧栏展开时使用侧栏标识，其余情况由大屏顶栏展示。
const showGroupLogo = computed(() => route.path === '/bigscreen' && !collapsed.value)
provide('groupLogoInSidebar', showGroupLogo)
// 英文/印尼语的菜单文案明显更长，切到这两种语言时把侧边栏放宽，避免菜单折行、品牌名被截断
const asideWidth = computed(() => (locale.value === 'zh-CN' ? '220px' : '264px'))
const toggleCollapse = () => {
  collapsed.value = !collapsed.value
  localStorage.setItem(COLLAPSE_KEY, collapsed.value ? '1' : '0')
}

// 窄屏（<768px）：侧边栏默认收为 64px 图标栏，保证内容区可用宽度；回到宽屏恢复原收起状态
const narrow = ref(false)
let wideCollapsed = collapsed.value
let narrowMql: MediaQueryList | null = null
const applyNarrow = (isN: boolean) => {
  if (isN === narrow.value) return
  if (isN) {
    wideCollapsed = collapsed.value
    collapsed.value = true
  } else {
    collapsed.value = wideCollapsed
  }
  narrow.value = isN
  localStorage.setItem(COLLAPSE_KEY, collapsed.value ? '1' : '0')
}
const onNarrowChange = (e: MediaQueryListEvent) => applyNarrow(e.matches)

let stopActivityHeartbeat: (() => void) | undefined
let stopTaskNotify: (() => void) | undefined
onBeforeUnmount(() => {
  stopActivityHeartbeat?.()
  stopTaskNotify?.()
  narrowMql?.removeEventListener('change', onNarrowChange)
})

// 进入页面时同步服务端最新的菜单权限（管理员修改后无需重新登录，刷新即生效）
onMounted(async () => {
  stopActivityHeartbeat = startActivityHeartbeat()
  // 全局新任务提醒：收到指派/转派时右下角弹窗（含沉浸页）
  stopTaskNotify = startTaskNotify(router, t)
  narrowMql = window.matchMedia('(max-width: 768px)')
  applyNarrow(narrowMql.matches)
  narrowMql.addEventListener('change', onNarrowChange)
  // 字典多语言文本（部门、岗位、设备类型等）进入系统时加载一次
  loadDictTexts()
  await userStore.refreshUserInfo()
  // 权限被收回时，若停留在无权限页面则自动跳走
  if (userStore.token && !userStore.hasMenuAccess(route.path)) {
    router.replace(userStore.firstAccessibleMenu || '/no-permission')
  }
})

// 根据当前账号菜单权限过滤左侧菜单（管理员全部可见；隐藏项不展示）
const menuItems = computed(() => MENU_ITEMS.filter(item => !item.hidden && userStore.hasMenuAccess(item.path)))

// 菜单树：带 group 的菜单归入分组，分组出现在其第一个可见子菜单的位置
type NavNode =
  | { type: 'item'; key: string; item: MenuItem }
  | { type: 'group'; key: string; label: string; icon: string; children: MenuItem[] }
const menuTree = computed<NavNode[]>(() => {
  const nodes: NavNode[] = []
  const groups = new Map<string, Extract<NavNode, { type: 'group' }>>()
  for (const item of menuItems.value) {
    const g = item.group && MENU_GROUPS[item.group]
    if (!g) {
      nodes.push({ type: 'item', key: item.path, item })
      continue
    }
    let node = groups.get(item.group!)
    if (!node) {
      node = { type: 'group', key: `group:${item.group}`, label: g.label, icon: g.icon, children: [] }
      groups.set(item.group!, node)
      nodes.push(node)
    }
    node.children.push(item)
  }
  return nodes
})

const activeMenu = computed(() => route.path)
const isGroupActive = (node: NavNode) => node.type === 'group' && node.children.some(c => c.path === activeMenu.value)

// 分组展开状态（持久化；进入组内页面时自动展开所在分组）
const GROUP_OPEN_KEY = 'menu_open_groups'
const openGroups = ref<string[]>((() => {
  try { return JSON.parse(localStorage.getItem(GROUP_OPEN_KEY) || '[]') } catch { return [] }
})())
const isGroupOpen = (key: string) => openGroups.value.includes(key)
const toggleGroup = (key: string) => {
  openGroups.value = isGroupOpen(key) ? openGroups.value.filter(k => k !== key) : [...openGroups.value, key]
  localStorage.setItem(GROUP_OPEN_KEY, JSON.stringify(openGroups.value))
}
watch(() => [activeMenu.value, menuTree.value] as const, () => {
  const node = menuTree.value.find(n => isGroupActive(n))
  if (node && !isGroupOpen(node.key)) toggleGroup(node.key)
}, { immediate: true })

// 沉浸页（大屏/任务派发）：隐藏系统顶栏消除顶部留白，语言/账号控件由页内顶栏承担
const isImmersive = computed(() => route.path === '/bigscreen' || route.path === '/task-flows')
const currentTitle = computed(() => route.meta.title as string || '')
const currentMenuItem = computed(() => MENU_ITEMS.find(item => item.path === route.path))
const currentGroup = computed(() => {
  const g = currentMenuItem.value?.group
  return g ? MENU_GROUPS[g] : null
})

const roleLabel = computed(() => {
  const roleMap: Record<string, string> = {
    admin: t('系统管理员'),
    project_manager: t('项目经理'),
    equipment_admin: t('设备管理员'),
    operator: t('操作员'),
    finance: t('财务人员'),
    personnel: t('普通员工'),
  }
  const role = (userStore.userInfo as any)?.role || ''
  return roleMap[role] || role
})

const handleCommand = async (command: string) => {
  if (command === 'logout') {
    await userStore.logout()
    ElMessage.success(t('已退出登录'))
    router.push('/login')
  }
}
</script>

<style scoped>
.layout {
  height: 100vh;
  overflow: hidden;
}

/* ===================== 侧边栏 ===================== */
.aside {
  background-color: var(--color-sidebar-bg);
  display: flex;
  flex-direction: column;
  overflow: hidden;
  box-shadow: var(--shadow-sidebar);
  z-index: 10;
  transition: width 0.25s ease;
}

/* Logo 区 */
.logo {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 0 16px;
  height: 64px;
  background: linear-gradient(135deg, #0F2347 0%, #0A1628 100%);
  border-bottom: 1px solid rgba(255, 255, 255, 0.06);
  flex-shrink: 0;
  overflow: hidden;
  white-space: nowrap;
}

.screen-logo {
  height: 56px;
  justify-content: center;
}
.screen-logo img { width: 154px; }

/* 收起状态：Logo 居中 */
.aside.collapsed .logo {
  justify-content: center;
  padding: 0;
}

.logo-icon-wrap {
  width: 36px;
  height: 36px;
  border-radius: 10px;
  background: linear-gradient(135deg, #1677FF, #00D4FF);
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  box-shadow: 0 4px 12px rgba(22, 119, 255, 0.4);
}

.logo-icon-wrap .el-icon {
  font-size: 20px;
  color: #fff;
}

.logo-info {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
  overflow: hidden;
}

.logo-name {
  font-size: 12px;
  font-weight: 700;
  color: #fff;
  line-height: 1.35;
  /* 长文案（英/印尼语）允许折行完整显示，最多 3 行；中文仍为单行 */
  white-space: normal;
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
  overflow: hidden;
}

.logo-sub {
  font-size: 10px;
  color: #4D7BB8;
  letter-spacing: 1px;
}

/* 菜单导航 */
.nav-menu {
  flex: 1;
  overflow-y: auto;
  padding: 12px 0;
  scrollbar-width: thin;
  scrollbar-color: transparent transparent;
}
.nav-menu:hover { scrollbar-color: rgba(0, 212, 255, .3) transparent; }
.nav-menu::-webkit-scrollbar { width: 5px; }
.nav-menu::-webkit-scrollbar-track { background: transparent; }
.nav-menu::-webkit-scrollbar-thumb { background: transparent; border-radius: 3px; }
.nav-menu:hover::-webkit-scrollbar-thumb { background: rgba(0, 212, 255, .25); }
.nav-menu::-webkit-scrollbar-thumb:hover { background: rgba(0, 212, 255, .5); }

.nav-item {
  position: relative;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 0 18px;
  height: 44px;
  color: var(--color-text-menu);
  text-decoration: none;
  font-size: 14px;
  transition: all 0.2s;
  margin: 2px 0;
}

.nav-item:hover {
  background: rgba(22, 119, 255, 0.08);
  color: #C8D8F0;
}

.nav-item.active {
  background: rgba(22, 119, 255, 0.15);
  color: #fff;
  font-weight: 600;
}

.nav-item.active .nav-icon {
  color: #00D4FF;
}

/* 激活左侧竖线 */
.active-bar {
  position: absolute;
  left: 0;
  top: 50%;
  transform: translateY(-50%);
  width: 3px;
  height: 60%;
  background: #00D4FF;
  border-radius: 0 2px 2px 0;
  box-shadow: 0 0 8px rgba(0, 212, 255, 0.6);
}

.nav-icon {
  font-size: 16px;
  flex-shrink: 0;
}

.nav-label {
  flex: 1;
  min-width: 0;
  /* 菜单文案不折行，超长时省略（三种语言下均能完整显示） */
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* 收起状态：菜单项仅显示图标并居中 */
.aside.collapsed .nav-item {
  justify-content: center;
  padding: 0;
}

/* 菜单分组 */
.nav-group-title {
  cursor: pointer;
  user-select: none;
}

.nav-group-title.child-active .nav-icon {
  color: #00D4FF;
}

.nav-arrow {
  font-size: 12px;
  transition: transform 0.2s;
}

.nav-arrow.open {
  transform: rotate(90deg);
}

.nav-sub {
  background: rgba(0, 0, 0, 0.12);
}

.nav-sub-item {
  padding-left: 44px;
  height: 40px;
  font-size: 13px;
}

/* 收起状态的分组弹出菜单（内容在本组件模板中，scoped 样式可生效） */
.nav-pop-title {
  padding: 4px 10px 8px;
  font-size: 12px;
  color: #8BA3C7;
  border-bottom: 1px solid rgba(255, 255, 255, 0.08);
  margin-bottom: 4px;
}

.nav-pop-item {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 36px;
  padding: 0 10px;
  border-radius: 6px;
  color: var(--color-text-menu);
  text-decoration: none;
  font-size: 13px;
  transition: all 0.2s;
}

.nav-pop-item span {
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.nav-pop-item:hover {
  background: rgba(22, 119, 255, 0.12);
  color: #C8D8F0;
}

.nav-pop-item.active {
  background: rgba(22, 119, 255, 0.2);
  color: #fff;
  font-weight: 600;
}

/* 侧边栏底部 */
.aside-footer {
  padding: 8px 10px 10px;
  border-top: 1px solid rgba(255, 255, 255, 0.06);
  color: #2D4A72;
  font-size: 11px;
  flex-shrink: 0;
}

/* 收起/展开按钮 */
.collapse-toggle {
  display: flex;
  align-items: center;
  gap: 10px;
  height: 36px;
  padding: 0 8px;
  margin-bottom: 6px;
  border-radius: 8px;
  cursor: pointer;
  color: var(--color-text-menu);
  font-size: 13px;
  transition: all 0.2s;
  white-space: nowrap;
  overflow: hidden;
}

.collapse-toggle:hover {
  background: rgba(22, 119, 255, 0.12);
  color: #C8D8F0;
}

.collapse-icon {
  font-size: 16px;
  flex-shrink: 0;
}

.aside.collapsed .collapse-toggle {
  justify-content: center;
  padding: 0;
}

.aside-version {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin: 2px 8px 0;
  padding: 3px 10px;
  border-radius: 999px;
  background: rgba(22, 119, 255, 0.18);
  border: 1px solid rgba(0, 212, 255, 0.35);
  color: #BFD8F7;
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.3px;
  line-height: 1.5;
  white-space: nowrap;
}

/* 版本号前的呼吸小点，与菜单高亮同一套青色，深色侧栏上更醒目 */
.aside-version .ver-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--color-accent);
  box-shadow: 0 0 6px var(--color-accent);
  flex-shrink: 0;
}

/* ===================== 主内容区 ===================== */
.main-container {
  flex: 1;
  overflow: hidden;
  display: flex;
  flex-direction: column;
}

/* 顶部导航 */
.header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  background: var(--color-card-bg);
  box-shadow: var(--shadow-header);
  padding: 0 24px;
  height: 60px;
  z-index: 9;
  flex-shrink: 0;
}

.page-breadcrumb {
  display: flex;
  align-items: center;
  gap: 8px;
}

.breadcrumb-icon {
  font-size: 18px;
  color: var(--color-primary);
}

.page-title {
  font-size: 16px;
  font-weight: 600;
  color: var(--color-text-primary);
}

.page-group,
.page-sep {
  font-size: 14px;
  color: var(--color-text-secondary);
}

/* 用户信息 */
.header-right {
  display: flex;
  align-items: center;
  gap: 16px;
}

.locale-trigger {
  display: flex;
  align-items: center;
  gap: 6px;
  cursor: pointer;
  font-size: 13px;
  color: var(--color-text-secondary);
  padding: 6px 10px;
  border-radius: 8px;
  outline: none;
  transition: background 0.2s;
  white-space: nowrap;
}

.locale-trigger:hover {
  background: rgba(0, 0, 0, 0.04);
}

.locale-active {
  color: var(--el-color-primary);
  font-weight: 600;
}

.user-info {
  display: flex;
  align-items: center;
  gap: 10px;
  cursor: pointer;
}

.user-avatar {
  width: 36px;
  height: 36px;
  border-radius: 50%;
  background: linear-gradient(135deg, #1677FF, #00D4FF);
  display: flex;
  align-items: center;
  justify-content: center;
  color: #fff;
  font-size: 18px;
  box-shadow: 0 2px 8px rgba(22, 119, 255, 0.3);
}

.user-detail {
  display: flex;
  flex-direction: column;
  gap: 1px;
}

/* 窄屏：顶栏隐藏用户名/角色文本，避免页面标题折行 */
@media (max-width: 768px) {
  .user-detail {
    display: none;
  }
  .header {
    padding: 0 12px;
  }
  /* 窄屏面包屑单行：分组名可省略号收缩，页名不折行，避免竖排堆字 */
  .header-left {
    flex: 1;
    min-width: 0;
  }
  .page-breadcrumb {
    min-width: 0;
    gap: 6px;
  }
  .page-group,
  .page-sep {
    white-space: nowrap;
  }
  .page-group {
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .page-title {
    white-space: nowrap;
  }
  .header-right {
    gap: 8px;
    flex-shrink: 0;
  }
}

.user-name {
  font-size: 13px;
  font-weight: 600;
  color: var(--color-text-primary);
  line-height: 1.2;
}

.user-role {
  font-size: 11px;
  color: var(--color-text-secondary);
  line-height: 1.2;
}

.dropdown-trigger {
  font-size: 14px;
  color: #8BA3C7;
  cursor: pointer;
  transition: color 0.2s;
}
.dropdown-trigger:hover {
  color: var(--color-primary);
}

/* 主内容区域 */
.main {
  background: var(--color-page-bg);
  padding: 20px;
  overflow: auto;
  flex: 1;
}
/* 沉浸页（大屏/任务派发）：页内自行管理滚动，主内容区不产生纵向滚动条 */
.main.immersive { overflow: hidden; }
</style>

<style>
/* 收起状态分组弹出层容器（teleport 到 body，需全局样式）：与侧栏同色 */
.el-popover.el-popper.nav-group-popper {
  background: var(--color-sidebar-bg);
  border: 1px solid rgba(255, 255, 255, 0.08);
  padding: 8px 6px;
  min-width: 0;
}

/* ===================== 全局新任务弹窗（teleport 到 body） ===================== */
/* 与任务派发指挥台同套深色科技风：深蓝底 + 青色辉光描边 + 顶部渐变光条 */
.el-notification.task-notify {
  width: min(372px, calc(100vw - 32px));
  padding: 14px 16px 14px 18px;
  background: linear-gradient(150deg, #10233F 0%, #0B1A30 55%, #0D1F3A 100%);
  border: 1px solid rgba(0, 212, 255, 0.32);
  border-radius: 14px;
  box-shadow: 0 14px 44px rgba(2, 10, 24, 0.55), 0 0 24px rgba(0, 212, 255, 0.14);
  overflow: hidden;
}
.el-notification.task-notify::before {
  content: '';
  position: absolute;
  left: 0;
  top: 0;
  right: 0;
  height: 2px;
  background: linear-gradient(90deg, transparent, #00D4FF 30%, #1677FF 70%, transparent);
}
.el-notification.task-notify .el-notification__group {
  margin-left: 0;
  margin-right: 10px;
}
.el-notification.task-notify .el-notification__title {
  display: flex;
  align-items: center;
  gap: 8px;
  color: #EAF4FF;
  font-size: 14px;
  font-weight: 700;
  line-height: 20px;
}
/* 标题前呼吸小点：与侧栏版本点同套青色（title 仅支持纯文本，圆点用伪元素画） */
.el-notification.task-notify .el-notification__title::before {
  content: '';
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: #00D4FF;
  box-shadow: 0 0 8px #00D4FF;
  animation: tn-pulse 1.6s ease-in-out infinite;
  flex-shrink: 0;
}
.el-notification.task-notify .el-notification__content {
  margin-top: 8px;
  color: #9DB4D4;
  text-align: left;
}
.el-notification.task-notify .el-notification__closeBtn {
  color: #64809F;
  top: 12px;
  right: 12px;
}
.el-notification.task-notify .el-notification__closeBtn:hover {
  color: #E6F0FF;
}

@keyframes tn-pulse {
  0%, 100% { opacity: 1; transform: scale(1); }
  50% { opacity: 0.45; transform: scale(0.8); }
}

/* 左侧优先级色条：高-红 / 中-琥珀 / 低-青 */
.tn-body {
  display: flex;
  flex-direction: column;
  gap: 6px;
  border-left: 3px solid #F59E0B;
  padding-left: 10px;
}
.tn-body.prio-3 { border-left-color: #FF4D6A; }
.tn-body.prio-1 { border-left-color: #00D4FF; }
.tn-top {
  display: flex;
  align-items: center;
  gap: 8px;
}
.tn-no {
  font-size: 11px;
  letter-spacing: 0.4px;
  color: #7FE7FF;
  font-family: 'JetBrains Mono', 'Courier New', monospace;
}
.tn-prio {
  font-size: 11px;
  line-height: 16px;
  padding: 0 8px;
  border-radius: 8px;
}
.tn-prio.p3 { color: #FF8FA3; background: rgba(255, 77, 106, 0.16); box-shadow: inset 0 0 0 1px rgba(255, 77, 106, 0.4); }
.tn-prio.p2 { color: #FFC96B; background: rgba(245, 158, 11, 0.16); box-shadow: inset 0 0 0 1px rgba(245, 158, 11, 0.4); }
.tn-prio.p1 { color: #7FE7FF; background: rgba(0, 212, 255, 0.14); box-shadow: inset 0 0 0 1px rgba(0, 212, 255, 0.35); }
.tn-title {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
  color: #EAF4FF;
  line-height: 1.45;
  word-break: break-word;
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow: hidden;
}
.tn-meta {
  margin: 0;
  display: flex;
  flex-wrap: wrap;
  gap: 4px 14px;
  font-size: 12px;
  color: #8BA3C7;
}
.tn-due { color: #FFC96B; }
.tn-remark {
  margin: 0;
  font-size: 12px;
  color: #7F97B8;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.tn-view {
  align-self: flex-start;
  margin-top: 4px;
  border: 0;
  cursor: pointer;
  padding: 6px 16px;
  border-radius: 9px;
  font-size: 12px;
  font-weight: 600;
  color: #04121F;
  background: linear-gradient(135deg, #00D4FF, #1677FF);
  box-shadow: 0 4px 14px rgba(0, 180, 255, 0.35);
  transition: all 0.2s;
}
.tn-view:hover {
  transform: translateY(-1px);
  box-shadow: 0 6px 18px rgba(0, 180, 255, 0.5);
}

/* 多条合并汇总卡 */
.tn-item {
  margin: 0;
  display: flex;
  align-items: baseline;
  gap: 8px;
  min-width: 0;
  font-size: 12px;
  color: #C8D8F0;
}
.tn-item .tn-no { flex-shrink: 0; }
.tn-item-title {
  flex: 1;
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.tn-more {
  margin: 0;
  font-size: 12px;
  color: #7F97B8;
}
</style>
