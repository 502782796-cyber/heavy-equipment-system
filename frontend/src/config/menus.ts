// 左侧菜单统一配置
// Layout 渲染菜单、人员权限配置、路由守卫均以此为准
export interface MenuItem {
  path: string
  label: string
  icon: string
  hidden?: boolean // 为 true 时不在左侧菜单/权限配置中展示（路由仍可直接访问）
  group?: string // 所属菜单分组（MENU_GROUPS 的 key），左侧菜单中归入该分组的子菜单
}

export interface MenuGroup {
  label: string
  icon: string
}

// 菜单分组：分组本身不受权限控制，组内有可见子菜单时才显示
export const MENU_GROUPS: Record<string, MenuGroup> = {
  equipment: { label: '设备管理', icon: 'Setting' },
  project: { label: '项目管理', icon: 'OfficeBuilding' },
  inventory: { label: '物料管理', icon: 'Goods' },
  data: { label: '数据管理', icon: 'DataBoard' },
  system: { label: '系统管理', icon: 'Tools' },
}

export const MENU_ITEMS: MenuItem[] = [
  { path: '/dashboard', label: '仪表盘', icon: 'DataAnalysis', hidden: true },
  { path: '/bigscreen', label: '可视化大屏', icon: 'Monitor' },
  { path: '/equipment', label: '设备档案', icon: 'Box', group: 'equipment' },
  { path: '/contracts', label: '合同档案', icon: 'Tickets', group: 'equipment' },
  { path: '/repayment', label: '设备还款', icon: 'Coin', group: 'equipment' },
  { path: '/project', label: '项目档案', icon: 'Folder', group: 'project' },
  { path: '/customers', label: '客户档案', icon: 'UserFilled', group: 'project' },
  { path: '/settlement', label: '项目结算', icon: 'Document', group: 'project' },
  { path: '/inventory/materials', label: '物料档案', icon: 'Goods', group: 'inventory' },
  { path: '/inventory/inbound', label: '入库管理', icon: 'Download', group: 'inventory' },
  { path: '/inventory/outbound', label: '出库管理', icon: 'Upload', group: 'inventory' },
  { path: '/inventory/warehouses', label: '仓库管理', icon: 'House', group: 'inventory' },
  { path: '/inventory/suppliers', label: '供应商档案', icon: 'Shop', group: 'inventory' },
  { path: '/personnel', label: '人员档案', icon: 'User' },
  { path: '/cost', label: '支出明细', icon: 'Money', group: 'data' },
  { path: '/income', label: '收入明细', icon: 'Wallet', group: 'data' },
  { path: '/summary', label: '收支汇总', icon: 'DataLine', group: 'data' },
  { path: '/report', label: '统计报表', icon: 'TrendCharts', group: 'data' },
  { path: '/approval', label: '审批管理', icon: 'Stamp' },
  // 任务派发入口已迁移至可视化大屏资产条「待办任务」卡片（路由保留，不再受菜单权限控制）
  { path: '/user-activity', label: '用户数据', icon: 'DataAnalysis', group: 'system' },
  { path: '/logs', label: '操作日志', icon: 'List', group: 'system' },
  { path: '/scheduled-tasks', label: '定时任务', icon: 'AlarmClock', group: 'system' },
  { path: '/dicts', label: '字典管理', icon: 'Collection', group: 'system' },
]

// 受权限控制的菜单路径集合
export const CONTROLLED_MENU_PATHS = MENU_ITEMS.map(m => m.path)

// 菜单中实际展示的路径（排除隐藏项），用于落地页/默认跳转
export const VISIBLE_MENU_PATHS = MENU_ITEMS.filter(m => !m.hidden).map(m => m.path)
