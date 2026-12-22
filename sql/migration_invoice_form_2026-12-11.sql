-- 开票申请单表单调整（2026-12-11）
-- 1) 去除「税额 (Rp)」字段（tax_amount）
-- 2) 「购买方名称」改为「客户名称」，非必填（前端选取项目后自动带出项目档案客户名）
-- 3) 「购买方税号」改为「税号」，非必填
-- 4) 「发票类型」改为非必填
-- 说明：按 field 定位 JSON 路径后就地修改，保留线上 schema 的其余字段与顺序；可重复执行。

-- 购买方名称 → 客户名称（非必填）
SET @p = (SELECT JSON_UNQUOTE(JSON_SEARCH(form_schema, 'one', 'buyer_name', NULL, '$[*].field'))
          FROM approval_flows WHERE flow_type = 'invoice_request' LIMIT 1);
UPDATE approval_flows
SET form_schema = JSON_SET(form_schema,
    REPLACE(@p, '.field', '.label'), '客户名称',
    REPLACE(@p, '.field', '.required'), CAST('false' AS JSON))
WHERE flow_type = 'invoice_request' AND @p IS NOT NULL;

-- 购买方税号 → 税号（非必填）
SET @p = (SELECT JSON_UNQUOTE(JSON_SEARCH(form_schema, 'one', 'buyer_tax_id', NULL, '$[*].field'))
          FROM approval_flows WHERE flow_type = 'invoice_request' LIMIT 1);
UPDATE approval_flows
SET form_schema = JSON_SET(form_schema,
    REPLACE(@p, '.field', '.label'), '税号',
    REPLACE(@p, '.field', '.required'), CAST('false' AS JSON))
WHERE flow_type = 'invoice_request' AND @p IS NOT NULL;

-- 发票类型 → 非必填
SET @p = (SELECT JSON_UNQUOTE(JSON_SEARCH(form_schema, 'one', 'invoice_type', NULL, '$[*].field'))
          FROM approval_flows WHERE flow_type = 'invoice_request' LIMIT 1);
UPDATE approval_flows
SET form_schema = JSON_SET(form_schema,
    REPLACE(@p, '.field', '.required'), CAST('false' AS JSON))
WHERE flow_type = 'invoice_request' AND @p IS NOT NULL;

-- 去除税额字段（最后执行，避免路径位移影响前面的定位）
SET @p = (SELECT JSON_UNQUOTE(JSON_SEARCH(form_schema, 'one', 'tax_amount', NULL, '$[*].field'))
          FROM approval_flows WHERE flow_type = 'invoice_request' LIMIT 1);
UPDATE approval_flows
SET form_schema = JSON_REMOVE(form_schema, REPLACE(@p, '.field', ''))
WHERE flow_type = 'invoice_request' AND @p IS NOT NULL;