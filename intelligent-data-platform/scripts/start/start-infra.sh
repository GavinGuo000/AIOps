#!/usr/bin/env bash
# ============================================================
# 启动基础设施层：postgres / redis / minio(+建桶) / mysql
# 用法：bash scripts/start/start-infra.sh
# ============================================================
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT"

docker network create idap-net 2>/dev/null || true
docker compose -p idap -f infrastructure/compose/compose.infra.yml up -d

echo "[start-infra] 等待容器健康..."
for c in postgres redis minio mysql; do
  i=0
  until [ "$(docker inspect -f '{{.State.Health.Status}}' "$c" 2>/dev/null || echo starting)" = "healthy" ]; do
    i=$((i + 1)); [ "$i" -ge 60 ] && { echo "[start-infra] 警告：$c 未在 300s 内 healthy，请 docker logs $c" >&2; break; }
    sleep 5
  done
  echo "[start-infra] $c: $(docker inspect -f '{{.State.Health.Status}}' "$c" 2>/dev/null || echo n/a)"
done
echo "[start-infra] 完成"
