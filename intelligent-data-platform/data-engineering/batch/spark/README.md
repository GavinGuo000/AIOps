# batch/spark — Spark 离线作业（Spark 3.5.1 / Scala 2.12）

## 职责
五个 Spark 作业（四个批处理 + 通用 SQL 运行器；Maven 工程，shade fat-jar），
读写 Iceberg（JdbcCatalog + MinIO），Doris 写入统一走 Stream Load（HTTP，契约 §2）：

| 作业主类 | 链路 | 说明 |
| --- | --- | --- |
| `com.idap.batch.job.OrderDailySummaryJob` | dwd.order_detail → dws.order_daily → Doris ads_order_daily | 按日+商品汇总（订单数/总额/均价/去重用户数），overwritePartitions 幂等 |
| `com.idap.batch.job.SalesFeatureJob` | dwd.order_detail → ads.sales_features + Parquet | 销售额预测特征（lag/rolling/日历），全量重算；Parquet 供 ml-platform 训练 |
| `com.idap.batch.job.HistoryBackfillJob` | 指定日期范围重算 dws + 回填 Doris 汇总/明细 | --start-date/--end-date 必填，幂等补数 |
| `com.idap.batch.job.DorisSyncJob` | 任意 Iceberg 表 → Doris | 通用同步，--columns/--where 可选 |
| `com.idap.spark.SparkSqlRunnerJob` | SQL 文件 → 逐条执行 | 通用 SQL 运行器（lakehouse 维护 CALL / 后端自定义 SQL），--sql-file + --var 模板渲染，见下文专节 |

## 版本（契约 §2 固定）
Spark 3.5.1（Scala 2.12，provided）、iceberg-spark-runtime-3.5_2.12 1.5.2、
iceberg-aws-bundle 1.5.2、jackson-databind 2.15.2（provided，Spark 发行包自带）、
maven-shade 3.5.1、JUnit 5.10.2。

## 构建与分发
```bash
# Docker 宿主机（开发机禁止构建）：
docker build -t idap/spark-jobs-init:1.0.0 data-engineering/batch/spark
# init 容器把 jar 与 SQL 模板拷贝到命名卷 spark-jobs（挂载 /opt/spark-jobs），
# SQL 模板分发到 /opt/spark-jobs/sql/maintenance/（SparkSqlRunnerJob --sql-file 使用），
# spark-master/spark-worker/backend 共享该卷（compose 由 infra 域编排）
```
本地仅做静态检查；`mvn -DskipTests package` 在 Docker 构建阶段执行。

## 作业提交方式
1. **后端 batch 模块（推荐）**：Standalone REST `http://spark-master:6066`
   `/v1/submissions/create`（appResource 指向共享卷 jar）→ `/v1/submissions/status/{id}` 查询 →
   `/v1/submissions/kill/{id}` 停止。
2. **命令行**（spark-master 容器内，jar 路径各节点经共享卷可见）：
```bash
spark-submit \
  --master spark://spark-master:7077 \
  --deploy-mode cluster \
  --class com.idap.batch.job.OrderDailySummaryJob \
  --driver-memory 1g --executor-memory 1g --num-executors 2 \
  /opt/spark-jobs/idap-spark-jobs-1.0.0.jar \
  --start-date 2026-12-01 --end-date 2026-12-14

spark-submit --master spark://spark-master:7077 --deploy-mode cluster \
  --class com.idap.batch.job.SalesFeatureJob \
  /opt/spark-jobs/idap-spark-jobs-1.0.0.jar

spark-submit --master spark://spark-master:7077 --deploy-mode cluster \
  --class com.idap.batch.job.HistoryBackfillJob \
  /opt/spark-jobs/idap-spark-jobs-1.0.0.jar \
  --start-date 2026-12-01 --end-date 2026-12-10

spark-submit --master spark://spark-master:7077 --deploy-mode cluster \
  --class com.idap.batch.job.DorisSyncJob \
  /opt/spark-jobs/idap-spark-jobs-1.0.0.jar \
  --iceberg.table dwd.order_detail --doris.table ads_order_detail --where "status >= 1"
```
3. **REST 提交示例**：
```bash
curl -X POST http://spark-master:6066/v1/submissions/create \
  -H 'Content-Type: application/json' \
  -d '{
    "action": "CreateSubmissionRequest",
    "appResource": "file:/opt/spark-jobs/idap-spark-jobs-1.0.0.jar",
    "clientSparkVersion": "3.5.1",
    "mainClass": "com.idap.batch.job.OrderDailySummaryJob",
    "appArgs": ["--skip-doris", "false"],
    "sparkProperties": {
      "spark.master": "spark://spark-master:7077",
      "spark.submit.deployMode": "cluster",
      "spark.app.name": "IDAP-OrderDailySummary",
      "spark.executor.memory": "1g",
      "spark.executor.cores": "1"
    }
  }'
# 查询：curl http://spark-master:6066/v1/submissions/status/{submissionId}
# 停止：curl -X POST http://spark-master:6066/v1/submissions/kill/{submissionId}
```

