-- 进销存「多仓库库存」
-- 日期：2026-11-10
-- 说明：
--   1. 仓库不再单独建表，仓库名称通过字典类型 warehouse 的字典项配置（item_value 为仓库编码，item_label 为仓库名称）
--   2. 新增 inventory_material_stock：按「物料 + 仓库」记录当前库存；materials.current_stock 仍保留为各仓库合计
--   3. 入库单/出库单按单据级记录仓库（warehouse_code），库存流水同步记录仓库
--   4. 平均成本仍按物料全局移动加权（不按仓库拆分），与历史口径一致
--   5. 历史库存整体迁入主仓库 WH_MAIN（已存在的分仓记录不会被覆盖）
-- 执行：mysql -u<user> -p <db> < sql/migration_inventory_warehouse_2026-11-10.sql

-- ---------- 分仓库存表 ----------
CREATE TABLE IF NOT EXISTS inventory_material_stock (
  id INT AUTO_INCREMENT PRIMARY KEY,
  material_id INT NOT NULL COMMENT '物料ID',
  warehouse_code VARCHAR(50) NOT NULL COMMENT '仓库编码（字典 warehouse 的 item_value）',
  quantity DECIMAL(14,2) NOT NULL DEFAULT 0 COMMENT '该仓库当前库存',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uk_material_warehouse (material_id, warehouse_code),
  KEY idx_stock_warehouse (warehouse_code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='物料分仓库存';

-- ---------- 单据与流水增加仓库字段（可重复执行） ----------
SET @c := (SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'inventory_inbound' AND COLUMN_NAME = 'warehouse_code');
SET @s := IF(@c = 0,
  'ALTER TABLE inventory_inbound ADD COLUMN warehouse_code VARCHAR(50) DEFAULT NULL COMMENT ''入库仓库（字典 warehouse）'' AFTER supplier_name',
  'SELECT 1');
PREPARE stmt FROM @s; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @c := (SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'inventory_outbound' AND COLUMN_NAME = 'warehouse_code');
SET @s := IF(@c = 0,
  'ALTER TABLE inventory_outbound ADD COLUMN warehouse_code VARCHAR(50) DEFAULT NULL COMMENT ''出库仓库（字典 warehouse）'' AFTER receiver',
  'SELECT 1');
PREPARE stmt FROM @s; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @c := (SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'inventory_stock_logs' AND COLUMN_NAME = 'warehouse_code');
SET @s := IF(@c = 0,
  'ALTER TABLE inventory_stock_logs ADD COLUMN warehouse_code VARCHAR(50) DEFAULT NULL COMMENT ''仓库编码（字典 warehouse）'' AFTER biz_no',
  'SELECT 1');
PREPARE stmt FROM @s; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @c := (SELECT COUNT(*) FROM information_schema.STATISTICS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'inventory_stock_logs' AND INDEX_NAME = 'idx_stock_log_warehouse');
SET @s := IF(@c = 0,
  'ALTER TABLE inventory_stock_logs ADD KEY idx_stock_log_warehouse (warehouse_code)',
  'SELECT 1');
PREPARE stmt FROM @s; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- ---------- 字典类型：仓库 ----------
INSERT INTO dict_types (type_code, type_name, type_name_en, type_name_id, description, description_en, description_id, is_system, sort_order) VALUES
('warehouse', '仓库', 'Warehouse', 'Gudang',
 '进销存物料的存放仓库，名称可自行维护', 'Storage warehouses for inventory materials; names are customizable',
 'Gudang penyimpanan material persediaan; nama dapat diubah', 1, 10)
ON DUPLICATE KEY UPDATE
  type_name = VALUES(type_name),
  type_name_en = VALUES(type_name_en),
  type_name_id = VALUES(type_name_id),
  description = VALUES(description),
  description_en = VALUES(description_en),
  description_id = VALUES(description_id),
  sort_order = VALUES(sort_order);

-- 主仓库：历史库存归属，编码被历史数据引用，不允许改值（只可改名称/停用）
INSERT INTO dict_items (type_code, item_value, item_label, item_label_en, item_label_id, sort_order, is_locked) VALUES
('warehouse', 'WH_MAIN', '主仓库', 'Main Warehouse', 'Gudang Utama', 1, 1)
ON DUPLICATE KEY UPDATE
  item_label_en = VALUES(item_label_en),
  item_label_id = VALUES(item_label_id);

-- ---------- 历史库存迁入主仓库 ----------
INSERT INTO inventory_material_stock (material_id, warehouse_code, quantity)
SELECT m.id, 'WH_MAIN', m.current_stock FROM materials m WHERE m.current_stock <> 0
ON DUPLICATE KEY UPDATE quantity = VALUES(quantity);

-- 历史单据/流水补仓库编码（统一记为主仓库，保证作废时回滚到正确的仓库）
UPDATE inventory_inbound SET warehouse_code = 'WH_MAIN' WHERE warehouse_code IS NULL OR warehouse_code = '';
UPDATE inventory_outbound SET warehouse_code = 'WH_MAIN' WHERE warehouse_code IS NULL OR warehouse_code = '';
UPDATE inventory_stock_logs SET warehouse_code = 'WH_MAIN' WHERE warehouse_code IS NULL OR warehouse_code = '';
