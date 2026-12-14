# tests/data-quality — 数据质量与数据工程验证

数据工程测试按规范 14.4 分布于 `data-engineering/`（Flink/Spark 单测）与
`backend/platform-governance`（规则引擎单测）；本目录说明跨域验证口径：

## 规则类型（契约 §11）

NOT_NULL / UNIQUE / GREATER_THAN / LESS_THAN / RANGE / REGEX / TIMELINESS；
severity=ERROR 阻断下游（route-dirty 记录级阻断或 fail-job 链路阻断），
WARN 仅记录告警。规则管理/执行/结果/告警见 `backend/platform-governance`
与 `data-engineering/streaming`（QualityCheckJob）。

## 跨域验证清单（宿主机执行）

```bash
# 1) CDC 数据验证：MySQL 插入 → ods.orders Debezium 信封（tests/e2e/steps/02）
# 2) Kafka 消息验证：key=主键 JSON、信封字段完整
docker exec kafka /opt/kafka/bin/kafka-console-consumer.sh --bootstrap-server localhost:9092 \
  --topic ods.orders --from-beginning --timeout-ms 8000 --property print.key=true | head -5
# 3) 脏数据留存：脏数据必须进 dwd.order_detail_dirty，不得丢弃
docker exec kafka /opt/kafka/bin/kafka-console-consumer.sh --bootstrap-server localhost:9092 \
  --topic dwd.order_detail_dirty --from-beginning --timeout-ms 8000 | head -3
# 4) Flink 转换/Iceberg 数据验证（tests/e2e/steps/03、04）
# 5) Spark 计算/Doris 查询验证（tests/e2e/steps/05、06）
# 6) 质量结果落库（de_quality_result，90 天归档见 scripts/migration/archive-logs.sql）
docker exec postgres psql -U idap -d idap -c \
  "SELECT rule_name, count(*) FILTER (WHERE passed) pass, count(*) FILTER (WHERE NOT passed) fail FROM de_quality_result GROUP BY rule_name"
# 7) 血缘覆盖检查（契约 §11：MySQL→Kafka→Flink→Iceberg→Spark→Doris）
docker exec postgres psql -U idap -d idap -c "SELECT source_type, target_type, count(*) FROM de_lineage WHERE deleted=0 GROUP BY 1,2"
```
