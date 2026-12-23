-- 合并费用类型。仅修改支出记录的分类字段，保留原始报销单、说明和操作历史。
START TRANSACTION;

SELECT id, item_value, enabled, parent_value
FROM dict_items
WHERE type_code = 'expense_type' AND item_value IN ('其它费用', '其他费用')
FOR UPDATE;

-- 目标必须存在、已启用且归属正确。两个字段独立处理，避免覆盖其他业务类型。
UPDATE cost_records AS c
JOIN dict_items AS target ON target.type_code = 'expense_type'
    AND target.item_value = '其他费用' AND target.enabled = 1
    AND target.parent_value = '其他支出'
SET c.expense_type = IF(c.expense_type = '其它费用', target.item_value, c.expense_type),
    c.cost_type = IF(c.cost_type = '其它费用', target.item_value, c.cost_type)
WHERE c.expense_type = '其它费用' OR c.cost_type = '其它费用';

DELETE obsolete FROM dict_items AS obsolete
JOIN dict_items AS target ON target.type_code = obsolete.type_code
    AND target.item_value = '其他费用' AND target.enabled = 1
    AND target.parent_value = '其他支出'
WHERE obsolete.type_code = 'expense_type' AND obsolete.item_value = '其它费用'
    AND obsolete.is_locked = 0 AND obsolete.parent_value = target.parent_value
    AND NOT EXISTS (
        SELECT 1 FROM cost_records WHERE expense_type = '其它费用' OR cost_type = '其它费用'
    );

COMMIT;
