-- =====================================================================
-- 设备折旧类型替换（2026-11-23）
-- 1) 新增费用类型「设备折旧」，归属支出类别「设备车辆成本」
-- 2) 设备车辆成本下历史折旧记账（维修保养费 / 设备租赁/维修保养）统一归并到「设备折旧」
-- 3) 删除「维修保养费」「设备租赁/维修保养」两个字典项
-- 4) 其他类别下少量历史「维修保养费」手工记录保留原存储值，列表按原文兜底显示
-- 后端折旧自动记账（equipmentCalendar.ts depreciation-allocate）同步改写入「设备折旧」
-- =====================================================================

-- 1. 新增设备折旧（幂等）
INSERT INTO dict_items (type_code, item_value, item_label, item_label_en, item_label_id, sort_order, enabled, remark, parent_value)
SELECT 'expense_type', '设备折旧', '设备折旧', 'Equipment Depreciation', 'Penyusutan Peralatan & Kendaraan', 32, 1, NULL, '设备车辆成本'
WHERE NOT EXISTS (SELECT 1 FROM dict_items WHERE type_code = 'expense_type' AND item_value = '设备折旧');

-- 2. 历史折旧记账归并
UPDATE cost_records
SET expense_type = '设备折旧'
WHERE expense_category = '设备车辆成本'
  AND expense_type IN ('维修保养费', '设备租赁/维修保养');

-- 3. 删除被替换的两个字典项
DELETE FROM dict_items WHERE type_code = 'expense_type' AND item_value IN ('维修保养费', '设备租赁/维修保养');