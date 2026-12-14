#!/usr/bin/env bash
# ============================================================
# E2E 步骤 1：插入 MySQL 订单（规范 14.5-1 / 13.1）
# 幂等：固定 order_id + ON DUPLICATE KEY UPDATE
# ============================================================
source "$(dirname "${BASH_SOURCE[0]}")/../common.sh"

log "步骤1：向 shop.orders 插入订单 ${E2E_ORDER_ID}"

docker exec -i mysql mysql -uroot -p"$MYSQL_ROOT_PASSWORD" shop <<SQL
INSERT INTO orders (order_id, user_id, product_id, amount, status, create_time, update_time)
VALUES (${E2E_ORDER_ID}, 'U900', 2001, 888.88, 1, NOW(), NOW())
ON DUPLICATE KEY UPDATE amount = VALUES(amount), status = VALUES(status), update_time = NOW();
SQL

# 真实校验：回查行存在且金额一致
ROW=$(docker exec -i mysql mysql -uroot -p"$MYSQL_ROOT_PASSWORD" shop -N -e \
  "SELECT CONCAT(order_id,'|',amount) FROM orders WHERE order_id=${E2E_ORDER_ID}")
[ "$ROW" = "${E2E_ORDER_ID}|888.88" ] || die "MySQL 回查失败：'$ROW'"
log "步骤1 通过：${ROW}"
