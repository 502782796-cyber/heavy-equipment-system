-- 任务派发（2026-12-10）
-- 发起人创建任务并指派给某人；当前处理人可继续转派给其他人；最后一位处理人结束任务。
-- 所有流转节点写入 task_flow_steps，流程上的人可查看完整进展。

CREATE TABLE IF NOT EXISTS task_flows (
  id INT PRIMARY KEY AUTO_INCREMENT,
  task_no VARCHAR(32) DEFAULT NULL COMMENT '任务编号（TF+日期+ID）',
  title VARCHAR(200) NOT NULL COMMENT '任务标题',
  description TEXT COMMENT '任务说明',
  priority TINYINT NOT NULL DEFAULT 2 COMMENT '优先级：1-低 2-中 3-高',
  due_date DATE DEFAULT NULL COMMENT '截止日期',
  status VARCHAR(20) NOT NULL DEFAULT 'in_progress' COMMENT '状态：in_progress-进行中 finished-已完成',
  creator_type VARCHAR(20) NOT NULL COMMENT '发起人类型：admin-管理账号 personnel-人员账号',
  creator_user_id INT DEFAULT NULL COMMENT '发起人 users.id（管理账号）',
  creator_personnel_id INT DEFAULT NULL COMMENT '发起人 personnel.id（人员账号）',
  creator_name VARCHAR(100) NOT NULL COMMENT '发起人显示名',
  current_personnel_id INT DEFAULT NULL COMMENT '当前处理人 personnel.id',
  current_personnel_name VARCHAR(100) DEFAULT NULL COMMENT '当前处理人姓名',
  step_count INT NOT NULL DEFAULT 1 COMMENT '流转节点数',
  finished_at DATETIME DEFAULT NULL COMMENT '结束时间',
  finished_by VARCHAR(100) DEFAULT NULL COMMENT '结束人',
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uk_task_no (task_no),
  KEY idx_status (status),
  KEY idx_current (current_personnel_id),
  KEY idx_creator_personnel (creator_personnel_id),
  KEY idx_creator_user (creator_user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='任务派发主表';

CREATE TABLE IF NOT EXISTS task_flow_steps (
  id INT PRIMARY KEY AUTO_INCREMENT,
  task_id INT NOT NULL COMMENT '任务 id',
  step_no INT NOT NULL COMMENT '节点序号（从 1 开始）',
  action VARCHAR(20) NOT NULL COMMENT '动作：assign-指派 transfer-转派 finish-结束',
  from_personnel_id INT DEFAULT NULL COMMENT '转出人 personnel.id（发起时为空）',
  from_name VARCHAR(100) DEFAULT NULL COMMENT '转出人姓名',
  to_personnel_id INT DEFAULT NULL COMMENT '接收人 personnel.id（结束时为空）',
  to_name VARCHAR(100) DEFAULT NULL COMMENT '接收人姓名',
  remark VARCHAR(500) DEFAULT NULL COMMENT '说明/备注',
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  KEY idx_task (task_id, step_no),
  KEY idx_from (from_personnel_id),
  KEY idx_to (to_personnel_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='任务流转轨迹';

-- 菜单权限：已配置菜单的人员账号放开「任务派发」（管理员不受菜单限制）
UPDATE personnel
SET menu_permissions = JSON_ARRAY_APPEND(menu_permissions, '$', '/task-flows')
WHERE menu_permissions IS NOT NULL
  AND JSON_VALID(menu_permissions)
  AND JSON_LENGTH(menu_permissions) > 0
  AND NOT JSON_CONTAINS(menu_permissions, '"/task-flows"');
