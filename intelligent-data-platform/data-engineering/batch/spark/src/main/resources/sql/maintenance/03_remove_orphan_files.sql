-- ============================================================
-- Iceberg 表维护：孤儿文件清理（Spark SQL CALL，Iceberg 1.5.2）
-- 占位符：${CATALOG} ${TABLE} ${ORPHAN_OLDER_THAN}
-- 语义：删除表目录下不被任何快照引用、且早于 ORPHAN_OLDER_THAN 的文件
--       （写入失败/作业中断残留）。保留期必须大于最长作业运行时间，
--       默认 3 天，避免误删正在写入的文件。
-- ============================================================
CALL ${CATALOG}.system.remove_orphan_files(
    table => '${TABLE}',
    older_than => TIMESTAMP '${ORPHAN_OLDER_THAN}'
);
