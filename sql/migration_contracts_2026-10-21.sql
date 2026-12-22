-- 合同档案模块
-- 日期：2026-10-21
-- 功能：新增合同档案表（合同编号、客户名称、设备类型/台数/单价、设备总价、预付款、付款周期、分期数）

CREATE TABLE IF NOT EXISTS contracts (
  id INT AUTO_INCREMENT PRIMARY KEY,
  contract_no VARCHAR(64) NOT NULL UNIQUE COMMENT '合同编号',
  customer_name VARCHAR(200) NOT NULL COMMENT '客户名称',
  equipment_type_id INT DEFAULT NULL COMMENT '设备类型ID（equipment_types.id）',
  quantity INT NOT NULL DEFAULT 1 COMMENT '设备台数',
  unit_price DECIMAL(15,2) NOT NULL DEFAULT 0 COMMENT '单价',
  total_price DECIMAL(15,2) NOT NULL DEFAULT 0 COMMENT '设备总价（= 台数 × 单价）',
  advance_payment DECIMAL(15,2) NOT NULL DEFAULT 0 COMMENT '预付款',
  payment_cycle VARCHAR(20) NOT NULL DEFAULT 'monthly' COMMENT '付款周期：monthly=按月，quarterly=按季',
  installments INT NOT NULL DEFAULT 1 COMMENT '分期数（分多少期）',
  sign_date DATE DEFAULT NULL COMMENT '签订日期',
  notes TEXT DEFAULT NULL COMMENT '备注',
  status VARCHAR(20) NOT NULL DEFAULT 'active' COMMENT '状态: active/inactive',
  created_by VARCHAR(64) DEFAULT NULL COMMENT '创建人',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
  INDEX idx_contract_no (contract_no),
  INDEX idx_customer_name (customer_name),
  INDEX idx_equipment_type_id (equipment_type_id),
  INDEX idx_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='合同档案表';

-- 兼容处理：已开通账号的人员默认授予新菜单权限（菜单权限为 NULL 的管理员不受影响）
UPDATE personnel
SET menu_permissions = JSON_ARRAY_APPEND(menu_permissions, '$', '/contracts')
WHERE account_enabled = 1
  AND menu_permissions IS NOT NULL
  AND JSON_VALID(menu_permissions)
  AND NOT JSON_CONTAINS(menu_permissions, '"/contracts"');
