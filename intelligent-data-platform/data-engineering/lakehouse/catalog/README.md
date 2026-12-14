# lakehouse/catalog — Iceberg Catalog 配置说明

## 统一 Catalog（全组件共用）
- 实现：Iceberg **1.5.2 原生 JdbcCatalog**（`catalog-type=jdbc` / `catalog-impl=org.apache.iceberg.jdbc.JdbcCatalog`）
- 元数据：PostgreSQL `iceberg_catalog` 库（`jdbc:postgresql://postgres:5432/iceberg_catalog`，
  由 sql/postgres/00_databases.sql 创建，表由 JdbcCatalog 自管，勿手工建表）
- 数据：MinIO `s3://warehouse/`，Parquet 格式，S3FileIO（iceberg-aws-bundle）
- 分层：`warehouse/{ods,dwd,dim,dws,ads}`

## Flink（sql-client / DataStream 作业）
SQL DDL 见 `sql/iceberg/01_catalog.sql`；DataStream 作业通过
`CatalogLoader.jdbc("iceberg_catalog", props, hadoopConf)` 加载（IcebergUtil），关键属性：

```
uri=jdbc:postgresql://postgres:5432/iceberg_catalog
jdbc.user=idap
jdbc.password=<POSTGRES_PASSWORD>
warehouse=s3://warehouse/
s3.endpoint=http://minio:9000
s3.path-style-access=true
s3.access-key-id=<AWS_ACCESS_KEY_ID>
s3.secret-access-key=<AWS_SECRET_ACCESS_KEY>
```

## Spark（spark-submit / spark-sql）
`spark-catalog.properties` 为 --conf 片段（也可逐行转为 spark-defaults.conf）：

```bash
spark-sql --properties-file spark-catalog.properties \
  -e "SELECT * FROM iceberg.dwd.order_detail LIMIT 10"
```

注意：
- `spark.sql.extensions=org.apache.iceberg.spark.extensions.IcebergSparkSessionExtensions`
  提供 CALL 存储过程（维护脚本依赖）。
- Spark 3.5.1 发行包自带 Hadoop 3.3.4 客户端类，无需额外 hadoop 依赖；
  S3 访问由 iceberg-aws-bundle 提供（作业 fat-jar 已包含）。

## Java 后端（backend lakehouse 模块）
iceberg-core JdbcCatalog，属性同上（契约 §8）；元数据/快照/分区用 Iceberg API，
数据预览用 iceberg-data + parquet 扫描（limit）。

## 密钥说明
以上 dev 默认值与根 `.env.example` 一致；生产通过环境变量/安全配置注入，禁止硬编码真实密钥。
