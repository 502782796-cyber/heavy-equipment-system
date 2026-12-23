import axios from 'axios'
import { ElMessage } from 'element-plus'
import { translateBackendMsg } from '../i18n/backend'
import { i18n } from '../i18n'

const api = axios.create({
  baseURL: '/api',
  timeout: 30000,
  maxContentLength: 50 * 1024 * 1024
})

// 请求拦截器 - 添加 token 到请求头
api.interceptors.request.use(
  config => {
    const token = localStorage.getItem('token')
    if (token) {
      config.headers.Authorization = `Bearer ${token}`
    }
    return config
  },
  error => {
    return Promise.reject(error)
  }
)

api.interceptors.response.use(
  response => response.data,
  error => {
    console.error('API Error:', error.message)
    // 翻译后端返回的 error 消息（非中文环境下命中词典才翻译）
    if (error.response?.data?.error) {
      error.response.data.error = translateBackendMsg(error.response.data.error)
    }
    if (error.code === 'ECONNABORTED' || error.message.includes('timeout')) {
      ElMessage.warning(i18n.global.t('请求超时，请检查后端服务是否运行'))
    } else if (error.response?.status === 401) {
      localStorage.removeItem('token')
      window.location.href = '/login'
    }
    return Promise.reject(error)
  }
)

export const authApi = {
  login: (data: any) => api.post('/auth/login', data),
  changePassword: (data: any) => api.post('/auth/change-password', data),
  getMe: () => api.get('/auth/me'),
  logout: () => api.post('/auth/logout', undefined, { timeout: 5000 })
}

export const equipmentApi = {
  getList: (params?: any) => api.get('/equipment', { params }),
  getById: (id: number) => api.get(`/equipment/${id}`),
  getDetail: (id: number) => api.get(`/equipment/detail/${id}`),
  create: (data: any) => api.post('/equipment', data),
  update: (id: number, data: any) => api.put(`/equipment/${id}`, data),
  delete: (id: number) => api.delete(`/equipment/${id}`),
  getTypes: () => api.get('/equipment/types'),
  getStats: (type: string) => api.get(`/equipment/stats/${type}`)
}

export const projectApi = {
  getList: (params?: any) => api.get('/project', { params }),
  getStats: () => api.get('/project/stats'),
  getById: (id: number) => api.get(`/project/${id}`),
  createParent: (data: any) => api.post('/project/parent', data),
  createSub: (data: any) => api.post('/project/sub', data),
  update: (id: number, data: any) => api.put(`/project/${id}`, data),
  delete: (id: number) => api.delete(`/project/${id}`),
  getSubProjects: () => api.get('/project/sub-projects'),
  getEquipment: (projectId: number) => api.get(`/project/${projectId}/equipment`),
  addEquipment: (projectId: number, data: any) => api.post(`/project/${projectId}/equipment`, data),
  addEquipmentBatch: (projectId: number, data: any) => api.post(`/project/${projectId}/equipment/batch`, data),
  removeEquipment: (projectId: number, equipmentId: number) => api.delete(`/project/${projectId}/equipment/${equipmentId}`),
  getAvailableEquipment: (params?: any) => api.get('/project/available/equipment', { params }),
  getEquipmentTypes: () => api.get('/project/equipment-types'),
  getPersonnel: (projectId: number) => api.get(`/project/${projectId}/personnel`),
  addPersonnelBatch: (projectId: number, data: any) => api.post(`/project/${projectId}/personnel/batch`, data),
  removePersonnel: (projectId: number, personnelId: number) => api.delete(`/project/${projectId}/personnel/${personnelId}`),
  getAvailablePersonnel: (params?: any) => api.get('/project/available/personnel', { params })
}

export const personnelApi = {
  getList: (params?: any) => api.get('/personnel', { params }),
  getById: (id: number) => api.get(`/personnel/${id}`),
  getDetail: (id: number) => api.get(`/personnel/${id}`),
  getActive: (params?: any) => api.get('/personnel/active', { params }),
  create: (data: any) => api.post('/personnel', data),
  update: (id: number, data: any) => api.put(`/personnel/${id}`, data),
  delete: (id: number) => api.delete(`/personnel/${id}`),
  getCostCalendar: (personnelId: number, yearMonth: string) => api.get(`/personnel-calendar/personnel/${personnelId}/calendar/${yearMonth}`),
  getCostSummary: (id: number, year: number) => api.get(`/personnel/${id}/cost-summary`, { params: { year } }),
  toggleAccount: (id: number, enabled: boolean) => api.put(`/personnel/${id}/account`, { enabled }),
  getMenuPermissions: (id: number) => api.get(`/personnel/${id}/menu-permissions`),
  saveMenuPermissions: (id: number, menu_permissions: string[]) => api.put(`/personnel/${id}/menu-permissions`, { menu_permissions }),
  changePassword: (id: number, oldPassword: string, newPassword: string) => api.put(`/personnel/${id}/password`, { oldPassword, newPassword })
}

