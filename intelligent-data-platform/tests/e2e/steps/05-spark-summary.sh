#!/usr/bin/env bash
# ============================================================
# E2E 步骤 5：Spark 汇总订单（规范 14.5-5）
# 提交 OrderDailySummaryJob（client 模式，当日区间）：
#   Iceberg dwd.order_detail → dws.order_daily（overwritePartitions 幂等）
#   → Doris ads_order_daily（Stream Load）
# 校验：作业退出码 0 + dws.order_daily 行数 > 0
# ============================================================
source "$(dirname "${BASH_SOURCE[0]}")/../common.sh"

log "步骤5：Spark OrderDailySummaryJob 日汇总"

wait_url "http://localhost:6066/v1/version" 120
TODAY=$(date +%F)

docker exec spark-master spark-submit \
  --master spark://spark-master:7077 --deploy-mode client \
  --name IDAP-E2E-DailySummary \
  --driver-memory 1g --executor-memory 1g --num-executors 1 \
  --class com.idap.batch.job.OrderDailySummaryJob \
  /opt/spark-jobs/idap-spark-jobs-1.0.0.jar \
  --start-date "$TODAY" --end-date "$TODAY" \
  || die "OrderDailySummaryJob 执行失败（docker logs spark-master 查看驱动日志）"

# 真实校验：查询 dws.order_daily 行数（SparkSqlRunnerJob，共享卷 SQL 文件）
docker exec spark-master sh -c "mkdir -p /opt/spark-jobs/e2e && printf 'SELECT count(*) AS cnt FROM iceberg.dws.order_daily\n' > /opt/spark-jobs/e2e/count_dws.sql"
OUT=$(docker exec spark-master spark-submit \
  --master spark://spark-master:7077 --deploy-mode client \
  --class com.idap.spark.SparkSqlRunnerJob \
  /opt/spark-jobs/idap-spark-jobs-1.0.0.jar \
  --sql-file /opt/spark-jobs/e2e/count_dws.sql --preview-rows 1 2>&1) \
  || { echo "$OUT" | tail -30; die "dws.order_daily 计数查询失败"; }

# 预览输出中的计数必须为正整数（非 0）
echo "$OUT" | grep -Eq "\|\s*[1-9][0-9]*\s*\|.*cnt|cnt.*[1-9][0-9]*" \
  || { echo "$OUT" | tail -20; die "dws.order_daily 无汇总行（Spark 汇总未生效）"; }
log "步骤5 通过：Spark 日汇总完成"
