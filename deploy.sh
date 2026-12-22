#!/bin/bash

# 重型设备管理系统部署脚本

set -e

echo "🚀 开始部署重型设备管理系统..."

# 检查 Docker
if ! command -v docker &> /dev/null; then
    echo "❌ Docker 未安装，请先安装 Docker"
    exit 1
fi

if ! command -v docker-compose &> /dev/null && ! docker compose version &> /dev/null; then
    echo "❌ Docker Compose 未安装"
    exit 1
fi

# 获取脚本所在目录
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

echo "📁 工作目录：$SCRIPT_DIR"

# 停止旧容器
echo "🛑 停止旧容器..."
docker-compose down 2>/dev/null || true

# 构建并启动
echo "🔨 构建镜像..."
docker-compose build

echo "🚀 启动服务..."
docker-compose up -d

# 等待服务启动
echo "⏳ 等待服务启动..."
sleep 10

# 检查服务状态
echo "📊 服务状态:"
docker-compose ps

echo ""
echo "✅ 部署完成!"
echo ""
echo "📱 访问地址:"
echo "   前端：http://localhost:8080"
echo "   API:  http://localhost:3000/api"
echo ""
echo "🔐 默认账号:"
echo "   用户名：admin"
echo "请使用本地配置的账号登录"
echo ""
echo "📝 查看日志：docker-compose logs -f"
echo "🛑 停止服务：docker-compose down"
