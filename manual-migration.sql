-- ============================================
-- 数据库迁移脚本 - 手动执行版
-- 日期：2026-03-24
-- ============================================

-- 1. 为现有设备备份（可选）
-- CREATE TABLE equipment_backup_20260324 AS SELECT * FROM equipment;

-- 2. 添加设备类型字段
ALTER TABLE equipment 
ADD COLUMN IF NOT EXISTS equipment_type VARCHAR(50) 
COMMENT '设备类型：普通挖机，高温挖机，旧高温挖机' AFTER model;

-- 3. 更新现有设备的默认值（将所有挖掘机设为普通挖机）
UPDATE equipment SET equipment_type = '普通挖机' WHERE equipment_type IS NULL;

-- 4. 删除旧字段（如果存在）
-- 注意：这些列可能已经不存在，所以使用 IF EXISTS 来避免错误
SET @dbname = DATABASE();
SET @tablename = 'equipment';

-- 检查并删除 area_attribute
SET @sql = (SELECT CONCAT('ALTER TABLE ', @tablename, ' DROP COLUMN IF EXISTS area_attribute;') 
            FROM information_schema.columns 
            WHERE table_schema = @dbname AND table_name = @tablename AND column_name = 'area_attribute');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- 检查并删除 tech_params
SET @sql = (SELECT CONCAT('ALTER TABLE ', @tablename, ' DROP COLUMN IF EXISTS tech_params;') 
            FROM information_schema.columns 
            WHERE table_schema = @dbname AND table_name = @tablename AND column_name = 'tech_params');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- 检查并删除 hourly_rate
SET @sql = (SELECT CONCAT('ALTER TABLE ', @tablename, ' DROP COLUMN IF EXISTS hourly_rate;') 
            FROM information_schema.columns 
            WHERE table_schema = @dbname AND table_name = @tablename AND column_name = 'hourly_rate');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- 检查并删除 category
SET @sql = (SELECT CONCAT('ALTER TABLE ', @tablename, ' DROP COLUMN IF EXISTS category;') 
            FROM information_schema.columns 
            WHERE table_schema = @dbname AND table_name = @tablename AND column_name = 'category');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- 5. 费用表添加新字段
ALTER TABLE cost_records
ADD COLUMN expense_category VARCHAR(50) COMMENT '支出类别：材料支出，人员支出，其他支出，设备车辆成本' 
    AFTER personnel_id;

ALTER TABLE cost_records
ADD COLUMN expense_type VARCHAR(50) COMMENT '费用类型：配件工机具等' 
    AFTER expense_category;

ALTER TABLE cost_records
ADD COLUMN payment_description TEXT COMMENT '付款说明' 
    AFTER amount;

ALTER TABLE cost_records
ADD COLUMN payment_date DATE COMMENT '实际付款日期' 
    AFTER payment_description;

ALTER TABLE cost_records
ADD COLUMN notes TEXT COMMENT '备注' 
    AFTER invoice_number;

-- 6. 验证结果
SELECT '设备表结构变更完成' AS message;
SHOW COLUMNS FROM equipment LIKE '%type%';

SELECT '费用表结构变更完成' AS message;
SHOW COLUMNS FROM cost_records;

COMMIT;
