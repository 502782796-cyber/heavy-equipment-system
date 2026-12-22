-- 结算单归档表：记录每次导出的结算单区间，用于计算「当前未结算的最早一天」
-- 未结算起点 = 该项目上一张结算单的 period_end 次日；从未结算过则取项目最早填报日
CREATE TABLE IF NOT EXISTS settlement_reports (
  id INT PRIMARY KEY AUTO_INCREMENT,
  project_id INT NOT NULL COMMENT '项目ID',
  period_start DATE NOT NULL COMMENT '结算起始日',
  period_end DATE NOT NULL COMMENT '结算截止日',
  days INT NOT NULL DEFAULT 0 COMMENT '结算天数',
  total_hours DECIMAL(14,2) NOT NULL DEFAULT 0 COMMENT '区间总工时',
  total_quantity DECIMAL(14,2) NOT NULL DEFAULT 0 COMMENT '区间总工作量',
  subtotal DECIMAL(18,2) NOT NULL DEFAULT 0 COMMENT '设备金额小计',
  ppn_rate DECIMAL(5,2) NOT NULL DEFAULT 0 COMMENT 'PPN 税率(%)',
  pph_rate DECIMAL(5,2) NOT NULL DEFAULT 0 COMMENT 'PPH 税率(%)',
  total_amount DECIMAL(18,2) NOT NULL DEFAULT 0 COMMENT '应付总额',
  customer VARCHAR(200) DEFAULT NULL COMMENT '承租单位',
  file_name VARCHAR(255) DEFAULT NULL COMMENT '导出文件名',
  created_by INT DEFAULT NULL COMMENT '操作人',
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uk_project_period (project_id, period_start, period_end),
  KEY idx_project_end (project_id, period_end),
  KEY idx_created (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='结算单归档';
