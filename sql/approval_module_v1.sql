-- 流程审批模块 v1
-- 参考飞书审批模块设计

-- ============================================
-- 1. 审批流程模板表
-- ============================================
CREATE TABLE IF NOT EXISTS approval_flows (
  id INT AUTO_INCREMENT PRIMARY KEY,
  flow_code VARCHAR(50) NOT NULL UNIQUE COMMENT '流程编码',
  flow_name VARCHAR(100) NOT NULL COMMENT '流程名称',
  flow_type VARCHAR(50) NOT NULL COMMENT '流程类型: expense_reimburse, payment, invoice_request, equipment_purchase, leave, general',
  form_schema JSON COMMENT '表单字段定义JSON',
  approval_levels JSON COMMENT '审批层级定义JSON',
  icon VARCHAR(50) DEFAULT NULL COMMENT '图标',
  description TEXT COMMENT '流程说明',
  status TINYINT DEFAULT 1 COMMENT '1=启用 0=停用',
  sort_order INT DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='审批流程模板';

-- 插入6个默认流程模板
INSERT INTO approval_flows (flow_code, flow_name, flow_type, icon, description, form_schema, approval_levels) VALUES
('FLOW_EXPENSE', '费用报销', 'expense_reimburse', 'Money', '员工报销各类费用', 
 JSON_ARRAY(
   JSON_OBJECT('field', 'expense_date', 'label', '费用日期', 'type', 'date', 'required', true, 'help', '费用按此日期归属月份：审批通过后计入该日期所在月的项目支出，与审批通过日期无关。'),
   JSON_OBJECT('field', 'expense_category', 'label', '费用类别', 'type', 'select', 'options', JSON_ARRAY('交通费', '住宿费', '餐饮费', '办公费', '通讯费', '差旅费', '其他'), 'required', true),
   JSON_OBJECT('field', 'amount', 'label', '报销金额 (Rp)', 'type', 'number', 'required', true),
   JSON_OBJECT('field', 'project_id', 'label', '所属项目', 'type', 'select_project', 'required', false),
   JSON_OBJECT('field', 'description', 'label', '费用说明', 'type', 'textarea', 'required', true),
   JSON_OBJECT('field', 'attachments', 'label', '附件凭证', 'type', 'upload', 'required', false)
 ),
 JSON_ARRAY(
   JSON_OBJECT('level', 1, 'role', 'supervisor', 'label', '直接上级审批'),
   JSON_OBJECT('level', 2, 'role', 'finance', 'label', '财务审批')
 )
),
('FLOW_PAYMENT', '付款单', 'payment', 'CreditCard', '对外付款申请',
 JSON_ARRAY(
   JSON_OBJECT('field', 'payment_date', 'label', '付款日期', 'type', 'date', 'required', true),
   JSON_OBJECT('field', 'payee_name', 'label', '收款方名称', 'type', 'input', 'required', true),
   JSON_OBJECT('field', 'payee_account', 'label', '收款方账号', 'type', 'input', 'required', true),
   JSON_OBJECT('field', 'payee_bank', 'label', '开户行', 'type', 'input', 'required', false),
   JSON_OBJECT('field', 'amount', 'label', '付款金额', 'type', 'number', 'required', true),
   JSON_OBJECT('field', 'currency', 'label', '币种', 'type', 'select', 'options', JSON_ARRAY('人民币', '美元', '印尼盾'), 'default', '人民币'),
   JSON_OBJECT('field', 'contract_id', 'label', '关联合同', 'type', 'select_contract', 'required', false),
   JSON_OBJECT('field', 'purpose', 'label', '付款用途', 'type', 'textarea', 'required', true),
   JSON_OBJECT('field', 'attachments', 'label', '附件', 'type', 'upload', 'required', false)
 ),
 JSON_ARRAY(
   JSON_OBJECT('level', 1, 'role', 'supervisor', 'label', '直接上级审批'),
   JSON_OBJECT('level', 2, 'role', 'finance', 'label', '财务审批'),
   JSON_OBJECT('level', 3, 'role', 'manager', 'label', '总经理审批')
 )
),
('FLOW_INVOICE', '开票申请单', 'invoice_request', 'Document', '申请开具发票',
 JSON_ARRAY(
   JSON_OBJECT('field', 'project_id', 'label', '归属项目', 'type', 'select_project', 'required', true),
   JSON_OBJECT('field', 'invoice_month', 'label', '归属月份', 'type', 'select', 'options', JSON_ARRAY('1月', '2月', '3月', '4月', '5月', '6月', '7月', '8月', '9月', '10月', '11月', '12月', '跨月'), 'required', true, 'help', '归属月份说明：选单月时开票金额与回款全额归属该月；选「跨月」需填写结算起止日期（恰好跨越两个自然月），系统按区间在两个月的天数比例把开票金额与回款拆分到两个月（尾差归后月）。'),
   JSON_OBJECT('field', 'settle_start_date', 'label', '结算开始日期', 'type', 'date', 'required', true, 'show_when', JSON_ARRAY(JSON_OBJECT('field', 'invoice_month', 'value', '跨月'))),
   JSON_OBJECT('field', 'settle_end_date', 'label', '结算结束日期', 'type', 'date', 'required', true, 'show_when', JSON_ARRAY(JSON_OBJECT('field', 'invoice_month', 'value', '跨月'))),
   JSON_OBJECT('field', 'buyer_name', 'label', '客户名称', 'type', 'input', 'required', false),
   JSON_OBJECT('field', 'buyer_tax_id', 'label', '税号', 'type', 'input', 'required', false),
   JSON_OBJECT('field', 'buyer_address', 'label', '购买方地址电话', 'type', 'input', 'required', false),
   JSON_OBJECT('field', 'buyer_bank_name', 'label', '购买方开户行', 'type', 'input', 'required', false),
   JSON_OBJECT('field', 'buyer_bank_account', 'label', '购买方账号', 'type', 'input', 'required', false),
   JSON_OBJECT('field', 'invoice_type', 'label', '发票类型', 'type', 'select', 'options', JSON_ARRAY('增值税普通发票', '增值税专用发票'), 'required', false),
   JSON_OBJECT('field', 'amount', 'label', '开票金额 (Rp)', 'type', 'number', 'required', true)
 ),
 JSON_ARRAY(
   JSON_OBJECT('level', 1, 'role', 'supervisor', 'label', '直接上级审批'),
   JSON_OBJECT('level', 2, 'role', 'finance', 'label', '财务开票')
 )
),
('FLOW_EQUIPMENT', '设备采购申请单', 'equipment_purchase', 'ShoppingCart', '采购新设备申请',
 JSON_ARRAY(
   JSON_OBJECT('field', 'apply_date', 'label', '申请日期', 'type', 'date', 'required', true),
   JSON_OBJECT('field', 'equipment_type', 'label', '设备类型', 'type', 'input', 'required', true),
   JSON_OBJECT('field', 'equipment_name', 'label', '设备名称', 'type', 'input', 'required', true),
   JSON_OBJECT('field', 'brand', 'label', '品牌/型号', 'type', 'input', 'required', false),
   JSON_OBJECT('field', 'quantity', 'label', '数量', 'type', 'number', 'required', true),
   JSON_OBJECT('field', 'unit_price', 'label', '预估单价', 'type', 'number', 'required', false),
   JSON_OBJECT('field', 'total_amount', 'label', '预估总价 (Rp)', 'type', 'number', 'required', true),
   JSON_OBJECT('field', 'project_id', 'label', '使用项目', 'type', 'select_project', 'required', false),
   JSON_OBJECT('field', 'reason', 'label', '采购原因', 'type', 'textarea', 'required', true),
   JSON_OBJECT('field', 'attachments', 'label', '报价单/附件', 'type', 'upload', 'required', false)
 ),
 JSON_ARRAY(
   JSON_OBJECT('level', 1, 'role', 'supervisor', 'label', '直接上级审批'),
   JSON_OBJECT('level', 2, 'role', 'manager', 'label', '总经理审批')
 )
),
('FLOW_LEAVE', '请假单', 'leave', 'Calendar', '员工请假申请',
 JSON_ARRAY(
   JSON_OBJECT('field', 'leave_type', 'label', '请假类型', 'type', 'select', 'options', JSON_ARRAY('福利假', '事假', '病假'), 'required', true),
   JSON_OBJECT('field', 'start_date', 'label', '开始日期', 'type', 'datetime', 'required', true),
   JSON_OBJECT('field', 'end_date', 'label', '结束日期', 'type', 'datetime', 'required', true),
   JSON_OBJECT('field', 'duration_days', 'label', '请假天数', 'type', 'number', 'required', true),
   JSON_OBJECT('field', 'reason', 'label', '请假事由', 'type', 'textarea', 'required', true),
   JSON_OBJECT('field', 'handover_person', 'label', '工作交接人', 'type', 'input', 'required', false),
   JSON_OBJECT('field', 'attachments', 'label', '附件(病假证明等)', 'type', 'upload', 'required', false)
 ),
 JSON_ARRAY(
   JSON_OBJECT('level', 1, 'role', 'supervisor', 'label', '直接上级审批'),
   JSON_OBJECT('level', 2, 'role', 'hr', 'label', '人事备案')
 )
),
('FLOW_GENERAL', '通用审批', 'general', 'EditPen', '通用审批流程，适用于其他未定义场景',
 JSON_ARRAY(
   JSON_OBJECT('field', 'title', 'label', '审批标题', 'type', 'input', 'required', true),
   JSON_OBJECT('field', 'content', 'label', '审批内容', 'type', 'textarea', 'required', true),
   JSON_OBJECT('field', 'attachments', 'label', '附件', 'type', 'upload', 'required', false)
 ),
 JSON_ARRAY(
   JSON_OBJECT('level', 1, 'role', 'supervisor', 'label', '直接上级审批')
 )
);

-- ============================================
-- 2. 审批申请单主表
-- ============================================
CREATE TABLE IF NOT EXISTS approval_requests (
  id INT AUTO_INCREMENT PRIMARY KEY,
  request_no VARCHAR(50) NOT NULL UNIQUE COMMENT '申请单号',
  flow_id INT NOT NULL COMMENT '关联流程模板ID',
  flow_type VARCHAR(50) NOT NULL COMMENT '流程类型',
  flow_name VARCHAR(100) NOT NULL COMMENT '流程名称',
  applicant_id INT NOT NULL COMMENT '申请人ID',
  applicant_name VARCHAR(100) NOT NULL COMMENT '申请人姓名',
  applicant_dept VARCHAR(100) DEFAULT NULL COMMENT '申请人部门',
  status VARCHAR(20) NOT NULL DEFAULT 'pending' COMMENT '状态: pending审批中 approved已通过 rejected已驳回 withdrawn已撤回',
  current_level INT DEFAULT 1 COMMENT '当前审批级别',
  total_levels INT DEFAULT 1 COMMENT '总审批级别数',
  form_data JSON NOT NULL COMMENT '表单数据JSON',
  title VARCHAR(200) DEFAULT NULL COMMENT '申请标题/摘要',
  remark TEXT COMMENT '备注',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  approved_at TIMESTAMP NULL DEFAULT NULL COMMENT '审批通过时间',
  rejected_at TIMESTAMP NULL DEFAULT NULL COMMENT '驳回时间',
  INDEX idx_applicant (applicant_id),
  INDEX idx_flow_type (flow_type),
  INDEX idx_status (status),
  INDEX idx_created_at (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='审批申请单';

-- ============================================
-- 3. 审批操作记录表（审批历史）
-- ============================================
CREATE TABLE IF NOT EXISTS approval_records (
  id INT AUTO_INCREMENT PRIMARY KEY,
  request_id INT NOT NULL COMMENT '关联申请单ID',
  request_no VARCHAR(50) NOT NULL COMMENT '申请单号',
  approver_id INT NOT NULL COMMENT '审批人ID',
  approver_name VARCHAR(100) NOT NULL COMMENT '审批人姓名',
  approval_level INT NOT NULL COMMENT '审批级别',
  approval_role VARCHAR(50) DEFAULT NULL COMMENT '审批角色标识',
  action VARCHAR(20) NOT NULL COMMENT '操作: approve同意 reject驳回 comment备注',
  comment TEXT COMMENT '审批意见',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_request (request_id),
  INDEX idx_approver (approver_id),
  INDEX idx_created_at (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='审批操作记录';
