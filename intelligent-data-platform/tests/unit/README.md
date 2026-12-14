# tests/unit — 单元测试归属说明

按契约 §13，单元测试**全部位于各模块目录内**，本目录仅作跨域索引：

| 域 | 位置 | 框架 | 覆盖 |
| --- | --- | --- | --- |
| Java 后端 | `backend/platform-*/src/test/java` | JUnit5 + Mockito + MockMvc（不依赖外部服务） | Controller/Service/参数校验/权限（规范 14.2） |
| 前端门户 | `frontend/src/**/__tests__` | vitest + @testing-library/react | 页面加载/路由/API/表单/权限/错误态（规范 14.1） |
| ml-api | `services/ml-api/tests/` | pytest | API/响应包装/认证 |
| model-serving | `services/model-serving/tests/` | pytest | 加载/预测/批量 |
| ai-api | `services/ai-api/tests/` | pytest | RAG/Agent/SQL 安全/问数 |
| ml-platform | `ml-platform/tests/` | pytest | 算法（sklearn/xgboost/pytorch/spark-ml）/特征/训练/评估（规范 14.3） |
| ai-platform | `ai-platform/tests/` | pytest | LLM 接口/向量库/切片/检索 |
| Flink 作业 | `data-engineering/streaming/flink-jobs/src/test` | JUnit5 | 信封解析/清洗/窗口/质量规则 |
| Spark 作业 | `data-engineering/batch/spark/src/test` | JUnit5 | 聚合/特征口径/Stream Load/SQL 运行器 |

运行方式见根 `Makefile`（`make test`）；本仓库不在开发机执行构建/测试，
CI/宿主机按上表逐目录运行。
