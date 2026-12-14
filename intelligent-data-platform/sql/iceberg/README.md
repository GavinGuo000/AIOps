# sql/iceberg — Iceberg 湖仓分层建表（Flink SQL DDL）

## 职责
基于 Iceberg 1.5.2 原生 **JdbcCatalog**（元数据存 PostgreSQL `iceberg_catalog` 库，
数据 Parquet 存 MinIO `s3://warehouse/`）创建分层库表：

| 文件 | 内容 |
| --- | --- |
| 01_catalog.sql | CREATE CATALOG iceberg_catalog（jdbc + S3FileIO/MinIO）+ ods/dwd/dim/dws/ads 库 |
| 02_ods.sql | ods.orders / ods.users / ods.products（贴源归档，append） |
| 03_dwd.sql | **dwd.order_detail（主键 order_id upsert，equality delete）**、**dwd.order_detail_dirty（脏数据表）**、dwd.user_detail |
| 04_dim.sql | dim.product / dim.user（主键 upsert 维表） |
| 05_dws.sql | dws.order_daily（按 stat_date 分区，Spark overwritePartitions 幂等重算） |
| 06_ads.sql | ads.sales_features（销售额预测特征，按 stat_date 分区） |

## 执行方式
在 flink-jobmanager 容器内用 sql-client 依次执行（01 作为初始化脚本）：

```bash
./bin/sql-client.sh -i /opt/flink-jobs/sql/01_catalog.sql \
  -f /opt/flink-jobs/sql/03_dwd.sql
```

依赖 jar（放入 `flink/lib/`，版本按契约 §2 固定）：
- iceberg-flink-runtime-1.18-1.5.2.jar
- iceberg-aws-bundle-1.5.2.jar（S3FileIO 必需）
- postgresql-42.7.3.jar（JdbcCatalog 驱动）
- hadoop-common（或导出 HADOOP_CLASSPATH；Iceberg Flink 集成需要 Hadoop Configuration 类）

## 关键设计说明
- **JdbcCatalog 是 Iceberg 官方实现**（`catalog-type=jdbc`），uri 指向 PostgreSQL；
  不是"任意 PostgreSQL JDBC 配置都等于 JDBC Catalog"。
- dwd.order_detail 开启 `write.upsert.enabled=true` + `format-version=2`，
  Flink 按 order_id 生成 equality delete 实现 upsert；**不分区**以规避
  "upsert 表分区字段必须包含在 equality fields" 的约束（示例数据量下无性能问题）。
- 脏数据双通道留存：Kafka `dwd.order_detail_dirty` + Iceberg `dwd.order_detail_dirty`，
  不得无条件丢弃。
- Spark 侧使用同一 Catalog（配置见 `data-engineering/lakehouse/catalog/README.md`），
  表结构由本目录 DDL 统一创建，Spark 作业只读写不建表。
- 密码为 dev 默认值（与 .env.example 一致），生产通过安全配置注入。
