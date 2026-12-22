-- 收入明细：新增「归属月份」字段（YYYY-MM），并将历史数据按开单日期月份回填
-- 2026-11-24
ALTER TABLE income_records
  ADD COLUMN belong_month VARCHAR(7) DEFAULT NULL COMMENT '归属月份 YYYY-MM' AFTER income_date;

UPDATE income_records
  SET belong_month = DATE_FORMAT(income_date, '%Y-%m')
  WHERE belong_month IS NULL AND income_date IS NOT NULL;

ALTER TABLE income_records ADD INDEX idx_belong_month (belong_month);