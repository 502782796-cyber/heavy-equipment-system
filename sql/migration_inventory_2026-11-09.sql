-- 进销存管理模块（物料 / 供应商 / 入库 / 出库 / 库存流水）
-- 日期：2026-11-09
-- 说明：
--   1. 单仓库模型：库存直接记在 materials.current_stock，出库按加权平均成本核算
--   2. 单据表保存物料编号/名称/规格/单位与供应商/项目的快照，档案改名不影响历史单据
--   3. 作废单据不物理删除，status 置为 void 并回滚库存（由后端事务处理）
--   4. 物料领用出库暂不写项目收支，仅记录库存流水

-- 供应商
CREATE TABLE IF NOT EXISTS suppliers (
  id INT AUTO_INCREMENT PRIMARY KEY,
  supplier_no VARCHAR(50) NOT NULL COMMENT '供应商编号',
  supplier_name VARCHAR(100) NOT NULL COMMENT '供应商名称',
  contact_person VARCHAR(50) DEFAULT NULL COMMENT '联系人',
  phone VARCHAR(50) DEFAULT NULL COMMENT '联系电话',
  address VARCHAR(255) DEFAULT NULL COMMENT '地址',
  remark VARCHAR(255) DEFAULT NULL COMMENT '备注',
  status VARCHAR(20) NOT NULL DEFAULT 'active' COMMENT 'active 启用 / inactive 停用',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uk_supplier_no (supplier_no),
  KEY idx_supplier_name (supplier_name),
  KEY idx_supplier_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='供应商档案';

-- 物料档案（含当前库存）
CREATE TABLE IF NOT EXISTS materials (
  id INT AUTO_INCREMENT PRIMARY KEY,
  material_no VARCHAR(50) NOT NULL COMMENT '物料编号',
  material_name VARCHAR(100) NOT NULL COMMENT '物料名称',
  category VARCHAR(50) DEFAULT NULL COMMENT '物料分类（字典 material_category）',
  spec VARCHAR(150) DEFAULT NULL COMMENT '规格型号',
  unit VARCHAR(20) DEFAULT NULL COMMENT '计量单位（字典 material_unit）',
  brand VARCHAR(60) DEFAULT NULL COMMENT '品牌',
  safety_stock DECIMAL(14,2) NOT NULL DEFAULT 0 COMMENT '安全库存（低于此值预警）',
  current_stock DECIMAL(14,2) NOT NULL DEFAULT 0 COMMENT '当前库存',
  avg_cost DECIMAL(15,2) NOT NULL DEFAULT 0 COMMENT '加权平均成本单价',
  remark VARCHAR(255) DEFAULT NULL COMMENT '备注',
  status VARCHAR(20) NOT NULL DEFAULT 'active' COMMENT 'active 启用 / inactive 停用',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uk_material_no (material_no),
  KEY idx_material_name (material_name),
  KEY idx_material_category (category),
  KEY idx_material_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='物料档案';

-- 入库单
CREATE TABLE IF NOT EXISTS inventory_inbound (
  id INT AUTO_INCREMENT PRIMARY KEY,
  order_no VARCHAR(50) NOT NULL COMMENT '入库单号',
  supplier_id INT DEFAULT NULL COMMENT '供应商ID',
  supplier_name VARCHAR(100) DEFAULT NULL COMMENT '供应商名称（快照）',
  order_date DATE NOT NULL COMMENT '入库日期',
  order_type VARCHAR(20) NOT NULL DEFAULT 'purchase' COMMENT 'purchase 采购入库 / return 退货入库',
  total_amount DECIMAL(15,2) NOT NULL DEFAULT 0 COMMENT '入库总金额',
  remark VARCHAR(255) DEFAULT NULL COMMENT '备注',
  status VARCHAR(20) NOT NULL DEFAULT 'confirmed' COMMENT 'confirmed 已入库 / void 已作废',
  created_by VARCHAR(50) DEFAULT NULL COMMENT '制单人',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uk_inbound_no (order_no),
  KEY idx_inbound_date (order_date),
  KEY idx_inbound_supplier (supplier_id),
  KEY idx_inbound_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='入库单';

CREATE TABLE IF NOT EXISTS inventory_inbound_items (
  id INT AUTO_INCREMENT PRIMARY KEY,
  inbound_id INT NOT NULL COMMENT '入库单ID',
  material_id INT NOT NULL COMMENT '物料ID',
  material_no VARCHAR(50) DEFAULT NULL COMMENT '物料编号（快照）',
  material_name VARCHAR(100) DEFAULT NULL COMMENT '物料名称（快照）',
  spec VARCHAR(150) DEFAULT NULL COMMENT '规格型号（快照）',
  unit VARCHAR(20) DEFAULT NULL COMMENT '单位（快照）',
  quantity DECIMAL(14,2) NOT NULL DEFAULT 0 COMMENT '入库数量',
  unit_price DECIMAL(15,2) NOT NULL DEFAULT 0 COMMENT '入库单价',
  amount DECIMAL(15,2) NOT NULL DEFAULT 0 COMMENT '小计金额',
  KEY idx_inbound_item_order (inbound_id),
  KEY idx_inbound_item_material (material_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='入库单明细';

-- 出库单
CREATE TABLE IF NOT EXISTS inventory_outbound (
  id INT AUTO_INCREMENT PRIMARY KEY,
  order_no VARCHAR(50) NOT NULL COMMENT '出库单号',
  project_id INT DEFAULT NULL COMMENT '领用项目ID',
  project_name VARCHAR(100) DEFAULT NULL COMMENT '领用项目名称（快照）',
  receiver VARCHAR(50) DEFAULT NULL COMMENT '领用人',
  order_date DATE NOT NULL COMMENT '出库日期',
  order_type VARCHAR(20) NOT NULL DEFAULT 'project' COMMENT 'project 项目领用 / other 其他出库',
  total_amount DECIMAL(15,2) NOT NULL DEFAULT 0 COMMENT '出库总金额',
  remark VARCHAR(255) DEFAULT NULL COMMENT '备注',
  status VARCHAR(20) NOT NULL DEFAULT 'confirmed' COMMENT 'confirmed 已出库 / void 已作废',
  created_by VARCHAR(50) DEFAULT NULL COMMENT '制单人',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uk_outbound_no (order_no),
  KEY idx_outbound_date (order_date),
  KEY idx_outbound_project (project_id),
  KEY idx_outbound_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='出库单';

CREATE TABLE IF NOT EXISTS inventory_outbound_items (
  id INT AUTO_INCREMENT PRIMARY KEY,
  outbound_id INT NOT NULL COMMENT '出库单ID',
  material_id INT NOT NULL COMMENT '物料ID',
  material_no VARCHAR(50) DEFAULT NULL COMMENT '物料编号（快照）',
  material_name VARCHAR(100) DEFAULT NULL COMMENT '物料名称（快照）',
  spec VARCHAR(150) DEFAULT NULL COMMENT '规格型号（快照）',
  unit VARCHAR(20) DEFAULT NULL COMMENT '单位（快照）',
  quantity DECIMAL(14,2) NOT NULL DEFAULT 0 COMMENT '出库数量',
  unit_cost DECIMAL(15,2) NOT NULL DEFAULT 0 COMMENT '出库成本单价',
  amount DECIMAL(15,2) NOT NULL DEFAULT 0 COMMENT '小计金额',
  KEY idx_outbound_item_order (outbound_id),
  KEY idx_outbound_item_material (material_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='出库单明细';

-- 库存流水（每次入库/出库/作废都写一条，便于追溯）
CREATE TABLE IF NOT EXISTS inventory_stock_logs (
  id INT AUTO_INCREMENT PRIMARY KEY,
  material_id INT NOT NULL COMMENT '物料ID',
  material_no VARCHAR(50) DEFAULT NULL COMMENT '物料编号（快照）',
  material_name VARCHAR(100) DEFAULT NULL COMMENT '物料名称（快照）',
  biz_type VARCHAR(20) NOT NULL COMMENT 'inbound 入库 / outbound 出库 / void 作废回滚',
  biz_no VARCHAR(50) DEFAULT NULL COMMENT '关联单号',
  change_qty DECIMAL(14,2) NOT NULL DEFAULT 0 COMMENT '变动数量（入库为正、出库为负）',
  before_qty DECIMAL(14,2) NOT NULL DEFAULT 0 COMMENT '变动前库存',
  after_qty DECIMAL(14,2) NOT NULL DEFAULT 0 COMMENT '变动后库存',
  unit_price DECIMAL(15,2) NOT NULL DEFAULT 0 COMMENT '单价/成本',
  operator VARCHAR(50) DEFAULT NULL COMMENT '操作人',
  remark VARCHAR(255) DEFAULT NULL COMMENT '备注',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  KEY idx_stock_log_material (material_id),
  KEY idx_stock_log_time (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='库存流水';

-- 字典：物料分类 / 计量单位
INSERT INTO dict_types (type_code, type_name, description, is_system, sort_order) VALUES
('material_category', '物料分类', '进销存物料档案的物料分类', 1, 8),
('material_unit', '计量单位', '进销存物料档案的计量单位', 1, 9)
ON DUPLICATE KEY UPDATE
  type_name = VALUES(type_name),
  description = VALUES(description),
  sort_order = VALUES(sort_order);

INSERT INTO dict_items (type_code, item_value, item_label, sort_order) VALUES
('material_category', '耗材', '耗材', 1),
('material_category', '零配件', '零配件', 2),
('material_category', '机油润滑油', '机油润滑油', 3),
('material_category', '工具五金', '工具五金', 4),
('material_category', '劳保用品', '劳保用品', 5),
('material_category', '其他', '其他', 6),
('material_unit', '个', '个', 1),
('material_unit', '件', '件', 2),
('material_unit', '套', '套', 3),
('material_unit', '台', '台', 4),
('material_unit', '升', '升', 5),
('material_unit', '公斤', '公斤', 6),
('material_unit', '米', '米', 7),
('material_unit', '卷', '卷', 8)
ON DUPLICATE KEY UPDATE
  item_label = VALUES(item_label),
  sort_order = VALUES(sort_order);

-- 历史人员账号补授新菜单（menu_permissions 为 NULL 表示不受限，无需处理）
UPDATE personnel SET menu_permissions = JSON_ARRAY_APPEND(menu_permissions, '$', '/inventory/materials')
WHERE menu_permissions IS NOT NULL AND JSON_SEARCH(menu_permissions, 'one', '/inventory/materials') IS NULL;

UPDATE personnel SET menu_permissions = JSON_ARRAY_APPEND(menu_permissions, '$', '/inventory/inbound')
WHERE menu_permissions IS NOT NULL AND JSON_SEARCH(menu_permissions, 'one', '/inventory/inbound') IS NULL;

UPDATE personnel SET menu_permissions = JSON_ARRAY_APPEND(menu_permissions, '$', '/inventory/outbound')
WHERE menu_permissions IS NOT NULL AND JSON_SEARCH(menu_permissions, 'one', '/inventory/outbound') IS NULL;

UPDATE personnel SET menu_permissions = JSON_ARRAY_APPEND(menu_permissions, '$', '/inventory/suppliers')
WHERE menu_permissions IS NOT NULL AND JSON_SEARCH(menu_permissions, 'one', '/inventory/suppliers') IS NULL;
