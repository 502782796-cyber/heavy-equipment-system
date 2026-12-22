-- 2026-05-31: 设备每日项目日历表 + 月度折旧成本归属

-- 1. 设备每日项目归属日历表
CREATE TABLE IF NOT EXISTS equipment_daily_log (
  id INT PRIMARY KEY AUTO_INCREMENT,
  equipment_id INT NOT NULL COMMENT '设备ID',
  log_date DATE NOT NULL COMMENT '日期',
  project_id INT DEFAULT NULL COMMENT '所属项目ID（NULL表示闲置/其他）',
  project_name VARCHAR(200) DEFAULT NULL COMMENT '所属项目名称（快照）',
  depreciation_applied TINYINT DEFAULT 0 COMMENT '折旧成本是否已生成：0-未生成，1-已生成',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uk_equipment_date (equipment_id, log_date),
  KEY idx_log_date (log_date),
  KEY idx_project (project_id),
  KEY idx_depreciation_applied (depreciation_applied),
  FOREIGN KEY (equipment_id) REFERENCES equipment(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='设备每日项目归属日历';

-- 2. 为已有设备初始化今日日历数据（从当前项目）
INSERT INTO equipment_daily_log (equipment_id, log_date, project_id, project_name, depreciation_applied)
SELECT 
  e.id,
  CURDATE(),
  e.current_project_id,
  p.project_name,
  0
FROM equipment e
LEFT JOIN projects p ON e.current_project_id = p.id
WHERE e.status != '报废'
ON DUPLICATE KEY UPDATE 
  project_id = VALUES(project_id),
  project_name = VALUES(project_name),
  updated_at = NOW();
