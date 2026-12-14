# AIOps 工作区

本仓库为智能运维/数据平台相关工作区，当前核心内容为 **IDAP（Intelligent Data & AI Platform）** 项目。

## 目录结构

```
AIOps/
├── 代码生成.md                    # IDAP 完整项目代码生成与工程实施规范（V1.0）
└── intelligent-data-platform/     # IDAP Monorepo（按规范从零生成，约 870 个文件）
    ├── frontend/                  # React 18 + TypeScript 统一管理门户
    ├── backend/                   # Spring Boot 3 模块化单体（14 个 Maven 模块）
    ├── data-engineering/          # Flink CDC / 实时作业 / Iceberg / Spark / Doris / 治理
    ├── ml-platform/               # 数据集 / 特征 / 20 个算法 / 训练 / 评估 / MLflow
    ├── ai-platform/               # LLM / Embedding / 向量库 / RAG / LangGraph Agent
    ├── services/                  # ml-api(8002) / model-serving(8003) / ai-api(8001)
    ├── sql/                       # mysql / postgres / iceberg / doris 初始化脚本
    ├── infrastructure/            # Docker Compose ×10 / 配置 / Prometheus+Grafana+Loki
    ├── scripts/                   # 初始化 / 启停 / 健康检查 / 日志归档
    ├── tests/                     # 十步端到端业务链路测试
    └── docs/                      # 架构 / 工程契约 / 部署 / API 文档 / 用户手册
```

## 快速开始

项目通过 Docker Compose 部署（建议在 Ubuntu 虚拟机等 Docker 宿主机运行，代码不在开发机运行）：

```bash
cd intelligent-data-platform
cp .env.example .env            # 生产环境必须替换全部默认密码
make up                         # 或按域分批：make infra-up → kafka-up → flink-up → ...
make init                       # 初始化 MinIO 桶 / Kafka Topic / Doris 建表 / 血缘种子
make health                     # 全部服务健康检查
```

访问入口：

| 服务 | 地址 |
| --- | --- |
| 统一门户 | http://localhost:3000（默认 admin / admin123） |
| 管理后端 Swagger | http://localhost:8080/swagger-ui.html |
| ML / AI / Serving API | http://localhost:8002 / 8001 / 8003 的 /docs |
| MLflow / Flink / Spark / Doris / Grafana | 5000 / 8081 / 8082 / 8030 / 3001 |

## 关键文档

- [项目 README](intelligent-data-platform/README.md) — 平台组成与完整入口
- [工程契约](intelligent-data-platform/docs/development/engineering-contracts.md) — 端口/版本/响应/API 全仓一致性基准
- [部署指南](intelligent-data-platform/docs/deployment/ubuntu-vm-deploy.md) — Mac 开发 + Ubuntu VM 运行
- [用户手册](intelligent-data-platform/docs/user-guide/README.md) · [API 文档](intelligent-data-platform/docs/api/README.md)
- [代码生成规范](代码生成.md) — 原始建设规范（第十七章为总执行提示词）

## 开发约定

- 三大平台独立运行、独立部署，通过 API / Kafka / 统一数据存储协作；Java 只做管理编排，不执行训练/推理。
- 所有依赖固定版本，禁止 latest；密钥只通过环境变量注入。
- 验证（安装依赖/构建/测试/启动）一律在 Docker 宿主机执行：`make build`、`make test`、`bash tests/e2e/run-e2e.sh`。
