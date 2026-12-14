# governance/metadata — 元数据采集

## 职责
采集 MySQL shop / Doris ads / Iceberg（ods/dwd/dim/dws/ads）的库表字段元数据，
写入 PG `de_metadata`（表结构见 `sql/postgres/02_data_engineering.sql`，
后端 /governance/metadata 可查）。

## 采集方式
| 来源 | 方式 | 内容 |
| --- | --- | --- |
| MYSQL | mysql CLI 查 information_schema.COLUMNS | 字段名/类型/可空/注释/序号/主键 |
| DORIS | mysql CLI 查 FE 9030 information_schema.COLUMNS | 同上（Unique Key 首列 COLUMN_KEY=UNI 记为主键） |
| ICEBERG | spark-sql（JdbcCatalog+MinIO）SHOW TABLES + DESCRIBE TABLE | 字段名/类型/注释/序号 |

Iceberg 采集为两阶段单会话批量执行（SELECT 标记行归属解析），减少 JVM 启动次数；
DESCRIBE 不提供主键/可空信息，主键以 `de_iceberg_table.primary_keys` 登记为准。

## 运行方式（运行环境容器内，开发机禁止安装依赖/执行）
```bash
pip install psycopg2-binary==2.9.9     # 与 quality/requirements.txt 一致
python3 collect_metadata.py            # 全部来源
python3 collect_metadata.py --sources mysql,doris
python3 collect_metadata.py --dry-run  # 仅打印，不落库
```
依赖客户端：`mysql`、`spark-sql`（Spark 3.5.1 发行包）。建议由后端 scheduler 每日触发。

## 同步策略
按 (source_type, database_name, table_name) **全量刷新**（事务内先删后插），
`synced_time` 记录采集时间；单来源失败降级跳过（stderr 告警），不影响其他来源。
`datasource_id`/`catalog_id` 留空，由后端平台登记关联。

## 配置
环境变量缺省为 dev 默认值（与 .env.example 一致）：POSTGRES_*、MYSQL_HOST/MYSQL_PORT/
MYSQL_SHOP_DB/MYSQL_SHOP_USER/MYSQL_SHOP_PASSWORD、DORIS_FE_HOST/DORIS_QUERY_PORT/DORIS_USER/
DORIS_PASSWORD、ICEBERG_WAREHOUSE/MINIO_ENDPOINT/MINIO_ROOT_USER/MINIO_ROOT_PASSWORD、
SPARK_MASTER（默认 local[2]）。