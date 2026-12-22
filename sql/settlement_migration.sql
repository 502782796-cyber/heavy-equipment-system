-- 项目结算模块数据表
CREATE TABLE IF NOT EXISTS project_settlement (
  id INT AUTO_INCREMENT PRIMARY KEY,
  project_id INT NOT NULL COMMENT '子项目ID',
  equipment_id INT NOT NULL COMMENT '设备ID',
  settlement_date DATE NOT NULL COMMENT '结算日期',
  rental_mode VARCHAR(20) NOT NULL COMMENT '租赁模式：time/ton/square',
  work_hours DECIMAL(10,2) DEFAULT 0 COMMENT '工作小时数（按时间计费时使用）',
  work_quantity DECIMAL(10,2) DEFAULT 0 COMMENT '工作量（吨/方，按吨或方计费时使用）',
  equipment_status VARCHAR(20) DEFAULT 'normal' COMMENT '设备状态：normal-正常，maintenance-维修',
  submitted TINYINT DEFAULT 0 COMMENT '是否已提交：0-未提交，1-已提交',
  remarks TEXT COMMENT '备注',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uk_project_equip_date (project_id, equipment_id, settlement_date),
  KEY idx_project (project_id),
  KEY idx_equipment (equipment_id),
  KEY idx_date (settlement_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='项目设备日结算表';
