-- 设备管理模块更新 - 设备类型字典
-- 创建时间：2026-04-09
-- 任务：去除原有设备类型，将现有设备名称添加到设备类型字典

SET NAMES utf8mb4;
SET FOREIGN_KEY_CHECKS = 0;

-- ============================================
-- 1. 创建设备类型字典表
-- ============================================
DROP TABLE IF EXISTS equipment_types;

CREATE TABLE IF NOT EXISTS equipment_types (
    id INT PRIMARY KEY AUTO_INCREMENT,
    type_name VARCHAR(100) UNIQUE NOT NULL COMMENT '设备类型名称',
    description VARCHAR(255) COMMENT '类型描述',
    parent_id INT DEFAULT NULL COMMENT '父类型 ID（用于分类）',
    sort_order INT DEFAULT 0 COMMENT '排序顺序',
    is_active TINYINT DEFAULT 1 COMMENT '是否启用：1-启用，0-禁用',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX idx_type_name (type_name),
    INDEX idx_parent (parent_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='设备类型字典表';

-- ============================================
-- 2. 更新设备状态
-- ============================================
-- 清空当前项目（设置所有设备的 current_project_id 为 NULL）
UPDATE equipment SET current_project_id = NULL;

-- 设置所有设备为空闲状态（status = '闲置中'）
UPDATE equipment SET status = '闲置中';

-- ============================================
-- 3. 插入设备类型（从现有设备名称提取）
-- ============================================
INSERT INTO equipment_types (type_name, description, sort_order) VALUES
('挖机', '挖掘机设备', 1),
('自卸车', '自卸卡车', 2),
('装载机', '装载设备', 3),
('汽车吊', '汽车起重机', 4),
('履带吊', '履带式起重机', 5),
('越野吊', '越野起重机', 6),
('塔式起重机', '塔吊设备', 7),
('随车吊', '随车起重设备', 8),
('泵车', '混凝土泵车', 9),
('搅拌车', '混凝土搅拌车', 10),
('载货车', '载货卡车', 11),
('平板车', '平板运输车', 12),
('低平板', '低平板运输车', 13),
('洒水车', '洒水车', 14),
('油罐车', '油罐运输车', 15),
('叉车', '叉车设备', 16),
('推土机', '推土设备', 17),
('电动装载机', '电动装载设备', 18),
('破碎锤', '破碎设备', 19),
('截桩器', '截桩设备', 20),
('振动锤', '振动打桩锤', 21),
('履带伸缩臂', '履带伸缩臂设备', 22),
('拖线挖机', '拖线挖掘机', 23),
('发电机', '发电设备', 24);

-- ============================================
-- 4. 更新设备表的 equipment_type_id
-- ============================================
-- 根据设备名称匹配类型 ID
UPDATE equipment e
INNER JOIN equipment_types t ON e.equipment_name = t.type_name
SET e.equipment_type_id = t.id;

-- ============================================
-- 5. 验证数据
-- ============================================
SELECT '设备类型匹配统计' as info;
SELECT COUNT(*) as total_equipment, 
       COUNT(equipment_type_id) as matched_equipment,
       COUNT(*) - COUNT(equipment_type_id) as unmatched_equipment
FROM equipment;

SELECT '设备状态统计' as info;
SELECT status, COUNT(*) as count FROM equipment GROUP BY status;

SELECT '设备类型分布' as info;
SELECT t.type_name, COUNT(e.id) as count 
FROM equipment_types t
LEFT JOIN equipment e ON t.id = e.equipment_type_id
GROUP BY t.id, t.type_name
ORDER BY count DESC;

SET FOREIGN_KEY_CHECKS = 1;

COMMIT;
