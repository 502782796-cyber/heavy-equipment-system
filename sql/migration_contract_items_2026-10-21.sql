-- 合同档案模块 v2：支持一个合同多条设备明细
-- 日期：2026-10-21
-- 变更：contracts 表移除单设备字段（equipment_type_id/quantity/unit_price），
--       新增 contract_items 子表；contracts.total_price 保留为各明细行小计之和

-- 1. 设备明细子表
CREATE TABLE IF NOT EXISTS contract_items (
  id INT AUTO_INCREMENT PRIMARY KEY,
  contract_id INT NOT NULL COMMENT '合同ID（contracts.id）',
  equipment_type_id INT NOT NULL COMMENT '设备类型ID（equipment_types.id）',
  quantity INT NOT NULL DEFAULT 1 COMMENT '台数',
  unit_price DECIMAL(15,2) NOT NULL DEFAULT 0 COMMENT '单价',
  line_total DECIMAL(15,2) NOT NULL DEFAULT 0 COMMENT '行小计（= 台数 × 单价）',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  INDEX idx_contract_id (contract_id),
  INDEX idx_equipment_type_id (equipment_type_id),
  CONSTRAINT fk_contract_items_contract FOREIGN KEY (contract_id) REFERENCES contracts (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='合同设备明细表';

-- 2. contracts 表移除单设备字段（当前表无数据，直接删列）
ALTER TABLE contracts
  DROP INDEX idx_equipment_type_id,
  DROP COLUMN equipment_type_id,
  DROP COLUMN quantity,
  DROP COLUMN unit_price;

ALTER TABLE contracts
  MODIFY COLUMN total_price DECIMAL(15,2) NOT NULL DEFAULT 0 COMMENT '设备总价（各明细行小计之和）';
