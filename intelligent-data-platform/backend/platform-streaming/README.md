# platform-streaming（Flink 实时计算）

## 职责

de_flink_job CRUD、作业提交/停止/状态/日志、Flink 集群概览（契约 §8/§9）。
作业 jar 由 data-engineering 域构建并经共享卷 flink-jobs 分发（backend 挂载同路径）。

## 启动方式

非启动模块，由 `platform-web-api` 统一启动（`com.idap.web.IdapApplication` 扫描 `com.idap`）。

## 配置

| 环境变量 | 默认 | 说明 |
| --- | --- | --- |
| FLINK_REST_URL | http://flink-jobmanager:8081 | Flink JobManager REST 地址 |

连接超时 3s、读取超时 60s（jar 上传 120s）；REST 不可达统一返回 50300，
`/streaming/flink/overview` 例外——返回 `connected:false`（Dashboard 语义）。

## API（前缀 /api/v1，权限 de:flink:*）

- `GET /streaming/jobs`、`GET /streaming/jobs/{id}` — 分页/详情（de:flink:list）
- `POST /streaming/jobs`、`PUT /streaming/jobs/{id}`、`DELETE /streaming/jobs/{id}` — CRUD
- `POST /streaming/jobs/{id}/submit` — 提交（de:flink:submit）
- `POST /streaming/jobs/{id}/stop` — 停止（de:flink:stop）
- `GET /streaming/jobs/{id}/status`、`GET /streaming/jobs/{id}/logs` — 运行时状态/异常
- `GET /streaming/flink/overview` — 集群资源（taskmanagers/slots/version）

## 提交链路（Flink REST）

1. 校验共享卷 jar 存在（`jarPath`，如 `/opt/flink-jobs/idap-flink-jobs-1.0.0.jar`）；
2. `GET /jars` 按文件名匹配已上传 jar，未命中 `POST /jars/upload`（multipart `jarfile`）；
3. `POST /jars/{id}/run`：`entryClass` = 作业入口类（如 `com.idap.streaming.job.OdsToDwdJob`）、
   `programArgsList` = job_config JSON 展开的 `--key value`（并追加 `--checkpoint.interval.ms`）、
   `parallelism`；savepointPath 存在时带 `savepointPath`+`allowNonRestoredState`；
4. 回填 `flink_job_id`，状态 SUBMITTED；status 经 `GET /jobs/{id}` 映射回写
   （RUNNING/FINISHED/CANCELED→STOPPED/FAILED 等）；logs 经 `GET /jobs/{id}/exceptions`
   提取 root-exception 与异常历史并回填 last_error。

## 说明与偏差

- 仅 `jobType=JAR` 支持本模块 REST 提交；SQL/CDC 作业由 ingestion 模块经 SQL Gateway 执行，
  本模块登记 SQL 内容（存 job_config.sql 键，表无独立列）。
- 与 ingestion 模块 `FlinkRestClient` 同名但职责不同（本类含 jar 上传/运行/集群概览），
  模块内自包含，避免跨模块依赖。
- description/sql 合并存储于 job_config JSON（de_flink_job 无对应列）。

## 测试

```bash
mvn -pl platform-streaming test   # 在 Docker 构建阶段或 CI 执行（开发机禁止构建）
```

JUnit5 + Mockito + MockMvc（standalone）：submit 请求体断言、jar 复用上传、
状态映射与回写、50300 降级、权限注解与 05_seed.sql 一致性。不依赖外部集群。
