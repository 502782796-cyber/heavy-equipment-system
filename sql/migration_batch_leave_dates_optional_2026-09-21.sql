-- 2026-09-21 批量请假:开始/结束日期改为非必填
-- leave_records 日期列允许 NULL(未填日期的记录,扣薪按月内均匀摊算,见 getLeaveDeductMap)
ALTER TABLE leave_records
  MODIFY COLUMN start_date DATE NULL COMMENT '开始日期(批量请假可不填)',
  MODIFY COLUMN end_date DATE NULL COMMENT '结束日期(批量请假可不填)';
