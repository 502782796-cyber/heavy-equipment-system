-- 项目人员关联表
CREATE TABLE IF NOT EXISTS project_personnel (
  id INT PRIMARY KEY AUTO_INCREMENT,
  project_id INT NOT NULL COMMENT '子项目ID',
  personnel_id INT NOT NULL COMMENT '人员ID',
  status VARCHAR(20) DEFAULT 'active' COMMENT '状态：active-在岗，inactive-已撤出',
  assigned_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP COMMENT '分配时间',
  UNIQUE KEY uk_project_personnel (project_id, personnel_id),
  KEY idx_project (project_id),
  KEY idx_personnel (personnel_id),
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
  FOREIGN KEY (personnel_id) REFERENCES personnel(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='项目人员关联表';
