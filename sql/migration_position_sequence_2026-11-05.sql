-- 人员档案：把「岗位」拆分为「岗位序列 + 岗位」
-- 日期：2026-11-05
-- 说明：
--   1. 新增 position_sequence（岗位序列），只有「管理序列 / 技术序列」，用于联动职级（管理 M1-M7，技术 S1-S7）
--   2. position（岗位）改为具体岗位，下拉选项来自「系统管理 → 字典管理」的岗位字典
--   3. 历史数据里 position 存的是「管理岗 / 技术岗」的，迁移到岗位序列；这两个值从岗位字典停用

ALTER TABLE personnel
  ADD COLUMN position_sequence VARCHAR(20) DEFAULT NULL COMMENT '岗位序列：管理序列/技术序列' AFTER position;

UPDATE personnel SET position_sequence = '管理序列' WHERE position = '管理岗' AND (position_sequence IS NULL OR position_sequence = '');
UPDATE personnel SET position_sequence = '技术序列' WHERE position = '技术岗' AND (position_sequence IS NULL OR position_sequence = '');

UPDATE dict_items SET enabled = 0 WHERE type_code = 'position' AND item_value IN ('管理岗', '技术岗');
