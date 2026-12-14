#!/usr/bin/env bash
# ============================================================
# 启动 MLOps 层：mlflow / ml-api / model-serving
# 用法：bash scripts/start/start-ml.sh
# ============================================================
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT"

docker network create idap-net 2>/dev/null || true
docker compose -p idap -f infrastructure/compose/compose.ml.yml up -d --build
docker compose -p idap -f infrastructure/compose/compose.ml.yml ps
echo "[start-ml] MLflow http://localhost:5000 / ml-api :8002 / model-serving :8003"
