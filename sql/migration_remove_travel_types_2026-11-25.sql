-- =============================================================
-- 撤销 机票 / 酒店住宿 字典项，支出汇总不再展示这两个类型
-- 1) 现有记录归并到 差旅交通费（机票/酒店本为差旅报销拆分行），金额不丢失
-- 2) 删除字典补录项（幂等）
-- =============================================================
UPDATE cost_records
SET expense_type = '差旅交通费', cost_type = '差旅交通费'
WHERE expense_type IN ('机票', '酒店住宿');

DELETE FROM dict_items
WHERE type_code = 'expense_type' AND item_value IN ('机票', '酒店住宿');