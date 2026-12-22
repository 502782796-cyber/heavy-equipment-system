-- 请假假期管理功能（2026-09-17）
-- 1. 人员档案增加四类假期额度字段（年假/事假/病假/福利假）
-- 2. 新增 leave_records 请假扣减明细表：
--    提交请假申请即占用额度（pending），驳回（rejected）/撤回（withdrawn）恢复额度，
--    最终审批通过（approved）时由最后一级审批人填写工资扣除比例 salary_deduct_percent（0-100）
-- 3. 更新请假单 form_schema：请假类型改为 年假/事假/病假/福利假，
--    新增「工资扣除比例」字段（approver_only，仅最后一级审批人填写）
-- 4. 月度人员成本统计（allocatePersonnelCost）按已批准请假记录扣除相应比例工资

-- 1) 人员表增加假期额度字段
ALTER TABLE personnel
  ADD COLUMN annual_leave_quota DECIMAL(5,1) NOT NULL DEFAULT 0 COMMENT '年假额度(天)' AFTER leave_usage,
  ADD COLUMN personal_leave_quota DECIMAL(5,1) NOT NULL DEFAULT 0 COMMENT '事假额度(天)' AFTER annual_leave_quota,
  ADD COLUMN sick_leave_quota DECIMAL(5,1) NOT NULL DEFAULT 0 COMMENT '病假额度(天)' AFTER personal_leave_quota,
  ADD COLUMN welfare_leave_quota DECIMAL(5,1) NOT NULL DEFAULT 0 COMMENT '福利假额度(天)' AFTER sick_leave_quota;

-- 2) 请假扣减明细表
CREATE TABLE IF NOT EXISTS leave_records (
  id INT AUTO_INCREMENT PRIMARY KEY,
  request_id INT NOT NULL COMMENT '审批申请ID (approval_requests.id)',
  request_no VARCHAR(50) COMMENT '申请单号',
  personnel_id INT DEFAULT NULL COMMENT '人员ID',
  leave_type VARCHAR(20) NOT NULL COMMENT '假期类型: 年假/事假/病假/福利假',
  start_date DATE NOT NULL COMMENT '开始日期',
  end_date DATE NOT NULL COMMENT '结束日期',
  days DECIMAL(5,1) NOT NULL COMMENT '请假天数',
  salary_deduct_percent INT DEFAULT NULL COMMENT '工资扣除比例(0-100)，最后一级审批人填写，0不扣，100全扣',
  status VARCHAR(20) NOT NULL DEFAULT 'pending' COMMENT 'pending占用/approved生效/rejected恢复/withdrawn恢复',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uk_request (request_id),
  KEY idx_personnel_status (personnel_id, status),
  KEY idx_dates (start_date, end_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='请假扣减明细表';

-- 3) 更新请假单表单定义
UPDATE approval_flows
SET form_schema = '[{"type":"select","field":"leave_type","label":"请假类型","options":["年假","事假","病假","福利假"],"required":true},{"type":"date","field":"start_date","label":"开始日期","required":true},{"type":"date","field":"end_date","label":"结束日期","required":true},{"type":"number","field":"duration_days","label":"请假天数","required":true},{"type":"textarea","field":"reason","label":"请假事由","required":true},{"type":"input","field":"handover_person","label":"工作交接人","required":false},{"type":"number","field":"salary_deduct_percent","label":"工资扣除比例(%)","required":false,"approver_only":true},{"type":"upload","field":"attachments","label":"附件(病假证明等)","required":false}]'
WHERE flow_type = 'leave';
