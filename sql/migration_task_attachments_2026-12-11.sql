-- 任务派发：新建任务支持附件（口径同设备/合同/项目/审批附件）
-- 附件以 JSON 数组存储：[{filename,url,storageName,size,mimetype}]
-- 2026-12-11

ALTER TABLE task_flows
  ADD COLUMN attachments TEXT NULL COMMENT '附件 JSON 数组 [{filename,url,storageName,size,mimetype}]' AFTER description;