-- 设备管理：删除租赁费率/天字段，增加所属区域
-- 执行时间：2026-05-28
-- 说明：
--   1. 新增 belonging_area 字段（所属区域，值为当前项目或上次所属项目）
--   2. 新增 last_project_id 字段（用于记录上次所属项目）
--   3. 初始化 belonging_area 数据
--   4. 删除 rental_rate 字段

-- 1. 添加 last_project_id（如果不存在）
SET @col_exists = 0;
SELECT COUNT(*) INTO @col_exists 
FROM information_schema.columns 
WHERE table_schema = 'heavy_equipment' 
  AND table_name = 'equipment' 
  AND column_name = 'last_project_id';

SET @sql = IF(@col_exists = 0,
  'ALTER TABLE equipment ADD COLUMN last_project_id INT DEFAULT NULL COMMENT ''上次所属项目 ID'' AFTER current_project_id',
  'SELECT ''Column last_project_id already exists'' AS info');
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- 2. 添加 belonging_area（如果不存在）
SET @col_exists2 = 0;
SELECT COUNT(*) INTO @col_exists2 
FROM information_schema.columns 
WHERE table_schema = 'heavy_equipment' 
  AND table_name = 'equipment' 
  AND column_name = 'belonging_area';

SET @sql2 = IF(@col_exists2 = 0,
  'ALTER TABLE equipment ADD COLUMN belonging_area VARCHAR(200) DEFAULT ''-'' COMMENT ''所属区域（当前项目或上次所属项目）'' AFTER last_project_id',
  'SELECT ''Column belonging_area already exists'' AS info');
PREPARE stmt2 FROM @sql2;
EXECUTE stmt2;
DEALLOCATE PREPARE stmt2;

-- 3. 初始化 belonging_area：如果有 current_project_id，取项目名称；否则为 '-'
UPDATE equipment e
LEFT JOIN projects p ON e.current_project_id = p.id
SET e.belonging_area = COALESCE(p.project_name, '-');

-- 4. 删除旧字段 rental_rate（如果存在）
SET @col_exists3 = 0;
SELECT COUNT(*) INTO @col_exists3 
FROM information_schema.columns 
WHERE table_schema = 'heavy_equipment' 
  AND table_name = 'equipment' 
  AND column_name = 'rental_rate';

SET @sql3 = IF(@col_exists3 > 0,
  'ALTER TABLE equipment DROP COLUMN rental_rate',
  'SELECT ''Column rental_rate does not exist'' AS info');
PREPARE stmt3 FROM @sql3;
EXECUTE stmt3;
DEALLOCATE PREPARE stmt3;
