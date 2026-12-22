-- 开票申请单回款金额功能（2026-09-10）
-- 1. 开票申请单表单新增「回款金额」字段（payment_amount）
--    approver_only=true：申请人提交时不可填写，仅最后一级审批人可通过「更新数据」按钮更新
-- 2. 收入明细表新增「回款金额」列，最后一级审批人点击「更新数据」时同步收入数据并记录回款金额
-- 3. 最后一级审批人只有在 回款金额 == 开票金额 时才能提交审批结束流程（后端 approval.ts 校验）

-- 1) 更新开票申请单表单定义（在「开票金额」后插入「回款金额」）
UPDATE approval_flows
SET form_schema = '[{"type":"select_project","field":"project_id","label":"归属项目","required":true},{"type":"select","field":"invoice_month","label":"归属月份","options":["1月","2月","3月","4月","5月","6月","7月","8月","9月","10月","11月","12月"],"required":true},{"type":"select","field":"income_category","label":"收入类别","options":["工程款","设备租赁收入","服务收入","其他收入"],"required":true},{"type":"input","field":"buyer_name","label":"购买方名称","required":true},{"type":"input","field":"buyer_tax_id","label":"购买方税号","required":true},{"type":"input","field":"buyer_address","label":"购买方地址电话","required":false},{"type":"input","field":"buyer_bank_name","label":"购买方开户行","required":false},{"type":"input","field":"buyer_bank_account","label":"购买方账号","required":false},{"type":"select","field":"invoice_type","label":"发票类型","options":["增值税普通发票","增值税专用发票"],"required":true},{"type":"number","field":"amount","label":"开票金额 (Rp)","required":true},{"type":"number","field":"payment_amount","label":"回款金额 (Rp)","required":false,"approver_only":true},{"type":"number","field":"tax_amount","label":"税额 (Rp)","required":false},{"type":"upload","field":"attachments","label":"附件","required":false}]'
WHERE flow_type = 'invoice_request';

-- 2) 收入明细表增加回款金额列
ALTER TABLE income_records
  ADD COLUMN payment_amount DECIMAL(15,2) NOT NULL DEFAULT 0 COMMENT '回款金额' AFTER amount;
