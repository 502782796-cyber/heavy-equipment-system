# 重型设备管理系统 - 宿主机部署指南

## 部署完成 ✅

系统已成功部署在宿主机上，不再使用 Docker。

## 访问信息

- **URL**: http://your-server.example:8081
[请使用本地安全配置]

## 服务管理

### 启动服务
```bash
cd /home/admin/.openclaw/workspace/heavy-equipment-system
bash start-host.sh
```

### 停止服务
```bash
bash stop-host.sh
```

### 查看日志
```bash
# 后端日志
tail -f /tmp/backend.log

# 前端日志
tail -f /tmp/frontend.log
```

### 重启服务
```bash
bash stop-host.sh
bash start-host.sh
```

## 开发流程

### 修改前端代码后
```bash
cd /home/admin/.openclaw/workspace/heavy-equipment-system/frontend
npm run build
# 然后重启服务
bash ../stop-host.sh
bash ../start-host.sh
```

### 修改后端代码后
```bash
cd /home/admin/.openclaw/workspace/heavy-equipment-system/backend
npm run build
# 然后重启服务
bash ../stop-host.sh
bash ../start-host.sh
```

## 进程管理

服务使用后台进程运行：
- 后端：`node dist/server.js` (端口 3000)
- 前端：`npx serve -s dist -l 8081` (端口 8081)

PID 文件位置：
- `/tmp/backend.pid`
- `/tmp/frontend.pid`

## 数据库

MySQL 运行在宿主机：
- **端口**: 3306
- **数据库**: heavy_equipment
- **用户**: root
[请使用本地安全配置]

## 配置文件

### 后端配置
文件：`/home/admin/.openclaw/workspace/heavy-equipment-system/backend/.env`

```env
NODE_ENV=production
DB_HOST=localhost
DB_PORT=3306
DB_NAME=heavy_equipment
DB_USER=root
[请使用本地安全配置]
[请使用本地安全配置]
PORT=3000
```

### 前端配置
文件：`/home/admin/.openclaw/workspace/heavy-equipment-system/frontend/vite.config.js`

前端使用相对路径，API 请求会自动代理到 `/api`。

## 优势

相比 Docker 部署，宿主机部署的优势：

1. **快速迭代** - 修改代码后直接构建重启，无需等待 Docker 构建
2. **调试方便** - 可以直接查看日志和进程状态
3. **资源占用少** - 没有 Docker 容器开销
4. **文件访问** - 直接访问文件系统，无需挂载卷

## 注意事项

1. 确保 Node.js 版本 >= 20
2. 确保 MySQL 服务运行正常
3. 确保端口 3000 和 8081 未被占用
4. 建议使用 `screen` 或 `tmux` 运行启动脚本，防止 SSH 断开后服务停止

## 使用 screen 运行（推荐）

```bash
# 安装 screen
sudo yum install screen -y  # CentOS/Alibaba Cloud Linux
# 或
sudo apt-get install screen -y  # Ubuntu/Debian

# 创建 screen 会话
screen -S equipment

# 在 screen 中启动服务
bash start-host.sh

# 按 Ctrl+A 然后按 D 离开 screen

# 重新连接 screen
screen -r equipment
```

---

**部署时间**: 2026-04-13
**部署方式**: 宿主机直接部署
