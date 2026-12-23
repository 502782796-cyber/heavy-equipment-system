#!/usr/bin/env bash
# Import the 1.0.7 snapshot into a fresh, local MySQL 8 installation.
set -euo pipefail
umask 077
fail() { echo "$*" >&2; exit 1; }
[[ $# -ge 1 && $# -le 2 ]] || fail '用法 bash release/restore.sh 密钥文件 [管理员配置文件或 --sudo-mysql]'
key=$(realpath -e -- "$1")
[[ -s "$key" ]] || fail '密钥文件为空'
case "${2:-}" in
  '') admin=(mysql -u root -p) ;;
  --sudo-mysql) admin=(sudo mysql -u root) ;;
  *) admin=(mysql --defaults-file="$(realpath -e -- "$2")") ;;
esac
cd "$(dirname "$0")/.."
for cmd in mysql sha256sum gpg tar openssl node; do command -v "$cmd" >/dev/null || fail "请先安装 $cmd"; done
for f in backend/.env backend/uploads backend/backups; do
  [[ ! -e "$f" && ! -L "$f" ]] || fail "$f 已存在，请在全新的项目目录中执行。"
done
[[ -f backend/dist/server.js && -d backend/node_modules/mysql2 && -f frontend/dist/index.html ]] || fail '请先构建前端和后端'
( cd release && sha256sum --check SHA256SUMS )
tempdir=$(mktemp -d)
cleanup() {
  gpgconf --homedir "$tempdir" --kill gpg-agent 2>/dev/null || true
  if [[ -d "$tempdir" ]]; then find "$tempdir" -depth -delete; fi
}
trap cleanup EXIT
gpg --homedir "$tempdir" --batch --pinentry-mode loopback --no-symkey-cache --passphrase-file "$key" \
  --output "$tempdir/data.tar.gz" --decrypt release/data-v1.0.7.tar.gz.gpg
tar -xzf "$tempdir/data.tar.gz" -C "$tempdir" --no-same-owner --no-same-permissions
( cd "$tempdir" && sha256sum --check --quiet SHA256SUMS )
[[ $(grep -c '^CREATE TABLE' "$tempdir/database.sql") == 46 ]] || fail '表结构数量不匹配'
[[ $(find "$tempdir/uploads" -type f | wc -l) == 36 ]] || fail '附件数量不匹配'

# mysql batch mode stops on the first SQL error. No DROP, REPLACE or IF NOT EXISTS.
echo "准备导入 $(cat "$tempdir/snapshot-time.txt") 快照。已有 heavy_equipment 库会拒绝导入。"
dbpass="Hes7_$(openssl rand -hex 32)"
{
  echo "CREATE DATABASE heavy_equipment CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;"
  echo "USE heavy_equipment;"
  cat "$tempdir/database.sql"
  echo "CREATE USER 'hes_107'@'127.0.0.1' IDENTIFIED BY '$dbpass';"
  echo "GRANT ALL PRIVILEGES ON heavy_equipment.* TO 'hes_107'@'127.0.0.1';"
  echo "SELECT @@port;"
} | "${admin[@]}" --protocol=socket --skip-force --binary-mode --batch --skip-column-names --default-character-set=utf8mb4 --max-allowed-packet=128M > "$tempdir/result"
dbport=$(tail -1 "$tempdir/result")
[[ $dbport =~ ^[0-9]+$ ]] || fail '未获取到 MySQL 端口'
cat > "$tempdir/app.env" <<ENV
NODE_ENV=production
PORT=3000
APP_HOST=127.0.0.1
DB_HOST=127.0.0.1
DB_PORT=$dbport
DB_NAME=heavy_equipment
DB_USER=hes_107
DB_PASSWORD=$dbpass
JWT_SECRET=$(openssl rand -hex 48)
CALENDAR_CRON_TOKEN=$(openssl rand -hex 32)
SCHEDULER_DISABLED=1
DB_BACKUP_DIR=./backups
DB_BACKUP_KEEP_DAYS=8
ENV
install -m 600 "$tempdir/app.env" backend/.env
mkdir -m 700 backend/uploads backend/backups
cp -R "$tempdir/uploads/." backend/uploads/
(
  cd backend
  node <<'NODE'
const mysql = require('mysql2/promise')
const env = require('dotenv').parse(require('node:fs').readFileSync('.env'))
async function check() {
  const conn = await mysql.createConnection({host: env.DB_HOST, port: +env.DB_PORT, user: env.DB_USER, password: env.DB_PASSWORD, database: env.DB_NAME})
  try {
    const [tables] = await conn.query('SHOW TABLES')
    if (tables.length !== 46) throw new Error('恢复表数量错误')
    let records = 0
    for (const table of tables) {
      const [rows] = await conn.query('SELECT COUNT(*) AS n FROM ??', [Object.values(table)[0]])
      records += Number(rows[0].n)
    }
    console.log('数据库校验通过，共 %d 张表、%d 行数据和 36 个附件。', tables.length, records)
  } finally { await conn.end() }
}
check().catch(e => { console.error(e.message); process.exitCode = 1 })
NODE
)
echo '恢复完成。定时任务已暂停，核对数据并完成切换后再按部署说明开启。'
