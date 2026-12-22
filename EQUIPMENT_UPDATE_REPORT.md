# 设备管理模块更新报告

## 任务概述
根据 `/home/admin/shebei.xlsx` 文件中的设备数据，重新设计并更新重型设备管理系统的设备管理模块。

**完成时间：** 2026-04-09

---

## 一、Excel 数据字段识别

### 原始字段（共 19 列）
| 序号 | 中文字段 | 英文字段 | 说明 |
|------|----------|----------|------|
| 1 | 序号 | NO | 记录序号 |
| 2 | 设备名称 | NAMA UNIT | 设备类型名称 |
| 3 | 设备型号 | MODEL UNIT | 具体型号 |
| 4 | 品牌 | Merk | 设备品牌 |
| 5 | 车辆识别代号 | VIN Serial Number | VIN 码 |
| 6 | 发动机编号 | Engine Number | 发动机号 |
| 7 | 底盘号 | Chasis Number | 底盘编号 |
| 8 | 设备编码 | Kode Unit | 系统设备 ID |
| 9 | 型号 | NAMA UNIT | 型号名称 |
| 10 | 吨 | TONASE | 吨位 |
| 11 | 数量 | QTY | 设备数量 |
| 12 | 采购日期 | TGL PEMBELIAN | 购买日期 |
| 13 | 生产年份 | Tahun Produksi | 生产年份 |
| 14 | 使用日期 | TGL PEMAKAIAN | 开始使用日期 |
| 15 | 地点 | Lokasi | 使用地点 |
| 16 | 客户名称 | Customer | 客户/项目方 |
| 17 | 设备情况 | Status | 设备状态 |
| 18 | 开始待机 | Start Standby | 待机开始日期 |
| 19 | 备注 | Remarks | 备注信息 |

### 数据统计
- **总记录数：** 620 行
- **有效设备数：** 447 台
- **重复设备 ID：** 70 个（已自动处理添加后缀）

---

## 二、设备表结构更新

### 新表结构
```sql
CREATE TABLE equipment (
    id INT PRIMARY KEY AUTO_INCREMENT,
    equipment_id VARCHAR(50) UNIQUE COMMENT '设备编码 (Kode Unit)',
    equipment_name VARCHAR(200) NOT NULL COMMENT '设备名称',
    model VARCHAR(100) COMMENT '设备型号',
    brand VARCHAR(100) COMMENT '品牌 (Merk)',
    vin_number VARCHAR(100) COMMENT '车辆识别代号',
    engine_number VARCHAR(100) COMMENT '发动机编号',
    chassis_number VARCHAR(100) COMMENT '底盘号',
    unit_name VARCHAR(100) COMMENT '型号 NAMA UNIT',
    tonnage VARCHAR(50) COMMENT '吨位',
    quantity INT DEFAULT 1 COMMENT '数量',
    purchase_date DATE COMMENT '采购日期',
    production_year VARCHAR(10) COMMENT '生产年份',
    usage_start_date DATE COMMENT '使用日期',
    location VARCHAR(200) COMMENT '地点',
    customer VARCHAR(200) COMMENT '客户名称',
    status VARCHAR(50) DEFAULT '使用正常' COMMENT '设备情况',
    standby_start_date DATE COMMENT '开始待机',
    remarks TEXT COMMENT '备注',
    category VARCHAR(50) DEFAULT '挖机' COMMENT '设备分类',
    current_project_id INT COMMENT '当前所在项目 ID',
    primary_operator_id INT COMMENT '第一使用人 ID',
    secondary_operator_id INT COMMENT '第二使用人 ID',
    rental_rate DECIMAL(10,2) COMMENT '租赁费率',
    qr_code VARCHAR(255) COMMENT '二维码标识',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);
```

### 主要变更
1. ✅ 新增字段：`brand`, `vin_number`, `engine_number`, `chassis_number`, `unit_name`, `tonnage`, `quantity`, `production_year`, `usage_start_date`, `location`, `customer`, `standby_start_date`, `remarks`
2. ✅ 修改 `status` 字段：从 `TINYINT` 改为 `VARCHAR(50)`，支持中文状态
3. ✅ 保留原有字段：`current_project_id`, `primary_operator_id`, `secondary_operator_id`, `rental_rate`

