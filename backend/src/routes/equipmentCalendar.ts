import { Router } from 'express';
import { query } from '../config/database';
import { authenticate, authorize } from '../middleware/auth';
import { logOperation } from '../middleware/operationLogger';
import { calculateMonthlyDepreciation, isCraneType } from '../utils/depreciation';

const router = Router();

/**
 * 处理闲置设备折旧成本归属逻辑
 * 第1、2、5、6个月 → 归属到上个项目（通过belonging_area查找）
 * 其他月份 → 归属到平台支出
 */
interface DepBucket { projectId: number; projectName: string; equipmentId: number | null; amount: number; details: string[] }
const depKey = (projectId: number, equipmentId: number | null) => `${projectId}:${equipmentId ?? 0}`;

async function handleIdleEquipment(
  eq: any,
  monthlyDepreciation: number,
  yearMonth: string,
  year: number,
  month: number,
  platformProjectId: number | null,
  platformProjectName: string,
  projectCostMap: Map<string, DepBucket>
) {
  const targetDate = new Date(year, month - 1, 1);
  let statusUpdateDate: Date;
  if (eq.status_update_date) {
    statusUpdateDate = new Date(eq.status_update_date);
  } else {
    return; // 没有状态更新时间，跳过
  }

  // 计算从状态更新到目标月份的月数
  const monthsDiff = (targetDate.getFullYear() - statusUpdateDate.getFullYear()) * 12
    + (targetDate.getMonth() - statusUpdateDate.getMonth());
  const monthNumber = Math.max(1, monthsDiff); // 至少第1个月

  let targetProjectId: number | null = null;
  let targetProjectName: string = '';

  // 第1、2、7、8个月归属到上个项目（通过belonging_area获取），其他月份归属平台支出
  if ([1, 2, 7, 8].includes(monthNumber)) {
    if (eq.belonging_area && eq.belonging_area !== '-') {
      const lastProj: any = await query('SELECT id, project_name FROM projects WHERE project_name = ? LIMIT 1', [eq.belonging_area]);
      if (lastProj.length > 0) {
        targetProjectId = lastProj[0].id;
        targetProjectName = lastProj[0].project_name;
      }
    }
    if (!targetProjectId) {
      targetProjectId = platformProjectId;
      targetProjectName = platformProjectName;
    }
  } else {
    targetProjectId = platformProjectId;
    targetProjectName = platformProjectName;
  }

  if (targetProjectId) {
    const key = depKey(targetProjectId, eq.id);
    if (!projectCostMap.has(key)) {
      projectCostMap.set(key, { projectId: targetProjectId, projectName: targetProjectName, equipmentId: eq.id, amount: 0, details: [] });
    }
    const proj = projectCostMap.get(key)!;
    proj.amount += monthlyDepreciation;
    proj.details.push(`${eq.equipment_name}(${eq.equipment_id}): 闲置第${monthNumber}个月 Rp ${monthlyDepreciation}`);
  }
}

