# 数据库迁移 - 最终状态

## 📋 更新完成状态

### ✅ 已完成的工作

| 项目 | 状态 | 说明 |
|------|------|------|
| 前端代码修改 | ✅ 完成 | Equipment.vue, Cost.vue |
| 后端 API 修改 | ✅ 完成 | equipment.ts, cost.ts |
| 前端构建部署 | ✅ 完成 | dist 已复制到 Nginx |
| SQL 迁移脚本 | ⚠️ 待手动执行 | 见下方说明 |
| 数据库连接 | ❌ 无法自动连接 | MySQL 权限问题 |

### ⚠️ 数据库迁移问题

**问题原因：**
- 用户 `hes_user` 只能从 localhost 连接
- root 用户没有本地访问权限

**当前系统运行正常：**
- ✅ 前端页面可以访问：http://your-server.example:8081
- ✅ 后端服务正在运行
- ⚠️ 但数据库结构尚未更新

## 📝 手动执行迁移的步骤

### 方法一：通过 SSH 终端（推荐）

1. **登录到服务器** (如果还未登录)
   ```bash
   ssh admin@your-server.example
   ```

2. **查看并复制迁移脚本内容**
   ```bash
   cat /home/admin/.openclaw/workspace/heavy-equipment-system/manual-migration.sql
   ```

3. **启动 MySQL 客户端并执行脚本**
   
   需要找到正确的 MySQL 密码，尝试以下命令之一：

   **选项 A：使用 hes_user 账号**（需要切换到服务器本地）
   ```bash
   # 在 MySQL 服务器上执行
[请使用本地安全配置]
   ```

   **选项 B：如果安装了 phpMyAdmin 或其他工具**
   - 登录 http://your-server/phpmyadmin
   - 选择 `heavy_equipment` 数据库
   - 进入"SQL"标签页
   - 粘贴脚本内容并执行

4. **验证迁移结果**
   ```sql
   -- 检查设备表新增字段
   DESCRIBE equipment;
   
   -- 检查费用表新增字段
   DESCRIBE cost_records;
   
   -- 确认有设备类型数据
   SELECT DISTINCT equipment_type FROM equipment;
   ```

### 方法二：通过命令行直接执行单个 SQL

如果您知道如何登录 MySQL，可以逐个执行这些命令：

```sql
-- 1. 添加设备类型字段
ALTER TABLE equipment 
ADD COLUMN IF NOT EXISTS equipment_type VARCHAR(50) 
COMMENT '设备类型：普通挖机，高温挖机，旧高温挖机' AFTER model;

-- 2. 设置默认值
UPDATE equipment SET equipment_type = '普通挖机' WHERE equipment_type IS NULL;

-- 3. 删除旧字段（如果存在）
ALTER TABLE equipment DROP COLUMN IF EXISTS area_attribute;
ALTER TABLE equipment DROP COLUMN IF EXISTS tech_params;
ALTER TABLE equipment DROP COLUMN IF EXISTS hourly_rate;
ALTER TABLE equipment DROP COLUMN IF EXISTS category;

-- 4. 费用表添加新字段
ALTER TABLE cost_records ADD COLUMN expense_category VARCHAR(50);
ALTER TABLE cost_records ADD COLUMN expense_type VARCHAR(50);
ALTER TABLE cost_records ADD COLUMN payment_description TEXT;
ALTER TABLE cost_records ADD COLUMN payment_date DATE;
ALTER TABLE cost_records ADD COLUMN notes TEXT;
```

## 🔍 数据库连接问题排查

### 查找 MySQL 密码的常见位置

```bash
# 1. 检查后端配置文件
cat /home/admin/.openclaw/workspace/heavy-equipment-system/backend/.env | grep DB_

# 2. 检查 systemd 服务文件
cat /etc/systemd/system/mariadb.service | grep -i pass

# 3. 检查 Docker 配置（如果使用）
docker inspect $(docker ps -q) | grep -i password

# 4. 检查环境变量
printenv | grep -i MYSQL
```

### 临时解决方案：创建新用户

```sql
-- 在 MySQL 中执行
CREATE USER IF NOT EXISTS 'migration_user'@'localhost' IDENTIFIED BY 'Migration2026!';
GRANT ALL PRIVILEGES ON heavy_equipment.* TO 'migration_user'@'localhost';
FLUSH PRIVILEGES;

-- 然后使用新用户使用密码
[请使用本地安全配置]
```

## 🎯 完成后的预期效果

迁移成功后，您将看到：

### 设备管理
- ✅ "设备类型"列显示：普通挖机、高温挖机、旧高温挖机
- ✅ 新增设备时可以选择这三种类型
- ✅ 分类筛选器变为"设备类型"

### 费用管理
- ✅ 新增"支出类别"筛选器（材料支出/人员支出/其他支出/设备车辆成本）
- ✅ 新增"费用类型"筛选器（14 种类型）
- ✅ "新增费用"按钮可打开完整表单
- ✅ 金额显示单位为 Rp（印尼盾）
- ✅ 表单包含所有必需字段：
  - 费用编号（自动生成）
  - 支出类别
  - 费用类型
  - 所属项目
  - 支出日期
  - 付款说明
  - 金额
  - 支付状态
  - 备注

## 🔄 重启服务（可选）

迁移完成后，建议重启后端服务以确保一切正常：

```bash
cd /home/admin/.openclaw/workspace/heavy-equipment-system/backend
pm2 restart all
```

然后清除浏览器缓存（Ctrl+Shift+R）访问系统。

---

## 📞 需要帮助？

如果遇到问题，请检查：

1. **数据库连接**：确认可以使用您找到的密码成功登录 MySQL
2. **日志文件**：
   ```bash
   tail -f /var/log/mysql/error.log
   # 或
   tail -f /var/lib/mysql/*.err
   ```

3. **后端日志**：
   ```bash
   pm2 logs heavy-equipment-backend
   ```

4. **Nginx 日志**：
   ```bash
   sudo tail -f /var/log/nginx/error.log
   ```

---

*此报告由 OpenClaw 系统于 2026-03-24 14:56 生成*
*系统版本：v2.0 (简化版)*
