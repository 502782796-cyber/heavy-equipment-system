/**
 * 系统定时任务清单
 * 新增定时任务：在此追加一项（key 全局唯一），服务启动时自动登记到 scheduled_tasks 表，
 * 执行周期 / 启停在「系统管理 → 定时任务」页面维护；run 返回的文本记入执行记录
 */
import { fillMonthCalendar, allocateDepreciation } from '../routes/equipmentCalendar';
import { fillPersonnelDailyLogForDate, allocatePersonnelCost } from '../routes/personnelCalendar';
import { recalcCustomerScores } from '../routes/customer';
import { runDatabaseBackup } from './dbBackup';

export interface TaskDefinition {
  key: string;
  name: string;
  description: string;
  defaultCron: string;
  run: (params?: Record<string, any>) => Promise<string>;
}

const currentYearMonth = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;

export const TASK_DEFINITIONS: TaskDefinition[] = [
  {
    key: 'equipment_calendar_fill',
    name: '设备日历自动填充',
    description: '填充当月设备日历（截止到当天）：闲置第1、2、7、8个月归属所属区域项目，其余闲置月份归平台支出，非闲置设备归当前项目',
    defaultCron: '0 2 * * *',
    run: async () => {
      const result = await fillMonthCalendar(currentYearMonth());
      return `成功填充 ${result.filled} 条设备日历记录（${result.yearMonth}）`;
    },
  },
  {
    key: 'personnel_calendar_fill',
    name: '人员日历自动填充',
    description: '按人员类型与所属项目填充人员费用归属日历（personnel_daily_log），已存在的记录跳过',
    defaultCron: '0 2 * * *',
    run: async () => {
      // 与原 crontab 调用的接口保持一致：日期取 UTC 日期
      const targetDate = new Date().toISOString().split('T')[0];
      const result = await fillPersonnelDailyLogForDate(targetDate);
      return `成功填充 ${result.filled} 条人员日历记录（${result.targetDate}）`;
    },
  },
  {
    key: 'personnel_cost_allocate',
    name: '人员费用月度归属',
    description: '按项目汇总人员工资生成支出记录（人员支出 / 工资&补贴）；每月 1–10 号执行时生成上月（上月日历已完整），其他日期执行时生成当月，重复执行会覆盖当月记录',
    defaultCron: '5 2 1 * *',
    run: async () => {
      const now = new Date();
      // 每月 1–10 号执行（含默认的 1 号和常用的 10 号）汇总上月，其余日期汇总当月
      const target = now.getDate() <= 10
        ? currentYearMonth(new Date(now.getFullYear(), now.getMonth() - 1, 1))
        : currentYearMonth(now);
      const result = await allocatePersonnelCost(target);
      return `成功生成 ${result.allocatedCount} 条人员费用记录（${target}）`;
    },
  },
  {
    key: 'equipment_depreciation_allocate',
    name: '设备折旧月度结算',
    description: '按设备日历结算上月设备折旧并逐台写入支出明细（设备车辆成本/设备折旧）；每月 1 号执行结算上月（日历已完整），手动执行可传 yearMonth 结算指定月份，重复执行覆盖当月记录',
    defaultCron: '10 3 1 * *',
    run: async (params) => {
      const now = new Date();
      const ym = params?.yearMonth && /^\d{4}-\d{2}$/.test(String(params.yearMonth))
        ? String(params.yearMonth)
        : currentYearMonth(new Date(now.getFullYear(), now.getMonth() - 1, 1));
      const result = await allocateDepreciation(ym);
      return `成功生成 ${result.allocatedCount} 条设备折旧记录（${ym}）`;
    },
  },
  {
    key: 'customer_score_monthly',
    name: '客户评分月度更新',
    description: '每月 1 号按子项目回款情况重算客户自动综合评分（回款率 50 + 逾期控制 30 + 及时性 20）并写入星级与评分构成；人工评分不受影响，重复执行覆盖当月结果',
    defaultCron: '20 3 1 * *',
    run: async () => {
      const result = await recalcCustomerScores();
      return `已更新 ${result.updated} 个客户评分（有回款数据 ${result.scored} 个，评分时间 ${result.updatedAt}）`;
    },
  },
  {
    key: 'db_backup_daily',
    name: '每日数据库备份',
    description: '用 mysqldump 导出本系统数据库并 gzip 压缩，默认保存到 /backup/db，自动清理 8 天前的备份；导出失败或备份文件异常偏小时判定为失败',
    defaultCron: '30 3 * * *',
    run: runDatabaseBackup,
  },
];

export const TASK_MAP = new Map(TASK_DEFINITIONS.map(t => [t.key, t]));
