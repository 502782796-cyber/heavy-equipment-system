-- 人员档案：新增备注与附件字段（2026-11-24）
-- 附件口径同设备/合同/项目：JSON 数组 [{filename,url,storageName,size,mimetype}]
ALTER TABLE personnel
  ADD COLUMN remarks TEXT NULL COMMENT '备注' AFTER bank_name,
  ADD COLUMN attachments TEXT NULL COMMENT '附件 JSON 数组' AFTER remarks;