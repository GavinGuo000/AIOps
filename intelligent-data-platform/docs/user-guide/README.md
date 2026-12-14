# IDAP 用户手册

面向平台使用者（管理员/数据工程师/算法工程师/AI 工程师）。部署方式见
[Ubuntu VM 部署指南](../deployment/ubuntu-vm-deploy.md)。

## 1. 登录

浏览器访问门户 `http://localhost:3000`，默认账号 `admin / admin123`（首次登录后请在
系统管理-用户管理中修改密码并创建业务账号）。连续登录失败 5 次锁定 15 分钟。

角色：`admin`（全部）、`data_engineer`（数据工程）、`ml_engineer`（机器学习）、
`ai_engineer`（人工智能）、`viewer`（只读）。

## 2. 工作台（Dashboard）

四组真实指标卡片：数据工程（数据源/Topic/Flink/Iceberg/Spark/Doris 数量与状态）、
机器学习（数据集/模型/训练任务/部署）、人工智能（LLM 调用/Token/知识库/Agent/RAG）、
基础设施（服务连通状态）。外部服务未启动时显示"未连接"，不会产生假数据。

## 3. 数据工程平台

标准链路：MySQL → Flink CDC → Kafka(ODS) → Flink(DWD 清洗) → Iceberg → Spark(DWS 汇总) → Doris(ADS)。

1. **数据源管理**：新建 MySQL 数据源（种子已含 shop 示例源）→ 连接测试 → 浏览库/表/字段。
2. **数据采集**：创建 CDC 任务（选数据源/库表/目标 Topic `ods.orders`）→ 启动 → 查看状态与日志。
   验证：向 MySQL 插入订单后 Kafka 应收到 Debezium 消息。
3. **Kafka 管理**：查看 Topic/分区/消费组/积压，抽样消息（JSON 格式化）。
4. **Flink 实时计算**：注册作业（jar `idap-flink-jobs-1.0.0.jar` + 主类
   `com.idap.flink.job.OdsToDwdJob` / `DwdToDwsJob` / `QualityCheckJob`）→ 提交 → 状态/异常日志。
5. **Iceberg 湖仓**：Catalog（默认 JDBC）→ 库表树 → Schema/分区/快照 → 数据预览 → 维护任务
   （compaction/快照过期/孤儿清理，经 Spark 异步执行）。
6. **Spark 离线计算**：注册作业（jar `idap-spark-jobs-1.0.0.jar`，主类见
   [数据工程 README](../../data-engineering/README.md)）→ 提交/停止/状态。
7. **Doris 数据服务**：SQL 编辑器执行只读查询（自动 LIMIT/超时/审计），查询历史，Stream Load 导入。
8. **数据治理**：质量规则（7 类校验+ERROR 阻断）→ 执行 → 结果与错误样本；元数据；血缘图。

## 4. 机器学习平台

1. **数据集**：上传 CSV/Parquet 或配置 Iceberg/Doris 来源 → 预览/统计 → train/val/test 划分 → 版本。
2. **特征工程**：配置 Pipeline（缺失值/异常值/标准化/归一化/编码/选择）→ fit → 特征统计 → 版本。
3. **算法中心**：20 个算法卡片（sklearn 7 / xgboost 2 / pytorch 6 / spark-ml 5），含参数说明与输入输出格式。
4. **模型训练**：创建任务（算法+数据集+版本+参数 JSON）→ 启动（异步）→ 轮询状态/日志/指标 → 产出模型。
5. **模型评估**：分类（Accuracy/Precision/Recall/F1/ROC-AUC/混淆矩阵）、回归（MSE/RMSE/MAE/R²）、聚类（Silhouette/DBI）。
6. **实验管理**：MLflow 实验/Run 对比（参数/指标/产物）。
7. **模型注册**：版本管理 + 阶段流转（None→Staging→Production）。
8. **模型部署**：选择版本 → 启动 → 健康探测。
9. **推理监控**：在线/批量预测 + 推理日志 + 缓存统计。

**示例（商品销售额预测）**：数据集选 Iceberg 历史订单特征表 → XGBoost 训练 →
评估 RMSE/MAE → MLflow 注册 → 部署 → 推理页输入商品特征预测销售额。

## 5. 人工智能平台

1. **模型管理**：配置 LLM 供应商（Ollama 或 OpenAI 兼容 API，密钥走环境变量）→ 连通测试 → 对话调试。
2. **Embedding**：配置模型 → 单条/批量向量化测试 → 维度校验。
3. **知识库**：创建知识库（切片大小/重叠）→ 文档管理上传 PDF/DOCX/TXT/MD →
   自动解析→切片→向量化→入库（状态轮询）→ 切片查看/重建索引。
4. **RAG 问答**：选知识库+Top-K+阈值 → 提问 → 答案+引用来源+各阶段耗时。
5. **Agent 管理**：四类 Agent（Data/SQL/Knowledge/Report）运行面板：输入 → 执行轨迹 →
   高风险步骤人工确认（批准/拒绝）→ 结果。
6. **工作流设计**：画布拖拽节点（LLM/检索/工具/条件/人工确认）→ 连线 → 保存为 Agent 配置。
7. **智能问数**：输入"最近 30 天销售额最高的 10 个商品是什么？" → 查看生成 SQL →
   结果表格 + 自动 ECharts 图表 + LLM 分析。安全：只读 AST 校验/表字段权限/行数限制/超时/脱敏/审计。
8. **智能问答**：多轮会话（Agent→RAG→直连三分支路由）+ 答案反馈。
9. **Prompt/日志**：模板版本管理；执行日志（Token/耗时/错误）查询。

## 6. 任务调度与系统监控

- 任务调度：DolphinScheduler 配置 `DOLPHINSCHEDULER_BASE_URL/TOKEN` 后可建任务并触发；未配置显示未连接。
- 系统监控：服务健康矩阵 + Grafana（3001）/Prometheus（9090）/Flink（8081）/Spark（8082）/MLflow（5000）等外链。
  Grafana 预置 8 个大盘：系统资源/数据工程/Kafka/Flink/Spark/Doris/模型服务/AI 调用。

## 7. 系统管理

用户/角色/权限/菜单/操作日志。敏感信息（数据源密码、API Key）接口返回自动脱敏；
操作日志记录全部写操作（含 traceId，可用于排障）。

## 8. 常见问题

| 现象 | 处理 |
| --- | --- |
| Dashboard 显示"未连接" | 对应服务未启动，`make <域>-up` 后刷新 |
| RAG/问数报 50300 | ai-api 或 Ollama/LLM 供应商不可达，检查 `LLM_PROVIDER` 与 `OLLAMA_BASE_URL` |
| 训练任务一直 PENDING | ml-api 线程池排队或依赖缺失，查看任务日志与 `docker logs ml-api` |
| CDC 启动失败 | 确认 flink-sql-gateway（8083）与 MySQL binlog 已开启 |
| 登录锁定 | 等待 15 分钟或管理员删除 Redis 键 `login:fail:*` |
