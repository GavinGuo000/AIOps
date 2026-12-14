# platform-ingestion（数据采集 + Kafka 管理）

> 本轮交付：pom（依赖齐全）+ src 骨架 + README；业务源码由 backend-business 域代理填充，无需改 pom。

## 职责

- CDC 采集任务（de_data_task）：MySQL→Flink CDC→Kafka，全量+增量、断点恢复（Checkpoint）、start/stop/status/logs
- Kafka 管理（AdminClient）：topic CRUD、partition、consumer-group、lag、消息抽样

## 启动方式

非启动模块，由 `platform-web-api` 统一启动。

## 配置

- `KAFKA_BOOTSTRAP_SERVERS`（默认 kafka:9092）
- Flink REST：`http://${FLINK_JOBMANAGER_HOST:flink-jobmanager}:${FLINK_REST_PORT:8081}`；CDC 作业 jar 由共享卷 flink-jobs 提供
- 初始 Topic：ods.orders/ods.users/ods.products、dwd.order_detail/dwd.user_detail、dws.order_summary/dws.sales_summary（种子已登记）

## API（前缀 /api/v1）

- /ingestion/tasks CRUD、POST /{id}/start、POST /{id}/stop、GET /{id}/status、GET /{id}/logs（权限 de:ingestion:*）
- /kafka/topics（GET/POST/DELETE）、GET /kafka/topics/{name}/partitions、GET /kafka/consumer-groups、GET /kafka/lag?topic=&group=、GET /kafka/messages?topic=&limit=（权限 de:kafka:*）

## 依赖

platform-common/auth、kafka-clients 3.6.1、mysql-connector-j 8.3.0、httpclient 4.5.14。

## 测试要求

JUnit5 + Mockito + MockMvc；AdminClient/Flink REST 全部 mock，不依赖外部服务。
