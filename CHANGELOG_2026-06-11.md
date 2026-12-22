# 更新内容：月度结算单预览+Excel导出

## 已完成的变更

### 1. 收入明细模块（已完成）
- 前端：`frontend/src/views/Income.vue`
- 路由：`frontend/src/router/index.ts`
- 菜单：`frontend/src/views/Layout.vue`（新增「收入明细」Wallet 图标）
- API：`frontend/src/api/index.ts`（新增 `incomeApi`）
- 后端：`backend/src/routes/income.ts`（完整 REST API）
- 后端路由注册：`backend/src/server.ts`
- 数据库：`sql/create_income_records.sql`
- 已执行 SQL 并编译部署 ✅

### 2. 项目结算 - 月度结算单预览+导出（本次更新）

#### 变更文件
- **`frontend/src/views/Settlement.vue`** — 重大更新
- **`frontend/package.json`** — 新增 `xlsx` 依赖

#### 功能说明

点击「生成月度结算单」按钮后：

1. **弹出预览对话框** — 参考附件 Excel 模板格式
2. **可编辑的头部信息**：
   - 承租单位名称
   - 币种选择（Rupiah/USD/CNY）
   - 日期
   - PPN 税率（默认 11%）
   - PPH 税率（默认 2%）

3. **可编辑的数据表格** — 参考附件格式：
   | 序号No | 设备名称 Unit Name | 型号 Type | 数量 Qty | 租赁时期 Period | 租赁单价/m³ Rents/m³ | 总使用工时 Total Usage m³ | 金额 Amount | 小计 Sub-Total |
   |--------|-------------------|-----------|----------|----------------|---------------------|--------------------------|-------------|----------------|
   
   - 设备行：可直接编辑设备名称、型号、数量、租赁时期、单价、总使用工时
   - 修改单价或总使用工时后自动重新计算金额和小计
   - Sub Total 行自动汇总设备金额
   - 11% PPN 行自动计算
   - 2% PPH 行自动计算
   - Total Amount 行 = Sub Total + PPN - PPH

4. **导出 Excel** — 点击「导出 Excel」按钮：
   - 使用 `xlsx` 库生成 `.xlsx` 文件
   - 格式完全参考附件模板：
     - Row 1: 合并单元格标题「搅拌车泵车租赁结算单 (Mixer Pumptruck Rent fees)」
     - Row 2: 承租单位 / 币种 / 日期
     - Row 4: 表头（加粗、合并单元格）
     - Row 6+: 设备数据 + Sub Total + PPN + PPH + Total Amount
   - 文件名格式：`设备租赁合同结算单-2026年6月_承租单位.xlsx`
   - 自动下载到浏览器

#### 部署步骤
```bash
cd /home/syf/work/heavy-equipment-system/frontend
npm run build
# 前端 serve 自动读取新 dist，刷新浏览器即可
```

### 3. 部署状态

| 组件 | 状态 |
|------|------|
| 后端 API | ✅ 运行中 (端口 3000) |
| 前端服务 | ✅ 运行中 (端口 8081) |
| 收入明细 | ✅ 已部署 |
| 结算单预览 | ✅ 已部署 |
| Excel 导出 | ✅ 已部署 |

### 注意事项
- `xlsx` 库通过 `import('xlsx')` 动态导入，首次点击导出时会按需加载
- 如果浏览器缓存导致更新不可见，按 **Ctrl+F5** 强制刷新
