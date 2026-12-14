-- ============================================================
-- IDAP Iceberg Catalog（Flink SQL DDL，Iceberg 1.5.2 / Flink 1.18.1）
-- Catalog 实现：Iceberg 原生 JdbcCatalog（catalog-type=jdbc），
--   元数据存 PostgreSQL iceberg_catalog 库（由 sql/postgres/00_databases.sql 创建），
--   数据文件 Parquet 存 MinIO s3://warehouse/（S3FileIO + iceberg-aws-bundle）。
-- 注意：JdbcCatalog 是 Iceberg 官方实现，非任意 JDBC 配置；
--   uri 指向 PostgreSQL，jdbc.user/jdbc.password 为 PG 账号。
-- 使用方式（sql-client 初始化脚本）：
--   ./bin/sql-client.sh -i /path/sql/iceberg/01_catalog.sql
-- 依赖 jar（放入 flink/lib）：iceberg-flink-runtime-1.18-1.5.2、
--   iceberg-aws-bundle-1.5.2、postgresql-42.7.3、hadoop-common（或 HADOOP_CLASSPATH）
-- 密码为 dev 默认值（与 .env.example 一致），生产通过安全配置注入
-- ============================================================

CREATE CATALOG IF NOT EXISTS iceberg_catalog WITH (
    'type' = 'iceberg',
    'catalog-type' = 'jdbc',
    'uri' = 'jdbc:postgresql://postgres:5432/iceberg_catalog',
    'jdbc.user' = 'idap',
    'jdbc.password' = 'idap_dev_pwd',
    'warehouse' = 's3://warehouse/',
    'property-version' = '1',
    -- S3FileIO（MinIO）配置：path-style 必须开启
    's3.endpoint' = 'http://minio:9000',
    's3.path-style-access' = 'true',
    's3.access-key-id' = 'minioadmin',
    's3.secret-access-key' = 'minioadmin_dev_pwd'
);

USE CATALOG iceberg_catalog;

-- 分层数据库：warehouse/{ods,dwd,dim,dws,ads}
CREATE DATABASE IF NOT EXISTS ods;
CREATE DATABASE IF NOT EXISTS dwd;
CREATE DATABASE IF NOT EXISTS dim;
CREATE DATABASE IF NOT EXISTS dws;
CREATE DATABASE IF NOT EXISTS ads;
