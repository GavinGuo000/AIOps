#!/usr/bin/env bash
# ============================================================
# IDAP 一键初始化（make init；可重入）
# 顺序：postgres 就绪/校验 → minio 桶 → kafka topic → doris 建表 → 血缘种子
# 依赖：docker（宿主机执行，契约 §13：e2e/init 在 Docker 宿主机运行）
# 用法：bash scripts/init/init-all.sh
# ============================================================
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT"
SCRIPTS="$ROOT/scripts/init"
MAX_WAIT="${MAX_WAIT:-120}"

echo "==================== 1/5 等待 PostgreSQL 并校验 ===================="
# 库表由首次 initdb 自动执行；此脚本等待 + 补执行 + 校验
bash "$SCRIPTS/init-postgres.sh"

echo "==================== 2/5 MinIO 建桶 ===================="
bash "$SCRIPTS/init-minio.sh"

echo "==================== 3/5 Kafka 创建 Topic ===================="
echo "[init-all] 等待 kafka 就绪..."
i=0
until docker exec kafka /opt/kafka/bin/kafka-broker-api-versions.sh --bootstrap-server localhost:9092 >/dev/null 2>&1; do
  i=$((i + 1)); [ "$i" -ge "$MAX_WAIT" ] && { echo "[init-all] 错误：kafka 未就绪（make kafka-up）" >&2; exit 1; }
  sleep 5
done
# 直接管道执行模块内脚本（容器内 BOOTSTRAP=kafka:9092，--create --if-not-exists 幂等）
docker exec -i -e BOOTSTRAP_SERVERS=kafka:9092 kafka bash -s < "$ROOT/data-engineering/ingestion/kafka/init-topics.sh"
echo "[init-all] Kafka topic 就绪"

echo "==================== 4/5 Doris 建表 ===================="
if docker ps --format '{{.Names}}' | grep -q '^doris-init$' && \
   docker inspect -f '{{.State.Status}}' doris-init 2>/dev/null | grep -q exited && \
   [ "$(docker inspect -f '{{.State.ExitCode}}' doris-init 2>/dev/null || echo 1)" = "0" ]; then
  echo "[init-all] doris-init 容器已成功执行，跳过宿主机重放"
else
  # 容器方式补执行（无需宿主机 mysql 客户端）
  docker run --rm --network idap-net -v "$ROOT/sql/doris:/sql/doris:ro" \
    -e DORIS_FE_HOST=doris-fe -e DORIS_QUERY_PORT=9030 \
    -e DORIS_USER="${DORIS_USER:-root}" -e DORIS_PASSWORD="${DORIS_PASSWORD:-}" \
    idap/doris-init:1.0.0
fi

echo "==================== 5/5 血缘种子 ===================="
# init-postgres.sh 已写入 lineage-seed；此处二次校验条数
CNT=$(docker exec postgres psql -U "${POSTGRES_USER:-idap}" -d "${POSTGRES_DB:-idap}" -tAc \
  "SELECT count(*) FROM de_lineage WHERE deleted=0" 2>/dev/null || echo 0)
if [ "${CNT:-0}" -lt 21 ]; then
  echo "[init-all] 血缘边不足（${CNT}），重新执行 lineage-seed.sql"
  bash "$SCRIPTS/init-postgres.sh"
else
  echo "[init-all] 血缘边 ${CNT} 条，就绪"
fi

echo "==================== 初始化完成 ===================="
echo "下一步：bash scripts/health/check-all.sh 检查全部服务健康"
echo "CDC 采集链路启动（可选）：docker exec flink-sql-gateway bash -c 'cd /opt/flink && ./bin/sql-client.sh -f /opt/idap/ingestion/flink-cdc/01_mysql_cdc_to_kafka.sql'"
echo "Flink 清洗/汇总作业提交：见 data-engineering/streaming/flink-jobs/README.md"
