-- =====================================================================
-- 费用报销「报销日期」更名「费用日期」并加归属月份问号说明（2026-12-15）
-- 落账口径不变：终审通过归档 cost_records 时 cost_date/payment_date 取表单
-- expense_date，报表/汇总按 cost_date 归月，即费用归属到该日期所在月的项目支出。
-- help 文案把该口径显性化（标签旁琥珀问号 hover 说明）。
-- 可重复执行（label 已更名且 help 已存在则跳过）。
-- =====================================================================

SET @idx := CAST(REPLACE(REPLACE(
  JSON_UNQUOTE(JSON_SEARCH((SELECT form_schema FROM approval_flows WHERE flow_type = 'expense_reimburse'), 'one', 'expense_date')),
  '.field', ''), '$[', '') AS UNSIGNED);

UPDATE approval_flows
SET form_schema = JSON_SET(form_schema,
  CONCAT('$[', @idx, '].label'), '费用日期',
  CONCAT('$[', @idx, '].help'), '费用按此日期归属月份：审批通过后计入该日期所在月的项目支出，与审批通过日期无关。')
WHERE flow_type = 'expense_reimburse'
  AND JSON_SEARCH(form_schema, 'one', 'expense_date') IS NOT NULL
  AND (
    JSON_UNQUOTE(JSON_EXTRACT(form_schema, CONCAT('$[', @idx, '].label'))) = '报销日期'
    OR JSON_EXTRACT(form_schema, CONCAT('$[', @idx, '].help')) IS NULL
  );