export const settlementApi = {
  getProjects: () => api.get('/settlement/projects'),
  getEquipment: (params: any) => api.get('/settlement/equipment', { params }),
  getProjectMode: (params: any) => api.get('/settlement/project-mode', { params }),
  submit: (data: any) => api.post('/settlement/submit', data),
  getSubmittedDates: (params: any) => api.get('/settlement/submitted-dates', { params }),
  getMonthlySummary: (params: any) => api.get('/settlement/monthly-summary', { params }),
  // 当日产值（单日按设备计价，仅已提交记录计入合计）
  getDaySummary: (params: { project_id: number | null; date: string }) => api.get('/settlement/day-summary', { params }),
  // 当月每日填报状态（日历标记与填报进度）
  getMonthStatus: (params: { project_id: number | null; year: number; month: number }) => api.get('/settlement/month-status', { params }),
  // 任意日期区间汇总（支持跨月，金额按区间总量一次性计价）
  getRangeSummary: (params: { project_id: number | null; start_date: string; end_date: string }) => api.get('/settlement/range-summary', { params }),
  // 区间逐日明细（结算报告明细页）
  getDailyDetail: (params: { project_id: number | null; start_date: string; end_date: string }) => api.get('/settlement/daily-detail', { params }),
  // 未结算区间：起点 = 上一张结算单截止日次日（未结算过则取最早填报日）
  getPendingPeriod: (params: { project_id: number | null }) => api.get('/settlement/pending-period', { params }),
  // 归档本次结算单（导出成功后调用，起点自动推进）
  saveReport: (data: any) => api.post('/settlement/reports', data),
  // 历史结算单
  getReports: (params: { project_id: number | null; limit?: number }) => api.get('/settlement/reports', { params })
}

export const customerApi = {
  // 客户列表（进入页面时后端会先同步子项目客户公司名称）
  getList: (params: any) => api.get('/customer', { params }),
  // 客户名称候选（子项目「客户公司名称」模糊匹配用）
  getNames: (params?: any) => api.get('/customer/names', { params }),
  // 手动从子项目同步客户名单
  sync: () => api.post('/customer/sync'),
  // 客户详情（含名下子项目回款聚合）
  getDetail: (id: number) => api.get(`/customer/${id}`),
  // 客户收入回款流水
  getIncomes: (id: number, params: any) => api.get(`/customer/${id}/incomes`, { params }),
  // 更新客户档案（联系人/人工评分/评语等）
  update: (id: number, data: any) => api.put(`/customer/${id}`, data)
}

export const taskFlowApi = {
  // 任务列表（scope: pending-待我处理 / created-我发起的）
  getList: (params?: any) => api.get('/task-flows', { params }),
  // 任务收件箱：增量拉取指派/转派给我的新节点（右下角新任务弹窗）
  getInbox: (params?: any) => api.get('/task-flows/inbox', { params }),
  // 任务详情（含完整流转轨迹与流程人员）
  getDetail: (id: number) => api.get(`/task-flows/${id}`),
  // 发起任务并直接指派给某人
  create: (data: any) => api.post('/task-flows', data),
  // 当前处理人转派给其他人
  transfer: (id: number, data: any) => api.post(`/task-flows/${id}/transfer`, data),
  confirmCost: (id: number, edits: object[]) => api.post(`/task-flows/${id}/confirm-cost`, { edits }),
  // 当前处理人结束任务
  finish: (id: number, data?: any) => api.post(`/task-flows/${id}/finish`, data || {})
}

export const usageApi = {
  checkin: (data: any) => api.post('/usage/checkin', data),
  checkout: (data: any) => api.post('/usage/checkout', data),
  getList: (params?: any) => api.get('/usage', { params }),
  getActive: () => api.get('/usage/active')
}

export const repaymentApi = {
  getOverview: (params?: any) => api.get('/repayment/overview', { params }),
  // 某月待还设备明细：month=current|next
  getDueDetail: (params?: any) => api.get('/repayment/due-detail', { params }),
  // 单台设备完整还款日历：首付 + 第 1 期至最后一期的逐期还款情况
  getSchedule: (id: number) => api.get(`/repayment/schedule/${id}`)
}

export const costApi = {
  getList: (params?: any) => api.get('/cost', { params }),
  create: (data: any) => api.post('/cost', data),
  update: (id: number, data: any) => api.put(`/cost/${id}`, data),
  delete: (id: number) => api.delete(`/cost/${id}`),
  getSummary: (params?: any) => api.get('/cost/stats/summary', { params }),
  getByProject: () => api.get('/cost/stats/by-project')
}

