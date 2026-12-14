# infrastructure/compose — Compose 编排说明

10 个文件按规范 11 章划分，统一：project name `idap`、外部网络 `idap-net`、
`env_file: ../../.env`（变量以根 `.env.example` 为准）、`restart: unless-stopped`
（一次性 init 容器为 `restart: "no"`）、healthcheck、mem_limit、**版本全部固定禁止 latest**。

## 前置

```bash
cp .env.example .env          # 仓库根目录执行，按需修改密码
make network                  # 创建外部网络 idap-net（所有文件共享）
```

> 所有 compose 命令必须在**仓库根目录**执行（`${VAR}` 插值读取根 `.env`，
> Makefile 已保证）；`docker compose -p idap` 保证跨文件卷/网络命名一致。

## 推荐启动顺序（make up 即按此顺序）

| 顺序 | 命令 | 内容 | 说明 |
| --- | --- | --- | --- |
| 1 | `make infra-up` | postgres / redis / minio(+minio-init 建桶) / mysql | PG 首次启动自动执行 sql/postgres |
| 2 | `make kafka-up` | kafka(KRaft 3.6.1) | 双监听：容器间 kafka:9092 / 宿主机 localhost:29092 |
| 3 | `make flink-up` | flink-jobs-init → jobmanager / taskmanager / sql-gateway | jar 经命名卷 flink-jobs 共享 |
| 4 | `make spark-up` | spark-jobs-init → master / worker | jar+SQL 模板经命名卷 spark-jobs 共享 |
| 5 | `make doris-up` | doris-fe / doris-be / doris-init | doris-init 等待 FE/BE 健康后建 ads 库表 |
| 6 | `make ml-up` | mlflow / ml-api / model-serving | mlflow 元数据用 postgres mlflow 库 |
| 7 | `make ai-up` | ai-api（+可选 profile，见下） | 向量默认 pgvector，无需额外服务 |
| 8 | `make backend-up` | backend | 挂载 flink-jobs/spark-jobs 只读卷 |
| 9 | `make frontend-up` | frontend(nginx) | /api 反代 backend:8080 |
| 10 | `make monitoring-up` | prometheus / grafana / loki / promtail / exporters | Grafana http://localhost:3001 |

启动后执行初始化（Kafka topic、血缘种子等）：`make init`
（脚本 `scripts/init/init-all.sh`，可重入）。

## 独立启动

每个文件均可独立 `up -d`（契约 §3）：服务间连接失败必须重试/降级，
不得因其他域未启动而崩溃。示例：

```bash
docker compose -p idap -f infrastructure/compose/compose.kafka.yml up -d
docker compose -p idap -f infrastructure/compose/compose.kafka.yml down
```

命名卷 `flink-jobs` / `spark-jobs` 在 flink/spark/backend 三个文件间共享
（同 project 前缀 `idap_` 即同卷）；单独启动 backend 时卷可能为空，
仅影响作业提交功能，不影响服务启动。

## Profile 用法（可选服务）

```bash
# 仅 ai-api（默认，无 profile 服务）
make ai-up

# ai-api + 本地 LLM（Ollama，需拉模型）
docker compose -p idap -f infrastructure/compose/compose.ai.yml --profile ollama up -d
docker exec ollama ollama pull qwen2.5:7b
docker exec ollama ollama pull nomic-embed-text

# ai-api + Milvus 向量库（配 .env: VECTOR_STORE=milvus）
docker compose -p idap -f infrastructure/compose/compose.ai.yml --profile milvus up -d

# 全开
docker compose -p idap -f infrastructure/compose/compose.ai.yml --profile ollama --profile milvus up -d
```

## 构建上下文（已按各 Dockerfile 实际要求核对）

| 服务 | context | dockerfile |
| --- | --- | --- |
| backend | `backend/` | `backend/Dockerfile` |
| frontend | `frontend/` | `frontend/Dockerfile` |
| flink-jobs-init | `data-engineering/streaming/flink-jobs/` | 目录内 Dockerfile（init 镜像：构建 jar 拷贝到共享卷） |
| spark-jobs-init | `data-engineering/batch/spark/` | 目录内 Dockerfile（同上） |
| flink 三件套 | `infrastructure/docker/flink/` | 基于 flink:1.18.1 追加固定版本连接器 jar |
| spark master/worker | `infrastructure/docker/spark/` | 基于 bitnami/spark:3.5.1 追加 hadoop-aws |
| doris-init | `infrastructure/docker/doris-init/` | 等待 FE/BE 就绪后执行 sql/doris |
| ml-api / model-serving / ai-api | **仓库根 `../..`** | `services/<svc>/Dockerfile`（需同时 COPY ml-platform/ai-platform） |

## 与契约的偏差说明

1. **backend/Dockerfile 已按契约 §12 就位**（`backend/Dockerfile`，
   maven:3.9-eclipse-temurin-21 → eclipse-temurin:21-jre-jammy 多阶段）。
2. **Flink/Spark 使用派生镜像**：官方 flink:1.18.1 不含 SQL 连接器、
   bitnami/spark:3.5.1 不含 hadoop-aws（作业写 s3a:// 必需）。
   以固定版本 jar 构建派生镜像（idap/flink:1.18.1-connectors、idap/spark:3.5.1-idap），
   基础镜像版本与契约矩阵一致。
3. **Milvus profile 自带 etcd/minio**：Milvus standalone 必需依赖，
   为满足"每文件独立启动"不跨文件引用 infra 的 minio。
4. **vLLM 未部署**：规范 11.4 标注"可选，需要合适的 GPU 环境"，本项目目标环境无 GPU
   （契约 §10：无 GPU 不得依赖 vLLM）。

## 健康检查与排障

- `make status` 查看各文件服务状态；`make logs s=backend` 看日志。
- 一键体检：`bash scripts/health/check-all.sh`。
- 宿主机端口速查见契约 §3（frontend 3000 / backend 8080 / grafana 3001 / spark UI 8082 ...）。
