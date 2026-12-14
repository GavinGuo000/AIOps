# IDAP — Intelligent Data & AI Platform

企业级数据工程、机器学习与人工智能一体化平台。一个 Monorepo、统一 Web 门户、统一身份认证、统一配置与监控，三大业务平台独立开发、独立运行、独立部署，通过 API、Kafka 和统一数据存储协作。

> 完整建设规范见仓库上级目录的《代码生成.md》。本 README 面向部署与开发入口。

## 平台组成

| 平台 | 能力 | 技术栈 |
| --- | --- | --- |
| 数据工程 | 采集、实时计算、湖仓、离线计算、数据服务、治理 | MySQL、Flink CDC、Kafka、Flink、Iceberg、MinIO、Spark、Doris |
| 机器学习 | 数据集、特征、训练、评估、实验、注册、部署、推理 | Pandas、Scikit-learn、XGBoost、PyTorch、Spark MLlib、MLflow、FastAPI |
| 人工智能 | LLM、Embedding、知识库、RAG、Agent、智能问数 | Ollama/OpenAI 兼容 API、pgvector/Milvus、LangChain、LangGraph、FastAPI |
| 公共基础 | 门户、认证、权限、监控、部署 | React、Spring Boot、PostgreSQL、Redis、Docker Compose、Prometheus、Grafana、Loki |

## 目录结构

```
frontend/            React + TypeScript 统一门户
backend/             Spring Boot 模块化单体（14 个 Maven 模块）
data-engineering/    Flink CDC / Flink 作业 / Iceberg / Spark / Doris / 治理
ml-platform/         数据集 / 特征 / 算法 / 训练 / 评估 / 实验 / 注册 / 推理
ai-platform/         LLM / Embedding / 向量库 / 知识库 / RAG / Agent / 工具
services/            ml-api(8002) / model-serving(8003) / ai-api(8001)
sql/                 mysql / postgres / iceberg / doris 初始化脚本
infrastructure/      compose / docker / configs / monitoring / storage
scripts/             init / start / stop / health / migration
tests/               unit / integration / data-quality / ml / e2e
docs/                架构 / 开发 / 部署 / API / 用户手册
```

## 快速开始（Docker 宿主机，如 Ubuntu 虚拟机）

```bash
cp .env.example .env          # 按需修改；生产环境必须替换全部默认密码
make infra-up                 # PostgreSQL(pgvector)/Redis/MinIO/MySQL
make kafka-up && make flink-up && make spark-up && make doris-up
make ml-up && make ai-up
make backend-up && make frontend-up
make monitoring-up
make init                     # 初始化桶、Topic、示例数据
make health                   # 健康检查
```

资源不足时可按服务域分批启动（每个 Compose 文件相互独立，仅共享外部网络 `idap-net`）。

## 访问入口

| 服务 | 地址 | 说明 |
| --- | --- | --- |
| 统一门户 | http://localhost:3000 | 默认账号 admin / admin123 |
| 管理后端 | http://localhost:8080/api/v1 | Swagger: /swagger-ui.html |
| ML API | http://localhost:8002/docs | FastAPI 自动文档 |
| Model Serving | http://localhost:8003/docs | 在线/批量推理 |
| AI API | http://localhost:8001/docs | FastAPI 自动文档 |
| MLflow | http://localhost:5000 | 实验与模型注册 |
| Flink UI | http://localhost:8081 | 实时作业 |
| Spark UI | http://localhost:8082 | 离线作业 |
| Doris FE | http://localhost:8030 | 查询端口 9030 |
| MinIO 控制台 | http://localhost:9001 | 对象存储 |
| Grafana | http://localhost:3001 | 监控大盘 |
| Prometheus | http://localhost:9090 | 指标 |

## 本地开发（不依赖容器的前后端）

```bash
# 前端（代理 /api → localhost:8080）
npm install && npm run dev
# 后端
cd backend && mvn -pl platform-web-api -am spring-boot:run
# Python 服务（各自独立依赖）
cd services/ml-api && pip install -r requirements.txt && uvicorn app.main:app --port 8002
```

## 工程契约

端口、环境变量、统一响应、API 目录、数据库归属、版本矩阵等全仓一致性约定见
[docs/development/engineering-contracts.md](docs/development/engineering-contracts.md)。

## 测试

```bash
make test       # 各域单元/集成测试
make health     # 服务健康检查
bash tests/e2e/run-e2e.sh   # 端到端业务链路（需基础设施已启动）
```

## 许可

Apache-2.0（见 LICENSE）。
