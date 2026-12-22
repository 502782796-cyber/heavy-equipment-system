#!/bin/bash
# 每月1号凌晨2:05自动生成上月人员费用归属记录
# 将每个项目的人员工资汇总，插入 cost_records 表
# 支出类别：人员支出，费用类型：工资&补贴，cost_type：personnel_salary
# 付款说明格式：{项目名} {M}月人员工资

# 计算上个月的 YYYY-MM
if [ "$(date +%d)" = "01" ]; then
  LAST_MONTH=$(date -d "last month" +%Y-%m 2>/dev/null || date -v-1m +%Y-%m 2>/dev/null)
else
  LAST_MONTH=$(date +%Y-%m)
fi

TOKEN="Bearer ${CALENDAR_CRON_TOKEN:?Set CALENDAR_CRON_TOKEN}"
API_URL="http://localhost:3000/api/personnel-calendar/cost-allocate-auto"

RESULT=$(curl -s -m 120 -X POST "$API_URL" \
  -H "Authorization: $TOKEN" \
  -H "Content-Type: application/json" \
  -d "{\"yearMonth\":\"$LAST_MONTH\"}")

echo "$(date): 人员费用归属结果 - $RESULT (月份: $LAST_MONTH)" >> /tmp/personnel_cost_cron.log
