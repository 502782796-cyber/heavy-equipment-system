-- ============================================
-- 数据库迁移脚本 - 修复版 (兼容旧版 MySQL)
-- 日期：2026-03-24
-- ============================================

SET NAMES utf8mb4;
USE heavy_equipment;

-- 1. 添加设备类型字段（如果不存在）
SET @dbname = 'heavy_equipment';
SET @tablename = 'equipment';
SET @columnname = 'equipment_type';
SET @coltype = 'VARCHAR(50)';
SET @comment_text = '设备类型：普通挖机，高温挖机，旧高温挖机';

-- 检查列是否存在
SET @sql = (SELECT CONCAT('ALTER TABLE ', @tablename, ' ADD COLUMN ', @columnname, ' ', @coltype, ' COMMENT \'', @comment_text, '\' AFTER model;') 
            FROM information_schema.columns 
            WHERE table_schema = @dbname AND table_name = @tablename AND column_name IS NULL AND EXISTS(
                SELECT 1 FROM information_schema.columns 
                WHERE table_schema = @dbname AND table_name = @tablename
            ));

-- 如果没有则尝试添加（忽略错误如果列已存在）
SET @exists = (SELECT COUNT(*) FROM information_schema.columns 
               WHERE table_schema = @dbname AND table_name = @tablename AND column_name = @columnname);

SET @check_sql = CONCAT('SELECT @exists AS col_exists');
PREPARE stmt FROM @check_sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- 如果列不存在则添加
IF @exists = 0 THEN
    SET @add_col_sql = CONCAT('ALTER TABLE ', @tablename, ' ADD COLUMN ', @columnname, ' ', @coltype, ' COMMENT \'', @comment_text, '\' AFTER model;');
    PREPARE stmt FROM @add_col_sql;
    EXECUTE stmt;
    DEALLOCATE PREPARE stmt;
    SELECT '设备类型字段添加成功' AS message;
ELSE
    SELECT '设备类型字段已存在，跳过' AS message;
END IF;

-- 2. 更新现有设备的默认值
UPDATE equipment SET equipment_type = '普通挖机' WHERE equipment_type IS NULL OR equipment_type = '';
SELECT CONCAT('更新完成，共设置 ', ROW_COUNT(), ' 个设备的类型') AS result;

-- 3. 删除旧字段（如果存在）
-- area_attribute
SET @sql_check = CONCAT('SELECT COUNT(*) INTO @cnt FROM information_schema.columns 
                        WHERE table_schema = DATABASE() 
                        AND table_name = ''equipment'' 
                        AND column_name = ''area_attribute''');
PREPARE stmt FROM @sql_check;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql_drop = 'ALTER TABLE equipment DROP COLUMN area_attribute;';
IF @cnt > 0 THEN
    PREPARE stmt FROM @sql_drop;
    EXECUTE stmt;
    DEALLOCATE PREPARE stmt;
    SELECT '已删除 area_attribute 字段' AS action;
ELSE
    SELECT 'area_attribute 字段不存在，跳过' AS action;
END IF;

-- tech_params
SET @cnt = 0;
SET @sql_check = CONCAT('SELECT COUNT(*) INTO @cnt FROM information_schema.columns 
                        WHERE table_schema = DATABASE() 
                        AND table_name = ''equipment'' 
                        AND column_name = ''tech_params''');
PREPARE stmt FROM @sql_check;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

IF @cnt > 0 THEN
    PREPARE stmt FROM @sql_drop;
    EXECUTE stmt;
    DEALLOCATE PREPARE stmt;
    SELECT '已删除 tech_params 字段' AS action;
END IF;

