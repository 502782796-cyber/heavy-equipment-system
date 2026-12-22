-- 2026-09-20 福利假「已用」支持管理员手动修正:
-- 有效已用 = 请假记录占用(pending+approved) + 人工调整值
ALTER TABLE personnel
  ADD COLUMN welfare_leave_used_adjust DECIMAL(5,1) NOT NULL DEFAULT 0
  COMMENT '福利假已用天数人工调整值(有效已用=请假记录占用+调整)' AFTER welfare_leave_quota;
