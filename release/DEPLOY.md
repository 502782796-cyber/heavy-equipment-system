# 东昇项目运营管理系统 v1.0.7 迁移指南

此版本包含前后端源码、锁定的 npm 依赖清单、加密的 MySQL 全库快照和上传附件。业务功能包括新版报销差旅事由、人员年度费用同步、月度费用确认、报表与表格优化。

快照时间为 2026-12-23 16:19:34（UTC+8）。恢复校验结果为 46 张表、130,764 行和 36 个附件。快照之后原服务器新增或修改的数据不会自动同步。正式切换前请核对新增业务，安排停写和最终同步，避免两台服务器同时接收业务。

## 1. 准备一台新服务器

以下命令适用于 Linux、systemd、Nginx 和本机 MySQL 8.0。验证环境使用 Node.js 24.15、npm 11、MySQL 8.0.31、GnuPG 2.3。请安装 Git、Node.js 和 npm、MySQL 服务端及客户端（含 mysqldump）、GnuPG 2.2.8 或更高版本、OpenSSL、GNU tar、gzip、curl、Nginx。确保 MySQL 已启动，时区与原服务器一致（UTC+8），本机 3000 和 8081 端口空闲。

使用有 sudo 权限的普通部署用户操作。先把单独保管的密钥用安全通道传到该用户的主目录，命名为 `heavy-equipment-v1.0.7.key`。不要放入仓库或 Web 目录。私有仓库需要 GitHub 读取权限。没有 GitHub 访问权限时，可使用相同版本的本地源码归档解压到下面的项目目录，跳过 git clone。

```bash
chmod 600 "$HOME/heavy-equipment-v1.0.7.key"
sudo install -d -m 750 -o "$(id -un)" -g "$(id -gn)" /opt/heavy-equipment-system
cd /opt/heavy-equipment-system
git clone --branch release/v1.0.7 --single-branch --depth 1 https://github.com/502782796-cyber/heavy-equipment-system.git .
(cd backend && npm ci --include=dev && npm run build)
(cd frontend && npm ci --include=dev && npm run build)
```

## 2. 从快照恢复

只在全新实例执行一次。请勿执行历史文档的初始化 SQL、迁移脚本或根目录的 Docker Compose 命令。快照已包括表结构、全部已有迁移、业务数据和系统账号，服务器的 MySQL 系统账号不在其中。

在项目根目录执行以下命令，按提示输入本机 MySQL 的 root 密码。

```bash
bash release/restore.sh "$HOME/heavy-equipment-v1.0.7.key"
```

如果 MySQL 使用系统账户的本地 socket 认证，在命令末尾追加 `--sudo-mysql`。也可传入权限为 600、含本机管理员连接设置的 MySQL 配置文件路径作为第二个参数。三种方式选一种。恢复脚本只使用本地 socket 管理数据库。

脚本校验密文和解密后的文件，创建 `heavy_equipment` 库、仅连接本机的应用用户 `hes_107`，恢复 `backend/uploads`，生成权限为 600 的 `backend/.env`。数据库密码、JWT 签名密钥和日历任务令牌均为新值。请保管该配置，不要提交到 Git。应用账号沿用快照中的账号，旧会话需要重新登录。

如果已有同名库、账号、配置或附件目录，请停止并检查。脚本不会覆盖原库。MySQL 建表和导入不是单个事务，失败时可能留下部分数据，请先查明原因，优先在全新实例重试。恢复后将解密密钥移至受控的离线保管位置，运行系统无需该密钥。

## 3. 启动服务

检查部署用户能直接运行 `node`，按实际安装位置调整 `backend/.env` 中的 `MYSQLDUMP_BIN`（默认 /usr/bin/mysqldump）。以下示例在新服务器安装服务和 Nginx 站点。请先确认没有同名服务、站点文件或其他应用正在使用目标目录。

```bash
cd /opt/heavy-equipment-system
sed -e "s|@USER@|$(id -un)|g" -e "s|@NODE@|$(command -v node)|g" release/hes.service | sudo tee /etc/systemd/system/heavy-equipment.service > /dev/null
sudo systemctl daemon-reload
sudo systemctl enable --now heavy-equipment.service
curl --retry 8 --retry-connrefused -fsS http://127.0.0.1:3000/api/health
sudo install -d -m 755 /var/www/heavy-equipment-system
sudo cp -R frontend/dist/. /var/www/heavy-equipment-system/
sudo chmod -R a+rX /var/www/heavy-equipment-system
sudo install -m 644 release/nginx.conf /etc/nginx/conf.d/heavy-equipment.conf
sudo nginx -t && sudo systemctl enable --now nginx && sudo systemctl reload nginx
curl -fsS http://127.0.0.1:8081/api/health
```

Nginx 只发布前端构建目录，后端监听本机回环地址。按访问范围设置防火墙，外网访问前配置 HTTPS。若 Nginx 主配置未加载 conf.d 下的配置文件，请将此站点加入已启用的站点目录。排查启动问题可运行 `sudo journalctl -u heavy-equipment -n 80` 和 `sudo nginx -t`。

## 4. 核对并切换

浏览器打开 `http://新服务器地址:8081/login`。用原应用账号登录，核对侧边栏版本 v1.0.7、设备及人员档案、报销和支出明细，打开一份已有附件。检查系统时区和待办审批状态。

首次启动默认暂停自动调度。确认原服务不再执行业务、原定时任务和外部 cron 已停用，再在新服务器执行以下命令。仅保留一个活动调度实例。

```bash
cd /opt/heavy-equipment-system
sed -i 's/^SCHEDULER_DISABLED=1$/SCHEDULER_DISABLED=0/' backend/.env
sudo systemctl restart heavy-equipment.service
```

进入定时任务页面确认调度状态和数据库备份结果。默认备份目录为 `backend/backups`，只含数据库，另需定期备份附件和站点配置。
