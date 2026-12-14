-- ============================================================
-- Iceberg 表维护：快照过期清理（Spark SQL CALL，Iceberg 1.5.2）
-- 占位符：${CATALOG} ${TABLE} ${OLDER_THAN} ${RETAIN_LAST}
-- 语义：清理早于 OLDER_THAN 的快照，但至少保留最近 RETAIN_LAST 个；
--       过期后 Time Travel 仅能访问保留窗口内的版本（默认保留 7 天）。
-- ============================================================
CALL ${CATALOG}.system.expire_snapshots(
    table => '${TABLE}',
    older_than => TIMESTAMP '${OLDER_THAN}',
    retain_last => ${RETAIN_LAST}
);
