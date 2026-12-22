-- =====================================================================
-- 开票申请单付款截止时间 + 收入明细回款率/回款状态（2026-11-24）
-- 1) income_records 增加 payment_due_date（付款截止时间，DATE NULL）
-- 2) 开票申请单 form_schema 在「开票金额」后插入 date 字段 payment_due_date（必选）
-- 3) 已同步的收入记录若其审批单 form_data 含截止时间则回填（历史单无此字段则保持 NULL）
-- 回款率 = payment_amount / amount；回款状态：截止期内正常，超期≤3个月逾期，>3个月严重逾期（前端计算）
-- =====================================================================

-- 1. 幂等加列
SET @col_exists := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'income_records' AND COLUMN_NAME = 'payment_due_date'
);
SET @ddl := IF(@col_exists = 0,
  'ALTER TABLE income_records ADD COLUMN payment_due_date DATE NULL COMMENT ''付款截止时间'' AFTER income_date',
  'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- 2. 开票申请单表单 schema 插入付款截止时间（幂等：已存在则跳过）
SET @amt_path := (
  SELECT JSON_UNQUOTE(JSON_SEARCH(form_schema, 'one', 'amount', NULL, '$[*].field'))
  FROM approval_flows WHERE flow_type = 'invoice_request' LIMIT 1
);
SET @amt_idx := CAST(REPLACE(REPLACE(@amt_path, '$[', ''), '].field', '') AS UNSIGNED);
SET @ins_path := CONCAT('$[', @amt_idx + 1, ']');
SET @has_field := (
  SELECT JSON_SEARCH(form_schema, 'one', 'payment_due_date', NULL, '$[*].field') IS NOT NULL
  FROM approval_flows WHERE flow_type = 'invoice_request' LIMIT 1
);
SET @upd := IF(@has_field = 0,
  CONCAT('UPDATE approval_flows SET form_schema = JSON_ARRAY_INSERT(form_schema, ''', @ins_path, ''',
    JSON_OBJECT(''type'', ''date'', ''field'', ''payment_due_date'', ''label'', ''付款截止时间'', ''required'', TRUE))
    WHERE flow_type = ''invoice_request'''),
  'SELECT 1');
PREPARE stmt FROM @upd; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- 3. 回填：审批同步收入记录 ← 审批单 form_data 中的截止时间（仅当存在）
UPDATE income_records ir
JOIN approval_requests ar ON ir.created_by = CONCAT('审批同步:', ar.request_no)
SET ir.payment_due_date = JSON_UNQUOTE(JSON_EXTRACT(
  ar.form_data,
  CONCAT(REPLACE(JSON_UNQUOTE(JSON_SEARCH(ar.form_data, 'one', 'payment_due_date', NULL, '$[*].field')), '.field', ''), '.value')
))
WHERE ir.payment_due_date IS NULL
  AND JSON_VALID(ar.form_data)
  AND JSON_SEARCH(ar.form_data, 'one', 'payment_due_date', NULL, '$[*].field') IS NOT NULL;