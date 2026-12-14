#!/usr/bin/env bash
# ============================================================
# Doris 初始化（可重入）：等待 FE/BE 就绪 → 执行 sql/doris/01_ads.sql
# 宿主机方式（需安装 mysql 客户端）；容器方式（推荐，无需宿主机 mysql）：
#   docker run --rm --network idap-net -v "$PWD/sql/doris:/sql/doris:ro" \
#     -e DORIS_FE_HOST=doris-fe idap/doris-init:1.0.0
# 说明：compose.doris.yml 的 doris-init 服务已自动完成同样工作，
#   本脚本用于 FE 重建数据卷后的手工补执行。
# 用法：bash scripts/init/init-doris.sh
# ============================================================
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
FE_HOST="${DORIS_FE_HOST:-127.0.0.1}"     # 宿主机默认走映射端口
FE_PORT="${DORIS_QUERY_PORT:-9030}"
FE_USER="${DORIS_USER:-root}"
FE_PASS="${DORIS_PASSWORD:-}"
MAX_WAIT="${MAX_WAIT:-120}"

doris() {
  if [ -n "$FE_PASS" ]; then
    mysql -h "$FE_HOST" -P "$FE_PORT" -u "$FE_USER" -p"$FE_PASS" --comments "$@"
  else
    mysql -h "$FE_HOST" -P "$FE_PORT" -u "$FE_USER" --comments "$@"
  fi
}

command -v mysql >/dev/null || { echo "[init-doris] 错误：宿主机缺少 mysql 客户端，请改用容器方式（见脚本头注释）" >&2; exit 1; }

echo "[init-doris] 等待 Doris FE ${FE_HOST}:${FE_PORT} ..."
i=0
until doris -e "SELECT 1" >/dev/null 2>&1; do
  i=$((i + 1)); [ "$i" -ge "$MAX_WAIT" ] && { echo "[init-doris] 错误：FE 未就绪" >&2; exit 1; }
  sleep 5
done

echo "[init-doris] 等待 BE Alive ..."
i=0
until doris -e "SHOW BACKENDS\G" 2>/dev/null | grep -q "Alive: true"; do
  i=$((i + 1)); [ "$i" -ge "$MAX_WAIT" ] && { echo "[init-doris] 错误：BE 未注册（可手工 ALTER SYSTEM ADD BACKEND 'doris-be:9060'）" >&2; exit 1; }
  sleep 5
done

# 幂等：目标表已存在则跳过（01_ads.sql 含非幂等 CREATE USER）
if doris -N -e "SHOW TABLES FROM ads LIKE 'ads_order_detail'" | grep -q ads_order_detail; then
  echo "[init-doris] ads 库表已存在，跳过"
else
  echo "[init-doris] 执行 sql/doris/01_ads.sql"
  doris < "$ROOT/sql/doris/01_ads.sql" || {
    # 表建完但 CREATE USER 报 1396（用户已存在）视为成功
    if doris -N -e "SELECT user FROM information_schema.user_privileges WHERE user='idap_reader'" 2>/dev/null | grep -q idap_reader; then
      echo "[init-doris] 警告：idap_reader 已存在，忽略"
    else
      echo "[init-doris] 错误：建表脚本执行失败" >&2; exit 1
    fi
  }
fi

for t in ads_order_detail ads_product_sales ads_order_daily ads_sales_forecast; do
  doris -N -e "SHOW TABLES FROM ads LIKE '${t}'" | grep -q "${t}" || { echo "[init-doris] 错误：缺表 ${t}" >&2; exit 1; }
done
echo "[init-doris] 完成：ads 4 张表就绪"
