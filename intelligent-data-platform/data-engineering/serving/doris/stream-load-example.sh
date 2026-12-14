#!/usr/bin/env bash
# ============================================================
# Doris Stream Load 导入示例（Doris 2.1.3）
# 将 sample-orders.json（订单明细样例）导入 ads.ads_order_detail。
# 要点：
#   - FE HTTP 端口 8030，FE 返回 307 重定向到 BE 8040；
#     curl 必须 --location-trusted（跟随重定向并保留 Authorization）
#   - format:json + strip_outer_array:true 导入 JSON 数组
#   - label 唯一：重复 label 会被拒绝（Label Already Exists），用于幂等重试
#   - 目标表 Unique Key(order_id)，重复导入为覆盖更新
# 用法（容器网络内或宿主机映射端口）：
#   bash stream-load-example.sh
#   DORIS_FE_URL=http://localhost:8030 bash stream-load-example.sh
# 环境变量：
#   DORIS_FE_URL   默认 http://doris-fe:8030
#   DORIS_USER     默认 root（写入需 LOAD 权限）
#   DORIS_PASSWORD 默认空（dev）
# ============================================================
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DORIS_FE_URL="${DORIS_FE_URL:-http://doris-fe:8030}"
DORIS_USER="${DORIS_USER:-root}"
DORIS_PASSWORD="${DORIS_PASSWORD:-}"
DATA_FILE="${SCRIPT_DIR}/sample-orders.json"
LABEL="example_orders_$(date +%Y%m%d%H%M%S)_$$"

echo "[stream-load] 目标：${DORIS_FE_URL}/api/ads/ads_order_detail/_stream_load label=${LABEL}"

curl --location-trusted \
  -u "${DORIS_USER}:${DORIS_PASSWORD}" \
  -H "Expect:" \
  -H "format:json" \
  -H "strip_outer_array:true" \
  -H "label:${LABEL}" \
  -H "Content-Type:application/json" \
  -T "${DATA_FILE}" \
  -XPUT "${DORIS_FE_URL}/api/ads/ads_order_detail/_stream_load"

echo
echo "[stream-load] 完成（Status=Success/Publish Timeout 为成功；失败时查看 Message/ErrorURL）"