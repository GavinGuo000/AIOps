# data-engineering — 数据工程域

IDAP 数据链路的全部数据侧代码：采集 → 实时计算 → 湖仓 → 离线批处理 → 服务 → 治理。
版本/端口/账号严格遵守 `docs/development/engineering-contracts.md`；
**开发机只写代码与静态检查，禁止安装依赖/构建/启动服务**（构建在 Docker 宿主机进行）。

## 端到端链路

```
MySQL shop(orders/users/products)
  │  ingestion/flink-cdc（Flink CDC 3.0.1，exactly-once → Kafka）
  ▼
Kafka ods.*（ingestion/kafka/init-topics.sh 建 8 topic）
  │  streaming/flink-jobs OdsToDwdJob（DataStream）
  │  └ 等价 SQL 变体：streaming/flink-sql/01
  ▼
Iceberg dwd.order_detail（主键 upsert）+ Kafka dwd.order_detail
  │  脏数据双通道：Kafka + Iceberg dwd.order_detail_dirty（不得无条件丢弃）
  ├─ DwdToDwsJob：1分钟窗口 → Kafka dws.sales_summary / dws.order_summary
  │                └→ Doris ads.ads_product_sales（按日累计 JDBC upsert）
  ├─ QualityCheckJob：记录级质量检查 → 脏数据通道 + metrics（ERROR 阻断可配）
  │
  │  batch/spark（Spark 3.5.1 + Iceberg 1.5.2）
  ├─ OrderDailySummaryJob → Iceberg dws.order_daily → Doris ads.ads_order_daily（Stream Load）
  ├─ SalesFeatureJob → Iceberg ads.sales_features + Parquet（ml-platform 训练）
  ├─ HistoryBackfillJob / DorisSyncJob（补数/通用同步）
  ├─ SparkSqlRunnerJob（通用 SQL 运行器：lakehouse 维护 CALL / 后端自定义 SQL）
  ▼
Doris ads.*（serving/doris：查询 9030 / Stream Load 8030）
  └─ ml model-serving 预测 → ads.ads_sales_forecast

governance：质量规则检查 / 元数据采集 / 血缘 → PG de_*（backend governance API）
contracts：orders / dwd-event / dws-summary JSON Schema（跨域数据契约）
```

## 模块一览

| 目录 | 内容 | 运行/提交方式 |
| --- | --- | --- |
| ingestion/flink-cdc | MySQL→Kafka CDC SQL（orders/users/products） | sql-client 执行 SQL（见目录 README） |
| ingestion/kafka | 8 topic 初始化脚本 | kafka 容器内执行 init-topics.sh |
| streaming/flink-jobs | 3 个 DataStream 作业（Maven fat-jar） | Flink REST 8081 / flink run（共享卷 flink-jobs） |
| streaming/flink-sql | 上述作业的 SQL 等价变体 | sql-client / REST 提交 |
| lakehouse | Iceberg catalog 配置 + 维护（compaction/快照过期/孤儿清理） | spark-sql / SparkSqlRunnerJob 提交维护模板 |
| batch/spark | 5 个 Spark 作业（4 批处理 + 通用 SQL 运行器，Maven fat-jar） | spark-submit / Standalone REST 6066（共享卷 spark-jobs） |
| serving/doris | Stream Load 示例 + 样例数据 + 常用查询 | curl / mysql CLI |
| governance | quality（规则+脚本）/ metadata（采集）/ lineage（血缘种子） | python3 脚本 / psql（scheduler 触发） |
| contracts | 3 份 JSON Schema（draft 2020-12） | 消费方校验 |

配套 DDL（本域归属）：`sql/mysql/01_shop.sql`（源库）、`sql/doris/01_ads.sql`（ADS 四表）、
`sql/iceberg/01~06`（catalog + ods/dwd/dim/dws/ads 分层建表）。

## 作业提交方式汇总
- **Flink**：后端 streaming 模块经 REST `http://flink-jobmanager:8081`
  `/jars/upload` → `/jars/{id}/run`；或 jobmanager 容器内 `flink run -d -c <主类> /opt/flink-jobs/idap-flink-jobs-1.0.0.jar`。
- **Spark**：后端 batch 模块经 Standalone REST `http://spark-master:6066` `/v1/submissions/create`；
  或 `spark-submit --master spark://spark-master:7077 --deploy-mode cluster --class <主类> /opt/spark-jobs/idap-spark-jobs-1.0.0.jar`。
- **通用 Spark SQL**：后端 lakehouse 维护 / scheduler 经 REST 6066 提交 `com.idap.spark.SparkSqlRunnerJob`，
  `--sql-file /opt/spark-jobs/sql/maintenance/*.sql --var TABLE=...`（模板亦内置 jar，可用 `classpath:` 前缀）；
  退出码 0 成功 / 1 语句失败 / 2 参数错误，详见 batch/spark/README.md。
- **jar 分发**：两个 Maven 工程各带多阶段 Dockerfile（maven:3.9-eclipse-temurin-17 构建 → alpine init 镜像），
  init 容器把 jar 拷贝到命名卷 flink-jobs / spark-jobs（Spark 工程另分发 SQL 模板目录到 spark-jobs 卷 sql/，
  compose 由 infra 域编排）。
- **SQL 作业**：Flink sql-client（`-i sql/iceberg/01_catalog.sql` 初始化 catalog）；
  Spark 维护 SQL 经 spark-sql（lakehouse/catalog/spark-catalog.properties）或 SparkSqlRunnerJob 作业提交。

## 关键口径
- 时间：事件时间按 UTC 解释；乱序 Watermark 10s；窗口 1 分钟滚动。
- 幂等：Iceberg 主键 upsert（equality delete）/ overwritePartitions；Doris Unique Key 覆盖；
  Kafka 发布 AT_LEAST_ONCE + checkpoint EXACTLY_ONCE，最终结果精确一次由幂等写保证。
- 脏数据：Kafka + Iceberg 双通道完整留存，ERROR 阻断策略 route-dirty（记录级）/ fail-job（链路级）。
- 特征防标签泄漏：rolling 窗口 [-7,-1]/[-30,-1] 不含当日；target_amount 为当日销售额。

## 与契约的偏差汇总（详见各模块 README）
1. 两个 Maven 工程编译目标 **Java 17**（Flink 1.18 / Spark 3.5 运行时不支持 Java 21 字节码；
   契约 Java 21 适用于 Spring Boot 后端）。
2. flink-jobs 引入 **hadoop-common 3.3.6**（Iceberg Flink CatalogLoader 运行时必需，矩阵未列）。
3. governance 引入 **PyYAML 6.0.1**（rules.yaml 解析必需，矩阵未列）。
4. flink-sql 变体：窗口时间为 ISO 字符串（DataStream 为 epoch 毫秒）、脏数据位点 -1、
   质量阻断仅 route-dirty（SQL 无法 fail-job 记录级路由）。
5. Doris 写入：DataStream 用 JDBC（flink-doris-connector 替代方案，契约允许）；
   flink-sql 用 flink-doris-connector-1.18 1.6.1；Spark 用自实现 Stream Load HTTP 客户端。