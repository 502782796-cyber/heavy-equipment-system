#!/bin/bash

# 重型设备管理系统 - 宿主机部署脚本

set -e

echo "🚀 开始部署重型设备管理系统（宿主机模式）..."

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

# 1. 构建前端
echo "📦 构建前端..."
cd frontend
rm -rf dist
npm run build
cd ..

# 2. 部署前端到 nginx
echo "🌐 部署前端..."
sudo mkdir -p /usr/share/nginx/html/equipment
sudo cp -r frontend/dist/* /usr/share/nginx/html/equipment/

# 3. 创建 nginx 配置
echo "⚙️ 配置 nginx..."
sudo tee /etc/nginx/conf.d/equipment.conf > /dev/null << 'EOF'
server {
    listen 8081;
    server_name localhost;
    
    root /usr/share/nginx/html/equipment;
    index index.html;
    
    location / {
        try_files $uri $uri/ /index.html;
    }
    
    location /api {
        proxy_pass http://localhost:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_cache_bypass $http_upgrade;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    }
}
EOF

# 4. 配置后端环境变量
echo "🔧 配置后端..."
cd backend
: "${DB_PASSWORD:?Set DB_PASSWORD}"
: "${JWT_SECRET:?Set JWT_SECRET}"
cat > .env <<EOF
NODE_ENV=production
DB_HOST=localhost
DB_PORT=3306
DB_NAME=heavy_equipment
DB_USER=root
DB_PASSWORD=${DB_PASSWORD}
JWT_SECRET=${JWT_SECRET}
PORT=3000
EOF

# 5. 安装后端依赖
echo "📦 安装后端依赖..."
npm install --production

# 6. 构建后端
echo "🔨 构建后端..."
npm run build

# 7. 创建 systemd 服务
echo "📝 创建 systemd 服务..."
sudo tee /etc/systemd/system/heavy-equipment-backend.service > /dev/null << EOF
[Unit]
Description=Heavy Equipment Management System Backend
After=network.target mysqld.service

[Service]
Type=simple
User=admin
WorkingDirectory=$SCRIPT_DIR/backend
ExecStart=/usr/bin/node dist/server.js
Restart=always
RestartSec=10
Environment=NODE_ENV=production

[Install]
WantedBy=multi-user.target
EOF

# 8. 重载 systemd 并启动服务
echo "🚀 启动服务..."
sudo systemctl daemon-reload
sudo systemctl enable heavy-equipment-backend
sudo systemctl start heavy-equipment-backend

# 9. 重启 nginx
echo "🌐 重启 nginx..."
sudo systemctl restart nginx

# 10. 检查服务状态
echo ""
echo "📊 服务状态:"
sudo systemctl status heavy-equipment-backend --no-pager -l
echo ""
sudo systemctl status nginx --no-pager -l

echo ""
echo "✅ 部署完成!"
echo ""
echo "📱 访问地址：http://$(hostname -I | awk '{print $1}'):8081"
echo ""
echo "🔐 默认账号:"
echo "   用户名：admin"
echo "请使用本地配置的账号登录"
echo ""
echo "📝 管理命令:"
echo "   查看后端日志：sudo journalctl -u heavy-equipment-backend -f"
echo "   重启后端：sudo systemctl restart heavy-equipment-backend"
echo "   停止后端：sudo systemctl stop heavy-equipment-backend"
echo "   查看 nginx 日志：sudo tail -f /var/log/nginx/access.log"
