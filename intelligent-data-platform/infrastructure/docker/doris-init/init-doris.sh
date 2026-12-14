#!/usr/bin/env bash
# ============================================================
# Doris FE 初始化入口脚本（doris-init 容器执行，可重入）
# 流程：
#   1. 等待 doris-fe MySQL 协议端口（9030）可连接（最多 120 次 × 5s）
#   2. 等待 SHOW BACKENDS 出现 Alive=true（BE 注册完成）
#   3. 幂等执行 sql/doris/01_ads.sql：
#      - 目标表已存在 → 跳过建表（脚本含 CREATE USER 非幂等语句，避免重复执行报错）
#      - 表不存在 → 全量执行；用户已存在错误（error 1396）容错并提示
# ============================================================
set -euo pipefail

FE_HOST="${DORIS_FE_HOST:-doris-fe}"
FE_PORT="${DORIS_QUERY_PORT:-9030}"
FE_USER="${DORIS_USER:-root}"
FE_PASS="${DORIS_PASSWORD:-}"
SQL_DIR="${SQL_DIR:-/sql/doris}"
MAX_WAIT="${MAX_WAIT:-120}"

# mysql 客户端封装（Doris 走 MySQL 协议；root 默认空密码）
doris() {
  if [ -n "$FE_PASS" ]; then
    mysql -h "$FE_HOST" -P "$FE_PORT" -u "$FE_USER" -p"$FE_PASS" --comments "$@"
  else
    mysql -h "$FE_HOST" -P "$FE_PORT" -u "$FE_USER" --comments "$@"
  fi
}

echo "[doris-init] 等待 Doris FE ${FE_HOST}:${FE_PORT} 就绪..."
i=0
until doris -e "SELECT 1" >/dev/null 2>&1; do
  i=$((i + 1))
  if [ "$i" -ge "$MAX_WAIT" ]; then
    echo "[doris-init] 错误：FE 在 $((MAX_WAIT * 5))s 内未就绪" >&2
    exit 1
  fi
  sleep 5
done
echo "[doris-init] FE 已就绪"

echo "[doris-init] 等待 BE 注册（SHOW BACKENDS Alive=true）..."
i=0
while true; do
  if doris -e "SHOW BACKENDS\G" 2>/dev/null | grep -q "Alive: true"; then
    break
  fi
  i=$((i + 1))
  if [ "$i" -ge "$MAX_WAIT" ]; then
    echo "[doris-init] 错误：BE 在 $((MAX_WAIT * 5))s 内未注册为 Alive" >&2
    doris -e "SHOW BACKENDS" || true
    exit 1
  fi
  sleep 5
done
echo "[doris-init] BE 已就绪"

# 幂等执行 ADS 建表脚本：ads_order_detail 已存在则视为完成
if doris -N -e "SHOW TABLES FROM ads LIKE 'ads_order_detail'" 2>/dev/null | grep -q ads_order_detail; then
  echo "[doris-init] ads 库表已存在，跳过建表"
else
  echo "[doris-init] 执行 ${SQL_DIR}/01_ads.sql ..."
  doris < "${SQL_DIR}/01_ads.sql" 2> >(grep -v "error 1396" >&2 || true) || {
    # CREATE USER 重复执行报 1396：账号已存在视为成功，其余错误必须失败退出
    if doris -N -e "SELECT user FROM information_schema.user_privileges WHERE user='idap_reader'" 2>/dev/null | grep -q idap_reader; then
      echo "[doris-init] 警告：idap_reader 已存在，忽略 1396"
    else
      echo "[doris-init] 错误：01_ads.sql 执行失败" >&2
      exit 1
    fi
  }
fi

# 校验四张 ADS 表齐全
MISSING=""
for t in ads_order_detail ads_product_sales ads_order_daily ads_sales_forecast; do
  if ! doris -N -e "SHOW TABLES FROM ads LIKE '${t}'" | grep -q "${t}"; then
    MISSING="${MISSING} ${t}"
  fi
done
if [ -n "$MISSING" ]; then
  echo "[doris-init] 错误：缺少表:${MISSING}" >&2
  exit 1
fi
echo "[doris-init] 完成：ads 库 4 张表与只读账号 idap_reader 就绪"
