-- 项目档案：编辑子项目支持附件上传（口径同设备/合同/审批附件）
-- 附件以 JSON 数组存储：[{filename,url,storageName,size,mimetype}]
-- 2026-11-23

ALTER TABLE projects
  ADD COLUMN attachments TEXT NULL COMMENT '附件 JSON 数组 [{filename,url,storageName,size,mimetype}]' AFTER status;