---

## 三、数据导入情况

### 导入统计
- **导入记录数：** 447 条
- **导入状态：** ✅ 成功
- **数据去重：** 自动为重复设备 ID 添加后缀（如 EX-01-1, EX-01-2）

### 设备状态分布
| 状态 | 数量 | 占比 |
|------|------|------|
| 使用正常 | 322 | 72.0% |
| 闲置中 | 87 | 19.5% |
| 故障 | 25 | 5.6% |
| 维修中 | 12 | 2.7% |
| 报废 | 1 | 0.2% |

### 设备品牌分布（Top 10）
| 品牌 | 数量 |
|------|------|
| XCMG | 146 |
| XCMG HANVAN | 110 |
| ZOOMLION | 61 |
| SINOTRUCK HOWO | 47 |
| (未标注) | 27 |
| SHAANXI | 14 |
| SINOTRUCK | 10 |
| HOWO | 8 |
| SHACKMAN | 8 |
| SHANTUI | 8 |

---

## 四、API 接口更新

### 新增/修改的接口

#### 1. GET /api/equipment - 获取设备列表
**新增筛选参数：**
- `brand` - 按品牌筛选
- `location` - 按地点模糊搜索
- `customer` - 按客户模糊搜索

#### 2. POST /api/equipment - 创建设备
**新增字段支持：**
- `brand`, `vin_number`, `engine_number`, `chassis_number`
- `unit_name`, `tonnage`, `quantity`
- `production_year`, `usage_start_date`
- `location`, `customer`, `standby_start_date`, `remarks`

#### 3. PUT /api/equipment/:id - 更新设备
**支持所有新字段的更新**

#### 4. 新增统计接口
- `GET /api/equipment/stats/status` - 设备状态统计
- `GET /api/equipment/stats/brand` - 设备品牌统计
- `GET /api/equipment/stats/location` - 设备地点统计（Top 20）

---

## 五、文件清单

### 创建/修改的文件
| 文件路径 | 类型 | 说明 |
|----------|------|------|
| `sql/equipment_import_from_xlsx.sql` | SQL | 表结构更新脚本 |
| `sql/equipment_data_import.sql` | SQL | 数据导入脚本（447 条） |
| `scripts/import_equipment_from_xlsx.py` | Python | Excel 解析和 SQL 生成脚本 |
| `backend/src/routes/equipment.ts` | TypeScript | 设备 API 路由更新 |

---

## 六、验证结果

### 数据库验证
```sql
-- 总记录数
SELECT COUNT(*) FROM equipment;  -- 447

-- 状态分布
SELECT status, COUNT(*) FROM equipment GROUP BY status;

-- 品牌分布
SELECT brand, COUNT(*) FROM equipment GROUP BY brand ORDER BY COUNT(*) DESC;
```

### API 验证
重启后端服务后，可通过以下命令测试：
```bash
# 获取设备列表
curl -H "Authorization: Bearer <token>" http://localhost:3000/api/equipment

# 按品牌筛选
curl -H "Authorization: Bearer <token>" "http://localhost:3000/api/equipment?brand=XCMG"

# 获取状态统计
curl -H "Authorization: Bearer <token>" http://localhost:3000/api/equipment/stats/status
```

---

## 七、后续建议

1. **前端适配** - 需要更新前端设备管理页面以显示新字段
2. **数据导出** - 添加导出功能，支持导出为 Excel
3. **设备图片** - 考虑添加设备照片字段
4. **位置管理** - 将 `location` 字段独立为地点表，便于管理
5. **客户管理** - 将 `customer` 字段独立为客户表

---

## 八、注意事项

1. ✅ 原有设备数据已清除
2. ✅ 设备 ID 重复问题已自动处理
3. ✅ SQL 特殊字符已正确转义
4. ✅ Excel 日期已正确转换为 MySQL 日期格式
5. ⚠️ 需要重启后端服务以应用新的 API 路由

---

**任务状态：** ✅ 完成
**执行者：** AI Assistant
**日期：** 2026-04-09
