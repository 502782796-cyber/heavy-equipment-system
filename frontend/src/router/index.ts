import { createRouter, createWebHistory } from 'vue-router'
import { useUserStore } from '../stores/user'

const routes = [
  {
    path: '/login',
    name: 'Login',
    component: () => import('../views/Login.vue')
  },
  {
    path: '/',
    component: () => import('../views/Layout.vue'),
    redirect: '/bigscreen',
    children: [
      {
        path: 'dashboard',
        name: 'Dashboard',
        component: () => import('../views/Dashboard.vue'),
        meta: { title: '仪表盘' }
      },
      {
        path: 'bigscreen',
        name: 'BigScreen',
        component: () => import('../views/BigScreen.vue'),
        meta: { title: '可视化大屏' }
      },
      {
        path: 'equipment',
        name: 'Equipment',
        component: () => import('../views/Equipment.vue'),
        meta: { title: '设备档案' }
      },
      {
        path: 'project',
        name: 'Project',
        component: () => import('../views/Project.vue'),
        meta: { title: '项目档案' }
      },
      {
        path: 'personnel',
        name: 'Personnel',
        component: () => import('../views/Personnel.vue'),
        meta: { title: '人员档案' }
      },
      {
        path: 'settlement',
        name: 'Settlement',
        component: () => import('../views/Settlement.vue'),
        meta: { title: '项目结算' }
      },
      {
        path: 'customers',
        name: 'Customers',
        component: () => import('../views/Customer.vue'),
        meta: { title: '客户档案' }
      },
      {
        path: 'contracts',
        name: 'Contracts',
        component: () => import('../views/Contracts.vue'),
        meta: { title: '合同档案' }
      },
      {
        path: 'inventory/materials',
        name: 'InventoryMaterials',
        component: () => import('../views/InventoryMaterials.vue'),
        meta: { title: '物料档案' }
      },
      {
        path: 'inventory/warehouses',
        name: 'InventoryWarehouses',
        component: () => import('../views/InventoryWarehouses.vue'),
        meta: { title: '仓库管理' }
      },
      {
        path: 'inventory/inbound',
        name: 'InventoryInbound',
        component: () => import('../views/InventoryInbound.vue'),
        meta: { title: '入库管理' }
      },
      {
        path: 'inventory/outbound',
        name: 'InventoryOutbound',
        component: () => import('../views/InventoryOutbound.vue'),
        meta: { title: '出库管理' }
      },
      {
        path: 'inventory/suppliers',
        name: 'InventorySuppliers',
        component: () => import('../views/InventorySuppliers.vue'),
        meta: { title: '供应商档案' }
      },
      {
        path: 'cost',
        name: 'Cost',
        component: () => import('../views/Cost.vue'),
        meta: { title: '支出明细' }
      },
      {
        path: 'summary',
        name: 'Summary',
        component: () => import('../views/Summary.vue'),
        meta: { title: '收支汇总' }
      },
      {
        path: 'cost-summary',
        redirect: to => ({ path: '/summary', query: { ...to.query, tab: 'cost' } })
      },
      {
        path: 'income',
        name: 'Income',
        component: () => import('../views/Income.vue'),
        meta: { title: '收入明细' }
      },
      {
        path: 'income-summary',
        redirect: to => ({ path: '/summary', query: { ...to.query, tab: 'income' } })
      },
      {
        path: 'repayment',
        name: 'Repayment',
        component: () => import('../views/Repayment.vue'),
        meta: { title: '设备还款' }
      },
      {
        path: 'report',
        name: 'Report',
        component: () => import('../views/Report.vue'),
        meta: { title: '统计报表' }
      },
      {
        path: 'user-activity',
        name: 'UserActivity',
        component: () => import('../views/UserActivity.vue'),
        meta: { title: '用户数据' }
      },
      {
        path: 'logs',
        name: 'Logs',
        component: () => import('../views/Logs.vue'),
        meta: { title: '操作日志' }
      },
      {
        path: 'scheduled-tasks',
        name: 'ScheduledTasks',
        component: () => import('../views/ScheduledTasks.vue'),
        meta: { title: '定时任务' }
      },
      {
        path: 'dicts',
        name: 'Dicts',
        component: () => import('../views/Dicts.vue'),
        meta: { title: '字典管理' }
      },
      {
        path: 'approval',
        name: 'Approval',
        component: () => import('../views/Approval.vue'),
        meta: { title: '审批管理' }
      },
      {
        path: 'task-flows',
        name: 'TaskFlows',
        component: () => import('../views/TaskFlow.vue'),
        meta: { title: '任务派发' }
      },
      {
        path: 'equipment-calendar',
        name: 'EquipmentCalendar',
        component: () => import('../views/EquipmentCalendar.vue'),
        meta: { title: '设备日历' }
      },
      {
        path: 'no-permission',
        name: 'NoPermission',
        component: () => import('../views/NoPermission.vue'),
        meta: { title: '无访问权限' }
      }
    ]
  }
]

const router = createRouter({
  history: createWebHistory(),
  routes
})

router.beforeEach((to, from, next) => {
  const token = localStorage.getItem('token')
  if (to.path !== '/login' && !token) {
    next('/login')
    return
  }
  if (to.path === '/login' && token) {
    next('/')
    return
  }
  if (!token || to.path === '/login') {
    next()
    return
  }

  // 已登录：校验菜单权限（人员账号只能访问已配置的菜单）
  const userStore = useUserStore()

  // 无访问权限的菜单 → 跳到第一个有权限的菜单，都没有则去提示页
  if (to.path !== '/no-permission' && !userStore.hasMenuAccess(to.path)) {
    next(userStore.firstAccessibleMenu || '/no-permission')
    return
  }
  // 已有可用菜单时不停留在提示页
  if (to.path === '/no-permission' && !userStore.hasNoMenus) {
    next(userStore.firstAccessibleMenu || '/')
    return
  }
  next()
})

export default router