// 获取某台设备的月度日历数据
router.get('/equipment/:equipmentId/calendar/:yearMonth', authenticate, async (req, res) => {
  try {
    const { equipmentId, yearMonth } = req.params;
    const [year, month] = yearMonth.split('-');

    const firstDay = `${year}-${month}-01`;
    const dim = new Date(parseInt(year), parseInt(month), 0).getDate();
    const lastDay = `${year}-${month}-${String(dim).padStart(2, '0')}`;

    const days: any = await query(`
      SELECT DATE_FORMAT(log_date, '%Y-%m-%d') as log_date, project_id, project_name, depreciation_applied
      FROM equipment_daily_log
      WHERE equipment_id = ? AND log_date BETWEEN ? AND ?
      ORDER BY log_date
    `, [equipmentId, firstDay, lastDay]);

    // 获取设备基本信息用于计算折旧
    const equip: any = await query(`
      SELECT e.total_price, e.purchase_date, e.equipment_type_id, e.equipment_name, e.equipment_id as equip_no
      FROM equipment e WHERE e.id = ?
    `, [equipmentId]);

    let monthlyDepreciation = 0;
    let depreciationFormula = '';
    let isCrane = false;
    let monthsElapsed = 0;
    let yearOfLife = 0;

    if (equip.length > 0) {
      const eq = equip[0];
      monthlyDepreciation = calculateMonthlyDepreciation(
        Number(eq.total_price),
        eq.purchase_date,
        eq.equipment_type_id,
        parseInt(year), parseInt(month)
      );

      isCrane = isCraneType(eq.equipment_type_id);
      const typeName = isCrane ? '起重机' : '非起重机';
      const purchase = new Date(eq.purchase_date);
      monthsElapsed = (parseInt(year) - purchase.getFullYear()) * 12 + (parseInt(month) - purchase.getMonth());
      yearOfLife = monthsElapsed > 0 ? Math.min(Math.floor((monthsElapsed - 1) / 12) + 1, 99) : 0;

      const ruleDenominators = isCrane ? [30, 36, 42, 48, 72, 72] : [28, 32, 36, 72, 72, 72];
      const denomIdx = monthsElapsed > 0 ? Math.min(Math.floor((monthsElapsed - 1) / 12), ruleDenominators.length - 1) : 0;
      const denom = ruleDenominators[denomIdx];

      depreciationFormula = `${typeName}: Rp ${Number(eq.total_price).toLocaleString()} × 1/${denom} = Rp ${monthlyDepreciation} (第${yearOfLife}年, 已使用${monthsElapsed}个月)`;
    }

    // 按项目分组统计天数
    const daysPerProject: { projectId: number | null; projectName: string; days: number; cost: number }[] = [];
    const dayCount = days.length || 0;
    const daysInMonth = new Date(parseInt(year), parseInt(month), 0).getDate();

    if (dayCount > 0 && monthlyDepreciation > 0) {
      const projectMap = new Map<number | string, { projectId: number | null; projectName: string; days: number }>();
      for (const d of days) {
        const key = d.project_id || 'idle';
        if (!projectMap.has(key)) {
          projectMap.set(key, { projectId: d.project_id, projectName: d.project_name || '闲置', days: 0 });
        }
        projectMap.get(key)!.days++;
      }
      for (const [, v] of projectMap) {
        daysPerProject.push({
          projectId: v.projectId,
          projectName: v.projectName,
          days: v.days,
          cost: Math.round((monthlyDepreciation / daysInMonth * v.days) * 100) / 100
        });
      }
    }

    res.json({
      data: {
        days,
        monthlyDepreciation,
        depreciationFormula,
        isCrane,
        monthsElapsed,
        yearOfLife,
        daysPerProject,
        totalDays: dayCount
      }
    });
  } catch (error: any) {
    console.error('获取设备日历错误:', error.message);
    res.status(500).json({ error: '获取设备日历失败' });
  }
});

