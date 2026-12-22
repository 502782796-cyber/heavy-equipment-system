-- 客户评分月度化（2026-12-10）
-- 评分不再实时计算，改由定时任务「客户评分月度更新」（key=customer_score_monthly，每月 1 日 03:20）重算并写入下列字段；
-- 新同步的客户在首次进入客户档案时补算一次，之后每月更新。
ALTER TABLE customers
  ADD COLUMN auto_score DECIMAL(4,1) DEFAULT NULL COMMENT '自动综合评分 0-100（月度定时任务更新）',
  ADD COLUMN auto_stars TINYINT DEFAULT NULL COMMENT '自动评分对应星级 1-5',
  ADD COLUMN score_breakdown JSON DEFAULT NULL COMMENT '评分构成：collection_rate/rate_score/overdue_score/on_time_score',
  ADD COLUMN score_updated_at DATETIME DEFAULT NULL COMMENT '评分更新时间';

-- 定时任务本身由后端启动时自动登记到 scheduled_tasks（见 services/scheduledTasks.ts），无需手工插入。
