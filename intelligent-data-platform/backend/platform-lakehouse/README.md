# platform-lakehouse（Iceberg 湖仓）

## 职责

de_iceberg_catalog / de_iceberg_table CRUD、库/表浏览、表详情
（schema/partitions/snapshots）、数据预览、湖仓查询、表维护（契约 §8/§9）。

## 启动方式

非启动模块，由 `platform-web-api` 统一启动。

## 配置

| 环境变量 | 默认 | 说明 |
| --- | --- | --- |
| MINIO_ENDPOINT | http://minio:9000 | S3FileIO 端点（Catalog 登记 s3_endpoint 优先） |
| AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY / AWS_REGION | minioadmin / … / us-east-1 | S3 凭证（不落库） |
| POSTGRES_USER / POSTGRES_PASSWORD | idap / … | JdbcCatalog（iceberg_catalog 库）凭证 |
| SPARK_MASTER_REST_URL | http://spark-master:6066 | 维护作业提交 REST |
| SPARK_MASTER_URL | spark://spark-master:7077 | spark.master 属性 |
| SPARK_JOBS_JAR | /opt/spark-jobs/idap-spark-jobs-1.0.0.jar | 共享卷 fat-jar |
| SPARK_SQL_MAINTENANCE_DIR | /opt/spark-jobs/sql/maintenance | SparkSqlRunnerJob 模板目录 |
| IDAP_LAKEHOUSE_EXPIRE_DAYS / IDAP_LAKEHOUSE_ORPHAN_DAYS | 7 / 3 | 快照过期/孤儿清理默认保留期 |

## API（前缀 /api/v1，权限 de:iceberg:*）

- `/lakehouse/catalogs` CRUD（list/create/edit/delete）
- `GET /lakehouse/catalogs/{id}/databases`、`GET /lakehouse/catalogs/{id}/tables?database=`
- `/lakehouse/tables` 登记分页/创建/更新/删除；`GET /lakehouse/tables/{id}` 详情
- `GET /lakehouse/tables/{id}/preview?limit=`（de:iceberg:query）
- `POST /lakehouse/query {catalogId,sql,limit}`（de:iceberg:query）
- `POST /lakehouse/tables/{id}/maintenance`（de:iceberg:maintenance）

## Iceberg 集成（1.5.2 API）

- **JdbcCatalog**：`IcebergCatalogFactory` 按登记信息构建
  （uri=jdbc:postgresql://postgres:5432/iceberg_catalog、warehouse=s3://warehouse/、
  io-impl=S3FileIO、s3.endpoint=MINIO_ENDPOINT、s3.path-style-access=true、凭证 AWS_*）；
  元数据（listNamespaces/listTables/schema/partitions/snapshots）全部实时 API 读取。
- **预览/查询**：`IcebergDataScanner` 用 `TableScan.taskFiles()` + `Parquet.read` +
  `GenericReader` 扫描 limit N 行（不依赖 Spark）。
- **查询约束**：`LakehouseSqlParser` 仅接受 `SELECT cols FROM ns.table [LIMIT n]`
  （复用 serving 只读校验思路：去注释/禁多语句/首关键字白名单）。
- **维护**：`SparkSqlRunnerClient` 经 Spark REST 6066 提交
  `com.idap.spark.SparkSqlRunnerJob`，`--sql-file /opt/spark-jobs/sql/maintenance/01~03_*.sql`
  + `--var TABLE=<db.table>`（COMPACT/EXPIRE_SNAPSHOTS/REMOVE_ORPHAN_FILES，
  OLDER_THAN 按保留期计算 UTC 时间串）。异步执行，返回 submissionId。

## 局限与偏差（明确声明，禁止假数据）

1. 湖仓查询为**单表投影扫描**，不支持 WHERE/JOIN/聚合——复杂分析走 Doris（serving）
   或 Spark 作业；违规 SQL 返回 40000 并提示替代路径。
2. 预览扫描**不应用删除文件**（equality delete 表行数可能偏多）、不评估残留过滤；
   仅用于小样本预览与质量抽样。
3. 表登记删除仅移除平台记录，不删除 Iceberg 数据。
4. Catalog 不可达时：浏览/详情/预览/查询返回 50300；表登记仍可保存（不同步 schema）。

## 依赖

platform-common/auth、iceberg-core/data/parquet/aws-bundle 1.5.2、postgresql 42.7.3、
hadoop-common 3.3.6（JdbcCatalog 运行期需要）。

## 测试

```bash
mvn -pl platform-lakehouse test   # 在 Docker 构建阶段或 CI 执行（开发机禁止构建）
```

覆盖：表详情组装（mock Catalog/Table/Spec/Snapshot）、查询只读约束与投影扫描参数、
维护提交 appArgs 断言（与 batch/spark/README 约定一致）、登记校验、50300/40400 降级、
控制器统一响应与权限注解。
