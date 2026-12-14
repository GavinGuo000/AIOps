# tests/ml — ML/AI 域测试归属说明

算法/特征/训练/推理/RAG/Agent 单元测试位于模块内（规范 14.3）：

- `ml-platform/tests/`：sklearn 7 + xgboost 2 + pytorch 6 + spark-ml 5 算法、
  特征工程 Pipeline、评估指标、训练/推理入口（pytest）。
- `services/ml-api/tests/`、`services/model-serving/tests/`：API 契约、
  状态机（PENDING→RUNNING→SUCCESS/FAILED/STOPPED）、模型加载缓存。
- `ai-platform/tests/`、`services/ai-api/tests/`：LLM/Embedding 接口、
  向量存储（pgvector/milvus）、RAG 链路、Agent 图、SQL 安全（sqlglot 只读校验）。

## 跨域示例（宿主机，需全栈运行）

```bash
# 训练→MLflow→注册→推理→Doris 回写（对应 e2e 步骤 7-8）
FROM=7 bash tests/e2e/run-e2e.sh

# 模型服务指标（Prometheus）
curl -s http://localhost:8003/metrics | grep idap_http_requests_total

# 推理日志与归档口径（90 天，scripts/migration/archive-logs.sql）
docker exec postgres psql -U idap -d idap -c \
  "SELECT model_name, count(*), avg(latency_ms) FROM ml_inference_log GROUP BY 1"
```
