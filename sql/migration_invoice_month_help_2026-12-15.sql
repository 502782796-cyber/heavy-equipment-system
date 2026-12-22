-- =====================================================================
-- 开票申请单「归属月份」标签问号说明（2026-12-15）
-- form_schema 通用 help 属性：前端在字段标签旁渲染问号，hover 显示说明文案。
-- 说明内容：单月全额归属该月；跨月填结算起止日期（恰好跨两个自然月），
-- 开票金额与回款按区间天数比例拆分到两个月（尾差归后月）。
-- 可重复执行（已带 help 则跳过）。
-- =====================================================================

SET @idx := CAST(REPLACE(REPLACE(
  JSON_UNQUOTE(JSON_SEARCH((SELECT form_schema FROM approval_flows WHERE flow_type = 'invoice_request'), 'one', 'invoice_month')),
  '.field', ''), '$[', '') AS UNSIGNED);

UPDATE approval_flows
SET form_schema = JSON_SET(form_schema, CONCAT('$[', @idx, '].help'),
  '归属月份说明：选单月时开票金额与回款全额归属该月；选「跨月」需填写结算起止日期（恰好跨越两个自然月），系统按区间在两个月的天数比例把开票金额与回款拆分到两个月（尾差归后月）。')
WHERE flow_type = 'invoice_request'
  AND JSON_EXTRACT(form_schema, CONCAT('$[', @idx, '].help')) IS NULL;