export const incomeApi = {
  getList: (params?: any) => api.get('/income', { params }),
  create: (data: any) => api.post('/income', data),
  update: (id: number, data: any) => api.put(`/income/${id}`, data),
  delete: (id: number) => api.delete(`/income/${id}`),
  getSummary: (params?: any) => api.get('/income/stats/summary', { params }),
  getByProject: () => api.get('/income/stats/by-project')
}

export const reportApi = {
  getDashboard: () => api.get('/report/dashboard'),
  getBigscreen: () => api.get('/report/bigscreen'),
  getBigscreenDetail: (type: string) => api.get('/report/bigscreen/detail', { params: { type } }),
  // 大屏收入总览下钻：period=yesterday|month|year → 各项目收入明细
  getBigscreenIncomeDetail: (period: string) => api.get('/report/bigscreen/income-detail', { params: { period } }),
  getBigscreenProjectMonthly: (projectId: number) => api.get('/report/bigscreen/project-monthly', { params: { project_id: projectId } }),
  // 大屏产值明细趋势：单项目（或平台 is_platform=1）指定月份逐日产值
  getBigscreenIncomeDaily: (params: { project_id?: number | null; month: string; is_platform?: number }) => api.get('/report/bigscreen/income-daily', { params }),
  // 大屏产值明细趋势：按粒度聚合（month=逐月，可指定年份；year=逐年）
  getBigscreenIncomeTrend: (params: { project_id?: number | null; granularity: 'month' | 'year'; year?: string; is_platform?: number }) => api.get('/report/bigscreen/income-trend', { params }),
  getProjectProfit: (params?: any) => api.get('/report/project-profit', { params }),
  getProjectEquipmentDetail: (params: any) => api.get('/report/project-equipment-detail', { params }),
    getProjectCostDetail: (params: any) => api.get('/report/project-cost-detail', { params }),
    getCostTypeDetail: (params: any) => api.get('/report/cost-type-detail', { params }),
    getIncomeSummary: (params: any) => api.get('/report/income-summary', { params }),
      getIncomeDaily: (params: any) => api.get('/report/income-daily', { params }),
    getProfitSummary: (params: any) => api.get('/report/profit-summary', { params }),
  getProjectDailyDetail: (params: any) => api.get('/report/project-daily-detail', { params }),
  getProjectDailyMatrix: (params: any) => api.get('/report/project-daily-matrix', { params })
}

export const logsApi = {
  getList: (params?: any) => api.get('/logs', { params }),
  getById: (id: number) => api.get(`/logs/${id}`),
  getStats: () => api.get('/logs/stats/summary')
}

export const scheduledTaskApi = {
  getList: () => api.get('/scheduled-tasks'),
  update: (key: string, data: { cron_expr?: string; enabled?: boolean }) => api.put(`/scheduled-tasks/${key}`, data),
  run: (key: string) => api.post(`/scheduled-tasks/${key}/run`),
  previewCron: (expr: string) => api.get('/scheduled-tasks/cron-preview', { params: { expr } }),
  getLogs: (params?: any) => api.get('/scheduled-tasks/logs', { params })
}

// 用户数据（系统管理）
export const userActivityApi = {
  getUsers: (params?: any) => api.get('/user-activity/users', { params }),
  getSessions: (params?: any) => api.get('/user-activity/sessions', { params })
}

// 字典管理（系统管理）
export const dictApi = {
  getTypes: () => api.get('/dicts/types'),
  getOptions: () => api.get('/dicts/options'),
  getItems: (type: string) => api.get(`/dicts/${type}/items`),
  createItem: (type: string, data: any) => api.post(`/dicts/${type}/items`, data),
  updateItem: (type: string, id: number, data: any) => api.put(`/dicts/${type}/items/${id}`, data),
  deleteItem: (type: string, id: number) => api.delete(`/dicts/${type}/items/${id}`)
}

