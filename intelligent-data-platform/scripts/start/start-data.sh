#!/usr/bin/env bash
# ============================================================
# 启动数据工程层：kafka → flink（jar init/ JM / TM / SQL Gateway）
#   → spark（jar init / master / worker）→ doris（FE / BE / init）
# 用法：bash scripts/start/start-data.sh
# ============================================================
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT"
COMPOSE_DIR="infrastructure/compose"

docker network create idap-net 2>/dev/null || true

echo "[start-data] Kafka ..."
docker compose -p idap -f "$COMPOSE_DIR/compose.kafka.yml" up -d
until docker exec kafka /opt/kafka/bin/kafka-broker-api-versions.sh --bootstrap-server localhost:9092 >/dev/null 2>&1; do sleep 5; done

echo "[start-data] Flink ..."
docker compose -p idap -f "$COMPOSE_DIR/compose.flink.yml" up -d

echo "[start-data] Spark ..."
docker compose -p idap -f "$COMPOSE_DIR/compose.spark.yml" up -d

echo "[start-data] Doris（首次启动 FE/BE 需 1-3 分钟，doris-init 自动建表）..."
docker compose -p idap -f "$COMPOSE_DIR/compose.doris.yml" up -d

docker compose -p idap -f "$COMPOSE_DIR/compose.kafka.yml" ps
docker compose -p idap -f "$COMPOSE_DIR/compose.flink.yml" ps
docker compose -p idap -f "$COMPOSE_DIR/compose.spark.yml" ps
docker compose -p idap -f "$COMPOSE_DIR/compose.doris.yml" ps
echo "[start-data] 完成（Doris 初始化进度：docker logs doris-init）"
