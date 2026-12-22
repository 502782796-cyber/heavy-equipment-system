-- =====================================================================
-- 批量报销模块（2026-12-15）
-- 表格化一次录入多条报销（一行一条），终审通过后逐行自动归档支出明细。
-- 1) 新流程 batch_expense：form_schema 与批量请假同构（batch_items 明细 + 批量说明 + 整单共享附件）
-- 2) 审批层级/审批人沿用费用报销单现有配置
-- 可重复执行。
-- =====================================================================

INSERT INTO approval_flows (flow_code, flow_name, flow_type, icon, description, form_schema, approval_levels, status, sort_order)
SELECT 'FLOW_BATCH_EXPENSE', '批量报销', 'batch_expense', 'Tickets',
       '表格化一次录入多条报销，终审通过逐行归档支出明细',
       '[{"type":"batch_items","field":"batch_items","label":"报销明细","required":true},{"type":"textarea","field":"reason","label":"批量说明","required":false},{"type":"upload","field":"attachments","label":"附件凭证","required":false}]',
       approval_levels, 1, 7
FROM approval_flows WHERE flow_code = 'FLOW_EXPENSE'
ON DUPLICATE KEY UPDATE flow_name = VALUES(flow_name);

INSERT INTO approval_flow_approvers (flow_id, approval_level, approver_type, approver_id, approver_name)
SELECT nf.id, a.approval_level, a.approver_type, a.approver_id, a.approver_name
FROM approval_flows nf
JOIN approval_flows ef ON ef.flow_code = 'FLOW_EXPENSE'
JOIN approval_flow_approvers a ON a.flow_id = ef.id
WHERE nf.flow_code = 'FLOW_BATCH_EXPENSE'
  AND NOT EXISTS (SELECT 1 FROM approval_flow_approvers x WHERE x.flow_id = nf.id AND x.approval_level = a.approval_level);