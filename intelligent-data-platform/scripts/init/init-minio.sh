#!/usr/bin/env bash
# ============================================================
# MinIO 建桶（可重入；compose.infra.yml 的 minio-init 已自动执行，
# 本脚本用于 minio 单独重启后补建或校验）
# 桶：warehouse / mlflow-artifacts / knowledge（契约 §7/§12）
# 用法：bash scripts/init/init-minio.sh
# ============================================================
set -euo pipefail

MINIO_URL="${MINIO_ENDPOINT:-http://minio:9000}"
ROOT_USER="${MINIO_ROOT_USER:-minioadmin}"
ROOT_PASS="${MINIO_ROOT_PASSWORD:-minioadmin_dev_pwd}"
BUCKET_WAREHOUSE="${MINIO_BUCKET_WAREHOUSE:-warehouse}"
BUCKET_MLFLOW="${MINIO_BUCKET_MLFLOW:-mlflow-artifacts}"
BUCKET_KNOWLEDGE="${MINIO_BUCKET_KNOWLEDGE:-knowledge}"
MC_IMAGE="${MC_IMAGE:-minio/mc:RELEASE.2024-05-02T14-34-17Z}"
MAX_WAIT="${MAX_WAIT:-60}"

echo "[init-minio] 等待 minio 就绪：${MINIO_URL}"
i=0
until docker run --rm --network idap-net --entrypoint sh "$MC_IMAGE" \
  -c "curl -sf http://minio:9000/minio/health/live >/dev/null" 2>/dev/null; do
  i=$((i + 1)); [ "$i" -ge "$MAX_WAIT" ] && { echo "[init-minio] 错误：minio 未就绪" >&2; exit 1; }
  sleep 5
done

# 一次性 mc 容器建桶（mb -p 幂等）
docker run --rm --network idap-net \
  -e MINIO_ROOT_USER="$ROOT_USER" -e MINIO_ROOT_PASSWORD="$ROOT_PASS" \
  -e BUCKETS="$BUCKET_WAREHOUSE $BUCKET_MLFLOW $BUCKET_KNOWLEDGE" \
  --entrypoint sh "$MC_IMAGE" -c '
    set -e
    mc alias set local http://minio:9000 "$MINIO_ROOT_USER" "$MINIO_ROOT_PASSWORD"
    for b in $BUCKETS; do mc mb -p "local/$b"; done
    mc ls local
  '
echo "[init-minio] 完成：桶 ${BUCKET_WAREHOUSE}/${BUCKET_MLFLOW}/${BUCKET_KNOWLEDGE} 就绪"
