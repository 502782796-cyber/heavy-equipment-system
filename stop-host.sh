#!/bin/bash

# 重型设备管理系统 - 宿主机停止脚本

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

echo "🛑 停止重型设备管理系统..."

# 停止前端
if [ -f /tmp/frontend.pid ]; then
    kill $(cat /tmp/frontend.pid) 2>/dev/null || true
    rm /tmp/frontend.pid
    echo "✅ 前端服务已停止"
fi

# 停止后端
if [ -f /tmp/backend.pid ]; then
    kill $(cat /tmp/backend.pid) 2>/dev/null || true
    rm /tmp/backend.pid
    echo "✅ 后端服务已停止"
fi

# 清理进程
pkill -f "node.*dist/server.js" 2>/dev/null || true
pkill -f "node.*server.js" 2>/dev/null || true
pkill -f "serve -s dist" 2>/dev/null || true

echo "✅ 所有服务已停止"
