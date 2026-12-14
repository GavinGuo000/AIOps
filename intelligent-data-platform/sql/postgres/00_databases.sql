-- ============================================================
-- 00_databases.sql：数据库初始化（契约 §7）
-- 由 postgres 容器 /docker-entrypoint-initdb.d 按文件名顺序执行，
-- 执行上下文为 POSTGRES_DB（默认 idap）。
-- 注意：CREATE DATABASE 不能在事务块中执行，本文件逐语句执行。
-- ============================================================

-- MLflow 后端存储库（MLflow 自管表结构，禁止手工建表/复制内部表）
CREATE DATABASE mlflow;

-- Iceberg JdbcCatalog 元数据库（Iceberg 自管表结构）
CREATE DATABASE iceberg_catalog;

-- idap 平台库启用 pgvector 扩展（AI 向量存储默认实现，契约 §10）
CREATE EXTENSION IF NOT EXISTS vector;

COMMENT ON DATABASE idap IS 'IDAP 平台业务库：sys_*/de_* 由 Java 读写，ml_*/ai_* 由 Python 服务读写';
