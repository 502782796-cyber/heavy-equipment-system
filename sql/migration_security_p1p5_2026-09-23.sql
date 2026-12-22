-- ============================================================
-- P1-P5 安全修复迁移（2026-09-23）
-- P1: users.id 与 personnel.id 两个 ID 空间碰撞导致审批越权/数据串号
--     → 为审批单据/审批记录/操作日志增加账号类型判别列，并按 ID+姓名匹配回填存量数据
-- ============================================================

-- 1. 新增类型判别列
ALTER TABLE approval_requests
  ADD COLUMN applicant_type VARCHAR(20) DEFAULT NULL COMMENT '申请人账号类型: admin=users表 / personnel=personnel表' AFTER applicant_id;

ALTER TABLE approval_records
  ADD COLUMN approver_type VARCHAR(20) DEFAULT NULL COMMENT '审批人账号类型: admin=users表 / personnel=personnel表' AFTER approver_id;

-- operation_logs：历史 schema 文件缺建表语句，先补 CREATE IF NOT EXISTS（与线上结构一致），再统一加列
CREATE TABLE IF NOT EXISTS operation_logs (
  id int NOT NULL AUTO_INCREMENT,
  user_id int NOT NULL COMMENT '操作用户 ID',
  username varchar(50) NOT NULL COMMENT '操作用户名',
  operation_type varchar(20) NOT NULL COMMENT '操作类型：create/delete/update',
  table_name varchar(50) NOT NULL COMMENT '操作的表名',
  record_id int DEFAULT NULL COMMENT '操作的记录 ID',
  old_data text COMMENT '操作前的数据（JSON 格式）',
  new_data text COMMENT '操作后的数据（JSON 格式）',
  ip_address varchar(45) DEFAULT NULL COMMENT 'IP 地址',
  user_agent varchar(255) DEFAULT NULL COMMENT '用户代理',
  created_at timestamp NULL DEFAULT CURRENT_TIMESTAMP COMMENT '操作时间',
  PRIMARY KEY (id),
  KEY idx_user (user_id),
  KEY idx_type (operation_type),
  KEY idx_table (table_name),
  KEY idx_time (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='操作日志表';

ALTER TABLE operation_logs
  ADD COLUMN user_type VARCHAR(20) DEFAULT NULL COMMENT '操作者账号类型: admin=users表 / personnel=personnel表' AFTER user_id;

-- 2. 存量数据回填（ID+姓名双重匹配，避免碰撞误判；先 admin 后 personnel）
UPDATE approval_requests ar
  JOIN users u ON ar.applicant_id = u.id AND ar.applicant_name = u.username
  SET ar.applicant_type = 'admin'
  WHERE ar.applicant_type IS NULL;

UPDATE approval_requests ar
  JOIN personnel p ON ar.applicant_id = p.id AND ar.applicant_name = p.name
  SET ar.applicant_type = 'personnel'
  WHERE ar.applicant_type IS NULL;

UPDATE approval_records r
  JOIN users u ON r.approver_id = u.id AND r.approver_name = u.username
  SET r.approver_type = 'admin'
  WHERE r.approver_type IS NULL;

UPDATE approval_records r
  JOIN personnel p ON r.approver_id = p.id AND r.approver_name = p.name
  SET r.approver_type = 'personnel'
  WHERE r.approver_type IS NULL;

UPDATE operation_logs ol
  JOIN users u ON ol.user_id = u.id AND ol.username = u.username
  SET ol.user_type = 'admin'
  WHERE ol.user_type IS NULL;

UPDATE operation_logs ol
  JOIN personnel p ON ol.user_id = p.id AND ol.username = p.email
  SET ol.user_type = 'personnel'
  WHERE ol.user_type IS NULL;
