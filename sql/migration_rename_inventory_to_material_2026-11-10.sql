-- 进销存管理更名为「物料管理」（2026-11-10）
-- 说明：仅调整字典类型的三语描述文案，不涉及表结构与业务数据
-- 代码侧同步项：frontend/src/config/menus.ts 菜单分组名、i18n 语言包、后端统计错误文案

UPDATE dict_types
SET description = '物料档案的物料分类',
    description_en = 'Material category for the material master',
    description_id = 'Kategori material untuk data material'
WHERE type_code = 'material_category';

UPDATE dict_types
SET description = '物料档案的计量单位',
    description_en = 'Unit of measure for the material master',
    description_id = 'Satuan ukur untuk data material'
WHERE type_code = 'material_unit';

UPDATE dict_types
SET description = '物料的存放仓库，名称可自行维护',
    description_en = 'Storage warehouses for materials; names are customizable',
    description_id = 'Gudang penyimpanan material; nama dapat disesuaikan'
WHERE type_code = 'warehouse';
