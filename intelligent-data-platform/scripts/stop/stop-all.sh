#!/usr/bin/env bash
# ============================================================
# 停止全部服务（等价 make down；保留数据卷）
# 彻底清理含卷：KEEP_VOLUMES=0 bash scripts/stop/stop-all.sh（危险：删除
#   postgres/minio/kafka/doris 等全部数据，等价 make clean）
# 用法：bash scripts/stop/stop-all.sh
# ============================================================
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT"
COMPOSE_DIR="infrastructure/compose"

KEEP_VOLUMES="${KEEP_VOLUMES:-1}"

# 逆序停止（monitoring → frontend → backend → ai → ml → doris → spark → flink → kafka → infra）
for f in "$COMPOSE_DIR"/compose.monitoring.yml "$COMPOSE_DIR"/compose.frontend.yml \
         "$COMPOSE_DIR"/compose.backend.yml "$COMPOSE_DIR"/compose.ai.yml \
         "$COMPOSE_DIR"/compose.ml.yml "$COMPOSE_DIR"/compose.doris.yml \
         "$COMPOSE_DIR"/compose.spark.yml "$COMPOSE_DIR"/compose.flink.yml \
         "$COMPOSE_DIR"/compose.kafka.yml "$COMPOSE_DIR"/compose.infra.yml; do
  [ -f "$f" ] || continue
  echo "[stop-all] down $(basename "$f")"
  if [ "$KEEP_VOLUMES" = "1" ]; then
    docker compose -p idap -f "$f" down --remove-orphans 2>/dev/null || true
  else
    docker compose -p idap -f "$f" down -v --remove-orphans 2>/dev/null || true
  fi
done

echo "[stop-all] 完成（网络 idap-net 与镜像保留；KEEP_VOLUMES=0 可清卷）"
