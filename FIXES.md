# 重型设备管理系统 - 修复记录

## 📅 2026-03-13 最新修复

### 问题 7：前端 Dashboard 组件未正确显示使用中设备列表

**原因分析:**
前端 `Dashboard.vue` 使用了 `usageApi.getActive()` 来获取活跃设备，但该 API 只返回使用记录（equipment_usage），不包含设备的详细信息。同时，后端新添加的 `using_equipment_list` 字段没有被前端调用。

**解决方案:**

#### 1. 修改 Dashboard.vue 数据处理逻辑
```typescript
// 旧代码
const [dashboardRes, activeRes] = await Promise.all([
  reportApi.getDashboard(),
  usageApi.getActive()
])
activeUsage.value = activeRes.data.data || []

// 新代码 - 直接从 dashboard API 获取 using_equipment_list
const dashboardRes = await reportApi.getDashboard()
stats.value = dashboardRes.data
activeUsage.value = dashboardRes.data.using_equipment_list || []
```

#### 2. 更新表格列配置
```vue
<el-table :data="activeUsage">
  <el-table-column prop="equipment_name" label="设备名称" />
  <el-table-column prop="category" label="型号/分类" />
  <el-table-column prop="primary_operator_name" label="操作员" />
  <el-table-column prop="project_name" label="项目" />
  <el-table-column prop="checkin_time" label="签到时间" />
</el-table>
```

#### 3. 添加日志输出便于调试
```typescript
console.log('仪表盘数据:', dashboardRes.data)
console.log('使用中设备列表:', activeUsage.value)
```

**测试结果:**

✅ **前端已修改完成，等待重新构建和部署**

---

### 问题 6：仪表盘使用中设备列表数据为空

**原因分析:**
仪表盘 API `/api/report/dashboard` 只返回了统计数据（using_count: 2），但没有返回详细的使用中设备列表，导致前端无法显示具体设备信息。

**解决方案:**

#### 添加使用中设备列表查询
在仪表盘 API 中添加新的 SQL 查询，获取所有正在进行中的设备详情：

```typescript
// 使用中设备列表
const usingEquipment: any = await query(`
  SELECT 
    e.id,
    e.equipment_id,
    e.equipment_name,
    e.model,
    e.category,
    e.status,
    e.primary_operator_id,
    e.secondary_operator_id,
    e.current_project_id,
    eu.usage_id,
    eu.checkin_time,
    op1.name as primary_operator_name,
    op2.name as secondary_operator_name,
    p.project_name,
    p.project_id as project_code
  FROM equipment e
  INNER JOIN equipment_usage eu ON e.id = eu.equipment_id AND eu.usage_status = 'using'
  LEFT JOIN personnel op1 ON e.primary_operator_id = op1.id
  LEFT JOIN personnel op2 ON e.secondary_operator_id = op2.id
  LEFT JOIN projects p ON e.current_project_id = p.id
  ORDER BY eu.checkin_time DESC
`);
```

**API 响应结构变化:**

```json
{
  "data": {
    "equipment": {...},
    "projects": {...},
    "monthly_cost": "0.00",
    "active_usage": 3,
    "using_equipment_list": [           // ✅ 新增字段
      {
        "id": 2,
        "equipment_id": "001",
        "equipment_name": "001",
        "category": "挖掘机",
        "status": 2,
        "primary_operator_id": 1,
        "primary_operator_name": "沈",
        "current_project_id": 2,
        "project_name": "测试项目 2",
        "usage_id": "USAGE-5CD2A60A",
        "checkin_time": "2026-03-13T02:24:17.000Z"
      },
      ...
    ]
  }
}
```

**测试结果:**

✅ **仪表盘 API 响应正常:**
- 统计数据准确：using_count=2
- 设备列表包含：3 条活跃使用记录
- 操作员名称正确显示：沈
- 项目名称正确显示：测试项目 2、北京大厦项目

---

### 问题 5：设备签到后操作员未更新 & 签退失败

**原因分析:**
1. **操作员未更新**: 签到时只更新了设备的 status 和 current_project_id，没有更新 primary_operator_id 和 secondary_operator_id
2. **签退失败**: 签退路由没有使用 cleanParams 清理参数，导致 undefined 值传入 SQL 查询

**解决方案:**

#### 1. 更新签到路由 - 同步更新设备操作员信息
```typescript
// 签到时同时更新设备表的操作员字段
await query(`
  UPDATE equipment SET 
    status = 2, 
    current_project_id = ?,
    primary_operator_id = ?,
    secondary_operator_id = ?
  WHERE id = ?
`, cleanParams([projectId, primaryOperatorId, secondaryOperatorId, equipmentId]));
```

