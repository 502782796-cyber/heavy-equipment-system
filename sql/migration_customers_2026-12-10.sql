-- 客户档案（2026-12-10）
-- 客户名称来自子项目 projects.customer_name，档案表只存人工维护字段（联系人/人工评分/评语等），
-- 回款统计实时聚合 income_records，不冗余存储，避免与收入明细口径漂移。
CREATE TABLE IF NOT EXISTS customers (
  id INT PRIMARY KEY AUTO_INCREMENT,
  customer_name VARCHAR(200) NOT NULL COMMENT '客户公司名称（同步自子项目 customer_name）',
  short_name VARCHAR(100) DEFAULT NULL COMMENT '客户简称',
  contact_person VARCHAR(100) DEFAULT NULL COMMENT '联系人',
  contact_phone VARCHAR(50) DEFAULT NULL COMMENT '联系电话',
  email VARCHAR(200) DEFAULT NULL COMMENT '邮箱',
  address VARCHAR(500) DEFAULT NULL COMMENT '地址',
  manual_rating TINYINT DEFAULT NULL COMMENT '人工评分 1-5 星；NULL=采用自动综合评分',
  rating_note VARCHAR(500) DEFAULT NULL COMMENT '评分备注/评语',
  status TINYINT NOT NULL DEFAULT 1 COMMENT '状态：1-合作中，0-已停用',
  remark VARCHAR(500) DEFAULT NULL COMMENT '备注',
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uk_customer_name (customer_name),
  KEY idx_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='客户档案';

-- 初始化：把已有子项目的客户公司名称去重同步进档案（人工字段留空）
INSERT IGNORE INTO customers (customer_name)
SELECT DISTINCT TRIM(p.customer_name)
FROM projects p
WHERE p.project_type = 'sub'
  AND p.customer_name IS NOT NULL
  AND TRIM(p.customer_name) <> '';

-- 菜单权限：已配置菜单的人员账号若可访问「项目档案」，则同步放开「客户档案」
UPDATE personnel
SET menu_permissions = JSON_ARRAY_APPEND(menu_permissions, '$', '/customers')
WHERE menu_permissions IS NOT NULL
  AND JSON_VALID(menu_permissions)
  AND JSON_LENGTH(menu_permissions) > 0
  AND JSON_CONTAINS(menu_permissions, '"/project"')
  AND NOT JSON_CONTAINS(menu_permissions, '"/customers"');
