// 设备折旧计算工具

interface DepreciationRule {
  yearlyRates: number[]; // 每年每月的折旧比例（原价的几分之1）
}

const CRANE_TYPES = new Set([4, 5, 6, 7]); // 汽车吊, 履带吊, 越野吊, 塔式起重机

const CRANE_RULE: DepreciationRule = {
  yearlyRates: [30, 36, 42, 48, 72, 72] // 分母：每年每月的折旧比例
};

const NON_CRANE_RULE: DepreciationRule = {
  yearlyRates: [28, 32, 36, 72, 72, 72]
};

/**
 * 计算从购买日期到现在经过的完整月数
 */
function monthsSincePurchase(purchaseDate: Date, referenceDate: Date = new Date()): number {
  const years = referenceDate.getFullYear() - purchaseDate.getFullYear();
  const months = referenceDate.getMonth() - purchaseDate.getMonth();
  return years * 12 + months;
}

/**
 * 计算设备当前折旧价
 * @param totalPrice 设备原价
 * @param purchaseDate 购买日期
 * @param equipmentTypeId 设备类型ID
 * @returns 当前折旧价（已折旧到当前月份）
 */
export function calculateDepreciationValue(
  totalPrice: number,
  purchaseDate: Date | string | null,
  equipmentTypeId: number | null
): number | null {
  if (!totalPrice || !purchaseDate) return null;

  const purchase = typeof purchaseDate === 'string' ? new Date(purchaseDate) : purchaseDate;
  if (isNaN(purchase.getTime())) return null;

  const monthsElapsed = monthsSincePurchase(purchase);
  if (monthsElapsed <= 0) return totalPrice;

  const rule = CRANE_TYPES.has(equipmentTypeId || 0) ? CRANE_RULE : NON_CRANE_RULE;

  let totalDepreciationRate = 0;
  for (let m = 0; m < monthsElapsed; m++) {
    const yearIndex = Math.min(Math.floor(m / 12), rule.yearlyRates.length - 1);
    const monthlyRate = 1 / rule.yearlyRates[yearIndex];
    totalDepreciationRate += monthlyRate;
  }

  const currentValue = totalPrice * (1 - totalDepreciationRate);
  // 折旧价不低于总价的5%，但每月折旧成本继续计算
  const minValue = totalPrice * 0.05;
  return Math.max(minValue, Math.round(currentValue * 100) / 100);
}

/**
 * 计算设备当月折旧成本（一个月应折旧多少）
 * @param totalPrice 设备原价
 * @param purchaseDate 购买日期
 * @param equipmentTypeId 设备类型ID
 * @param year 年份
 * @param month 月份（1-12）
 * @returns 当月折旧金额
 */
export function calculateMonthlyDepreciation(
  totalPrice: number,
  purchaseDate: Date | string | null,
  equipmentTypeId: number | null,
  year?: number,
  month?: number
): number {
  if (!totalPrice || !purchaseDate) return 0;

  const purchase = typeof purchaseDate === 'string' ? new Date(purchaseDate) : purchaseDate;
  if (isNaN(purchase.getTime())) return 0;

  const targetYear = year || new Date().getFullYear();
  const targetMonth = month || new Date().getMonth() + 1;

  const monthsElapsed = (targetYear - purchase.getFullYear()) * 12 + (targetMonth - purchase.getMonth());
  if (monthsElapsed <= 0) return 0;

  const rule = CRANE_TYPES.has(equipmentTypeId || 0) ? CRANE_RULE : NON_CRANE_RULE;
  const monthIndex = monthsElapsed - 1; // 0-based
  const yearIndex = Math.min(Math.floor(monthIndex / 12), rule.yearlyRates.length - 1);
  const monthlyRate = 1 / rule.yearlyRates[yearIndex];

  return Math.round(totalPrice * monthlyRate * 100) / 100;
}

/**
 * 获取设备类型是否为起重机
 */
export function isCraneType(equipmentTypeId: number | null): boolean {
  return CRANE_TYPES.has(equipmentTypeId || 0);
}
