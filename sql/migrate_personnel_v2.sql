-- 人员档案升级迁移脚本 v2
-- 将 personnel 表从简易版升级为完整的人员档案

-- 1. 添加新字段
ALTER TABLE personnel
  ADD COLUMN gender VARCHAR(10) DEFAULT NULL COMMENT '性别' AFTER name,
  ADD COLUMN birth_date DATE DEFAULT NULL COMMENT '出生日期' AFTER gender,
  ADD COLUMN email VARCHAR(100) DEFAULT NULL COMMENT '邮箱' AFTER phone,
  ADD COLUMN id_card VARCHAR(18) DEFAULT NULL COMMENT '身份证号' AFTER email,
  ADD COLUMN hire_date DATE DEFAULT NULL COMMENT '入职日期' AFTER id_card,
  ADD COLUMN supervisor_id INT DEFAULT NULL COMMENT '直接上级ID' AFTER position,
  ADD COLUMN rank_level VARCHAR(50) DEFAULT NULL COMMENT '职级' AFTER supervisor_id,
  ADD COLUMN region VARCHAR(100) DEFAULT NULL COMMENT '区域（项目/办公室）' AFTER rank_level,
  ADD COLUMN nationality VARCHAR(20) DEFAULT '中国' COMMENT '国籍' AFTER region,
  ADD COLUMN basic_salary DECIMAL(10,2) DEFAULT NULL COMMENT '基本工资' AFTER salary_standard,
  ADD COLUMN meal_allowance DECIMAL(10,2) DEFAULT NULL COMMENT '伙食费' AFTER basic_salary,
  ADD COLUMN social_insurance DECIMAL(10,2) DEFAULT NULL COMMENT '社保' AFTER meal_allowance,
  ADD COLUMN housing_fund DECIMAL(10,2) DEFAULT NULL COMMENT '公积金' AFTER social_insurance,
  ADD COLUMN other_benefits DECIMAL(10,2) DEFAULT NULL COMMENT '其他福利' AFTER housing_fund,
  ADD COLUMN leave_usage TEXT DEFAULT NULL COMMENT '假期使用情况(JSON)' AFTER other_benefits,
  ADD COLUMN bank_card VARCHAR(30) DEFAULT NULL COMMENT '银行卡号' AFTER leave_usage,
  ADD COLUMN bank_name VARCHAR(100) DEFAULT NULL COMMENT '开户行' AFTER bank_card,
  ADD COLUMN resignation_date DATE DEFAULT NULL COMMENT '离职日期' AFTER status;

-- 2. 数据迁移：将旧 salary_standard 同步到 basic_salary（如果 basic_salary 为空）
UPDATE personnel SET basic_salary = salary_standard WHERE basic_salary IS NULL AND salary_standard IS NOT NULL;

-- 3. 添加索引
ALTER TABLE personnel
  ADD INDEX idx_department (department),
  ADD INDEX idx_status (status),
  ADD INDEX idx_supervisor_id (supervisor_id),
  ADD INDEX idx_nationality (nationality),
  ADD INDEX idx_region (region);

-- 4. 添加外键约束（可选，先不加以免影响现有数据）
-- ALTER TABLE personnel ADD CONSTRAINT fk_supervisor FOREIGN KEY (supervisor_id) REFERENCES personnel(id) ON DELETE SET NULL;
