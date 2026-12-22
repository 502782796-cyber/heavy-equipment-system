# 请假假期管理功能（2026-09-17）

## 功能概述

1. **人员档案**：新增「假期额度」四个字段（年假/事假/病假/福利假，天/年），管理员在人员编辑/查看对话框中维护
2. **审批管理-请假单**：
   - 员工（人员账号）可自行提交请假，表单顶部实时显示本人各假期「额度/已用/剩余」
   - **提交即扣**：提交成功立即占用额度；**驳回/撤回即恢复**
   - 请假类型收敛为：年假、事假、病假、福利假（与额度字段一一对应）
   - 开始/结束日期选择后自动计算请假天数（可手改）
   - 余额不足时后端拒绝提交并提示剩余天数
   - **最后一级审批人必须填写「工资扣除比例」**（0-100，0=不扣，100=全扣请假当天工资），不填无法通过审批；前端提供 0/50/100 快捷按钮
   - 审批详情附带申请人当前假期余额（含本单占用）供审批人参考
3. **月度人员成本统计**（`allocatePersonnelCost`，手动/定时触发均生效）：
   - 对已审批通过（approved）且扣除比例>0 的请假记录，按日扣除 `日工资 × 扣除比例%`
   - 日工资 = 月度总费用(basic_salary+伙食+社保+公积金+其他福利) / 当月自然天数
   - 扣除计入请假当天费用归属的项目（按人员日历 personnel_daily_log）；请假当天无日历归属时扣入平台支出
   - 跨月请假按当月重叠天数折算；半天假（申报天数<日历跨度）按比例折算；同日多段请假比例叠加封顶100%
   - 人员月度费用明细(details)中会体现「- 请假扣款 ¥xx」

## 数据库变更

迁移脚本：`sql/migration_leave_management_2026-09-17.sql`（已执行）

- `personnel` 新增列：`annual_leave_quota`、`personal_leave_quota`、`sick_leave_quota`、`welfare_leave_quota` DECIMAL(5,1) DEFAULT 0
- 新表 `leave_records`：request_id(唯一)/request_no/personnel_id/leave_type/start_date/end_date/days/salary_deduct_percent/status(pending|approved|rejected|withdrawn)
- `approval_flows`(FLOW_LEAVE) form_schema 更新：请假类型选项改为四类；新增 `salary_deduct_percent` 字段（approver_only，申请人提交时不可见、后端清空）

## 代码变更

### 后端
- `src/routes/leave.ts`（新增）：额度/已用/剩余计算、`GET /api/leave/my-balance`、`GET /api/leave/records`、`PUT /api/leave/quota/:personnelId`(admin)
- `src/server.ts`：挂载 `/api/leave`；dotenv 改为按项目根绝对路径加载（修复 cwd 不一致导致 JWT_SECRET 读不到的隐患）
- `src/routes/approval.ts`：
  - 创建申请：leave 流程校验余额并写入 `leave_records`(pending) 占用额度
  - 审批通过（最终级）：必填 salary_deduct_percent（校验0-100），写入 form_data，`leave_records` 置 approved
  - 驳回：`leave_records` 置 rejected（恢复额度）
  - 撤回：`leave_records` 置 withdrawn（恢复额度）
  - 详情接口返回 `applicant_leave_balance`
- `src/routes/personnel.ts`：创建/更新档案支持四个额度字段
- `src/routes/personnelCalendar.ts`：`allocatePersonnelCost` 增加请假工资扣除逻辑（getLeaveDeductMap 按日折算）

### 前端
- `src/api/index.ts`：新增 `leaveApi`
- `src/views/Personnel.vue`：编辑表单增加「假期额度」区块（4个数字输入）；查看对话框显示额度汇总
- `src/views/Approval.vue`：
  - 请假表单顶部余额条（4类假期 额度/已用/剩余，选中类型高亮）
  - 日期→天数自动计算
  - 审批对话框：最后一级显示「工资扣除比例」必填输入（0/50/100 快捷键 + 申请人余额展示），前端拦截未填提交，approve 请求携带 salary_deduct_percent

## 部署记录

- 迁移 SQL 已在 heavy_equipment 库执行
- 后端已 tsc 构建并重启（端口3000）；前端已 vite build（nginx 直接服务 dist）
- 全链路测试通过：额度设置→提交占用→超额拦截→三级审批（最后级缺比例400/带比例通过）→驳回恢复→撤回恢复→月度成本扣除（日历归属扣项目、无日历扣平台支出）
- 测试数据已清理

## 注意事项

- 历史已通过的请假单（如有）不会追溯生成 leave_records，不影响成本统计
- 员工账号需在人员档案中开通（account_enabled=1）且菜单权限包含 /approval 才能提交请假
- 请假审批人配置沿用原审批设置（approval_flow_approvers，flow_id=5：郭靖→杨帆→杨过）
- 未填写扣除比例的历史数据不参与扣款（salary_deduct_percent IS NULL 跳过）
