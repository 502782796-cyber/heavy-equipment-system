-- 2026-11-23: 设备档案附件字段（编辑页上传文件/图片/PDF，JSON 数组存储，口径同审批附件）
-- 可重复执行：列已存在时跳过

SET @col_exists = 0;
SELECT COUNT(*) INTO @col_exists
FROM information_schema.columns
WHERE table_schema = 'heavy_equipment'
  AND table_name = 'equipment'
  AND column_name = 'attachments';

SET @sql = IF(@col_exists = 0,
  'ALTER TABLE equipment ADD COLUMN attachments TEXT DEFAULT NULL COMMENT ''附件列表 JSON：[{filename,url,storageName,size,mimetype}]'' AFTER remarks',
  'SELECT ''Column attachments already exists'' AS info');
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;