-- hourly_rate
SET @cnt = 0;
SET @sql_check = CONCAT('SELECT COUNT(*) INTO @cnt FROM information_schema.columns 
                        WHERE table_schema = DATABASE() 
                        AND table_name = ''equipment'' 
                        AND column_name = ''hourly_rate''');
PREPARE stmt FROM @sql_check;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

IF @cnt > 0 THEN
    PREPARE stmt FROM @sql_drop;
    EXECUTE stmt;
    DEALLOCATE PREPARE stmt;
    SELECT '已删除 hourly_rate 字段' AS action;
END IF;

-- category
SET @cnt = 0;
SET @sql_check = CONCAT('SELECT COUNT(*) INTO @cnt FROM information_schema.columns 
                        WHERE table_schema = DATABASE() 
                        AND table_name = ''equipment'' 
                        AND column_name = ''category''');
PREPARE stmt FROM @sql_check;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

IF @cnt > 0 THEN
    PREPARE stmt FROM @sql_drop;
    EXECUTE stmt;
    DEALLOCATE PREPARE stmt;
    SELECT '已删除 category 字段' AS action;
END IF;

-- 4. 费用表添加新字段（如果不存在）
-- expense_category
SET @columnname = 'expense_category';
SET @exists = (SELECT COUNT(*) FROM information_schema.columns 
               WHERE table_schema = @dbname AND table_name = 'cost_records' AND column_name = @columnname);

IF @exists = 0 THEN
    ALTER TABLE cost_records ADD COLUMN expense_category VARCHAR(50) 
        COMMENT '支出类别：材料支出，人员支出，其他支出，设备车辆成本' AFTER personnel_id;
    SELECT 'expense_category 字段添加成功' AS message;
ELSE
    SELECT 'expense_category 字段已存在，跳过' AS message;
END IF;

-- expense_type
SET @columnname = 'expense_type';
SET @exists = (SELECT COUNT(*) FROM information_schema.columns 
               WHERE table_schema = @dbname AND table_name = 'cost_records' AND column_name = @columnname);

IF @exists = 0 THEN
    ALTER TABLE cost_records ADD COLUMN expense_type VARCHAR(50) 
        COMMENT '费用类型：配件工机具等' AFTER expense_category;
    SELECT 'expense_type 字段添加成功' AS message;
ELSE
    SELECT 'expense_type 字段已存在，跳过' AS message;
END IF;

-- payment_description
SET @columnname = 'payment_description';
SET @exists = (SELECT COUNT(*) FROM information_schema.columns 
               WHERE table_schema = @dbname AND table_name = 'cost_records' AND column_name = @columnname);

IF @exists = 0 THEN
    ALTER TABLE cost_records ADD COLUMN payment_description TEXT 
        COMMENT '付款说明' AFTER amount;
    SELECT 'payment_description 字段添加成功' AS message;
ELSE
    SELECT 'payment_description 字段已存在，跳过' AS message;
END IF;

-- payment_date
SET @columnname = 'payment_date';
SET @exists = (SELECT COUNT(*) FROM information_schema.columns 
               WHERE table_schema = @dbname AND table_name = 'cost_records' AND column_name = @columnname);

IF @exists = 0 THEN
    ALTER TABLE cost_records ADD COLUMN payment_date DATE 
        COMMENT '实际付款日期' AFTER payment_description;
    SELECT 'payment_date 字段添加成功' AS message;
ELSE
    SELECT 'payment_date 字段已存在，跳过' AS message;
END IF;

-- notes
SET @columnname = 'notes';
SET @exists = (SELECT COUNT(*) FROM information_schema.columns 
               WHERE table_schema = @dbname AND table_name = 'cost_records' AND column_name = @columnname);

IF @exists = 0 THEN
    ALTER TABLE cost_records ADD COLUMN notes TEXT 
        COMMENT '备注' AFTER invoice_number;
    SELECT 'notes 字段添加成功' AS message;
ELSE
    SELECT 'notes 字段已存在，跳过' AS message;
END IF;

-- 5. 验证结果
SELECT '=========================================' AS info;
SELECT '设备表结构:' AS section;
DESCRIBE equipment;
SELECT '-----------------------------------------' AS info;
SELECT '费用表结构:' AS section;
DESCRIBE cost_records;
SELECT '=========================================' AS info;
SELECT '✅ 数据库迁移完成！' AS status;

COMMIT;
