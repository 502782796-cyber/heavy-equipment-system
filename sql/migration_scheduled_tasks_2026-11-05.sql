-- 系统管理 · 定时任务模块
-- 日期：2026-11-05
-- 功能：定时任务配置表 + 执行记录表；任务清单由后端代码（services/scheduledTasks.ts）启动时自动登记，
--       原 crontab 驱动的 3 个任务（设备日历填充、人员日历填充、人员费用月度归属）改由后端进程内调度

CREATE TABLE IF NOT EXISTS scheduled_tasks (
  id INT AUTO_INCREMENT PRIMARY KEY,
  task_key VARCHAR(64) NOT NULL UNIQUE COMMENT '任务标识（对应代码中的任务定义）',
  task_name VARCHAR(100) NOT NULL COMMENT '任务名称',
  description VARCHAR(500) DEFAULT NULL COMMENT '任务说明',
  cron_expr VARCHAR(100) NOT NULL COMMENT '执行周期（cron：分 时 日 月 周）',
  default_cron VARCHAR(100) NOT NULL COMMENT '默认执行周期',
  enabled TINYINT(1) NOT NULL DEFAULT 1 COMMENT '是否启用',
  schedule_since DATETIME DEFAULT NULL COMMENT '当前调度配置生效时间（启用/修改周期时刷新，用于判定漏执行）',
  last_run_at DATETIME DEFAULT NULL COMMENT '最近一次开始执行时间',
  last_finish_at DATETIME DEFAULT NULL COMMENT '最近一次结束时间',
  last_status VARCHAR(20) DEFAULT NULL COMMENT '最近一次状态：running/success/failed',
  last_duration_ms INT DEFAULT NULL COMMENT '最近一次耗时（毫秒）',
  last_message VARCHAR(1000) DEFAULT NULL COMMENT '最近一次执行结果',
  updated_by VARCHAR(64) DEFAULT NULL COMMENT '最后修改人',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='定时任务配置';

CREATE TABLE IF NOT EXISTS scheduled_task_logs (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  task_key VARCHAR(64) NOT NULL COMMENT '任务标识',
  trigger_type VARCHAR(20) NOT NULL DEFAULT 'schedule' COMMENT '触发方式：schedule=定时，manual=手动',
  triggered_by VARCHAR(64) DEFAULT NULL COMMENT '触发人（定时触发为 system）',
  status VARCHAR(20) NOT NULL COMMENT '状态：running/success/failed/skipped',
  scheduled_at DATETIME DEFAULT NULL COMMENT '计划触发时间（定时触发）',
  start_time DATETIME NOT NULL COMMENT '开始时间',
  end_time DATETIME DEFAULT NULL COMMENT '结束时间',
  duration_ms INT DEFAULT NULL COMMENT '耗时（毫秒）',
  message VARCHAR(1000) DEFAULT NULL COMMENT '执行结果',
  error TEXT DEFAULT NULL COMMENT '错误详情',
  INDEX idx_task_start (task_key, start_time),
  INDEX idx_start_time (start_time),
  INDEX idx_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='定时任务执行记录';

-- 菜单：「操作日志」路径 /logs 不变（已有权限保持），新增「定时任务」/scheduled-tasks 不默认授予人员账号
