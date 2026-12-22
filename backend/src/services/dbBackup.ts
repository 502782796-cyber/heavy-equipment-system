/**
 * 每日数据库备份
 * - 用 mysqldump 导出本系统数据库（.env 中的 DB_NAME）并 gzip 压缩到备份目录
 * - 先写临时文件，导出成功且体积正常才改名，避免中断留下半截备份
 * - 导出失败（退出码非 0）或文件异常偏小时判定为失败，便于在定时任务页面监测
 * - 配置：DB_BACKUP_DIR 备份目录（默认 /backup/db）、DB_BACKUP_KEEP_DAYS 保留天数（默认 8）
 */
import { spawn } from 'child_process'
import { createGzip } from 'zlib'
import { createWriteStream } from 'fs'
import { pipeline } from 'stream/promises'
import { mkdir, readdir, rename, stat, unlink } from 'fs/promises'
import path from 'path'

const BACKUP_TIMEOUT_MS = 10 * 60 * 1000;
// 正常备份远大于该体积；明显偏小视为导出失败（如认证失败只会写入空 gzip）
const MIN_VALID_BYTES = 1024;

const pad2 = (n: number) => String(n).padStart(2, '0');

const formatBytes = (n: number) =>
  n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.round(n / 1024)} KB`;

function dumpToFile(dbName: string, target: string): Promise<void> {
  const bin = process.env.MYSQLDUMP_BIN || '/usr/bin/mysqldump';
  const args = [
    '-h', process.env.DB_HOST || 'localhost',
    '-P', process.env.DB_PORT || '3306',
    '-u', process.env.DB_USER || 'root',
    '--default-character-set=utf8mb4',
    '--single-transaction',
    '--routines',
    '--triggers',
    '--events',
    '--no-tablespaces',
    dbName,
  ];
  // 密码通过环境变量传入，避免出现在命令行中
  const child = spawn(bin, args, {
    env: { ...process.env, MYSQL_PWD: process.env.DB_PASSWORD || '' },
  });

  let stderr = '';
  let timedOut = false;
  child.stderr.on('data', (d: Buffer) => {
    if (stderr.length < 8000) stderr += d.toString();
  });

  const timer = setTimeout(() => {
    timedOut = true;
    child.kill('SIGKILL');
  }, BACKUP_TIMEOUT_MS);

  // 退出码与文件写入都要成功，才算备份完成
  const exited = new Promise<{ code: number | null }>((resolve, reject) => {
    child.on('error', reject);
    child.on('close', code => resolve({ code }));
  });
  const written = pipeline(child.stdout as any, createGzip(), createWriteStream(target));

  return Promise.all([exited, written])
    .then(([{ code }]) => {
      if (timedOut) throw new Error(`备份超时（超过 ${BACKUP_TIMEOUT_MS / 60000} 分钟）`);
      if (code !== 0) {
        throw new Error(`mysqldump 导出失败（退出码 ${code}）：${stderr.trim().slice(-600) || '无错误输出'}`);
      }
    })
    .catch(e => {
      throw e instanceof Error ? e : new Error(String(e));
    })
    .finally(() => clearTimeout(timer));
}

/** 清理过期的同名库备份文件，返回删除数量 */
async function cleanOldBackups(dir: string, dbName: string, keepDays: number): Promise<number> {
  const prefix = `mysql-${dbName}-backup-`;
  const deadline = Date.now() - keepDays * 24 * 3600 * 1000;
  let removed = 0;
  for (const name of await readdir(dir)) {
    if (!name.startsWith(prefix) || !name.endsWith('.sql.gz')) continue;
    const file = path.join(dir, name);
    if ((await stat(file)).mtimeMs < deadline) {
      await unlink(file);
      removed++;
    }
  }
  return removed;
}

export async function runDatabaseBackup(): Promise<string> {
  const dbName = process.env.DB_NAME || 'heavy_equipment';
  const dir = process.env.DB_BACKUP_DIR || '/backup/db';
  const keepDays = Math.max(1, Number(process.env.DB_BACKUP_KEEP_DAYS) || 8);
  await mkdir(dir, { recursive: true });

  const now = new Date();
  const date = `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
  const filename = `mysql-${dbName}-backup-${date}.sql.gz`;
  const target = path.join(dir, filename);
  const tmp = `${target}.tmp`;

  try {
    await dumpToFile(dbName, tmp);
    const { size } = await stat(tmp);
    if (size < MIN_VALID_BYTES) {
      throw new Error(`备份文件仅 ${size} 字节，数据未正常导出`);
    }
    await rename(tmp, target);
    const removed = await cleanOldBackups(dir, dbName, keepDays);
    return `备份完成：${filename}（${formatBytes(size)}）${removed ? `，清理 ${removed} 个 ${keepDays} 天前的备份` : ''}`;
  } catch (e) {
    await unlink(tmp).catch(() => undefined);
    throw e;
  }
}
