-- 2026-09-20 批量请假模块:
-- 1) leave_records 支持一单多条(批量): 新增 batch_seq, 唯一键改为 (request_id, batch_seq)
--    普通请假单 batch_seq=0, 行为不变; 批量单 1..n
ALTER TABLE leave_records
  ADD COLUMN batch_seq INT NOT NULL DEFAULT 0 COMMENT '批量序号(普通请假=0,批量请假1..n)' AFTER request_id,
  DROP KEY uk_request,
  ADD UNIQUE KEY uk_request_seq (request_id, batch_seq);

-- 2) 新流程: 批量请假(仅管理员发起)
INSERT INTO approval_flows (flow_code, flow_name, flow_type, icon, description, form_schema, approval_levels, status, sort_order)
SELECT 'FLOW_BATCH_LEAVE', '批量请假', 'batch_leave', 'Calendar',
       '管理员统一录入多人请假信息',
       '[{"type":"batch_items","field":"batch_items","label":"请假明细","required":true},{"type":"textarea","field":"reason","label":"批量说明","required":false}]',
       approval_levels, 1, 6
FROM approval_flows WHERE flow_code = 'FLOW_LEAVE'
ON DUPLICATE KEY UPDATE flow_name = VALUES(flow_name);

-- 3) 审批人配置: 沿用请假单现有配置
INSERT INTO approval_flow_approvers (flow_id, approval_level, approver_type, approver_id, approver_name)
SELECT nf.id, a.approval_level, a.approver_type, a.approver_id, a.approver_name
FROM approval_flows nf
JOIN approval_flows lf ON lf.flow_code = 'FLOW_LEAVE'
JOIN approval_flow_approvers a ON a.flow_id = lf.id
WHERE nf.flow_code = 'FLOW_BATCH_LEAVE'
  AND NOT EXISTS (SELECT 1 FROM approval_flow_approvers x WHERE x.flow_id = nf.id AND x.approval_level = a.approval_level);
