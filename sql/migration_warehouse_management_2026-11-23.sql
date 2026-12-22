-- ============================================================
-- 仓库管理子模块（物料管理） 2026-11-23
-- 1. 新建 warehouses 表：仓库从字典项升级为独立档案，支持三语名称与指定管理员
--    管理员双池：manager_type='user' 指向 users 表（系统账号），
--               manager_type='personnel' 指向 personnel 表（人员账号）
-- 2. 迁移字典 warehouse 现有仓库数据（幂等，可重复执行）
-- 3. 删除字典中的 warehouse 类型与条目（仓库改由「仓库管理」维护）
-- 4. 历史人员账号补授新菜单 /inventory/warehouses
-- ============================================================

CREATE TABLE IF NOT EXISTS warehouses (
  id INT AUTO_INCREMENT PRIMARY KEY,
  warehouse_code VARCHAR(50) NOT NULL COMMENT '仓库编码（业务存储值，创建后不可修改）',
  warehouse_name VARCHAR(100) NOT NULL COMMENT '仓库名称（中文）',
  name_en VARCHAR(100) DEFAULT NULL COMMENT '英文名称',
  name_id VARCHAR(100) DEFAULT NULL COMMENT '印尼名称',
  manager_type ENUM('user','personnel') DEFAULT NULL COMMENT '管理员账号池：user=系统账号 personnel=人员档案',
  manager_id INT DEFAULT NULL COMMENT '管理员 ID（对应 manager_type 所指表）',
  remark VARCHAR(200) DEFAULT NULL,
  enabled TINYINT(1) NOT NULL DEFAULT 1,
  sort_order INT NOT NULL DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uk_warehouse_code (warehouse_code),
  KEY idx_manager (manager_type, manager_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='仓库档案（替代字典 warehouse，管理员与 admin 可见物料价格）';

-- 迁移字典仓库（已存在的编码跳过，保证可重复执行）
INSERT INTO warehouses (warehouse_code, warehouse_name, name_en, name_id, remark, enabled, sort_order)
SELECT d.item_value, d.item_label, d.item_label_en, d.item_label_id, d.remark, d.enabled, d.sort_order
FROM dict_items d
WHERE d.type_code = 'warehouse'
  AND NOT EXISTS (SELECT 1 FROM warehouses w WHERE w.warehouse_code = d.item_value);

-- 字典不再维护仓库
DELETE FROM dict_items WHERE type_code = 'warehouse';
DELETE FROM dict_types WHERE type_code = 'warehouse';

-- 历史人员账号补授新菜单（menu_permissions 为 NULL 表示不受限，无需处理）
UPDATE personnel SET menu_permissions = JSON_ARRAY_APPEND(menu_permissions, '$', '/inventory/warehouses')
WHERE menu_permissions IS NOT NULL AND JSON_SEARCH(menu_permissions, 'one', '/inventory/warehouses') IS NULL;