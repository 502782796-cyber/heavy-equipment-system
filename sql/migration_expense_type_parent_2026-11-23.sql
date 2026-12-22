-- =====================================================================
-- 费用类型归属支出类别（2026-11-23）
-- 1) dict_items 增加 parent_value：费用类型(expense_type)条目归属的支出类别(expense_category)存储值
-- 2) 现有费用类型按业务表归属；表中缺失的费用类型补齐（含设备车辆按台明细）
-- 3) 签证费 显示名升级为「签证费/体检费」（存储值不变，历史支出记录不受影响）
-- 4) 支出类别本身保持不变；历史 cost_records 不做任何改动
-- =====================================================================

-- 1. 归属字段（幂等）
SET @col_exists := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'dict_items' AND COLUMN_NAME = 'parent_value'
);
SET @ddl := IF(@col_exists = 0,
  'ALTER TABLE dict_items ADD COLUMN parent_value VARCHAR(100) NULL DEFAULT NULL COMMENT ''归属上级字典项存储值（费用类型→支出类别）'' AFTER remark',
  'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- 2. 现有费用类型归属
UPDATE dict_items SET parent_value = '材料支出'     WHERE type_code = 'expense_type' AND item_value IN ('配件工机具','油品采购','物流费','轮胎供应');
UPDATE dict_items SET parent_value = '人员支出'     WHERE type_code = 'expense_type' AND item_value IN ('工资&补贴','膳食津贴','员工保险','差旅交通费','签证费','福利','个人预支');
UPDATE dict_items SET parent_value = '其他支出'     WHERE type_code = 'expense_type' AND item_value IN ('办公用品','设备租赁费','其它费用','其他费用','房租水电费','备用金/招待费','招待费','管理费用','税费');
UPDATE dict_items SET parent_value = '设备车辆成本' WHERE type_code = 'expense_type' AND item_value IN ('维修保养费','设备租赁/维修保养');

-- 3. 签证费显示名升级（存储值保持「签证费」）
UPDATE dict_items
SET item_label = '签证费/体检费', item_label_en = 'Visa / Medical Check Fee', item_label_id = 'Biaya Visa / Medical Check'
WHERE type_code = 'expense_type' AND item_value = '签证费';

-- 4. 补齐表中缺失的费用类型（幂等：已存在则跳过）
INSERT INTO dict_items (type_code, item_value, item_label, item_label_en, item_label_id, sort_order, enabled, remark, parent_value)
SELECT 'expense_type', '进口税和清关费', '进口税和清关费', 'Import Tax & Customs Clearance', 'Pajak Impor & Bea Cukai', 4, 1, NULL, '材料支出'
WHERE NOT EXISTS (SELECT 1 FROM dict_items WHERE type_code = 'expense_type' AND item_value = '进口税和清关费');
INSERT INTO dict_items (type_code, item_value, item_label, item_label_en, item_label_id, sort_order, enabled, remark, parent_value)
SELECT 'expense_type', 'SILO证办理', 'SILO证办理', 'SILO Certificate Processing', 'Pengurusan Sertifikat SILO', 13, 1, NULL, '其他支出'
WHERE NOT EXISTS (SELECT 1 FROM dict_items WHERE type_code = 'expense_type' AND item_value = 'SILO证办理');
INSERT INTO dict_items (type_code, item_value, item_label, item_label_en, item_label_id, sort_order, enabled, remark, parent_value)
SELECT 'expense_type', '10台215挖机', '10台215挖机', '10 Units Excavator 215', '10 Unit Excavator 215', 23, 1, NULL, '设备车辆成本'
WHERE NOT EXISTS (SELECT 1 FROM dict_items WHERE type_code = 'expense_type' AND item_value = '10台215挖机');
INSERT INTO dict_items (type_code, item_value, item_label, item_label_en, item_label_id, sort_order, enabled, remark, parent_value)
SELECT 'expense_type', '2台370挖机', '2台370挖机', '2 Units Excavator 370', '2 Unit Excavator 370', 24, 1, NULL, '设备车辆成本'
WHERE NOT EXISTS (SELECT 1 FROM dict_items WHERE type_code = 'expense_type' AND item_value = '2台370挖机');
INSERT INTO dict_items (type_code, item_value, item_label, item_label_en, item_label_id, sort_order, enabled, remark, parent_value)
SELECT 'expense_type', '2台12吨随车吊', '2台12吨随车吊', '2 Units 12t Truck Crane', '2 Unit Truck Crane 12t', 25, 1, NULL, '设备车辆成本'
WHERE NOT EXISTS (SELECT 1 FROM dict_items WHERE type_code = 'expense_type' AND item_value = '2台12吨随车吊');
INSERT INTO dict_items (type_code, item_value, item_label, item_label_en, item_label_id, sort_order, enabled, remark, parent_value)
SELECT 'expense_type', '1台5吨叉车', '1台5吨叉车', '1 Unit 5t Forklift', '1 Unit Forklift 5t', 26, 1, NULL, '设备车辆成本'
WHERE NOT EXISTS (SELECT 1 FROM dict_items WHERE type_code = 'expense_type' AND item_value = '1台5吨叉车');
INSERT INTO dict_items (type_code, item_value, item_label, item_label_en, item_label_id, sort_order, enabled, remark, parent_value)
SELECT 'expense_type', '1台洒水车', '1台洒水车', '1 Unit Water Truck', '1 Unit Truk Air', 27, 1, NULL, '设备车辆成本'
WHERE NOT EXISTS (SELECT 1 FROM dict_items WHERE type_code = 'expense_type' AND item_value = '1台洒水车');
INSERT INTO dict_items (type_code, item_value, item_label, item_label_en, item_label_id, sort_order, enabled, remark, parent_value)
SELECT 'expense_type', '1台320吨履带吊', '1台320吨履带吊', '1 Unit 320t Crawler Crane', '1 Unit Crawler Crane 320t', 28, 1, NULL, '设备车辆成本'
WHERE NOT EXISTS (SELECT 1 FROM dict_items WHERE type_code = 'expense_type' AND item_value = '1台320吨履带吊');
INSERT INTO dict_items (type_code, item_value, item_label, item_label_en, item_label_id, sort_order, enabled, remark, parent_value)
SELECT 'expense_type', '1台5吨装载机', '1台5吨装载机', '1 Unit 5t Wheel Loader', '1 Unit Wheel Loader 5t', 29, 1, NULL, '设备车辆成本'
WHERE NOT EXISTS (SELECT 1 FROM dict_items WHERE type_code = 'expense_type' AND item_value = '1台5吨装载机');
INSERT INTO dict_items (type_code, item_value, item_label, item_label_en, item_label_id, sort_order, enabled, remark, parent_value)
SELECT 'expense_type', '1台皮卡车', '1台皮卡车', '1 Unit Pickup Truck', '1 Unit Mobil Pickup', 30, 1, NULL, '设备车辆成本'
WHERE NOT EXISTS (SELECT 1 FROM dict_items WHERE type_code = 'expense_type' AND item_value = '1台皮卡车');
INSERT INTO dict_items (type_code, item_value, item_label, item_label_en, item_label_id, sort_order, enabled, remark, parent_value)
SELECT 'expense_type', '2台小货车', '2台小货车', '2 Units Light Truck', '2 Unit Truk Ringan', 31, 1, NULL, '设备车辆成本'
WHERE NOT EXISTS (SELECT 1 FROM dict_items WHERE type_code = 'expense_type' AND item_value = '2台小货车');

-- 5. 按类别分组重排（材料→人员→其他→设备车辆，组内按业务表顺序）
UPDATE dict_items SET sort_order = 1  WHERE type_code = 'expense_type' AND item_value = '配件工机具';
UPDATE dict_items SET sort_order = 2  WHERE type_code = 'expense_type' AND item_value = '油品采购';
UPDATE dict_items SET sort_order = 3  WHERE type_code = 'expense_type' AND item_value = '物流费';
UPDATE dict_items SET sort_order = 5  WHERE type_code = 'expense_type' AND item_value = '轮胎供应';
UPDATE dict_items SET sort_order = 6  WHERE type_code = 'expense_type' AND item_value = '工资&补贴';
UPDATE dict_items SET sort_order = 7  WHERE type_code = 'expense_type' AND item_value = '膳食津贴';
UPDATE dict_items SET sort_order = 8  WHERE type_code = 'expense_type' AND item_value = '员工保险';
UPDATE dict_items SET sort_order = 9  WHERE type_code = 'expense_type' AND item_value = '差旅交通费';
UPDATE dict_items SET sort_order = 10 WHERE type_code = 'expense_type' AND item_value = '签证费';
UPDATE dict_items SET sort_order = 11 WHERE type_code = 'expense_type' AND item_value = '福利';
UPDATE dict_items SET sort_order = 12 WHERE type_code = 'expense_type' AND item_value = '个人预支';
UPDATE dict_items SET sort_order = 14 WHERE type_code = 'expense_type' AND item_value = '办公用品';
UPDATE dict_items SET sort_order = 15 WHERE type_code = 'expense_type' AND item_value = '设备租赁费';
UPDATE dict_items SET sort_order = 16 WHERE type_code = 'expense_type' AND item_value = '其它费用';
UPDATE dict_items SET sort_order = 17 WHERE type_code = 'expense_type' AND item_value = '其他费用';
UPDATE dict_items SET sort_order = 18 WHERE type_code = 'expense_type' AND item_value = '房租水电费';
UPDATE dict_items SET sort_order = 19 WHERE type_code = 'expense_type' AND item_value = '备用金/招待费';
UPDATE dict_items SET sort_order = 20 WHERE type_code = 'expense_type' AND item_value = '招待费';
UPDATE dict_items SET sort_order = 21 WHERE type_code = 'expense_type' AND item_value = '管理费用';
UPDATE dict_items SET sort_order = 22 WHERE type_code = 'expense_type' AND item_value = '税费';
UPDATE dict_items SET sort_order = 32 WHERE type_code = 'expense_type' AND item_value = '维修保养费';
UPDATE dict_items SET sort_order = 33 WHERE type_code = 'expense_type' AND item_value = '设备租赁/维修保养';