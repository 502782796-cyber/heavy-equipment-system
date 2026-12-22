# 重型设备管理系统 - 快速修复指南

## 问题现状
- ✅ 后端 API 正常工作 (返回 using_equipment_list)
- ⚠️ 前端 JS 文件是旧版本（从 source 到 dist 构建失败 due to 内存限制）
- ✅ index.html 已修复为正确引用 JS 文件

## 临时解决方案

### 1. 手动测试 API 是否工作
在浏览器 Console 中运行：
```javascript
fetch('/api/report/dashboard', {
  headers: {'Authorization': 'Bearer ' + localStorage.getItem('token')}
}).then(r=>r.json()).then(d=>console.log('Active Equipment:', d.data.using_equipment_list))
```

如果看到 2 条记录，说明 API 正常，只是前端显示问题。

### 2. 清除缓存
- Ctrl+Shift+R (强制刷新)
- 打开开发者工具 → Network → Disable cache → 刷新

## 长期解决方案

服务器内存不足导致 vite build OOM，建议：
1. 增加 Swap 空间或物理内存
2. 或者使用 CodeSandbox / GitHub Actions 等外部构建服务

---

*当前时间：2026-03-13 10:57*
