# tests/integration — 集成测试归属与跨域说明

各域集成测试位于模块内（`services/*/tests`、`backend/*/src/test`）；
本目录面向**跨域组合**场景，示例脚本可按需补充：

1. **backend ↔ Python 服务代理**：Java ml/ai 模块透传 Authorization 与
   X-User-Id（契约 §6），验证 50300 降级（Python 服务停止时）。
2. **backend ↔ 外部系统**：Kafka AdminClient、Flink REST（/jars/upload→run→stop）、
   Spark REST 6066、Iceberg JdbcCatalog、Doris JDBC+Stream Load（契约 §8）。
3. **认证链路**：登录 → 取 token → 调用 ml-api/ai-api → 401/40300 分支。

运行前置：`make up && make init`，随后 `bash scripts/health/check-all.sh` 全绿。
端到端全链路请使用 `tests/e2e/run-e2e.sh`（规范 14.5 十步）。

```bash
# 示例（宿主机执行，待补充脚本）：
# bash tests/integration/run-integration.sh
```
