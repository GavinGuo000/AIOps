-- ============================================================
-- Iceberg 表维护：小文件合并（Spark SQL CALL，Iceberg 1.5.2）
-- 占位符由 run-maintenance.sh 替换：${CATALOG} ${TABLE} ${TARGET_FILE_SIZE}
-- 手动执行示例：
--   spark-sql --properties-file ../catalog/spark-catalog.properties -e "
--     CALL iceberg.system.rewrite_data_files(
--       table => 'dwd.order_detail',
--       options => map('target-file-size-bytes','134217728'))"
-- ============================================================
CALL ${CATALOG}.system.rewrite_data_files(
    table => '${TABLE}',
    options => map('target-file-size-bytes', '${TARGET_FILE_SIZE}')
);
