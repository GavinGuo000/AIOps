#!/usr/bin/env bash
# ============================================================
# E2E 步骤 4：Iceberg 保存订单（规范 14.5-4）
# 经 SparkSqlRunnerJob（client 模式，共享卷 jar）查询
#   iceberg.dwd.order_detail 中该订单存在（Iceberg JdbcCatalog + MinIO）
# 前置：make spark-up、spark-jobs 卷已分发 jar、OdsToDwdJob 运行过
# ============================================================
source "$(dirname "${BASH_SOURCE[0]}")/../common.sh"

log "步骤4：Spark 查询 Iceberg dwd.order_detail"

wait_url "http://localhost:6066/v1/version" 120

# SQL 写入共享卷（master/worker 均可见）
docker exec spark-master sh -c "mkdir -p /opt/spark-jobs/e2e && printf 'SELECT order_id, amount FROM iceberg.dwd.order_detail WHERE order_id = ${E2E_ORDER_ID}\n' > /opt/spark-jobs/e2e/check_order.sql"

OUT=$(docker exec spark-master spark-submit \
  --master spark://spark-master:7077 --deploy-mode client \
  --class com.idap.spark.SparkSqlRunnerJob \
  /opt/spark-jobs/idap-spark-jobs-1.0.0.jar \
  --sql-file /opt/spark-jobs/e2e/check_order.sql --preview-rows 5 2>&1) \
  || { echo "$OUT" | tail -30; die "SparkSqlRunnerJob 执行失败（Iceberg 查询不可用）"; }

echo "$OUT" | grep -q "${E2E_ORDER_ID}" \
  || { echo "$OUT" | tail -30; die "Iceberg dwd.order_detail 查询结果不含订单 ${E2E_ORDER_ID}（Flink 入湖未完成）"; }
log "步骤4 通过：Iceberg 已保存订单 ${E2E_ORDER_ID}"
