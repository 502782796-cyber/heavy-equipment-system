-- 出库单增加回执单附件列（2026-11-23）
-- 与设备/合同/项目附件同口径：TEXT 存 JSON 数组 [{filename,url,storageName,size,mimetype}]
-- 幂等性：执行前请确认列不存在（SHOW COLUMNS FROM inventory_outbound）
ALTER TABLE inventory_outbound
  ADD COLUMN attachments TEXT NULL COMMENT '回执单附件 JSON' AFTER remark;