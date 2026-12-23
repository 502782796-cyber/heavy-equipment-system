-- 月度支出确认绑定管理账号（users.id），无需为 admin 创建员工档案。
CREATE TABLE IF NOT EXISTS monthly_cost_reviews (
  task_id INT NOT NULL PRIMARY KEY,
  admin_user_id INT NOT NULL,
  cost_type ENUM('depreciation','personnel_salary') NOT NULL,
  period_month CHAR(7) NOT NULL,
  snapshot JSON NOT NULL,
  due_at DATETIME NOT NULL,
  confirmed_at DATETIME NULL,
  confirmed_by VARCHAR(100) NULL,
  pending TINYINT GENERATED ALWAYS AS (IF(confirmed_at IS NULL,1,NULL)) STORED,
  UNIQUE KEY uk_pending (cost_type, period_month, pending),
  KEY idx_due (pending, due_at),
  KEY idx_admin (admin_user_id, pending),
  CONSTRAINT fk_monthly_review_task FOREIGN KEY (task_id) REFERENCES task_flows(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
