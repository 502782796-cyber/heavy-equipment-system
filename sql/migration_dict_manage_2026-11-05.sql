-- 系统管理 · 字典管理
-- 日期：2026-11-05
-- 功能：集中维护设备状态、设备类型、岗位、所属部门、支出类别、费用类型、收入类别
--       设备类型数据仍保存在 equipment_types 表（被 equipment.equipment_type_id 引用），字典页面统一入口维护
--       is_locked=1 的字典项表示存储值被业务逻辑依赖（如设备状态被折旧、统计使用），只允许改显示名/排序/启停

CREATE TABLE IF NOT EXISTS dict_types (
  id INT AUTO_INCREMENT PRIMARY KEY,
  type_code VARCHAR(50) NOT NULL UNIQUE COMMENT '类型编码',
  type_name VARCHAR(50) NOT NULL COMMENT '类型名称',
  description VARCHAR(200) DEFAULT NULL COMMENT '说明',
  is_system TINYINT(1) NOT NULL DEFAULT 0 COMMENT '内置类型：不可删除',
  sort_order INT NOT NULL DEFAULT 0 COMMENT '排序',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='字典类型';

CREATE TABLE IF NOT EXISTS dict_items (
  id INT AUTO_INCREMENT PRIMARY KEY,
  type_code VARCHAR(50) NOT NULL COMMENT '所属类型编码',
  item_value VARCHAR(100) NOT NULL COMMENT '存储值（业务表实际保存的值）',
  item_label VARCHAR(100) NOT NULL COMMENT '显示名',
  sort_order INT NOT NULL DEFAULT 0 COMMENT '排序',
  enabled TINYINT(1) NOT NULL DEFAULT 1 COMMENT '是否启用',
  is_locked TINYINT(1) NOT NULL DEFAULT 0 COMMENT '存储值被业务逻辑依赖：不可改值、不可删除',
  remark VARCHAR(200) DEFAULT NULL COMMENT '备注',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uk_type_value (type_code, item_value),
  KEY idx_type_sort (type_code, sort_order)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='字典项';

INSERT INTO dict_types (type_code, type_name, description, is_system, sort_order) VALUES
('equipment_status', '设备状态', '设备档案的设备状态；存储值被折旧计算、闲置统计等业务逻辑使用，只能改显示名', 1, 1),
('equipment_type', '设备类型', '设备档案的设备类型；数据保存在设备类型表（equipment_types），在此统一维护', 1, 2),
('position', '岗位', '人员档案的岗位', 1, 3),
('department', '所属部门', '人员档案的所属部门', 1, 4),
('expense_category', '支出类别', '支出明细的支出类别', 1, 5),
('expense_type', '费用类型', '支出明细的费用类型', 1, 6),
('income_category', '收入类别', '收入明细的收入类别', 1, 7)
ON DUPLICATE KEY UPDATE
  type_name = VALUES(type_name),
  description = VALUES(description),
  sort_order = VALUES(sort_order);

-- 设备状态（存储值被后端逻辑依赖，is_locked=1）
INSERT INTO dict_items (type_code, item_value, item_label, sort_order, is_locked) VALUES
('equipment_status', '闲置中', '闲置中', 1, 1),
('equipment_status', '使用正常', '使用正常', 2, 1),
('equipment_status', '故障维修', '故障维修', 3, 1),
('equipment_status', '维修待件', '维修待件', 4, 1),
('equipment_status', '报废', '报废', 5, 1)
ON DUPLICATE KEY UPDATE is_locked = 1;

-- 岗位
INSERT INTO dict_items (type_code, item_value, item_label, sort_order) VALUES
('position', '项目经理', '项目经理', 1),
('position', '现场管理员', '现场管理员', 2),
('position', '安全主管', '安全主管', 3),
('position', '安全员', '安全员', 4),
('position', '技术员', '技术员', 5),
('position', '高级操作员', '高级操作员', 6),
('position', '操作员', '操作员', 7),
('position', '机修工', '机修工', 8),
('position', '电工', '电工', 9),
('position', '焊工', '焊工', 10),
('position', '测量员', '测量员', 11),
('position', '司机', '司机', 12),
('position', '管理岗', '管理岗', 13),
('position', '技术岗', '技术岗', 14),
('position', '财务人员', '财务人员', 15),
('position', '会计', '会计', 16),
('position', '人事专员', '人事专员', 17),
('position', '行政主管', '行政主管', 18),
('position', '行政专员', '行政专员', 19),
('position', '前台', '前台', 20),
('position', '管理员', '管理员', 21)
ON DUPLICATE KEY UPDATE item_label = VALUES(item_label);

-- 所属部门
INSERT INTO dict_items (type_code, item_value, item_label, sort_order) VALUES
('department', '工程部', '工程部', 1),
('department', '技术部', '技术部', 2),
('department', '安全部', '安全部', 3),
('department', '财务部', '财务部', 4),
('department', '人事部', '人事部', 5),
('department', '行政部', '行政部', 6),
('department', '总经办', '总经办', 7)
ON DUPLICATE KEY UPDATE item_label = VALUES(item_label);

-- 支出类别
INSERT INTO dict_items (type_code, item_value, item_label, sort_order) VALUES
('expense_category', '材料支出', '材料支出', 1),
('expense_category', '人员支出', '人员支出', 2),
('expense_category', '设备车辆成本', '设备车辆成本', 3),
('expense_category', '其他支出', '其他支出', 4)
ON DUPLICATE KEY UPDATE item_label = VALUES(item_label);

-- 费用类型
INSERT INTO dict_items (type_code, item_value, item_label, sort_order) VALUES
('expense_type', '配件工机具', '配件工机具', 1),
('expense_type', '油品采购', '油品采购', 2),
('expense_type', '轮胎供应', '轮胎供应', 3),
('expense_type', '维修保养费', '维修保养费', 4),
('expense_type', '设备租赁费', '设备租赁费', 5),
('expense_type', '设备租赁/维修保养', '设备租赁/维修保养', 6),
('expense_type', '物流费', '物流费', 7),
('expense_type', '工资&补贴', '工资&补贴', 8),
('expense_type', '膳食津贴', '膳食津贴', 9),
('expense_type', '员工保险', '员工保险', 10),
('expense_type', '差旅交通费', '差旅交通费', 11),
('expense_type', '房租水电费', '房租水电费', 12),
('expense_type', '签证费', '签证费', 13),
('expense_type', '备用金/招待费', '备用金/招待费', 14),
('expense_type', '招待费', '招待费', 15),
('expense_type', '办公用品', '办公用品', 16),
('expense_type', '个人预支', '个人预支', 17),
('expense_type', '管理费用', '管理费用', 18),
('expense_type', '税费', '税费', 19),
('expense_type', '福利', '福利', 20),
('expense_type', '其他费用', '其他费用', 21),
('expense_type', '其它费用', '其它费用', 22)
ON DUPLICATE KEY UPDATE item_label = VALUES(item_label);

-- 收入类别
INSERT INTO dict_items (type_code, item_value, item_label, sort_order) VALUES
('income_category', '工程款', '工程款', 1),
('income_category', '设备租赁收入', '设备租赁收入', 2),
('income_category', '服务收入', '服务收入', 3),
('income_category', '其他收入', '其他收入', 4)
ON DUPLICATE KEY UPDATE item_label = VALUES(item_label);

-- 兜底：把业务表中已存在、上面清单未列出的历史值补进字典，避免编辑历史数据时下拉为空
INSERT IGNORE INTO dict_items (type_code, item_value, item_label, sort_order, is_locked)
SELECT 'equipment_status', status, status, 900, 1 FROM equipment
WHERE status IS NOT NULL AND status <> '' GROUP BY status;

INSERT IGNORE INTO dict_items (type_code, item_value, item_label, sort_order)
SELECT 'position', position, position, 900 FROM personnel
WHERE position IS NOT NULL AND position <> '' GROUP BY position;

INSERT IGNORE INTO dict_items (type_code, item_value, item_label, sort_order)
SELECT 'department', department, department, 900 FROM personnel
WHERE department IS NOT NULL AND department <> '' GROUP BY department;

INSERT IGNORE INTO dict_items (type_code, item_value, item_label, sort_order)
SELECT 'expense_category', expense_category, expense_category, 900 FROM cost_records
WHERE expense_category IS NOT NULL AND expense_category <> '' GROUP BY expense_category;

INSERT IGNORE INTO dict_items (type_code, item_value, item_label, sort_order)
SELECT 'expense_type', expense_type, expense_type, 900 FROM cost_records
WHERE expense_type IS NOT NULL AND expense_type <> '' GROUP BY expense_type;

INSERT IGNORE INTO dict_items (type_code, item_value, item_label, sort_order)
SELECT 'income_category', income_category, income_category, 900 FROM income_records
WHERE income_category IS NOT NULL AND income_category <> '' GROUP BY income_category;

-- 菜单：「字典管理」/dicts 已在前端 config/menus.ts 归入系统管理分组（默认不授予人员账号）
