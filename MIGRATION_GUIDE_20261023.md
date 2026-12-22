# 迁移指南（2026-10-23 打包）

## 包内容
- 项目源码（backend + frontend + sql 迁移脚本 + scripts + docker 配置）
- `heavy_equipment_db_20261023.sql` — **完整数据库快照**（mysqldump --single-transaction，含全部表/数据/存储过程/触发器，2026-10-23 17:42 导出）
- `backend/uploads/` — 审批附件等上传文件（2.7M）
- 不含 node_modules / dist（目标机重新构建）

## 环境要求（源机版本）
- Node.js v24.15.0（≥18 即可）
- MySQL 8.0.31（utf8mb4）
- nginx（伺服前端 dist，SPA try_files）
- 操作系统：源机为 CentOS/RHEL 系（Linux 5.14, x64），其他 Linux 亦可

## 迁移步骤

### 1. 数据库
```bash
mysql -u root -p -e "CREATE DATABASE heavy_equipment DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci;"
mysql -u root -p heavy_equipment < heavy_equipment_db_20261023.sql
```
（快照里已有 CREATE TABLE，直接整库导入即可，**不要**再跑 sql/ 目录下的历史迁移脚本）

### 2. 后端
```bash
cd backend
npm install
cp .env .env.bak 2>/dev/null; vi .env   # 改 DB_HOST/DB_USER/DB_PASSWORD/DB_NAME；JWT_SECRET 建议换新（换后所有已登录用户需重新登录）
npm run build
```
启动方式二选一：
- systemd（源机方式）：参考 `/etc/systemd/system/heavy-equipment-backend.service`（Type=simple, Restart=always, ExecStart=node dist/server.js, WorkingDirectory=backend），`systemctl daemon-reload && systemctl enable --now heavy-equipment-backend`
- 或 `nohup node dist/server.js > /tmp/backend.log 2>&1 &`

后端监听 **3000** 端口。

### 3. 前端
```bash
cd frontend
npm install
npm run build
```
nginx 配置参考源机 `/etc/nginx/conf.d/heavy-equipment.conf`：监听 **8081**，root 指向 `frontend/dist`，`try_files $uri $uri/ /index.html`（SPA），并将 `/api` 反向代理到 `http://127.0.0.1:3000`（前端代码里 axios 直接请求 `/api` 相对路径）。

### 4. 定时任务
源机 crontab 有一条：**每天 02:00** 执行 `scripts/fill_equipment_calendar.sh`（设备日历自动填充，日志 /tmp/equipment_calendar_cron.log）。需要的话在新机 crontab 补上：
```
0 2 * * * /path/to/heavy-equipment-system/scripts/fill_equipment_calendar.sh >> /tmp/equipment_calendar_cron.log 2>&1
```

### 5. 验证
- `curl http://localhost:3000/api/...`（后端起没起）
- 浏览器打开 `http://<新主机>:8081/`，登录 admin 账号
- 检查：设备管理 447 台、合同档案 8 份、审批管理、设备还款页数据是否正常

## 注意事项
[请使用本地安全配置]
- 上传附件路径：后端 uploads 目录相对 backend cwd，确保随包迁移
- 金额单位是印尼盾（Rp），数值大属正常
