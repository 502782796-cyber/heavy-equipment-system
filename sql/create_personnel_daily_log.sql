-- 人员费用归属日历表
CREATE TABLE IF NOT EXISTS personnel_daily_log (
  id INT PRIMARY KEY AUTO_INCREMENT,
  personnel_id INT NOT NULL COMMENT '人员ID',
  log_date DATE NOT NULL COMMENT '日期',
  project_id INT DEFAULT NULL COMMENT '归属项目ID',
  project_name VARCHAR(200) COMMENT '归属项目名称',
  cost_applied TINYINT DEFAULT 0 COMMENT '是否已应用成本',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uk_personnel_date (personnel_id, log_date),
  KEY idx_log_date (log_date),
  KEY idx_personnel (personnel_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='人员费用归属日历表';
