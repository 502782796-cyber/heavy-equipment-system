-- 审批设置模块：为每个审批流程配置多级审批人
-- 审批人必须从人员档案中已开通账号的人员中选择

CREATE TABLE IF NOT EXISTS approval_flow_approvers (
  id INT AUTO_INCREMENT PRIMARY KEY,
  flow_id INT NOT NULL COMMENT '关联流程模板ID',
  approval_level INT NOT NULL COMMENT '审批级别（1=第一级, 2=第二级...）',
  approver_type VARCHAR(20) NOT NULL DEFAULT 'personnel' COMMENT '审批人类型: personnel(人员档案)/role(角色)',
  approver_id INT NOT NULL COMMENT '审批人ID（personnel.id 或 users.id）',
  approver_name VARCHAR(100) DEFAULT NULL COMMENT '审批人姓名（冗余字段，方便显示）',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uk_flow_level_approver (flow_id, approval_level, approver_id),
  INDEX idx_flow_id (flow_id),
  INDEX idx_approver (approver_id, approver_type)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='审批流程审批人配置';

-- 为现有流程初始化默认审批人配置（使用角色方式，保持向后兼容）
-- 注意：这里不插入默认数据，由管理员在审批设置界面手动配置
