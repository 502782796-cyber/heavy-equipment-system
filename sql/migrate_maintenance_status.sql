-- 将"维修中"状态拆分为"故障维修"和"维修待件"
-- 执行时间：2026-05-26
-- 说明：
--   原状态 '维修中' 默认迁移为 '故障维修'
--   如需手动区分，请在执行后根据实际维修记录调整

-- 1. 更新设备表中所有 '维修中' 状态为 '故障维修'
UPDATE equipment SET status = '故障维修' WHERE status = '维修中';

-- 2. 更新旧数据导入脚本中的状态引用（不改原始文件，仅更新数据库中的存量数据）
--    如果有设备是通过维修记录关联的待件状态，可手动调整：
--    UPDATE equipment SET status = '维修待件' WHERE id IN (SELECT equipment_id FROM maintenance_records WHERE ...);

-- 3. 如果需要基于维修记录自动区分：
--    有"待件"相关描述的维修记录对应的设备标记为"维修待件"
-- UPDATE equipment 
-- SET status = '维修待件' 
-- WHERE status = '故障维修' 
--   AND id IN (
--     SELECT DISTINCT equipment_id 
--     FROM maintenance_records 
--     WHERE description LIKE '%待件%' OR description LIKE '%等待配件%' OR description LIKE '%缺件%'
--   );

COMMIT;
