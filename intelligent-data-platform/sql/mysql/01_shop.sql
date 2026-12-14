-- ============================================================
-- IDAP 电商示例业务源库 shop（MySQL 8.0.36）
-- 由 compose.infra.yml 挂载到 /docker-entrypoint-initdb.d 自动执行
-- 内容：orders/users/products 建表 + 示例数据 + CDC 账号 + 业务账号
-- 字段规范：代码生成.md 13.1；账号密码为 dev 默认值（与 .env.example 一致），
--           生产环境必须通过安全配置注入并修改密码
-- CDC 前置条件（MySQL 8.0 默认已满足，部署时需确认）：
--   log_bin=ON、binlog_format=ROW、binlog_row_image=FULL、server_id>0
-- ============================================================

CREATE DATABASE IF NOT EXISTS shop DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci;

USE shop;

-- ------------------------------------------------------------
-- 订单表（字段严格按规范 13.1）
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS orders (
    order_id    BIGINT        NOT NULL COMMENT '订单ID（主键）',
    user_id     VARCHAR(64)   NULL     COMMENT '用户ID',
    product_id  BIGINT        NULL     COMMENT '商品ID',
    amount      DECIMAL(18,2) NULL     COMMENT '订单金额',
    status      INT           NULL     COMMENT '订单状态：0待支付 1已支付 2已发货 3已完成 4已取消 5已退款',
    create_time DATETIME      NULL     COMMENT '下单时间',
    update_time DATETIME      NULL     COMMENT '更新时间',
    PRIMARY KEY (order_id),
    KEY idx_orders_user_id (user_id),
    KEY idx_orders_product_id (product_id),
    KEY idx_orders_create_time (create_time)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='电商订单表（CDC 采集源）';

-- ------------------------------------------------------------
-- 用户表
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS users (
    user_id       VARCHAR(64)  NOT NULL COMMENT '用户ID（主键）',
    user_name     VARCHAR(128) NULL     COMMENT '用户昵称',
    phone         VARCHAR(32)  NULL     COMMENT '手机号',
    email         VARCHAR(128) NULL     COMMENT '邮箱',
    register_time DATETIME     NULL     COMMENT '注册时间',
    status        INT          NULL     COMMENT '状态：1正常 0禁用',
    PRIMARY KEY (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='电商用户表（CDC 采集源）';

-- ------------------------------------------------------------
-- 商品表
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS products (
    product_id   BIGINT        NOT NULL COMMENT '商品ID（主键）',
    product_name VARCHAR(128)  NULL     COMMENT '商品名称',
    category     VARCHAR(64)   NULL     COMMENT '商品类目',
    price        DECIMAL(18,2) NULL     COMMENT '商品单价',
    stock        INT           NULL     COMMENT '库存数量',
    create_time  DATETIME      NULL     COMMENT '创建时间',
    update_time  DATETIME      NULL     COMMENT '更新时间',
    PRIMARY KEY (product_id),
    KEY idx_products_category (category)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='电商商品表（CDC 采集源）';

-- ------------------------------------------------------------
-- 示例数据（订单 1001/1002/1003 严格按规范 13.1）
-- ------------------------------------------------------------
INSERT INTO users (user_id, user_name, phone, email, register_time, status) VALUES
('U001', '张三', '13800000001', 'u001@example.com', NOW(), 1),
('U002', '李四', '13800000002', 'u002@example.com', NOW(), 1),
('U003', '王五', '13800000003', 'u003@example.com', NOW(), 1)
ON DUPLICATE KEY UPDATE user_name = VALUES(user_name);

INSERT INTO products (product_id, product_name, category, price, stock, create_time, update_time) VALUES
(2001, '无线蓝牙耳机', '数码配件', 200.00, 1000, NOW(), NOW()),
(2002, '机械键盘',     '数码配件', 350.00, 500,  NOW(), NOW()),
(2003, '保温杯',       '生活用品', 80.00,  2000, NOW(), NOW())
ON DUPLICATE KEY UPDATE product_name = VALUES(product_name);

INSERT INTO orders (order_id, user_id, product_id, amount, status, create_time, update_time) VALUES
(1001, 'U001', 2001, 200.00, 1, NOW(), NOW()),
(1002, 'U002', 2002, 350.00, 1, NOW(), NOW()),
(1003, 'U003', 2001, 150.00, 1, NOW(), NOW())
ON DUPLICATE KEY UPDATE update_time = VALUES(update_time);

-- ------------------------------------------------------------
-- CDC 采集账号（Flink CDC 全量快照需要 SELECT，增量需要复制权限）
-- 使用 mysql_native_password 以兼容 Debezium/Flink CDC 3.0.1 驱动
-- ------------------------------------------------------------
CREATE USER IF NOT EXISTS 'idap_cdc'@'%' IDENTIFIED WITH mysql_native_password BY 'cdc_dev_pwd';
GRANT SELECT, REPLICATION SLAVE, REPLICATION CLIENT ON *.* TO 'idap_cdc'@'%';

-- ------------------------------------------------------------
-- shop 业务账号（平台数据源管理/后端连接使用，仅限 shop 库）
-- ------------------------------------------------------------
CREATE USER IF NOT EXISTS 'shop'@'%' IDENTIFIED WITH mysql_native_password BY 'shop_dev_pwd';
GRANT ALL PRIVILEGES ON shop.* TO 'shop'@'%';

FLUSH PRIVILEGES;
