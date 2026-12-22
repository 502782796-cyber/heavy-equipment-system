#!/bin/bash

# 重型设备管理系统 - 服务管理脚本

ACTION=$1

case $ACTION in
    start)
        echo "🚀 启动所有服务..."
        sudo systemctl start mysqld
        sudo systemctl start nginx
        cd /home/admin/.openclaw/workspace/heavy-equipment-system/backend && pm2 start hes-backend
        echo "✅ 所有服务已启动"
        ;;
    stop)
        echo "🛑 停止所有服务..."
        cd /home/admin/.openclaw/workspace/heavy-equipment-system/backend && pm2 stop hes-backend
        sudo systemctl stop nginx
        sudo systemctl stop mysqld
        echo "✅ 所有服务已停止"
        ;;
    restart)
        echo "🔄 重启所有服务..."
        sudo systemctl restart mysqld
        sudo systemctl restart nginx
        cd /home/admin/.openclaw/workspace/heavy-equipment-system/backend && pm2 restart hes-backend
        echo "✅ 所有服务已重启"
        ;;
    status)
        echo "📊 服务状态:"
        echo ""
        echo "MySQL:"
        sudo systemctl status mysqld --no-pager -l | grep -E "(Active|Main PID)"
        echo ""
        echo "Nginx:"
        sudo systemctl status nginx --no-pager -l | grep -E "(Active|Main PID)"
        echo ""
        echo "Backend (PM2):"
        pm2 status hes-backend
        ;;
    logs)
        echo "📝 查看后端日志:"
        pm2 logs hes-backend --lines 30
        ;;
    *)
        echo "用法：$0 {start|stop|restart|status|logs}"
        echo ""
        echo "命令说明:"
        echo "  start   - 启动所有服务"
        echo "  stop    - 停止所有服务"
        echo "  restart - 重启所有服务"
        echo "  status  - 查看服务状态"
        echo "  logs    - 查看后端日志"
        exit 1
        ;;
esac
