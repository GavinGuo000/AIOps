-- ============================================================
-- IDAP 日志类表 90 天归档（契约 §7：日志表保留周期默认 90 天）
-- 覆盖：sys_operation_log / de_quality_result / ml_inference_log / ai_execution_log
-- 目标库：PostgreSQL idap（平台库）
-- 执行（Docker 宿主机）：
--   docker exec -i postgres psql -v ON_ERROR_STOP=1 -U idap -d idap \
--     < scripts/migration/archive-logs.sql
-- 定时（Ubuntu VM crontab，每月 1 日 03:00）：
--   0 3 1 * * cd /opt/idap && docker exec -i postgres psql -v ON_ERROR_STOP=1 -U idap -d idap < scripts/migration/archive-logs.sql
-- 策略：先拷贝到 *_archive 表（结构 LIKE 主表含索引），再删除主表过期行；
--       单事务执行，可重入（archive 表主键冲突时跳过该行）。
-- ============================================================

BEGIN;

-- ---------- 1. 归档表（结构与主表一致，含索引/默认值；不存在才建） ----------
CREATE TABLE IF NOT EXISTS sys_operation_log_archive (LIKE sys_operation_log INCLUDING ALL);
CREATE TABLE IF NOT EXISTS de_quality_result_archive  (LIKE de_quality_result  INCLUDING ALL);
CREATE TABLE IF NOT EXISTS ml_inference_log_archive   (LIKE ml_inference_log   INCLUDING ALL);
CREATE TABLE IF NOT EXISTS ai_execution_log_archive   (LIKE ai_execution_log   INCLUDING ALL);

COMMENT ON TABLE sys_operation_log_archive IS '操作日志归档表（>90 天，scripts/migration/archive-logs.sql）';
COMMENT ON TABLE de_quality_result_archive  IS '数据质量结果归档表（>90 天）';
COMMENT ON TABLE ml_inference_log_archive   IS '模型推理日志归档表（>90 天）';
COMMENT ON TABLE ai_execution_log_archive   IS 'AI 执行日志归档表（>90 天）';

-- ---------- 2. 迁移过期数据（90 天前；NOT EXISTS 判重保证可重入） ----------
INSERT INTO sys_operation_log_archive
SELECT s.* FROM sys_operation_log s
WHERE s.create_time < now() - interval '90 days'
  AND NOT EXISTS (SELECT 1 FROM sys_operation_log_archive a WHERE a.id = s.id);

INSERT INTO de_quality_result_archive
SELECT q.* FROM de_quality_result q
WHERE q.create_time < now() - interval '90 days'
  AND NOT EXISTS (SELECT 1 FROM de_quality_result_archive a WHERE a.id = q.id);

INSERT INTO ml_inference_log_archive
SELECT m.* FROM ml_inference_log m
WHERE m.create_time < now() - interval '90 days'
  AND NOT EXISTS (SELECT 1 FROM ml_inference_log_archive a WHERE a.id = m.id);

INSERT INTO ai_execution_log_archive
SELECT e.* FROM ai_execution_log e
WHERE e.create_time < now() - interval '90 days'
  AND NOT EXISTS (SELECT 1 FROM ai_execution_log_archive a WHERE a.id = e.id);

-- ---------- 3. 删除主表过期行（与归档条件一致，避免误删未归档数据） ----------
DELETE FROM sys_operation_log
WHERE create_time < now() - interval '90 days'
  AND EXISTS (SELECT 1 FROM sys_operation_log_archive a WHERE a.id = sys_operation_log.id);

DELETE FROM de_quality_result
WHERE create_time < now() - interval '90 days'
  AND EXISTS (SELECT 1 FROM de_quality_result_archive a WHERE a.id = de_quality_result.id);

DELETE FROM ml_inference_log
WHERE create_time < now() - interval '90 days'
  AND EXISTS (SELECT 1 FROM ml_inference_log_archive a WHERE a.id = ml_inference_log.id);

DELETE FROM ai_execution_log
WHERE create_time < now() - interval '90 days'
  AND EXISTS (SELECT 1 FROM ai_execution_log_archive a WHERE a.id = ai_execution_log.id);

COMMIT;

-- ---------- 4. 归档结果摘要 ----------
SELECT 'sys_operation_log'  AS table_name,
       (SELECT count(*) FROM sys_operation_log)  AS live_rows,
       (SELECT count(*) FROM sys_operation_log_archive)  AS archived_rows
UNION ALL
SELECT 'de_quality_result',
       (SELECT count(*) FROM de_quality_result),
       (SELECT count(*) FROM de_quality_result_archive)
UNION ALL
SELECT 'ml_inference_log',
       (SELECT count(*) FROM ml_inference_log),
       (SELECT count(*) FROM ml_inference_log_archive)
UNION ALL
SELECT 'ai_execution_log',
       (SELECT count(*) FROM ai_execution_log),
       (SELECT count(*) FROM ai_execution_log_archive);

-- 说明：归档表本身可再按分区/对象存储策略冷备（如 pg_dump 到 MinIO），
-- 本脚本不自动删除归档数据，需 DBA 按合规要求处理。
