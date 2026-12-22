-- 数据库迁移脚本
-- 日期：2026-03-24
-- 目的：简化设备表，增强费用管理模块

-- ============================================
-- 1. 迁移设备表结构
-- ============================================

-- 备份现有数据（如果需要）
CREATE TABLE IF NOT EXISTS equipment_backup_20260324 AS SELECT * FROM equipment;

-- 添加新字段 equipment_type
ALTER TABLE equipment 
ADD COLUMN IF NOT EXISTS equipment_type VARCHAR(50) COMMENT '设备类型：普通挖机，高温挖机，旧高温挖机' AFTER model;

-- 更新默认值 - 将所有挖掘机设备设为"普通挖机"
UPDATE equipment SET equipment_type = '普通挖机' WHERE category LIKE '%挖掘机%' OR equipment_type IS NULL;

-- 删除旧的不再需要的字段（如果存在）
ALTER TABLE equipment DROP COLUMN IF EXISTS area_attribute;
ALTER TABLE equipment DROP COLUMN IF EXISTS tech_params;
ALTER TABLE equipment DROP COLUMN IF EXISTS hourly_rate;
ALTER TABLE equipment DROP COLUMN IF EXISTS category;

-- 更新索引
ALTER TABLE equipment DROP INDEX IF EXISTS idx_category;
ALTER TABLE equipment ADD INDEX idx_equipment_type (equipment_type);

-- ============================================
-- 2. 迁移费用表结构
-- ============================================

-- 添加新字段
ALTER TABLE cost_records
ADD COLUMN IF NOT EXISTS expense_category VARCHAR(50) COMMENT '支出类别：材料支出，人员支出，其他支出，设备车辆成本' AFTER personnel_id,
ADD COLUMN IF NOT EXISTS expense_type VARCHAR(50) COMMENT '费用类型' AFTER expense_category,
ADD COLUMN IF NOT EXISTS payment_description TEXT COMMENT '付款说明' AFTER amount,
ADD COLUMN IF NOT EXISTS payment_date DATE COMMENT '实际付款日期' AFTER payment_description,
ADD COLUMN IF NOT EXISTS notes TEXT COMMENT '备注' AFTER invoice_number;

-- 重命名 cost_id 列的注释（如果需要）
ALTER TABLE cost_records MODIFY COLUMN cost_id VARCHAR(50) UNIQUE NOT NULL COMMENT '费用编号';

-- 重命名 cost_type 列（如果需要，但为了保持向后兼容，我们保留旧字段名）
-- 注意：如果不重命名，需要在应用中同时处理新旧字段

-- ============================================
-- 3. 初始化费用类型数据
-- ============================================

-- 这个步骤由应用层完成，数据库只做结构准备

COMMIT;