// 批量设置某天设备的归属项目
router.post('/equipment/:equipmentId/calendar/batch', authenticate, authorize('admin', 'equipment_admin'), async (req, res) => {
  try {
    const { equipmentId } = req.params;
    const { yearMonth, projectIds } = req.body; // projectIds: 数组，每个元素 { day, projectId }

    const [year, month] = yearMonth.split('-');
    const firstDay = new Date(parseInt(year), parseInt(month) - 1, 1);
    const daysInMonth = new Date(parseInt(year), parseInt(month), 0).getDate();

    // 获取项目名称
    const projectMap = new Map<number, string>();
    for (const item of projectIds) {
      if (item.projectId) {
        if (!projectMap.has(item.projectId)) {
          const p: any = await query('SELECT project_name FROM projects WHERE id = ?', [item.projectId]);
          projectMap.set(item.projectId, p.length > 0 ? p[0].project_name : '');
        }
      }
    }

    for (let day = 1; day <= daysInMonth; day++) {
      const logDate = `${year}-${month.padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      const dateObj = new Date(firstDay);
      dateObj.setDate(day);
      const dayOfWeek = dateObj.getDay();

      // 找到当天应该归属的项目（找 <= 当天最大的 day 配置）
      let assignedProjectId: number | null = null;
      let assignedProjectName: string | null = null;
      for (const item of projectIds) {
        if (item.day <= day) {
          assignedProjectId = item.projectId || null;
          if (assignedProjectId && projectMap.has(assignedProjectId)) {
            assignedProjectName = projectMap.get(assignedProjectId) || '';
          }
        }
      }

      await query(`
        INSERT INTO equipment_daily_log (equipment_id, log_date, project_id, project_name, depreciation_applied)
        VALUES (?, ?, ?, ?, 0)
        ON DUPLICATE KEY UPDATE project_id = VALUES(project_id), project_name = VALUES(project_name), updated_at = NOW()
      `, [equipmentId, logDate, assignedProjectId, assignedProjectName]);
    }

    res.json({ message: '日历设置成功' });
  } catch (error: any) {
    console.error('设置日历错误:', error.message);
    res.status(500).json({ error: '设置日历失败' });
  }
});

/**
 * 根据闲置状态计算设备当月应归属的项目
 * 闲置第 1、2、7、8 个月 → belonging_area 对应项目
 * 其他闲置月份 → 平台支出
 * 非闲置设备 → current_project_id
 */
async function getIdleEquipmentTargetProject(
  eq: any,
  yearNum: number,
  monthNum: number,
  platformProjectId: number | null,
  platformProjectName: string
): Promise<{ projectId: number | null; projectName: string }> {
  // 非闲置 → 归属当前项目（无项目则归平台支出）
  if (eq.status !== '闲置中') {
    if (eq.current_project_id) {
      const p: any = await query('SELECT project_name FROM projects WHERE id = ? LIMIT 1', [eq.current_project_id]);
      return {
        projectId: eq.current_project_id,
        projectName: p.length > 0 ? p[0].project_name : '未知项目'
      };
    }
    // 非闲置但无项目 → 平台支出
    return { projectId: platformProjectId, projectName: platformProjectName };
  }

  // 闲置设备 → 按闲置月数判断
  if (!eq.status_update_date) {
    return { projectId: platformProjectId, projectName: platformProjectName };
  }

  const statusDate = new Date(eq.status_update_date);
  const targetDate = new Date(yearNum, monthNum - 1, 1);
  const monthsDiff = (targetDate.getFullYear() - statusDate.getFullYear()) * 12
    + (targetDate.getMonth() - statusDate.getMonth());
  const idleMonth = Math.max(1, monthsDiff);

  // 第 1、2、7、8 个月归属到 belonging_area 对应项目
  if ([1, 2, 7, 8].includes(idleMonth) && eq.belonging_area && eq.belonging_area !== '-') {
    const lastProj: any = await query('SELECT id, project_name FROM projects WHERE project_name = ? LIMIT 1', [eq.belonging_area]);
    if (lastProj.length > 0) {
      return { projectId: lastProj[0].id, projectName: lastProj[0].project_name };
    }
  }

  // 其他月份归属平台支出
  return { projectId: platformProjectId, projectName: platformProjectName };
}

/**
 * 填充指定月份的设备日历数据
 * 规则：
 *   非闲置设备 → current_project_id
 *   闲置第 1、2、7、8 个月 → belonging_area 对应项目
 *   闲置其他月份 → 平台支出
 */
export async function fillMonthCalendar(yearMonth: string, limitToToday = true): Promise<{ filled: number; yearMonth: string }> {
  const [year, month] = yearMonth.split('-');
  const yearNum = parseInt(year);
  const monthNum = parseInt(month);
  const daysInMonth = new Date(yearNum, monthNum, 0).getDate();
  const monthStr = month.padStart(2, '0');

  // 获取平台支出项目
  const platformProject: any = await query("SELECT id, project_name FROM projects WHERE project_name = '平台支出' LIMIT 1");
  const platformProjectId = platformProject.length > 0 ? platformProject[0].id : null;
  const platformProjectName = platformProject.length > 0 ? platformProject[0].project_name : '平台支出';

  // 获取所有未报废设备（需要状态和闲置相关信息）
  const allEquipment: any = await query(`
    SELECT e.id, e.equipment_id, e.equipment_name, e.status, e.current_project_id,
           e.belonging_area, e.status_update_date
    FROM equipment e
    WHERE e.status != '报废'
  `);

  // 项目名称缓存
  const projectNames = new Map<number, string>();
  let filled = 0;

  // 计算最多填充到哪一天（不超过今天）
  const maxDay = limitToToday ? Math.min(daysInMonth, new Date().getDate()) : daysInMonth;

  for (const eq of allEquipment) {
    // 获取设备已有的当月记录数
    const existing: any = await query(
      `SELECT COUNT(*) as cnt FROM equipment_daily_log WHERE equipment_id = ? AND MONTH(log_date) = ? AND YEAR(log_date) = ?`,
      [eq.id, monthNum, yearNum]
    );

    if (existing[0].cnt >= maxDay) continue; // 已经满了，跳过

    // 计算当月应归属的项目
    const target = await getIdleEquipmentTargetProject(eq, yearNum, monthNum, platformProjectId, platformProjectName);

    // 缓存项目名称
    if (target.projectId && !projectNames.has(target.projectId)) {
      projectNames.set(target.projectId, target.projectName);
    }

    for (let day = 1; day <= maxDay; day++) {
      const logDate = `${year}-${monthStr}-${String(day).padStart(2, '0')}`;
      await query(
        `INSERT IGNORE INTO equipment_daily_log (equipment_id, log_date, project_id, project_name, depreciation_applied)
         VALUES (?, ?, ?, ?, 0)`,
        [eq.id, logDate, target.projectId, target.projectName]
      );
      filled++;
    }
  }

  return { filled, yearMonth };
}

// 手动填充指定月份的日历
router.post('/calendar/fill-month', authenticate, authorize('admin', 'equipment_admin'), async (req, res) => {
  try {
    const { yearMonth } = req.body;
    if (!yearMonth || !/^\d{4}-\d{2}$/.test(yearMonth)) {
      return res.status(400).json({ error: 'yearMonth 格式不正确，应为 YYYY-MM' });
    }
    const result = await fillMonthCalendar(yearMonth);
    res.json({ message: `成功填充 ${result.filled} 条记录`, ...result });
  } catch (error: any) {
    console.error('填充日历错误:', error.message);
    res.status(500).json({ error: '填充日历失败' });
  }
});

// 自动填充当前月份（供定时任务调用）
router.post('/calendar/auto-fill-current', async (req, res) => {
  try {
    // 校验简单的 auth token（定时任务使用）
    const authHeader = req.headers.authorization;
    if (!process.env.CALENDAR_CRON_TOKEN || authHeader !== `Bearer ${process.env.CALENDAR_CRON_TOKEN}`) {
      return res.status(401).json({ error: '未授权' });
    }

    const now = new Date();
    const yearMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const result = await fillMonthCalendar(yearMonth);
    res.json({ message: `成功填充 ${result.filled} 条记录`, ...result });
  } catch (error: any) {
    console.error('自动填充日历错误:', error.message);
    res.status(500).json({ error: '自动填充日历失败' });
  }
});

// 获取当月所有设备的折旧明细（含计算公式）
router.get('/depreciation-summary/:yearMonth', authenticate, async (req, res) => {
  try {
    const { yearMonth } = req.params;
    if (!yearMonth || !/^\d{4}-\d{2}$/.test(yearMonth)) {
      return res.status(400).json({ error: 'yearMonth 格式不正确，应为 YYYY-MM' });
    }

    const [year, month] = yearMonth.split('-');
    const yearNum = parseInt(year);
    const monthNum = parseInt(month);

    const allEquipment: any = await query(`
      SELECT e.id, e.equipment_id, e.equipment_name, e.equipment_type_id, e.total_price, e.purchase_date, e.status
      FROM equipment e
      WHERE e.status != '报废' AND e.purchase_date IS NOT NULL AND e.total_price IS NOT NULL AND e.total_price > 0
    `);

    const details: any[] = [];
    let totalDepreciation = 0;

    for (const eq of allEquipment) {
      const monthlyDep = calculateMonthlyDepreciation(
        Number(eq.total_price),
        eq.purchase_date,
        eq.equipment_type_id,
        yearNum, monthNum
      );
      if (monthlyDep <= 0) continue;

      const isCrane = isCraneType(eq.equipment_type_id);
      const typeName = isCrane ? '起重机' : '非起重机';
      const purchaseDate = typeof eq.purchase_date === 'string' ? eq.purchase_date.slice(0, 10) : eq.purchase_date;

      // 计算购买到现在经过的月数
      const purchase = new Date(eq.purchase_date);
      const monthsElapsed = (yearNum - purchase.getFullYear()) * 12 + (monthNum - purchase.getMonth());
      const yearOfLife = Math.min(Math.floor((monthsElapsed - 1) / 12) + 1, 99);

      const ruleDenominators = isCrane ? [30, 36, 42, 48, 72, 72] : [28, 32, 36, 72, 72, 72];
      const denomIdx = Math.min(Math.floor((monthsElapsed - 1) / 12), ruleDenominators.length - 1);
      const denom = ruleDenominators[denomIdx];

      const formula = `${typeName}: Rp ${Number(eq.total_price).toLocaleString()} × 1/${denom} = Rp ${monthlyDep} (第${yearOfLife}年, 已使用${monthsElapsed}个月)`;

      details.push({
        equipmentId: eq.id,
        equipmentName: `${eq.equipment_name}(${eq.equipment_id})`,
        equipmentTypeId: eq.equipment_type_id,
        isCrane,
        totalPrice: Number(eq.total_price),
        purchaseDate,
        monthsElapsed,
        yearOfLife,
        monthlyDepreciation: monthlyDep,
        formula
      });
      totalDepreciation += monthlyDep;
    }

    totalDepreciation = Math.round(totalDepreciation * 100) / 100;

    res.json({
      data: {
        yearMonth,
        totalDepreciation,
        equipmentCount: details.length,
        details
      }
    });
  } catch (error: any) {
    console.error('获取折旧明细错误:', error.message);
    res.status(500).json({ error: '获取折旧明细失败' });
  }
});

// 月底折旧成本归属生成（逐台设备落账，供定时任务与手动接口共用）
export async function allocateDepreciation(yearMonth: string): Promise<{ allocatedCount: number; summary: any[]; yearMonth: string }> {
    const [year, month] = yearMonth.split('-');
    const firstDay = `${year}-${month.padStart(2, '0')}-01`;
    const daysInMonth = new Date(parseInt(year), parseInt(month), 0).getDate();
    // 月末日期用本地年月拼串，避免 toISOString 的 UTC 转换截掉一天（UTC+8 下少算 1 天折旧）
    const lastDay = `${year}-${month.padStart(2, '0')}-${String(daysInMonth).padStart(2, '0')}`;

    // 获取平台支出项目
    const platformProject: any = await query("SELECT id, project_name FROM projects WHERE project_name = '平台支出' LIMIT 1");
    const platformProjectId = platformProject.length > 0 ? platformProject[0].id : null;
    const platformProjectName = platformProject.length > 0 ? platformProject[0].project_name : '平台支出';

    // 获取所有未报废且有购买日期和总价的设备
    const allEquipment: any = await query(`
      SELECT e.id, e.equipment_id, e.equipment_name, e.equipment_type_id, e.total_price, e.purchase_date,
             e.current_project_id, e.last_project_id, e.belonging_area, e.status, e.status_update_date
      FROM equipment e
      WHERE e.status != '报废' AND e.purchase_date IS NOT NULL AND e.total_price IS NOT NULL AND e.total_price > 0
    `);

    let allocatedCount = 0;
    const projectCostMap = new Map<string, DepBucket>();

    for (const eq of allEquipment) {
      const monthlyDepreciation = calculateMonthlyDepreciation(
        Number(eq.total_price),
        eq.purchase_date,
        eq.equipment_type_id,
        parseInt(year), parseInt(month)
      );

      if (monthlyDepreciation <= 0) continue;

      // 获取该设备当月日历数据
      const calendarDays: any = await query(`
        SELECT project_id, project_name, COUNT(*) as days
        FROM equipment_daily_log
        WHERE equipment_id = ? AND log_date BETWEEN ? AND ?
        GROUP BY project_id, project_name
      `, [eq.id, firstDay, lastDay]);

      const totalCalendarDays = calendarDays.reduce((sum: number, d: any) => sum + d.days, 0);

      if (totalCalendarDays > 0) {
        // 有日历数据，按日历分配（分母为当月总天数）
        const assignedDays = calendarDays.filter((d: any) => d.project_id != null).reduce((sum: number, d: any) => sum + d.days, 0);

        if (assignedDays > 0) {
          // 有分配到项目的天数 — 累计到 项目×设备 维度，逐台落账
          for (const day of calendarDays) {
            if (!day.project_id) continue; // 闲置不分配

            const daysCount = day.days;
            const cost = Math.round((monthlyDepreciation / daysInMonth * daysCount) * 100) / 100;

            const key = depKey(day.project_id, eq.id);
            if (!projectCostMap.has(key)) {
              projectCostMap.set(key, { projectId: day.project_id, projectName: day.project_name, equipmentId: eq.id, amount: 0, details: [] });
            }
            const proj = projectCostMap.get(key)!;
            proj.amount += cost;
            proj.details.push(`${eq.equipment_name}(${eq.equipment_id}): ${daysCount}天 × Rp ${monthlyDepreciation} = Rp ${cost}`);
          }
        } else {
          // 日历全为闲置，按闲置逻辑处理
          handleIdleEquipment(eq, monthlyDepreciation, yearMonth, parseInt(year), parseInt(month), platformProjectId, platformProjectName, projectCostMap);
        }

        // 标记日历数据为已生成
        await query(`
          UPDATE equipment_daily_log
          SET depreciation_applied = 1
          WHERE equipment_id = ? AND log_date BETWEEN ? AND ?
        `, [eq.id, firstDay, lastDay]);
      } else if (eq.status === '闲置中' && !eq.current_project_id) {
        // 无日历数据 + 状态闲置中 + 无当前项目 → 按状态更新时间判断归属
        handleIdleEquipment(eq, monthlyDepreciation, yearMonth, parseInt(year), parseInt(month), platformProjectId, platformProjectName, projectCostMap);
      }
    }

    // 逐台设备插入折旧成本记录（equipment_id 挂设备，明细矩阵可按设备展示）
    const costDateStr = `${year}-${month}-01`;

    // 先删除当月旧折旧记录（避免重复）
    await query(
      `DELETE FROM cost_records WHERE cost_type = 'depreciation' AND cost_date = ?`,
      [costDateStr]
    );

    for (const data of projectCostMap.values()) {
      const totalAmount = Math.round(data.amount * 100) / 100;
      if (totalAmount <= 0) continue;

      const costId = `DEPR-${yearMonth}-${data.projectId}-E${data.equipmentId ?? 0}`;

      // 先检查是否已有当月该设备的折旧记录，有则更新金额和说明
      const existing: any = await query(
        'SELECT id, amount, payment_description FROM cost_records WHERE cost_id = ? AND status = "active"',
        [costId]
      );

      if (existing.length > 0) {
        // 更新已有记录
        await query(
          'UPDATE cost_records SET amount = ?, payment_description = ? WHERE cost_id = ? AND status = "active"',
          [totalAmount, data.projectName + ' ' + yearMonth + ' 设备折旧成本 Rp ' + totalAmount, costId]
        );
      } else {
        // 插入新记录
        await query(`
          INSERT INTO cost_records (
            cost_id, project_id, equipment_id, expense_category, expense_type,
            cost_type, amount, payment_description, cost_date, payment_status, status
          ) VALUES (?, ?, ?, '设备车辆成本', '设备折旧', 'depreciation', ?, ?, ?, 'paid', 'active')
        `, [
          costId,
          data.projectId,
          data.equipmentId,
          totalAmount,
          data.projectName + ' ' + yearMonth + ' 设备折旧成本 Rp ' + totalAmount,
          costDateStr
        ]);
      }
      allocatedCount++;
    }

    // 按项目聚合汇总结果（返回口径不变）
    const byProject = new Map<number, { projectName: string; amount: number; details: string[] }>();
    for (const data of projectCostMap.values()) {
      if (!byProject.has(data.projectId)) {
        byProject.set(data.projectId, { projectName: data.projectName, amount: 0, details: [] });
      }
      const p = byProject.get(data.projectId)!;
      p.amount += data.amount;
      p.details.push(...data.details);
    }
    const summary = Array.from(byProject.entries()).map(([projectId, data]) => ({
      projectId,
      projectName: data.projectName,
      totalAmount: Math.round(data.amount * 100) / 100,
      detailCount: data.details.length,
      details: data.details
    }));

    return { allocatedCount, summary, yearMonth };
}

// 手动接口：月底折旧成本归属生成
router.post('/depreciation-allocate', authenticate, authorize('admin', 'equipment_admin'), async (req, res) => {
  try {
    const { yearMonth } = req.body;
    if (!yearMonth || !/^\d{4}-\d{2}$/.test(yearMonth)) {
      return res.status(400).json({ error: 'yearMonth 格式不正确，应为 YYYY-MM' });
    }
    const result = await allocateDepreciation(yearMonth);
    res.json({ message: '折旧成本归属生成完成', ...result });
  } catch (error: any) {
    console.error('折旧成本归属错误:', error.message);
    res.status(500).json({ error: '折旧成本归属失败' });
  }
});

export default router;
