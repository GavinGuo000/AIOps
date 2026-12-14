# tests/e2e — 端到端链路测试（规范 14.5 / 契约 §13）

在 **Docker 宿主机**执行（代码不在开发机运行，但 e2e 面向已部署栈）。
十步链路覆盖：MySQL→CDC→Kafka→Flink→Iceberg→Spark→Doris→XGBoost→MLflow→AI 问数→RAG。

## 前置条件

```bash
make up && make init          # 全栈启动 + 初始化
bash scripts/health/check-all.sh   # 健康检查全绿
```

数据链路作业需已提交（否则步骤 2-6 失败并给出提示）：

```bash
# 1) CDC：MySQL shop → Kafka ods.*（flink-sql-gateway 容器内）
docker exec flink-sql-gateway bash -c 'cd /opt/flink && ./bin/sql-client.sh -f /opt/idap/ingestion/flink-cdc/01_mysql_cdc_to_kafka.sql'

# 2) Flink 清洗/汇总作业（jar 在共享卷 /opt/flink-jobs）
docker exec flink-jobmanager bash -c 'flink run -d -c com.idap.streaming.job.OdsToDwdJob /opt/flink-jobs/idap-flink-jobs-1.0.0.jar --kafka.bootstrap kafka:9092'
docker exec flink-jobmanager bash -c 'flink run -d -c com.idap.streaming.job.DwdToDwsJob /opt/flink-jobs/idap-flink-jobs-1.0.0.jar --kafka.bootstrap kafka:9092'

# 3) AI 依赖：启用 Ollama profile 并拉模型（或配置 OPENAI_COMPATIBLE_*）
docker compose -p idap -f infrastructure/compose/compose.ai.yml --profile ollama up -d
docker exec ollama ollama pull qwen2.5:7b && docker exec ollama ollama pull nomic-embed-text
```

## 执行

```bash
bash tests/e2e/run-e2e.sh        # 全部 10 步（失败步骤汇总后非零退出）
ONLY=6 bash tests/e2e/run-e2e.sh # 单步
FROM=7 bash tests/e2e/run-e2e.sh # 从第 7 步续跑
```

| 步骤 | 脚本 | 校验方式 |
| --- | --- | --- |
| 1 | steps/01-mysql-insert.sh | docker exec mysql 插入幂等 + 回查金额 |
| 2 | steps/02-kafka-ods.sh | kafka-console-consumer 捕获 Debezium 信封 |
| 3 | steps/03-flink-dwd.sh | dwd.order_detail 含 etl_time/金额一致；脏数据通道不应命中 |
| 4 | steps/04-iceberg-query.sh | SparkSqlRunnerJob 查询 iceberg.dwd.order_detail |
| 5 | steps/05-spark-summary.sh | OrderDailySummaryJob 退出码 + dws.order_daily 计数 |
| 6 | steps/06-doris-query.sh | mysql 协议查 ads 三表行数 |
| 7 | steps/07-ml-training-predict.sh | ml-api 数据集/训练 SUCCESS + model-serving 预测 200 |
| 8 | steps/08-mlflow-record.sh | MLflow REST 实验与 FINISHED run |
| 9 | steps/09-ai-ask-data.sh | ai-api ask-data 返回 SQL 命中 ADS 表 |
| 10 | steps/10-rag-answer.sh | 知识库→文档索引 INDEXED→RAG 答案含关键内容 |

## 说明

- 公共函数（登录 JWT、Doris/PG 查询封装）见 `common.sh`；
  变量默认值与根 `.env.example` 一致，可用环境变量覆盖（E2E_ORDER_ID 等）。
- 步骤 1-6 属数据链路，7-8 属 MLOps，9-10 属 LLMOps；
  跨域单测/集成测试位于各模块目录（见 tests/*/README.md 归属说明）。
