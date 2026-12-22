-- 系统管理 · 用户数据模块
-- 日期：2026-11-18
-- 功能：记录每次登录会话（登录时间、最后活跃时间、退出时间、接口调用次数、IP/UA），
--       用于统计用户在线状态、登录时长、使用频次；在线判定 = 未退出 且 最近 5 分钟内有活跃
-- 说明：新菜单 /user-activity 默认只对管理员可见，人员账号需在「人员档案 → 权限配置」中单独授予

CREATE TABLE IF NOT EXISTS user_sessions (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  session_key VARCHAR(100) NOT NULL UNIQUE COMMENT '会话标识（登录签发的 sid；旧令牌为 legacy:类型:用户ID:签发时间）',
  user_type VARCHAR(20) NOT NULL COMMENT '账号类型：admin=管理员账号(users)，personnel=人员账号(personnel)',
  user_id INT NOT NULL COMMENT '账号ID（users.id 或 personnel.id）',
  username VARCHAR(100) DEFAULT NULL COMMENT '登录账号',
  login_at DATETIME NOT NULL COMMENT '登录时间',
  last_active_at DATETIME NOT NULL COMMENT '最后活跃时间（接口调用/页面心跳）',
  logout_at DATETIME DEFAULT NULL COMMENT '主动退出时间；为空表示未主动退出（超时/关闭页面）',
  request_count INT NOT NULL DEFAULT 0 COMMENT '本次会话接口调用次数（不含心跳）',
  duration_sec BIGINT NOT NULL DEFAULT 0 COMMENT '累计在线时长，剔除超过5分钟的断联间隔',
  is_login TINYINT NOT NULL DEFAULT 1 COMMENT '是否为真实登录事件，旧令牌补建会话为0',
  expires_at DATETIME DEFAULT NULL COMMENT '令牌到期时间',
  ip_address VARCHAR(45) DEFAULT NULL COMMENT '登录 IP',
  user_agent VARCHAR(255) DEFAULT NULL COMMENT '浏览器 UA',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  KEY idx_user (user_type, user_id, login_at),
  KEY idx_login_at (login_at),
  KEY idx_last_active (last_active_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='用户登录会话（用户数据）';

-- 兼容本模块初版表结构，重复执行不重复加列
SET @ddl = IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'user_sessions' AND COLUMN_NAME = 'duration_sec') = 0,
  'ALTER TABLE user_sessions ADD COLUMN duration_sec BIGINT NOT NULL DEFAULT 0', 'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;
SET @ddl = IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'user_sessions' AND COLUMN_NAME = 'is_login') = 0,
  'ALTER TABLE user_sessions ADD COLUMN is_login TINYINT NOT NULL DEFAULT 1', 'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;
SET @ddl = IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'user_sessions' AND COLUMN_NAME = 'expires_at') = 0,
  'ALTER TABLE user_sessions ADD COLUMN expires_at DATETIME DEFAULT NULL', 'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

CREATE TABLE IF NOT EXISTS user_session_daily (
  session_key VARCHAR(100) NOT NULL,
  activity_date DATE NOT NULL,
  duration_sec BIGINT NOT NULL DEFAULT 0,
  request_count INT NOT NULL DEFAULT 0,
  PRIMARY KEY (session_key, activity_date),
  KEY idx_activity_date (activity_date),
  CONSTRAINT fk_activity_session FOREIGN KEY (session_key) REFERENCES user_sessions(session_key) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='会话每日使用汇总，按自然日准确筛选时长与次数';