## 通用 SQL 运行器（SparkSqlRunnerJob）
主类 `com.idap.spark.SparkSqlRunnerJob`（按后端约定使用独立包名；其余作业在 `com.idap.batch.job`）。
供后端 lakehouse 维护与 scheduler 经 REST 6066 / spark-submit 提交任意 Spark SQL，
支持 Iceberg `CALL system.rewrite_data_files / expire_snapshots / remove_orphan_files`
等维护语句及 CREATE/INSERT/SELECT/SET。

- **SQL 来源**：`--sql-file` 文件系统路径（共享卷 `/opt/spark-jobs/sql/...` 或挂载路径），
  或 `classpath:` 前缀读取 jar 内置资源。三个维护模板已纳入 jar 资源
  （`src/main/resources/sql/maintenance/`，与 `lakehouse/maintenance/` 内容保持同步）；
  Dockerfile 构建时从 fat-jar 提取 sql 目录，init 容器分发到 `/opt/spark-jobs/sql/maintenance/`。
- **模板变量**：`--var KEY=VALUE` 可重复（`CATALOG` 缺省 iceberg）；
  未提供的 `${KEY}` 占位符在执行前报错（exit 2），不会带占位符执行。
- **覆盖参数**：`--catalog-uri` / `--warehouse` 为 `--iceberg.uri` / `--iceberg.warehouse` 别名；
  其余 `--iceberg.*` / `--s3.*` / `--spark.master` 与现有作业一致。
- **输出**：每条语句的序号、SQL 预览、结果预览（`--preview-rows`，默认 20 行）与耗时。
- **退出码**：**0** 全部成功；**1** 语句执行失败（fail-fast，打印失败语句序号与原因）；
  **2** 参数/文件/模板变量错误。

spark-submit 示例（小文件合并）：
```bash
spark-submit --master spark://spark-master:7077 --deploy-mode cluster \
  --class com.idap.spark.SparkSqlRunnerJob \
  /opt/spark-jobs/idap-spark-jobs-1.0.0.jar \
  --sql-file /opt/spark-jobs/sql/maintenance/01_rewrite_data_files.sql \
  --var TABLE=dwd.order_detail --var TARGET_FILE_SIZE=134217728
```
快照过期 / 孤儿文件清理（时间变量由后端按保留期计算后传入）：
```bash
spark-submit --master spark://spark-master:7077 --deploy-mode cluster \
  --class com.idap.spark.SparkSqlRunnerJob \
  /opt/spark-jobs/idap-spark-jobs-1.0.0.jar \
  --sql-file /opt/spark-jobs/sql/maintenance/02_expire_snapshots.sql \
  --var TABLE=dwd.order_detail --var OLDER_THAN="2026-12-07 00:00:00" --var RETAIN_LAST=5

spark-submit --master spark://spark-master:7077 --deploy-mode cluster \
  --class com.idap.spark.SparkSqlRunnerJob \
  /opt/spark-jobs/idap-spark-jobs-1.0.0.jar \
  --sql-file /opt/spark-jobs/sql/maintenance/03_remove_orphan_files.sql \
  --var TABLE=dwd.order_detail --var ORPHAN_OLDER_THAN="2026-12-11 00:00:00"
```
REST 提交示例（后端 lakehouse/scheduler 使用）：
```bash
curl -X POST http://spark-master:6066/v1/submissions/create \
  -H 'Content-Type: application/json' \
  -d '{
    "action": "CreateSubmissionRequest",
    "appResource": "file:/opt/spark-jobs/idap-spark-jobs-1.0.0.jar",
    "clientSparkVersion": "3.5.1",
    "mainClass": "com.idap.spark.SparkSqlRunnerJob",
    "appArgs": ["--sql-file", "/opt/spark-jobs/sql/maintenance/01_rewrite_data_files.sql",
                "--var", "TABLE=dwd.order_detail", "--var", "TARGET_FILE_SIZE=134217728"],
    "sparkProperties": {
      "spark.master": "spark://spark-master:7077",
      "spark.submit.deployMode": "cluster",
      "spark.app.name": "IDAP-SparkSqlRunner",
      "spark.executor.memory": "1g"
    }
  }'
# 查询：curl http://spark-master:6066/v1/submissions/status/{submissionId}
# driver 退出码即作业退出码（FINISHED=0 / FAILED=1或2），状态接口可查 driverState
```
说明：cluster 模式 driver 运行在 worker 节点，`--sql-file` 路径须各节点可见（共享卷满足）；
也可用 `--sql-file classpath:sql/maintenance/01_rewrite_data_files.sql` 直接读 jar 内置模板，
不依赖外部文件。自定义 SQL 文件可挂载到共享卷任意路径后传入。

