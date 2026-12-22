-- ============================================
-- 数据库迁移脚本 - 简化版
-- ============================================

USE heavy_equipment;

-- 1. 添加设备类型字段
ALTER TABLE equipment ADD COLUMN equipment_type VARCHAR(50) COMMENT '设备类型' AFTER model;

-- 2. 设置默认值
UPDATE equipment SET equipment_type = '普通挖机' WHERE equipment_type IS NULL;

-- 3. 删除旧字段（忽略不存在的错误）
SET @cnt = (SELECT COUNT(*) FROM information_schema.columns 
            WHERE table_schema = DATABASE() AND table_name = 'equipment' AND column_name = 'area_attribute');
IF @cnt > 0 THEN DROP TABLE IF EXISTS temp_check_area_attr; CREATE TEMPORARY TABLE temp_check_area_attr LIKE equipment; END IF;
SET @sql = 'ALTER TABLE equipment DROP COLUMN area_attribute';
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql = 'ALTER TABLE equipment DROP COLUMN tech_params';
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql = 'ALTER TABLE equipment DROP COLUMN hourly_rate';
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql = 'ALTER TABLE equipment DROP COLUMN category';
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- 4. 费用表添加新字段
ALTER TABLE cost_records ADD COLUMN expense_category VARCHAR(50) COMMENT '支出类别' AFTER personnel_id;
ALTER TABLE cost_records ADD COLUMN expense_type VARCHAR(50) COMMENT '费用类型' AFTER expense_category;
ALTER TABLE cost_records ADD COLUMN payment_description TEXT COMMENT '付款说明' AFTER amount;
ALTER TABLE cost_records ADD COLUMN payment_date DATE COMMENT '实际付款日期' AFTER payment_description;
ALTER TABLE cost_records ADD COLUMN notes TEXT COMMENT '备注' AFTER invoice_number;

-- 5. 显示结果
SELECT '✅ 设备表更新完成' AS status;
DESCRIBE equipment;
SELECT '-----------------------------------------' AS info;
SELECT '✅ 费用表更新完成' AS status;
DESCRIBE cost_records;
