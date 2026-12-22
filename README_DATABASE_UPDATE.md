# 数据库更新指南

## ⚠️ 问题说明

由于无法自动获取 MySQL 密码，需要手动执行以下步骤：

## 🔑 找到 MySQL 密码的方法

### 方法 1：检查后端环境变量配置文件
```bash
cd /home/admin/.openclaw/workspace/heavy-equipment-system/backend
cat .env | grep DB_PASSWORD
# 或者
cat .env.local | grep DB_PASSWORD
# 或者
cat src/config/database.ts | grep password
```

### 方法 2：检查系统服务配置
```bash
grep -r "password" /etc/systemd/system/mariadb.service 2>/dev/null
grep -r "MYSQL_ROOT_PASSWORD" /opt/openclaw 2>/dev/null
```

### 方法 3：使用默认密码尝试
```bash
[请使用本地安全配置]
[请使用本地安全配置]
[请使用本地安全配置]
```

## 📝 SQL 迁移脚本

将以下内容复制到终端执行（需要先登录 MySQL）：

```sql
-- ============================================
-- 1. 添加设备类型字段
-- ============================================
ALTER TABLE equipment 
ADD COLUMN IF NOT EXISTS equipment_type VARCHAR(50) 
COMMENT '设备类型：普通挖机，高温挖机，旧高温挖机' AFTER model;

-- 为现有设备设置默认值
UPDATE equipment SET equipment_type = '普通挖机' WHERE equipment_type IS NULL;

-- ============================================
-- 2. 删除旧字段（如果存在）
-- ============================================
ALTER TABLE equipment DROP COLUMN IF EXISTS area_attribute;
ALTER TABLE equipment DROP COLUMN IF EXISTS tech_params;
ALTER TABLE equipment DROP COLUMN IF EXISTS hourly_rate;
ALTER TABLE equipment DROP COLUMN IF EXISTS category;

-- 删除旧索引
DROP INDEX IF EXISTS idx_category ON equipment;
-- 新索引已包含在 schema 定义中

-- ============================================
-- 3. 费用表添加新字段
-- ============================================
ALTER TABLE cost_records
ADD COLUMN expense_category VARCHAR(50) COMMENT '支出类别：材料支出，人员支出，其他支出，设备车辆成本' 
    AFTER personnel_id,
ADD COLUMN expense_type VARCHAR(50) COMMENT '费用类型：配件工机具等' 
    AFTER expense_category,
ADD COLUMN payment_description TEXT COMMENT '付款说明' 
    AFTER amount,
ADD COLUMN payment_date DATE COMMENT '实际付款日期' 
    AFTER payment_description,
ADD COLUMN notes TEXT COMMENT '备注' 
    AFTER invoice_number;

-- 重命名 ID 注释
ALTER TABLE cost_records MODIFY COLUMN cost_id VARCHAR(50) UNIQUE NOT NULL 
    COMMENT '费用编号';

COMMIT;
```

## ✅ 验证修改成功

执行以下 SQL 验证：

```sql
-- 检查设备表结构
DESCRIBE equipment;

-- 检查费用表结构  
DESCRIBE cost_records;

-- 查看是否有设备类型为空的数据
SELECT COUNT(*) FROM equipment WHERE equipment_type IS NULL;

-- 更新空值为默认值
UPDATE equipment SET equipment_type = '普通挖机' WHERE equipment_type IS NULL;
```

## 🔄 完成后的操作

1. 重启后端服务：
   ```bash
   cd /home/admin/.openclaw/workspace/heavy-equipment-system/backend
   pm2 restart all
   ```

2. 清除浏览器缓存并访问：http://your-server.example:8081

3. 测试功能：
   - 设备列表应显示"设备类型"列
   - 新增设备时可选择：普通挖机、高温挖机、旧高温挖机
   - 费用管理页面应有"新增费用"按钮
   - 所有金额显示单位为 Rp（印尼盾）

---

## 💡 如果需要重置数据库密码

```bash
# 1. 停止 MySQL
sudo systemctl stop mariadb

# 2. 跳过授权表启动
sudo mysqld_safe --skip-grant-tables &

# 3. 修改密码
mysql -u root
ALTER USER 'root'@'localhost' IDENTIFIED BY '新密码';
FLUSH PRIVILEGES;
EXIT;

# 4. 重启 MySQL
sudo systemctl start mariadb
```

---

*此文档由 OpenClaw 系统自动生成于 2026-03-24*
