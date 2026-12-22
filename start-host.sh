#!/bin/bash

# 重型设备管理系统 - 宿主机启动脚本

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

echo "🚀 启动重型设备管理系统（宿主机模式）..."

# 1. 停止旧进程
echo "🛑 停止旧进程..."
pkill -f "node.*dist/server.js" 2>/dev/null || true
pkill -f "node.*server.js" 2>/dev/null || true
sleep 2

# 2. 启动后端
echo "🔧 启动后端服务..."
cd backend
nohup node dist/server.js > /tmp/backend.log 2>&1 &
BACKEND_PID=$!
echo "   后端 PID: $BACKEND_PID"
cd ..

# 3. 等待后端启动
echo "⏳ 等待后端启动..."
sleep 5

# 4. 检查后端状态
if curl -s http://localhost:3000/api/ > /dev/null 2>&1; then
    echo "✅ 后端服务启动成功 (端口 3000)"
else
    echo "❌ 后端服务启动失败，查看日志：tail -f /tmp/backend.log"
    exit 1
fi

# 5. 启动前端（使用 Node.js 静态服务器）
echo "🌐 启动前端服务..."
cd frontend
npx serve -s dist -l 8081 &
FRONTEND_PID=$!
echo "   前端 PID: $FRONTEND_PID"
cd ..

# 6. 等待前端启动
sleep 3

# 7. 检查前端状态
if curl -s http://localhost:8081/ > /dev/null 2>&1; then
    echo "✅ 前端服务启动成功 (端口 8081)"
else
    echo "❌ 前端服务启动失败"
    exit 1
fi

# 8. 保存 PID
echo "$BACKEND_PID" > /tmp/backend.pid
echo "$FRONTEND_PID" > /tmp/frontend.pid

echo ""
echo "=========================================="
echo "✅ 系统启动成功！"
echo "=========================================="
echo ""
echo "📱 访问地址：http://$(hostname -I | awk '{print $1}'):8081"
echo ""
echo "🔐 默认账号:"
echo "   用户名：admin"
echo "请使用本地配置的账号登录"
echo ""
echo "📝 管理命令:"
echo "   查看后端日志：tail -f /tmp/backend.log"
echo "   停止服务：bash $SCRIPT_DIR/stop-host.sh"
echo "   重启服务：bash $SCRIPT_DIR/start-host.sh"
echo ""
echo "=========================================="
