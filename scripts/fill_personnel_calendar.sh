#!/bin/bash
# 每天凌晨2点自动填充人员费用归属日历当天的数据
# 根据人员类型和项目归属自动填充 personnel_daily_log

TOKEN="Bearer ${CALENDAR_CRON_TOKEN:?Set CALENDAR_CRON_TOKEN}"
API_URL="http://localhost:3000/api/personnel-calendar/calendar/auto-fill-today"

RESULT=$(curl -s -m 120 -X POST "$API_URL" \
  -H "Authorization: $TOKEN" \
  -H "Content-Type: application/json")

echo "$(date): 人员日历填充结果 - $RESULT" >> /tmp/personnel_calendar_cron.log
