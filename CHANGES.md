# 系统更新日志 - 2026-03-24

## 🎯 主要变更

### 1. 设备管理简化

**之前：**
- 设备分类包括：挖掘机、起重机、推土机、装载机、压路机
- 包含字段：area_attribute, tech_params, hourly_rate 等复杂字段

**现在：**
- **新的设备类型：**
  - 普通挖机
  - 高温挖机
  - 旧高温挖机
  
- **简化的表结构：**
  - 移除了 `category` → 改为 `equipment_type`
  - 移除了 `area_attribute`（使用区域）
  - 移除了 `tech_params`（技术参数）
  - 移除了 `hourly_rate`（小时费率）

### 2. 费用管理增强

**新增功能：**
- ✅ 支持新增费用记录
- ✅ 完整表单编辑和删除功能

**新字段：**
1. **支出类别 (expense_category)**
   - 材料支出
   - 人员支出
   - 其他支出
   - 设备车辆成本

2. **费用类型 (expense_type)**
   - 配件工机具
   - 油品采购
   - 物流费
   - 工资&补贴
   - 膳食津贴
   - 员工保险
   - 差旅交通费
   - 房租水电费
   - 签证费
   - 备用金/招待费
   - 办公用品
   - 其他费用
   - 税费
   - 设备租赁/维修保养

3. **付款说明 (payment_description)**
   - 详细的付款描述信息

4. **支出日期 (cost_date)**
   - 明确的支出发生日期

5. **费用编号 (cost_id)**
   - 自动生成唯一编号（格式：COST-XXXXXXXX）

6. **所属项目 (project_id)**
   - 关联到具体项目

**金额单位：印尼盾 (IDR/Rp)**

### 3. 数据库架构变更

#### equipment 表
```sql
-- 变更前
category VARCHAR(50),
area_attribute VARCHAR(100),
tech_params TEXT,
hourly_rate DECIMAL(10,2)

-- 变更后
equipment_type VARCHAR(50),  -- 新字段
-- 移除了 area_attribute, tech_params, hourly_rate
```

#### cost_records 表
```sql
-- 新增字段
expense_category VARCHAR(50),      -- 支出类别
expense_type VARCHAR(50),          -- 费用类型
payment_description TEXT,          -- 付款说明
payment_date DATE,                 -- 实际付款日期
notes TEXT                         -- 备注
```

## 🚀 部署步骤

1. **备份数据库**
   ```bash
   mysqldump -u root -p heavy_equipment > backup_before_20260324.sql
   ```

2. **执行迁移脚本**
   ```bash
   mysql -u root -p heavy_equipment < sql/migration_2026-03-24.sql
   ```

3. **重启后端服务**
   ```bash
   cd /home/admin/.openclaw/workspace/heavy-equipment-system/backend
   pm2 restart all
   ```

4. **构建前端**
   ```bash
   cd /home/admin/.openclaw/workspace/heavy-equipment-system/frontend
   npm install
   npm run build
   ```

5. **验证功能**
   - 访问 http://your-server.example:8081
   - 测试设备列表中的"设备类型"筛选
   - 测试费用管理的新增/编辑功能

## ⚠️ 注意事项

1. **数据兼容性**
   - 现有设备的 category 字段数据会被映射到 equipment_type
   - 建议将所有挖掘机类型统一为"普通挖机"

2. **费用类型初始化**
   - 首次使用时会看到所有费用类型选项
   - 可根据实际需求在后续版本中添加更多细分类型

3. **货币单位**
   - 所有金额字段现在显示为印尼盾 (Rp)
   - 数字格式使用千位分隔符便于阅读

## 📝 相关文件

- `sql/01-schema.sql` - 完整的数据库架构定义
- `sql/migration_2026-03-24.sql` - 增量迁移脚本
- `backend/src/routes/equipment.ts` - 设备管理 API
- `backend/src/routes/cost.ts` - 费用管理 API
- `frontend/src/views/Equipment.vue` - 设备管理界面
- `frontend/src/views/Cost.vue` - 费用管理界面

---
*最后更新：2026-03-24*
