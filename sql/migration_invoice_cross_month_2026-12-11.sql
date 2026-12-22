-- 开票申请单跨月结算（2026-12-11）
-- 1) 归属月份选项增加「跨月」
-- 2) 新增「结算开始日期」「结算结束日期」：必填，仅归属月份=跨月 时显示（show_when）
--    选跨月后系统按结算区间在两个月的天数比例拆分开票金额/回款金额到两条收入记录
-- 说明：按 field 定位后就地修改，保留线上 schema 其余字段与顺序；可重复执行。

SET @idx = (
  SELECT CAST(SUBSTRING_INDEX(REPLACE(JSON_UNQUOTE(JSON_SEARCH(form_schema, 'one', 'invoice_month', NULL, '$[*].field')), '$[', ''), ']', 1) AS UNSIGNED)
  FROM approval_flows WHERE flow_type = 'invoice_request' LIMIT 1
);

-- 归属月份选项追加「跨月」（已存在则跳过）
UPDATE approval_flows
SET form_schema = JSON_ARRAY_APPEND(form_schema, CONCAT('$[', @idx, '].options'), '跨月')
WHERE flow_type = 'invoice_request' AND @idx IS NOT NULL
  AND NOT JSON_CONTAINS(JSON_EXTRACT(form_schema, CONCAT('$[', @idx, '].options')), '"跨月"');

-- 在归属月份之后插入结算起止日期字段（已存在则跳过）
UPDATE approval_flows
SET form_schema = JSON_ARRAY_INSERT(form_schema,
  CONCAT('$[', @idx + 1, ']'),
  JSON_OBJECT('field', 'settle_start_date', 'label', '结算开始日期', 'type', 'date', 'required', true,
    'show_when', JSON_ARRAY(JSON_OBJECT('field', 'invoice_month', 'value', '跨月'))),
  CONCAT('$[', @idx + 2, ']'),
  JSON_OBJECT('field', 'settle_end_date', 'label', '结算结束日期', 'type', 'date', 'required', true,
    'show_when', JSON_ARRAY(JSON_OBJECT('field', 'invoice_month', 'value', '跨月'))))
WHERE flow_type = 'invoice_request' AND @idx IS NOT NULL
  AND JSON_SEARCH(form_schema, 'one', 'settle_start_date', NULL, '$[*].field') IS NULL;