export const approvalApi = {
  getFlows: () => api.get('/approval/flows'),
  getFlowById: (id: number) => api.get(`/approval/flows/${id}`),
  getFlowByType: (flowType: string) => api.get(`/approval/flows/type/${flowType}`),
  getMyRequests: (params?: any) => api.get('/approval/requests/my', { params }),
  getPendingRequests: (params?: any) => api.get('/approval/requests/pending', { params }),
  getRequestDetail: (id: number) => api.get(`/approval/requests/${id}`),
  createRequest: (data: any) => api.post('/approval/requests', data),
  approveRequest: (id: number, data: any) => api.post(`/approval/requests/${id}/approve`, data),
  syncRequestIncome: (id: number, data: any) => api.post(`/approval/requests/${id}/sync-income`, data),
  withdrawRequest: (id: number) => api.post(`/approval/requests/${id}/withdraw`),
  getStats: () => api.get('/approval/stats'),
  // 审批设置相关
  getAvailableApprovers: () => api.get('/approval/settings/available-approvers'),
  getFlowApprovers: (flowId: number) => api.get(`/approval/settings/approvers/${flowId}`),
  saveFlowApprovers: (flowId: number, approvers: any[]) => api.put(`/approval/settings/approvers/${flowId}`, { approvers }),
  getAllApprovers: () => api.get('/approval/settings/all-approvers'),
  // 抄送相关
  getCcRequests: (params?: any) => api.get('/approval/requests/cc', { params }),
  getFlowCc: (flowId: number) => api.get(`/approval/settings/cc/${flowId}`),
  saveFlowCc: (flowId: number, cc_users: any[]) => api.put(`/approval/settings/cc/${flowId}`, { cc_users }),
  getAllCc: () => api.get('/approval/settings/all-cc'),
  // 统计相关
  getPendingCount: () => api.get('/approval/stats/pending-count'),
  getCcUnreadCount: () => api.get('/approval/stats/cc-unread-count'),
  markCcRead: (id: number) => api.post(`/approval/requests/${id}/cc-read`)
}

export const leaveApi = {
  getMyBalance: () => api.get('/leave/my-balance'),
  getBalance: (personnelId: number) => api.get(`/leave/balance/${personnelId}`),
  getBalanceBatch: (ids: number[]) => api.get('/leave/balance/batch', { params: { ids: ids.join(',') } }),
  getRecords: () => api.get('/leave/records'),
  updateQuota: (personnelId: number, data: any) => api.put(`/leave/quota/${personnelId}`, data)
}

export const contractApi = {
  getList: (params?: any) => api.get('/contract', { params }),
  getById: (id: number) => api.get(`/contract/${id}`),
  getOptions: () => api.get('/contract/options'),
  create: (data: any) => api.post('/contract', data),
  update: (id: number, data: any) => api.put(`/contract/${id}`, data),
  delete: (id: number) => api.delete(`/contract/${id}`)
}

// 物料管理（仓库 / 物料 / 供应商 / 入库 / 出库 / 库存流水）
export const inventoryApi = {
  // 仓库管理
  getWarehouses: (params?: any) => api.get('/inventory/warehouses', { params }),
  getWarehouseOptions: () => api.get('/inventory/warehouses/options'),
  getWarehouseManagerOptions: () => api.get('/inventory/warehouses/managers/options'),
  createWarehouse: (data: any) => api.post('/inventory/warehouses', data),
  updateWarehouse: (id: number, data: any) => api.put(`/inventory/warehouses/${id}`, data),
  deleteWarehouse: (id: number) => api.delete(`/inventory/warehouses/${id}`),
  getWarehouseMaterials: (id: number, params?: any) => api.get(`/inventory/warehouses/${id}/materials`, { params }),
  // 物料档案
  getMaterials: (params?: any) => api.get('/inventory/materials', { params }),
  getMaterialOptions: (params?: any) => api.get('/inventory/materials/options', { params }),
  createMaterial: (data: any) => api.post('/inventory/materials', data),
  updateMaterial: (id: number, data: any) => api.put(`/inventory/materials/${id}`, data),
  deleteMaterial: (id: number) => api.delete(`/inventory/materials/${id}`),
  getMaterialLogs: (id: number) => api.get(`/inventory/materials/${id}/logs`),
  // 分仓库存
  getMaterialStocks: (id: number) => api.get(`/inventory/materials/${id}/stocks`),
  // 供应商
  getSuppliers: (params?: any) => api.get('/inventory/suppliers', { params }),
  getSupplierOptions: () => api.get('/inventory/suppliers/options'),
  createSupplier: (data: any) => api.post('/inventory/suppliers', data),
  updateSupplier: (id: number, data: any) => api.put(`/inventory/suppliers/${id}`, data),
  deleteSupplier: (id: number) => api.delete(`/inventory/suppliers/${id}`),
  // 入库单
  getInboundList: (params?: any) => api.get('/inventory/inbound', { params }),
  getInboundDetail: (id: number) => api.get(`/inventory/inbound/${id}`),
  createInbound: (data: any) => api.post('/inventory/inbound', data),
  voidInbound: (id: number) => api.post(`/inventory/inbound/${id}/void`),
  // 出库单
  getOutboundList: (params?: any) => api.get('/inventory/outbound', { params }),
  getOutboundDetail: (id: number) => api.get(`/inventory/outbound/${id}`),
  createOutbound: (data: any) => api.post('/inventory/outbound', data),
  voidOutbound: (id: number) => api.post(`/inventory/outbound/${id}/void`),
  updateOutboundReceipt: (id: number, attachments: any[]) => api.put(`/inventory/outbound/${id}/receipt`, { attachments }),
  // 统计
  getSummary: (params?: any) => api.get('/inventory/summary', { params })
}

export default api
