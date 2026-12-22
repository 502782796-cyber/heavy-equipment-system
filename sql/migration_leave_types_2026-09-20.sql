-- 2026-09-20 假期模式调整:
-- 仅福利假限额(人员档案维护 已用/共 天数);事假/病假不限天数,按审批填写的工资扣除比例扣薪。
-- 请假类型选项去掉「年假」(档案已无年假额度字段)。
UPDATE approval_flows
SET form_schema = JSON_SET(form_schema, '$[0].options', JSON_ARRAY('福利假', '事假', '病假'))
WHERE flow_type = 'leave';
