# IDAP Ubuntu VM 部署指南（Mac 开发 + Ubuntu 运行）

适用：在 Mac 上编写代码/生成镜像（契约：代码不在开发机运行），
部署到 Ubuntu 22.04/24.04 VM 运行全栈。版本矩阵以
`docs/development/engineering-contracts.md` §2 为准，禁止 latest。

## 1. 安装 Docker 与 Compose 插件

```bash
# Ubuntu 22.04+（官方 apt 源，含 docker compose v2）
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker $USER && newgrp docker
docker compose version   # 需要 v2.x（Makefile 使用 docker compose 子命令）
```

## 2. 获取代码与环境变量

```bash
git clone <repo> && cd intelligent-data-platform
cp .env.example .env
vim .env    # 至少修改：POSTGRES_PASSWORD / REDIS_PASSWORD / MYSQL_ROOT_PASSWORD /
            # MINIO_ROOT_PASSWORD / JWT_SECRET / GRAFANA_ADMIN_PASSWORD /
            # DORIS_READONLY_PASSWORD（契约 §4：禁止使用默认值上生产）
```

## 3. 构建应用镜像（VM 上执行）

```bash
make network      # 创建外部网络 idap-net（所有 compose 文件共享）
make build        # backend / frontend / ml-api+model-serving+mlflow 域 / ai-api
# 作业 jar 镜像（flink-jobs-init / spark-jobs-init）随对应 up 命令自动构建
```

## 4. 分批启动顺序（契约 §3：每文件可独立启动）

| 批次 | 命令 | 验证 |
| --- | --- | --- |
| 1 | `make infra-up` | `docker ps` 四容器 healthy；`bash scripts/init/init-minio.sh`（或自动 minio-init） |
| 2 | `make kafka-up` | `docker exec kafka /opt/kafka/bin/kafka-broker-api-versions.sh --bootstrap-server localhost:9092` |
| 3 | `make flink-up` | http://<VM_IP>:8081 |
| 4 | `make spark-up` | http://<VM_IP>:8082（宿主机 8082→容器 8080） |
| 5 | `make doris-up` | `docker logs doris-init` 显示 4 张表就绪 |
| 6 | `make ml-up` | http://<VM_IP>:5000/health |
| 7 | `make ai-up`（可选 `--profile ollama`/`--profile milvus`） | http://<VM_IP>:8001/health |
| 8 | `make backend-up` | http://<VM_IP>:8080/actuator/health |
| 9 | `make frontend-up` | http://<VM_IP>:3000（admin/admin123，登录后立即改密） |
| 10 | `make monitoring-up` | http://<VM_IP>:3001（Grafana，IDAP 目录 8 个 Dashboard） |

一键：`bash scripts/start/start-all.sh`（含初始化）。
初始化：`make init`（库表/桶/topic/doris/血缘，可重入）。
体检：`make health`。

## 5. 资源建议

| 规模 | vCPU | 内存 | 磁盘 | 说明 |
| --- | --- | --- | --- | --- |
| 最小（演示） | 4 | 12 GB | 80 GB SSD | 关闭 ollama/milvus profile；Flink 1 TM、Spark 1 worker |
| 推荐（团队试用） | 8 | 24 GB | 200 GB SSD | 启用 ollama（7B 模型约需 8GB 内存） |
| 生产预研 | 16 | 48 GB | 500 GB NVMe | Doris BE 独立盘；MinIO 扩容多盘 |

compose 已按服务设置 `mem_limit`（合计约 20GB 上限），小内存 VM
可调低 doris-fe/be、flink、spark-worker 的 mem_limit。

## 6. 端口清单（防火墙/安全组放行，契约 §3）

3000 门户 / 8080 后端 / 8001-8003 Python / 5000 MLflow / 8081 Flink /
8082 Spark UI / 8030+9030 Doris / 9090 Prometheus / 3001 Grafana /
3100 Loki / 29092 Kafka 外部 / 9000-9001 MinIO / 5432/6379/3306（仅内网）。
生产建议仅暴露 3000/8080，其余走内网或反向代理。

## 7. 日志与归档

- 容器日志：`docker logs <name>`；聚合查询 Grafana Explore → Loki。
- 业务日志表 90 天归档：`scripts/migration/archive-logs.sql`（crontab 示例见文件头）。

## 8. 常见问题

| 现象 | 原因与处理 |
| --- | --- |
| `network idap-net not found` | 先 `make network`（所有 up 目标已依赖） |
| compose 报 env 变量为空 | 必须在**仓库根目录**执行（`${VAR}` 插值读根 `.env`），或用 `--env-file .env` |
| Doris BE 一直不 Alive | `docker logs doris-be`；确认 FE healthy 在先；单 BE 副本数=1 已在建表语句固定 |
| Flink SQL Gateway 提交 CDC 失败 | 确认镜像为 idap/flink:1.18.1-connectors（含 mysql-cdc jar）；MySQL binlog ROW + idap_cdc 账号（sql/mysql/01_shop.sql） |
| Kafka 宿主机连 localhost:29092 超时 | 双监听设计：容器间必须用 kafka:9092；宿主机工具用 localhost:29092（契约 §3） |
| Grafana 无数据 | Prometheus Targets 页检查各 job；确认 monitoring 与各域同 project（-p idap） |
| Promtail 采不到日志 | VM 上需 root/docker 组读 /var/run/docker.sock 与 /var/lib/docker/containers；Mac Docker Desktop 路径不同（见 compose/README） |
| mlflow 启动报 DB 错误 | mlflow 库须由 sql/postgres/00_databases.sql 创建，表由 MLflow 自管（契约 §7，勿手工建表） |
| AI 步骤超时 | LLM 未就绪：`docker exec ollama ollama pull qwen2.5:7b`，或配置 OPENAI_COMPATIBLE_* |
| 磁盘增长快 | Loki/MinIO/事件日志；调 loki-config 保留期与 spark eventLog.dir |

## 9. 升级与回滚

镜像 tag 全部固定（1.0.0 / 契约矩阵版本）：升级 = 改版本号 → `make build`
→ 分批 `up -d`（compose 滚动替换）；回滚 = 还原版本号重启。
数据卷（postgres/minio/doris/kafka）独立于镜像，禁止随意 `make clean`（含 -v 删卷）。
