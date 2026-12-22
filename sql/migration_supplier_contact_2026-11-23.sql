-- 供应商档案增加邮箱与 WA/Wechat 联系方式（2026-11-23）
-- 幂等性：执行前请确认列不存在（SHOW COLUMNS FROM suppliers）
ALTER TABLE suppliers
  ADD COLUMN email VARCHAR(100) NULL COMMENT '邮箱' AFTER phone,
  ADD COLUMN wa_wechat VARCHAR(100) NULL COMMENT 'WA/Wechat 账号' AFTER email;