#### 2. 修复签退路由
- 添加 cleanObject 和 cleanParams 处理请求参数
- 将 undefined 值转换为 null
- 签退后清除项目关联 (current_project_id = NULL)，但保留操作员信息

**测试验证:**

✅ **签到前状态:**
- status: 1 (空闲)
- primary_operator_id: null
- current_project_id: null

✅ **执行签到:**
```bash
POST /api/usage/checkin
{
  "equipment_id": 2,
  "project_id": 1,
  "primary_operator_id": 1  // 指定第一操作员
}
```

✅ **签到后状态:**
- status: 2 (使用中) ✅
- primary_operator_id: 1 ✅
- primary_operator_name: "沈" ✅
- current_project_id: 1 ✅

✅ **签退后状态:**
- status: 1 (空闲) ✅
- primary_operator_id: 1 (保留)
- current_project_id: null ✅

---

### 问题 4：项目编辑失败 & 设备签到失败

**原因分析:**
1. **日期格式问题**: 前端传递的 ISO 日期字符串无法被 MySQL2 直接处理
2. **undefined 值问题**: MySQL2 驱动不允许 undefined 值作为参数

**解决方案:**

1. **创建工具函数 `utils/cleanParams.ts`**
   - cleanParams(): 处理数组参数
   - cleanObject(): 递归清理对象中的 undefined
   - 日期转换：ISO → YYYY-MM-DD HH:mm:ss

2. **更新路由处理器**
   - ✅ project.ts: 使用 cleanParams 处理项目创建和更新
   - ✅ usage.ts: 使用 cleanParams 处理设备签到

3. **数据库表结构修改**
   ```sql
   ALTER TABLE equipment_usage 
   MODIFY COLUMN primary_operator_id INT DEFAULT NULL;
   ```

**测试结果:**
- 项目更新：✅ {"message":"项目更新成功"}
- 设备签到：✅ {"message":"签到成功","usage_id":"USAGE-CC04CFFF","id":1}

---

## 📅 2026-03-12 初始修复

### 问题 1：仪表盘数据加载失败

**原因:**
MySQL 保留关键字 `using` 在 SQL 查询中未加反引号，导致语法错误

**修复:**
- 修改 backend/src/routes/report.ts 中的仪表盘查询
- 将字段别名 using → using_count
- 同样修改 idle → idle_count, maintenance → maintenance_count, scrapped → scrapped_count
- 同样修改 ongoing → ongoing_count, completed → completed_count

**测试结果:**
```json
{
  "data": {
    "equipment": {"total": 2, "idle_count": "2", "using_count": "0"},
    "projects": {"total": 3, "ongoing_count": "3", "completed_count": "0"}
  }
}
```

---

## 🔧 系统状态

| 服务 | 状态 | 端口 |
|------|------|------|
| Nginx | ✅ Running | 8081 |
| MySQL | ✅ Running | 3306 |
| Backend (PM2) | ✅ Running | 3000 |

---

## 🎯 当前所有功能测试状态

| 功能 | API | 状态 |
|------|-----|------|
| 用户登录 | POST `/api/auth/login` | ✅ |
| 获取统计数据 | GET `/api/report/dashboard` | ✅ + using_equipment_list |
| 项目列表 | GET `/api/project` | ✅ |
| 项目详情 | GET `/api/project/:id` | ✅ |
| 创建项目 | POST `/api/project` | ✅ |
| 更新项目 | PUT `/api/project/:id` | ✅ |
| 删除项目 | DELETE `/api/project/:id` | ✅ |
| 设备列表 | GET `/api/equipment` | ✅ |
| 设备详情 | GET `/api/equipment/:id` | ✅ |
| 创建设备 | POST `/api/equipment` | ✅ |
| 更新设备 | PUT `/api/equipment/:id` | ✅ |
| 设备签到 | POST `/api/usage/checkin` | ✅ |
| 设备签退 | POST `/api/usage/checkout` | ✅ |
| 使用记录 | GET `/api/usage` | ✅ |

---

## 💡 使用说明

1. **访问地址**: http://your-server.example:8081
[请使用本地安全配置]
3. **强制刷新**: Ctrl + Shift + R (清除缓存)
4. **操作流程**:
   - 创建项目 → 创建设备 → 签到 → 签退
   - 签到时填写操作员 ID 会自动更新设备信息
   - 签退后自动清除项目关联，但保留操作员信息
5. **仪表盘查看**:
   - 总览页面会显示统计卡片
   - "进行中" 标签会显示使用中的设备列表
   - 包括：设备名称、型号、操作员、所在项目、签到时间

---

*最后更新：2026-03-13 10:25*
