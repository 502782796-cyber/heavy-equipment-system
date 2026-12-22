#!/bin/bash
# 每天凌晨2点自动填充设备日历数据（当月，截止到当天）
# 通过后端API调用，使用正确的归属规则：
#   闲置第1、2、7、8个月 → belonging_area 对应项目
#   闲置其他月份 → 平台支出
#   非闲置设备 → current_project_id（无则平台支出）
# 不超过当天日期

TOKEN="Bearer ${CALENDAR_CRON_TOKEN:?Set CALENDAR_CRON_TOKEN}"
API_URL="http://localhost:3000/api/equipment-calendar/calendar/auto-fill-current"

RESULT=$(curl -s -m 120 -X POST "$API_URL" \
  -H "Authorization: $TOKEN" \
  -H "Content-Type: application/json")

echo "$(date): 日历填充结果 - $RESULT" >> /tmp/equipment_calendar_cron.log
