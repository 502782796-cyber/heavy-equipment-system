-- ============================================
-- 可视化大屏迁移脚本
-- 日期：2026-09-29
-- 功能：
--   1. projects 表新增 region（印尼岛屿/区域）、lat、lng 字段，用于大屏地图展示
--   2. 将系统中所有子项目地址改为印尼各岛屿城市（参考东升集团可视化大屏）
--   3. 已开通账号人员的菜单权限追加 /bigscreen（可视化大屏）
-- ============================================

ALTER TABLE projects
  ADD COLUMN region VARCHAR(50) DEFAULT NULL COMMENT '所在岛屿/区域（印尼）' AFTER project_address,
  ADD COLUMN lat DECIMAL(10,6) DEFAULT NULL COMMENT '纬度' AFTER region,
  ADD COLUMN lng DECIMAL(10,6) DEFAULT NULL COMMENT '经度' AFTER lat;

-- 子项目地址 → 印尼各岛屿
UPDATE projects SET project_address='印度尼西亚 雅加达特区 中央商务区', region='爪哇',       lat=-6.2088,  lng=106.8456 WHERE id=3;
UPDATE projects SET project_address='印度尼西亚 雅加达特区 独立宫周边', region='爪哇',       lat=-6.1754,  lng=106.8066 WHERE id=4;
UPDATE projects SET project_address='印度尼西亚 中苏拉威西 莫罗瓦利工业园', region='苏拉威西', lat=-2.2000,  lng=121.6000 WHERE id=5;
UPDATE projects SET project_address='印度尼西亚 西爪哇 万隆', region='爪哇',                 lat=-6.9175,  lng=107.6191 WHERE id=7;
UPDATE projects SET project_address='印度尼西亚 中苏拉威西 IMIP 青山园区', region='苏拉威西', lat=-2.8321,  lng=122.1611 WHERE id=11;
UPDATE projects SET project_address='印度尼西亚 东爪哇 泗水丹戎不碌港', region='爪哇',       lat=-7.2459,  lng=112.7379 WHERE id=16;
UPDATE projects SET project_address='印度尼西亚 雅加达特区 地铁沿线', region='爪哇',         lat=-6.2615,  lng=106.8106 WHERE id=17;
UPDATE projects SET project_address='印度尼西亚 廖内群岛 巴淡岛', region='廖内群岛',         lat=1.0489,   lng=104.0333 WHERE id=18;
UPDATE projects SET project_address='印度尼西亚 南苏门答腊 巨港', region='苏门答腊',         lat=-2.9905,  lng=104.7566 WHERE id=19;
UPDATE projects SET project_address='印度尼西亚 南苏拉威西 西德普风电场', region='苏拉威西', lat=-3.8500,  lng=119.9000 WHERE id=20;
UPDATE projects SET project_address='印度尼西亚 东加里曼丹 巴厘巴板', region='加里曼丹',     lat=-1.2416,  lng=116.8529 WHERE id=21;
UPDATE projects SET project_address='印度尼西亚 北苏门答腊 棉兰', region='苏门答腊',         lat=3.5952,   lng=98.6722  WHERE id=22;
UPDATE projects SET project_address='印度尼西亚 中爪哇 三宝垄', region='爪哇',               lat=-7.0050,  lng=110.4168 WHERE id=23;
UPDATE projects SET project_address='印度尼西亚 巴厘岛 登巴萨', region='巴厘岛',             lat=-8.6703,  lng=115.2191 WHERE id=24;
UPDATE projects SET project_address='印度尼西亚 南苏拉威西 望加锡', region='苏拉威西',       lat=-5.1477,  lng=119.4327 WHERE id=25;

-- 为已配置菜单权限的账号追加可视化大屏
UPDATE personnel
SET menu_permissions = JSON_ARRAY_APPEND(menu_permissions, '$', '/bigscreen')
WHERE account_enabled = 1
  AND menu_permissions IS NOT NULL
  AND JSON_VALID(menu_permissions)
  AND JSON_SEARCH(menu_permissions, 'one', '/bigscreen') IS NULL;
