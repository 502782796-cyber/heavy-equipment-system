-- 费用报销审批表单更新（2026-08-19）
-- 1. 「费用类别」字段拆分为「支出类别」+「费用类型」（选项与支出明细模块一致）
-- 2. 「所属项目」改为必填
-- 审批通过后由后端自动归档到支出明细（cost_records），见 backend/src/routes/approval.ts

UPDATE approval_flows
SET form_schema = '[{"type":"date","field":"expense_date","label":"报销日期","required":true},{"type":"select","field":"expense_category","label":"支出类别","options":["材料支出","人员支出","其他支出","设备车辆成本"],"required":true},{"type":"select","field":"expense_type","label":"费用类型","options":["配件工机具","油品采购","物流费","工资&补贴","膳食津贴","员工保险","差旅交通费","房租水电费","签证费","备用金/招待费","办公用品","其他费用","税费","设备租赁/维修保养"],"required":true},{"type":"number","field":"amount","label":"报销金额 (Rp)","required":true},{"type":"select_project","field":"project_id","label":"所属项目","required":true},{"type":"textarea","field":"description","label":"费用说明","required":true},{"type":"upload","field":"attachments","label":"附件凭证","required":false}]'
WHERE flow_type = 'expense_reimburse';
