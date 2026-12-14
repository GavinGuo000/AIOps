# streaming/flink-jobs — Flink 实时作业（DataStream）

## 职责
三个 Flink 1.18.1 DataStream 作业（Maven 工程，shade fat-jar）：

| 作业主类 | 链路 | 说明 |
| --- | --- | --- |
| `com.idap.streaming.job.OdsToDwdJob` | ods.orders → dwd | 解析 Debezium JSON（c/u/d/r）、清洗/类型转换；正常数据 upsert 写 Iceberg `dwd.order_detail`（equality delete）+ 发布 Kafka `dwd.order_detail`；脏数据侧输出写 Kafka+Iceberg `dwd.order_detail_dirty` |
| `com.idap.streaming.job.DwdToDwsJob` | dwd → dws/Doris | event-time + Watermark（乱序 10s），1 分钟滚动窗口按 product_id+user_id 聚合；发布 `dws.sales_summary`；分钟结果按日累计 JDBC upsert 写 Doris `ads_product_sales`；用户日累计发布 `dws.order_summary` |
| `com.idap.streaming.job.QualityCheckJob` | dwd → 质量 | 空值/主键/金额/时间检查；异常写脏数据通道；每规则 pass/fail Flink metrics；ERROR 阻断策略可配置 |

## 版本（契约 §2 固定）
Flink 1.18.1（provided）、flink-sql-connector-kafka 3.1.0-1.18、flink-connector-jdbc 3.1.2-1.18、
iceberg-flink-runtime-1.18 1.5.2、iceberg-aws-bundle 1.5.2、mysql-connector-j 8.3.0、
postgresql 42.7.3、maven-shade 3.5.1。

## 构建与分发
```bash
# Docker 宿主机（开发机禁止构建）：
docker build -t idap/flink-jobs-init:1.0.0 data-engineering/streaming/flink-jobs
# init 容器把 jar 拷贝到命名卷 flink-jobs（挂载 /opt/flink-jobs），
# jobmanager/taskmanager/backend 共享该卷（compose 由 infra 域编排）
```
本地仅做静态检查；`mvn -DskipTests package` 在 Docker 构建阶段执行。

## 作业提交方式
1. **后端 streaming 模块（推荐）**：REST `http://flink-jobmanager:8081`
   `/jars/upload`（从共享卷读取 jar）→ `/jars/{id}/run`（entry-class 指定主类，program-args 传参数）。
2. **命令行**（jobmanager 容器内）：
```bash
flink run -d -c com.idap.streaming.job.OdsToDwdJob /opt/flink-jobs/idap-flink-jobs-1.0.0.jar \
  --kafka.bootstrap kafka:9092 --checkpoint.interval.ms 30000
flink run -d -c com.idap.streaming.job.DwdToDwsJob /opt/flink-jobs/idap-flink-jobs-1.0.0.jar \
  --kafka.bootstrap kafka:9092 --doris.url "jdbc:mysql://doris-fe:9030/ads?useServerPrepStmts=false"
flink run -d -c com.idap.streaming.job.QualityCheckJob /opt/flink-jobs/idap-flink-jobs-1.0.0.jar \
  --quality.error-policy route-dirty
```

## 参数（--key value；缺省取环境变量/dev 默认值）
| 参数 | 默认 | 说明 |
| --- | --- | --- |
| --kafka.bootstrap | kafka:9092 | Kafka 地址 |
| --group.id | 各作业独立 group | 消费组 |
| --checkpoint.interval.ms | 30000 | checkpoint 间隔（EXACTLY_ONCE） |
| --checkpoint.dir | file:///tmp/flink-checkpoints | checkpoint 存储（生产建议共享存储） |
| --parallelism | 1 | 并行度 |
| --doris.url / --doris.user / --doris.password | jdbc:mysql://doris-fe:9030/ads / root / 空 | Doris JDBC |
| --iceberg.uri / --iceberg.warehouse / --iceberg.jdbc.user / --iceberg.jdbc.password | postgres iceberg_catalog / s3://warehouse/ | Iceberg JdbcCatalog |
| --s3.endpoint / --s3.access.key / --s3.secret.key / --s3.path.style | http://minio:9000 / minioadmin / dev 默认 / true | MinIO S3FileIO |
| --quality.error-policy | route-dirty | ERROR 阻断策略：route-dirty / fail-job |

## 交付语义（边界说明）
- Source/Sink 均 AT_LEAST_ONCE（Kafka）+ checkpoint EXACTLY_ONCE：故障恢复可能重发少量事件；
  **最终结果精确一次**由幂等写保证：Iceberg 主键 upsert（equality delete）、Doris Unique Key 覆盖。
- ODS 采集链路（flink-cdc SQL）为 Kafka 事务 exactly-once，见 `ingestion/flink-cdc/README.md`。
- 脏数据在任何策略下都完整留存（Kafka + Iceberg 双通道），**不得无条件丢弃**：
  - `route-dirty`：ERROR 记录级阻断（不下发下游）+ 脏数据留存，可回放修复；
  - `fail-job`：ERROR 使作业失败，checkpoint 停止推进，链路级阻断，人工修复后从 checkpoint/savepoint 恢复。
- DELETE（op=d）：Iceberg 物理删除（RowKind.DELETE → equality delete）；Kafka DWD 发布 op=d 事件；
  DwdToDwsJob 聚合时过滤 op=d。

## 测试
JUnit5 纯逻辑测试（不依赖外部服务）：信封解析、清洗/脏数据判定、窗口聚合、质量规则、时间解析。
```bash
mvn test   # 在 Docker 构建阶段或 CI 中执行
```

## 与契约的偏差说明
- 编译目标 **Java 17**（契约矩阵 Java 21 适用于 Spring Boot 后端；Flink 1.18 官方支持 8/11/17，
  用 21 字节码会在 Flink 运行时失败）。构建镜像仍为 maven:3.9-eclipse-temurin 系列。
- 引入 `hadoop-common 3.3.6`（契约矩阵未列）：Iceberg Flink 集成（CatalogLoader/JdbcCatalog）
  运行时必需 Hadoop Configuration 类；与 Iceberg 1.5.2 兼容。
- Doris 写入采用 JDBC（契约允许 flink-doris-connector 不可用时以 JDBC/Stream Load 替代）。
