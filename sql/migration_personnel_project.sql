-- 人员档案关联所属项目
ALTER TABLE personnel
  ADD COLUMN project_id INT DEFAULT NULL COMMENT '所属子项目ID' AFTER region,
  ADD INDEX idx_project_id (project_id);
