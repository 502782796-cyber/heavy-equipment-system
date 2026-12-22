// 轻量内存限流（P4）：用于改密等敏感接口的暴力尝试防护。
// 单实例部署足够；进程重启后计数清零。

interface AttemptRecord {
  count: number;
  firstAt: number;
}

const buckets = new Map<string, AttemptRecord>();

// 定期清理过期桶，避免内存无限增长
setInterval(() => {
  const now = Date.now();
  for (const [key, rec] of buckets) {
    if (now - rec.firstAt > 30 * 60 * 1000) buckets.delete(key);
  }
}, 10 * 60 * 1000).unref?.();

/**
 * 记一次尝试并判断是否超限
 * @param key      限流键（如 `pwd|${ip}|${targetId}`）
 * @param limit    窗口内最多尝试次数（默认 10）
 * @param windowMs 窗口时长（默认 15 分钟）
 * @returns true = 已超限，应拒绝
 */
export function rateLimited(key: string, limit = 10, windowMs = 15 * 60 * 1000): boolean {
  const now = Date.now();
  const rec = buckets.get(key);
  if (!rec || now - rec.firstAt > windowMs) {
    buckets.set(key, { count: 1, firstAt: now });
    return false;
  }
  rec.count += 1;
  return rec.count > limit;
}
