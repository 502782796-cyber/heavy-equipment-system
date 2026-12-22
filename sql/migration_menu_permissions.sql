-- 人员菜单权限迁移脚本
-- 日期：2026-09-16
-- 功能：人员档案操作列增加权限配置，人员账号登录后左侧菜单只显示已配置的功能

ALTER TABLE personnel
  ADD COLUMN menu_permissions TEXT DEFAULT NULL COMMENT '菜单权限，JSON 数组，如 ["/dashboard","/equipment"]；NULL 表示未配置' AFTER password_changed;

-- 兼容处理：为已开通账号的人员默认授予全部菜单，避免升级后现有账号看不到任何菜单
UPDATE personnel
SET menu_permissions = '["/dashboard","/equipment","/project","/personnel","/settlement","/cost","/income","/report","/logs","/approval"]'
WHERE account_enabled = 1 AND menu_permissions IS NULL;
