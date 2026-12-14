# platform-batch（Spark 离线计算）

## 职责

de_spark_job CRUD、作业提交/停止/状态/日志（契约 §8/§9）。
作业 jar 由 data-engineering 域构建并经共享卷 spark-jobs 分发（backend 挂载同路径）。

## 启动方式

非启动模块，由 `platform-web-api` 统一启动。

## 配置

| 环境变量 | 默认 | 说明 |
| --- | --- | --- |
| SPARK_MASTER_REST_URL | http://spark-master:6066 | Standalone REST 提交端口 |
| SPARK_MASTER_URL | spark://spark-master:7077 | sparkProperties spark.master |
| SPARK_VERSION | 3.5.1 | clientSparkVersion |
| SPARK_SQL_CUSTOM_DIR | /opt/spark-jobs/sql/custom | SQL 作业共享卷目录（worker 可见） |

连接 3s / 读取 30s；REST 不可达统一 50300。

## API（前缀 /api/v1，权限 de:spark:*）

- `GET /batch/jobs`、`GET /batch/jobs/{id}`、`POST/PUT/DELETE /batch/jobs[/{id}]`
- `POST /batch/jobs/{id}/submit`（de:spark:submit）
- `POST /batch/jobs/{id}/stop`（de:spark:stop）
- `GET /batch/jobs/{id}/status`、`GET /batch/jobs/{id}/logs`（de:spark:list）

## 提交链路（Spark Standalone REST）

`POST /v1/submissions/create`，请求体（data-engineering/batch/spark/README.md 口径）：

- `action=CreateSubmissionRequest`、`appResource=file:/opt/spark-jobs/<jar>`
- `mainClass`：JAR 作业取登记主类（如 `com.idap.spark.job.OrderDailyAggJob`）；
  SQL 作业固定 `com.idap.spark.SparkSqlRunnerJob`，sparkSql 写入共享卷
  `{SPARK_SQL_CUSTOM_DIR}/{id}.sql` 后以 `--sql-file <路径>` 传参
- `appArgs`：登记 app_args（JSON 数组优先，否则空白分隔）
- `sparkProperties`：spark.master、deployMode=cluster、app.name=IDAP-<name>、
  driver/executor 内存、executor 核数/实例数；config_json 键值合并为扩展属性

`GET /v1/submissions/status/{id}` 的 driverState 映射回写平台状态
（SUBMITTED/RUNNING/FINISHED/FAILED|ERROR→FAILED/KILLED→STOPPED）；
`POST /v1/submissions/kill/{id}` 停止。

## 说明与偏差

- **logs**：Standalone REST 无日志端点，本模块由 status（driverState/workerHost/webUI/message）
  与平台 lastError 组装日志条目，并给出 Driver Web UI 链接；完整 driver 日志经
  kubectl logs 查看（data-engineering/README.md 运维口径）。
- description 合并存于 config_json（表无独立列）。
- SQL 作业要求 backend 挂载 spark-jobs 共享卷（compose 已配置），卷缺失时提交返回 50300。

## 依赖

platform-common/auth（HTTP 经 spring-web RestClient + JDK HttpClient）。

## 测试

```bash
mvn -pl platform-batch test   # 在 Docker 构建阶段或 CI 执行（开发机禁止构建）
```

覆盖：create 请求体断言（mainClass/appArgs/appResource/sparkProperties）、
SQL 作业 SparkSqlRunnerJob+sql-file 写卷、driverState 映射回写、50300/40000/40400、
控制器统一响应与权限注解。
