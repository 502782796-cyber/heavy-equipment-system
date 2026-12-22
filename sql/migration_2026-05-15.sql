-- 设备管理：添加采购合同编号、首付金额、还款方式字段
-- 2026-05-15

ALTER TABLE equipment 
  ADD COLUMN IF NOT EXISTS purchase_contract_no VARCHAR(50) DEFAULT NULL COMMENT '采购合同编号',
  ADD COLUMN IF NOT EXISTS down_payment DECIMAL(12,2) DEFAULT NULL COMMENT '首付金额',
  ADD COLUMN IF NOT EXISTS repayment_method VARCHAR(20) DEFAULT NULL COMMENT '还款方式：按月付/按季付';
