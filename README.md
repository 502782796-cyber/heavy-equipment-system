> 本仓库仅包含代码与配置模板，不包含生产数据库、上传附件、凭据或实际设备导入数据。
> 后端从 `backend/.env` 读取站点配置，参考 `backend/.env.example`。Docker Compose 配置参考根目录 `.env.example`。
> 请为部署环境配置独立的 JWT_SECRET 和数据库密码。启用日历任务时，后端和定时脚本须设置相同的 CALENDAR_CRON_TOKEN。
> 新库需单独初始化管理员账号；历史文档中的演示账号和主机参数不适用于生产环境。

# 重型设备管理系统

一个完整的重型设备管理解决方案，包含设备管理、项目管理、人员管理、签到签退、租赁合同、费用管理和统计报表功能。

## 系统功能

### 核心模块
- **设备管理** - 设备信息、状态跟踪、分类管理
- **项目管理** - 项目信息、工期管理、预算跟踪
- **人员管理** - 员工信息、资质证书、薪酬标准
- **使用记录** - 设备签到签退、工时统计
- **租赁合同** - 合同管理、设备关联
- **费用管理** - 费用记录、支付跟踪
- **统计报表** - 使用率分析、成本分析、效率分析

### 角色权限
- **系统管理员** - 所有权限
- **项目经理** - 查看项目、审批设备、查看费用
- **设备管理员** - 设备维护、调度分配、状态监控
- **操作员** - 设备签到签退、填报工时
- **财务人员** - 费用录入审核、生成报表

## 快速部署

### 前置要求
- Node.js 18+
- MySQL 8.0+
- Nginx
- PM2

### 一键部署

```bash
cd heavy-equipment-system
./services.sh start
```

### 访问地址
- 前端界面：http://localhost:8081
- 后端 API：http://localhost:3000/api

### 默认账号
- 用户名：`admin`
[请使用本地安全配置]

## 技术架构

### 后端
- Node.js + Express + TypeScript
- MySQL 8.0
- JWT 认证
- RESTful API

### 前端
- Vue 3 + TypeScript
- Element Plus UI
- Pinia 状态管理
- Vue Router
- ECharts 图表

### 部署
- Docker Compose
- Nginx 反向代理

## 目录结构

```
heavy-equipment-system/
├── backend/              # 后端代码
│   ├── src/
│   │   ├── routes/      # API 路由
│   │   ├── middleware/  # 中间件
│   │   └── config/      # 配置
│   └── Dockerfile
├── frontend/             # 前端代码
│   ├── src/
│   │   ├── views/       # 页面组件
│   │   ├── api/         # API 调用
│   │   └── stores/      # 状态管理
│   └── Dockerfile
├── sql/                  # 数据库脚本
├── docker-compose.yml    # Docker 配置
└── README.md
```

## API 文档

### 认证
- `POST /api/auth/login` - 用户登录

### 设备
- `GET /api/equipment` - 获取设备列表
- `POST /api/equipment` - 创建设备
- `PUT /api/equipment/:id` - 更新设备
- `DELETE /api/equipment/:id` - 删除设备

### 使用记录
- `POST /api/usage/checkin` - 设备签到
- `POST /api/usage/checkout` - 设备签退
- `GET /api/usage` - 获取使用记录

### 报表
- `GET /api/report/dashboard` - 仪表盘数据
- `GET /api/report/equipment/utilization` - 设备使用率
- `GET /api/report/project/cost-analysis` - 项目成本分析

## 管理命令

```bash
# 启动所有服务
./services.sh start

# 停止所有服务
./services.sh stop

# 重启所有服务
./services.sh restart

# 查看服务状态
./services.sh status

# 查看后端日志
./services.sh logs
```

## 数据库备份

```bash
# 备份数据库
[请使用本地安全配置]

# 恢复数据库
[请使用本地安全配置]
```

## 开发模式

### 后端开发
```bash
cd backend
npm install
npm run dev
```

### 前端开发
```bash
cd frontend
npm install
npm run dev
```

## License

MIT
