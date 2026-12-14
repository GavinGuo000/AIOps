#!/usr/bin/env bash
# ============================================================
# IDAP Iceberg 表维护运行器（Spark SQL CALL）
# 对每张表依次执行：小文件合并 -> 快照过期 -> 孤儿文件清理
# 用法（Docker 宿主机或 spark 容器内，需可访问 spark-sql）：
#   bash run-maintenance.sh
#   TABLES="dwd.order_detail" RETENTION_DAYS=7 bash run-maintenance.sh
# 环境变量：
#   TABLES             默认 "dwd.order_detail dwd.order_detail_dirty dws.order_daily ads.sales_features"
#   CATALOG            默认 iceberg
#   RETENTION_DAYS     快照保留天数，默认 7
#   RETAIN_LAST        最少保留快照数，默认 5
#   ORPHAN_RETENTION_DAYS 孤儿文件保留天数，默认 3
#   TARGET_FILE_SIZE   合并目标文件大小（字节），默认 134217728（128MB）
#   SPARK_SQL_BIN      默认 spark-sql
#   SPARK_MASTER       默认 local[*]（容器内可设 spark://spark-master:7077）
#   PG_HOST/PG_PORT/ICEBERG_CATALOG_DB/POSTGRES_USER/POSTGRES_PASSWORD
#   MINIO_ENDPOINT/AWS_ACCESS_KEY_ID/AWS_SECRET_ACCESS_KEY/ICEBERG_WAREHOUSE
# ============================================================
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

TABLES="${TABLES:-dwd.order_detail dwd.order_detail_dirty dws.order_daily ads.sales_features}"
CATALOG="${CATALOG:-iceberg}"
RETENTION_DAYS="${RETENTION_DAYS:-7}"
RETAIN_LAST="${RETAIN_LAST:-5}"
ORPHAN_RETENTION_DAYS="${ORPHAN_RETENTION_DAYS:-3}"
TARGET_FILE_SIZE="${TARGET_FILE_SIZE:-134217728}"
SPARK_SQL_BIN="${SPARK_SQL_BIN:-spark-sql}"
SPARK_MASTER="${SPARK_MASTER:-local[*]}"

PG_HOST="${PG_HOST:-postgres}"
PG_PORT="${PG_PORT:-5432}"
ICEBERG_CATALOG_DB="${ICEBERG_CATALOG_DB:-iceberg_catalog}"
POSTGRES_USER="${POSTGRES_USER:-idap}"
POSTGRES_PASSWORD="${POSTGRES_PASSWORD:-idap_dev_pwd}"
MINIO_ENDPOINT="${MINIO_ENDPOINT:-http://minio:9000}"
AWS_ACCESS_KEY_ID="${AWS_ACCESS_KEY_ID:-minioadmin}"
AWS_SECRET_ACCESS_KEY="${AWS_SECRET_ACCESS_KEY:-minioadmin_dev_pwd}"
ICEBERG_WAREHOUSE="${ICEBERG_WAREHOUSE:-s3://warehouse/}"

# 计算截止时间（兼容 GNU date 与 BSD/macOS date）
if date -u -d "-${RETENTION_DAYS} days" '+%Y-%m-%d %H:%M:%S' >/dev/null 2>&1; then
  OLDER_THAN="$(date -u -d "-${RETENTION_DAYS} days" '+%Y-%m-%d %H:%M:%S')"
  ORPHAN_OLDER_THAN="$(date -u -d "-${ORPHAN_RETENTION_DAYS} days" '+%Y-%m-%d %H:%M:%S')"
else
  OLDER_THAN="$(date -u -v-"${RETENTION_DAYS}"d '+%Y-%m-%d %H:%M:%S')"
  ORPHAN_OLDER_THAN="$(date -u -v-"${ORPHAN_RETENTION_DAYS}"d '+%Y-%m-%d %H:%M:%S')"
fi

# Catalog 配置（与 lakehouse/catalog/spark-catalog.properties 一致）
CONF_ARGS=(
  --master "${SPARK_MASTER}"
  --conf "spark.sql.extensions=org.apache.iceberg.spark.extensions.IcebergSparkSessionExtensions"
  --conf "spark.sql.catalog.${CATALOG}=org.apache.iceberg.spark.SparkCatalog"
  --conf "spark.sql.catalog.${CATALOG}.catalog-impl=org.apache.iceberg.jdbc.JdbcCatalog"
  --conf "spark.sql.catalog.${CATALOG}.uri=jdbc:postgresql://${PG_HOST}:${PG_PORT}/${ICEBERG_CATALOG_DB}"
  --conf "spark.sql.catalog.${CATALOG}.jdbc.user=${POSTGRES_USER}"
  --conf "spark.sql.catalog.${CATALOG}.jdbc.password=${POSTGRES_PASSWORD}"
  --conf "spark.sql.catalog.${CATALOG}.warehouse=${ICEBERG_WAREHOUSE}"
  --conf "spark.sql.catalog.${CATALOG}.io-impl=org.apache.iceberg.aws.s3.S3FileIO"
  --conf "spark.sql.catalog.${CATALOG}.s3.endpoint=${MINIO_ENDPOINT}"
  --conf "spark.sql.catalog.${CATALOG}.s3.path-style-access=true"
  --conf "spark.sql.catalog.${CATALOG}.s3.access-key-id=${AWS_ACCESS_KEY_ID}"
  --conf "spark.sql.catalog.${CATALOG}.s3.secret-access-key=${AWS_SECRET_ACCESS_KEY}"
)

render() {
  # 替换模板占位符
  sed -e "s|\${CATALOG}|${CATALOG}|g" \
      -e "s|\${TABLE}|${1}|g" \
      -e "s|\${TARGET_FILE_SIZE}|${TARGET_FILE_SIZE}|g" \
      -e "s|\${OLDER_THAN}|${OLDER_THAN}|g" \
      -e "s|\${RETAIN_LAST}|${RETAIN_LAST}|g" \
      -e "s|\${ORPHAN_OLDER_THAN}|${ORPHAN_OLDER_THAN}|g" \
      "$2"
}

echo "[maintenance] 快照截止: ${OLDER_THAN}（保留 ${RETENTION_DAYS} 天 / 至少 ${RETAIN_LAST} 个）"
echo "[maintenance] 孤儿文件截止: ${ORPHAN_OLDER_THAN}"

for table in ${TABLES}; do
  echo "[maintenance] ==== 表 ${table} ===="
  for tpl in 01_rewrite_data_files.sql 02_expire_snapshots.sql 03_remove_orphan_files.sql; do
    sql="$(render "${table}" "${SCRIPT_DIR}/${tpl}")"
    echo "[maintenance] 执行 ${tpl}"
    "${SPARK_SQL_BIN}" "${CONF_ARGS[@]}" -e "${sql}"
  done
done

echo "[maintenance] 全部完成"