## 参数（--key value；缺省取环境变量/dev 默认值）
| 参数 | 默认 | 说明 |
| --- | --- | --- |
| --start-date / --end-date | 无（HistoryBackfillJob 必填） | create_time 日期闭区间过滤 |
| --skip-doris | false | OrderDailySummaryJob 跳过 Doris 写入 |
| --feature.parquet.path | s3a://warehouse/features/sales_features | 特征 Parquet 输出路径 |
| --iceberg.table / --doris.database / --doris.table | dwd.order_detail / ads / ads_order_detail | DorisSyncJob 源/目标 |
| --columns / --where | 无 | DorisSyncJob 列裁剪/过滤表达式 |
| --doris.fe / --doris.user / --doris.password | http://doris-fe:8030 / root / 空 | Stream Load FE 地址与账号 |
| --doris.batch.size | 10000 | 单次 Stream Load 行数上限 |
| --iceberg.uri / --iceberg.warehouse / --iceberg.jdbc.user / --iceberg.jdbc.password | postgres iceberg_catalog / s3://warehouse/ | Iceberg JdbcCatalog |
| --s3.endpoint / --s3.access.key / --s3.secret.key / --s3.path.style | http://minio:9000 / minioadmin / dev 默认 / true | MinIO（S3FileIO + s3a） |
| --spark.master | 无（由 spark-submit 指定） | 本地调试可传 local[*] |
| --sql-file | 无（SparkSqlRunnerJob 必填） | SQL 文件路径或 classpath: jar 资源 |
| --var | CATALOG=iceberg | 模板变量 KEY=VALUE，可重复，后传覆盖先传 |
| --catalog-uri / --warehouse | 同 --iceberg.uri / --iceberg.warehouse | SparkSqlRunnerJob 覆盖别名 |
| --preview-rows | 20 | SparkSqlRunnerJob 结果预览行数 |

## 幂等与口径说明
- Iceberg 写入用 `overwritePartitions()`（动态分区覆盖）：重算只重写涉及的 stat_date 分区。
- Doris 目标表均为 Unique Key（merge-on-write）：重复 Stream Load 为覆盖更新；每批 label 唯一。
- 汇总口径：过滤 op='d'；stat_date=to_date(create_time)（会话时区 UTC，与流式链路一致）；
  user_count 为去重用户数；金额保留 2 位小数。
- 特征防标签泄漏：rolling 窗口 [-7,-1]/[-30,-1] 不含当日；target_amount 为当日销售额。
  SalesFeatureJob 全量重算（不做日期过滤），避免历史窗口截断。
- HistoryBackfillJob 范围内无订单的日期不产生汇总行，也不清除 Doris 该日期旧数据。

## 测试
JUnit5：本地 SparkSession（local[2]）验证聚合/特征口径与 SQL 运行器执行链路/退出码；
参数解析、Stream Load、SQL 切分/模板渲染纯逻辑测试；jar 内置维护模板验证读取→解析→渲染。
不依赖外部服务。
```bash
mvn test   # 在 Docker 构建阶段或 CI 中执行（Java 17 需 --add-opens，surefire 已配置）
```

## 与契约的偏差说明
- 编译目标 **Java 17**（契约矩阵 Java 21 适用于 Spring Boot 后端；Spark 3.5 官方支持 8/11/17，
  用 21 字节码会在 Spark 运行时失败）。构建镜像仍为 maven:3.9-eclipse-temurin 系列。
- Doris 写入采用自实现 Stream Load HTTP 客户端（java.net.http + Jackson），
  符合契约"Spark 写 Doris 用 Stream Load（HTTP）"，未引入额外连接器依赖。