#!/usr/bin/env bash
# ============================================================
# 按依赖顺序启动全部服务（等价 make up，规范 11.7 / 契约 §3）
# 顺序：infra → kafka/flink/spark/doris → ml → ai → backend → frontend → monitoring
# 可选：START_OLLAMA=1 START_MILVUS=1 透传给 start-ai.sh
# 用法：bash scripts/start/start-all.sh
# ============================================================
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT"
START="$ROOT/scripts/start"
COMPOSE_DIR="infrastructure/compose"

docker network create idap-net 2>/dev/null || true

echo "==== [1/8] 基础设施（postgres/redis/minio/mysql）===="
bash "$START/start-infra.sh"

echo "==== [2/8] 数据工程（kafka/flink/spark/doris）===="
bash "$START/start-data.sh"

echo "==== [3/8] MLOps（mlflow/ml-api/model-serving）===="
bash "$START/start-ml.sh"

echo "==== [4/8] LLMOps（ai-api + 可选 profile）===="
bash "$START/start-ai.sh"

echo "==== [5/8] 后端（Spring Boot）===="
docker compose -p idap -f "$COMPOSE_DIR/compose.backend.yml" up -d --build

echo "==== [6/8] 前端（nginx 门户）===="
docker compose -p idap -f "$COMPOSE_DIR/compose.frontend.yml" up -d --build

echo "==== [7/8] 监控（prometheus/grafana/loki/exporters）===="
docker compose -p idap -f "$COMPOSE_DIR/compose.monitoring.yml" up -d

echo "==== [8/8] 数据初始化（库表/桶/topic/doris/血缘）===="
bash "$ROOT/scripts/init/init-all.sh" || echo "[start-all] 初始化失败，请稍后手工执行 make init"

echo "全部启动完成："
echo "  门户      http://localhost:3000   （admin/admin123）"
echo "  后端 API  http://localhost:8080/swagger-ui.html"
echo "  Flink     http://localhost:8081    Spark Master http://localhost:8082"
echo "  Doris FE  http://localhost:8030    MLflow http://localhost:5000"
echo "  Grafana   http://localhost:3001    Prometheus http://localhost:9090"
echo "健康检查：bash scripts/health/check-all.sh"
