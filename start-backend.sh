#!/bin/bash
cd /home/syf/work/heavy-equipment-system/backend
nohup node dist/server.js > backend.log 2>&1 &
echo "Backend started, PID: $!"
