-- 人员账号功能迁移脚本
-- 添加账号开通/关闭、密码相关字段

ALTER TABLE personnel
  ADD COLUMN account_enabled TINYINT DEFAULT 0 COMMENT '账号是否开通：0-未开通，1-已开通' AFTER resignation_date,
  ADD COLUMN password_hash VARCHAR(255) DEFAULT NULL COMMENT '登录密码哈希' AFTER account_enabled,
  ADD COLUMN password_changed TINYINT DEFAULT 0 COMMENT '密码是否已修改：0-未修改，1-已修改' AFTER password_hash,
  ADD INDEX idx_account_enabled (account_enabled);

-- 为现有有邮箱的人员开通账号（可选，按需执行）
-- UPDATE personnel SET account_enabled = 1 WHERE email IS NOT NULL AND email != '';
