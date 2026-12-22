-- 收入明细表
CREATE TABLE IF NOT EXISTS income_records (
  id INT AUTO_INCREMENT PRIMARY KEY,
  income_id VARCHAR(64) NOT NULL UNIQUE COMMENT '收入编号',
  project_id INT DEFAULT NULL COMMENT '所属项目ID',
  income_category VARCHAR(64) NOT NULL COMMENT '收入类别',
  description TEXT DEFAULT NULL COMMENT '收入说明',
  amount DECIMAL(15,2) NOT NULL DEFAULT 0 COMMENT '金额',
  income_date DATE NOT NULL COMMENT '收入日期',
  status VARCHAR(20) NOT NULL DEFAULT 'active' COMMENT '状态: active/inactive',
  created_by VARCHAR(64) DEFAULT NULL COMMENT '创建人',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
  INDEX idx_income_id (income_id),
  INDEX idx_project_id (project_id),
  INDEX idx_income_category (income_category),
  INDEX idx_income_date (income_date),
  INDEX idx_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='收入明细表';
