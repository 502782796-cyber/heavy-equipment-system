-- 重型设备管理系统数据库架构
-- 创建时间：2026-03-12
-- 最后修改：2026-03-24 - 简化设备表结构，增加费用管理字段

SET NAMES utf8mb4;
SET FOREIGN_KEY_CHECKS = 0;

-- ============================================
-- 1. 人员管理模块
-- ============================================

CREATE TABLE IF NOT EXISTS personnel (
    id INT PRIMARY KEY AUTO_INCREMENT,
    employee_id VARCHAR(50) UNIQUE NOT NULL COMMENT '员工 ID',
    name VARCHAR(100) NOT NULL COMMENT '姓名',
    position VARCHAR(50) NOT NULL COMMENT '职位',
    certificate VARCHAR(255) COMMENT '资质证书',
    phone VARCHAR(20) COMMENT '联系方式',
    department VARCHAR(100) COMMENT '所属部门',
    salary_standard DECIMAL(10,2) COMMENT '薪酬标准',
    status TINYINT DEFAULT 1 COMMENT '状态：1-在职，0-离职',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX idx_employee_id (employee_id),
    INDEX idx_department (department)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='人员信息表';

-- ============================================
-- 2. 项目管理模块
-- ============================================

CREATE TABLE IF NOT EXISTS projects (
    id INT PRIMARY KEY AUTO_INCREMENT,
    project_id VARCHAR(50) UNIQUE NOT NULL COMMENT '项目 ID',
    project_name VARCHAR(200) NOT NULL COMMENT '项目名称',
    project_address VARCHAR(500) COMMENT '项目地址',
    project_manager VARCHAR(100) COMMENT '项目经理',
    manager_id INT COMMENT '项目经理 ID',
    start_date DATE COMMENT '开始日期',
    end_date DATE COMMENT '结束日期',
    budget DECIMAL(15,2) COMMENT '预算',
    status TINYINT DEFAULT 1 COMMENT '状态：1-进行中，2-已完成，3-已暂停',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX idx_project_id (project_id),
    INDEX idx_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='项目信息表';

-- ============================================
-- 3. 设备管理模块（已简化）
-- ============================================

CREATE TABLE IF NOT EXISTS equipment (
    id INT PRIMARY KEY AUTO_INCREMENT,
    equipment_id VARCHAR(50) UNIQUE NOT NULL COMMENT '设备 ID',
    equipment_name VARCHAR(200) NOT NULL COMMENT '设备名称',
    model VARCHAR(100) COMMENT '型号',
    equipment_type VARCHAR(50) NOT NULL COMMENT '设备类型：普通挖机，高温挖机，旧高温挖机',
    purchase_date DATE COMMENT '购置日期',
    value DECIMAL(15,2) COMMENT '设备价值',
    status TINYINT DEFAULT 1 COMMENT '状态：1-空闲，2-使用中，3-故障维修，4-维修待件，5-报废',
    primary_operator_id INT COMMENT '第一使用人',
    secondary_operator_id INT COMMENT '第二使用人',
    current_project_id INT COMMENT '当前所在项目',
    rental_rate DECIMAL(10,2) COMMENT '租赁费率（按天）',
    qr_code VARCHAR(255) COMMENT '二维码标识',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX idx_equipment_id (equipment_id),
    INDEX idx_equipment_type (equipment_type),
    INDEX idx_status (status),
    INDEX idx_current_project (current_project_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='设备信息表';

-- ============================================
-- 4. 设备使用记录（签到签退）
-- ============================================

CREATE TABLE IF NOT EXISTS equipment_usage (
    id INT PRIMARY KEY AUTO_INCREMENT,
    usage_id VARCHAR(50) UNIQUE NOT NULL COMMENT '使用记录 ID',
    equipment_id INT NOT NULL COMMENT '设备 ID',
    project_id INT NOT NULL COMMENT '项目 ID',
    primary_operator_id INT DEFAULT NULL COMMENT '第一操作员',
    secondary_operator_id INT COMMENT '第二操作员',
    checkin_time DATETIME NOT NULL COMMENT '签到时间',
    checkout_time DATETIME COMMENT '签退时间',
    actual_hours DECIMAL(10,2) COMMENT '实际使用时长',
    start_location VARCHAR(255) COMMENT '开始位置',
    end_location VARCHAR(255) COMMENT '结束位置',
    usage_status VARCHAR(50) DEFAULT 'using' COMMENT '状态：using-使用中，completed-已完成',
    fuel_consumption DECIMAL(10,2) COMMENT '燃油消耗',
    checkin_photo VARCHAR(500) COMMENT '签到照片',
    checkout_photo VARCHAR(500) COMMENT '签退照片',
    notes TEXT COMMENT '备注',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX idx_equipment (equipment_id),
    INDEX idx_project (project_id),
    INDEX idx_checkin_time (checkin_time),
    INDEX idx_usage_status (usage_status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='设备使用记录表';

-- ============================================
-- 5. 租赁合同管理
-- ============================================

CREATE TABLE IF NOT EXISTS lease_contracts (
    id INT PRIMARY KEY AUTO_INCREMENT,
    contract_no VARCHAR(50) UNIQUE NOT NULL COMMENT '合同编号',
    lessee_name VARCHAR(200) NOT NULL COMMENT '租赁方名称',
    lessee_contact VARCHAR(100) COMMENT '租赁方联系方式',
    lessee_address VARCHAR(500) COMMENT '租赁方地址',
    lease_start DATE NOT NULL COMMENT '租赁开始日期',
    lease_end DATE NOT NULL COMMENT '租赁结束日期',
    rental_standard DECIMAL(10,2) COMMENT '租金标准',
    payment_method VARCHAR(50) COMMENT '付款方式',
    payment_terms TEXT COMMENT '付款条款',
    breach_clause TEXT COMMENT '违约责任条款',
    sign_date DATE COMMENT '签订日期',
    status TINYINT DEFAULT 1 COMMENT '状态：1-生效中，2-已完成，3-已终止',
    total_amount DECIMAL(15,2) COMMENT '合同总金额',
    paid_amount DECIMAL(15,2) DEFAULT 0 COMMENT '已付金额',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX idx_contract_no (contract_no),
    INDEX idx_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='租赁合同表';

-- 租赁合同设备关联表
CREATE TABLE IF NOT EXISTS lease_contract_equipment (
    id INT PRIMARY KEY AUTO_INCREMENT,
    contract_id INT NOT NULL COMMENT '合同 ID',
    equipment_id INT NOT NULL COMMENT '设备 ID',
    quantity INT DEFAULT 1 COMMENT '数量',
    daily_rate DECIMAL(10,2) COMMENT '日租金',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_contract (contract_id),
    INDEX idx_equipment (equipment_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='租赁合同设备关联表';

-- ============================================
-- 6. 费用管理模块（已增强）
-- ============================================

CREATE TABLE IF NOT EXISTS cost_records (
    id INT PRIMARY KEY AUTO_INCREMENT,
    cost_id VARCHAR(50) UNIQUE NOT NULL COMMENT '费用编号',
    project_id INT COMMENT '项目 ID',
    equipment_id INT COMMENT '设备 ID',
    personnel_id INT COMMENT '人员 ID',
    expense_category VARCHAR(50) NOT NULL COMMENT '支出类别：材料支出，人员支出，其他支出，设备车辆成本',
    expense_type VARCHAR(50) NOT NULL COMMENT '费用类型：配件工机具，油品采购，物流费，工资&补贴，膳食津贴，员工保险，差旅交通费，房租水电费，签证费，备用金/招待费，办公用品，其他费用，税费，设备租赁/维修保养',
    amount DECIMAL(15,2) NOT NULL COMMENT '金额（印尼盾）',
    payment_description TEXT COMMENT '付款说明',
    payment_date DATE COMMENT '实际付款日期',
    cost_date DATE NOT NULL COMMENT '支出日期',
    payment_status VARCHAR(20) DEFAULT 'pending' COMMENT '支付状态：pending-待支付，paid-已支付',
    invoice_number VARCHAR(100) COMMENT '发票号码',
    notes TEXT COMMENT '备注',
    created_by VARCHAR(50) COMMENT '创建人',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX idx_project (project_id),
    INDEX idx_expense_category (expense_category),
    INDEX idx_expense_type (expense_type),
    INDEX idx_cost_date (cost_date),
    INDEX idx_payment_status (payment_status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='费用记录表';

-- ============================================
-- 7. 设备维护记录
-- ============================================

CREATE TABLE IF NOT EXISTS maintenance_records (
    id INT PRIMARY KEY AUTO_INCREMENT,
    equipment_id INT NOT NULL COMMENT '设备 ID',
    maintenance_type VARCHAR(50) COMMENT '维护类型',
    maintenance_date DATE NOT NULL COMMENT '维护日期',
    description TEXT COMMENT '维护内容',
    cost DECIMAL(10,2) COMMENT '维护费用',
    technician VARCHAR(100) COMMENT '技术人员',
    next_maintenance_date DATE COMMENT '下次维护日期',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_equipment (equipment_id),
    INDEX idx_maintenance_date (maintenance_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='设备维护记录表';

-- ============================================
-- 8. 用户权限管理
-- ============================================

CREATE TABLE IF NOT EXISTS users (
    id INT PRIMARY KEY AUTO_INCREMENT,
    username VARCHAR(50) UNIQUE NOT NULL COMMENT '用户名',
    password_hash VARCHAR(255) NOT NULL COMMENT '密码哈希',
    role VARCHAR(50) NOT NULL COMMENT '角色',
    personnel_id INT COMMENT '关联人员 ID',
    status TINYINT DEFAULT 1 COMMENT '状态：1-启用，0-禁用',
    last_login TIMESTAMP NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX idx_username (username),
    INDEX idx_role (role)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='系统用户表';

-- 角色权限表
CREATE TABLE IF NOT EXISTS roles (
    id INT PRIMARY KEY AUTO_INCREMENT,
    role_name VARCHAR(50) UNIQUE NOT NULL COMMENT '角色名称',
    permissions TEXT COMMENT '权限列表 JSON',
    description VARCHAR(255) COMMENT '角色描述',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='角色表';

SET FOREIGN_KEY_CHECKS = 1;

-- ============================================
-- 初始化数据
-- ============================================

-- 插入默认角色
INSERT INTO roles (role_name, permissions, description) VALUES
('admin', '["all"]', '系统管理员 - 所有权限'),
('project_manager', '["view_project", "approve_equipment", "view_cost"]', '项目经理'),
('equipment_admin', '["manage_equipment", "schedule_equipment", "monitor_status"]', '设备管理员'),
('operator', '["checkin_checkout", "fill_hours", "view_own"]', '操作员'),
('finance', '["manage_cost", "generate_report", "manage_invoice"]', '财务人员');

-- 请在部署时使用独立的管理员密码创建初始管理员。

COMMIT;
