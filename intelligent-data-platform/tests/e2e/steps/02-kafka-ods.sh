#!/usr/bin/env bash
# ============================================================
# E2E 步骤 2：Kafka 接收订单事件（规范 14.5-2）
# 校验 ods.orders 出现该 order_id 的 Debezium 信封（op=c 或 r/u）
# 前置：Flink CDC 作业已提交（data-engineering/ingestion/flink-cdc）
# ============================================================
source "$(dirname "${BASH_SOURCE[0]}")/../common.sh"

log "步骤2：消费 ods.orders 验证 CDC 事件（最长 120s）"

MSG=""
for _ in $(seq 1 12); do
  MSG=$(docker exec kafka /opt/kafka/bin/kafka-console-consumer.sh \
    --bootstrap-server localhost:9092 --topic ods.orders \
    --from-beginning --timeout-ms 8000 2>/dev/null | grep "\"order_id\":${E2E_ORDER_ID}" | head -1 || true)
  [ -n "$MSG" ] && break
  sleep 8
done

[ -n "$MSG" ] || die "ods.orders 未出现订单 ${E2E_ORDER_ID}（确认 CDC 作业运行：curl http://localhost:8081/jobs/overview）"
echo "$MSG" | grep -q '"after"' || die "消息不是 Debezium 信封（缺 after 字段）"
log "步骤2 通过：捕获事件（op=$(echo "$MSG" | sed -n 's/.*"op":"\([^"]*\)".*/\1/p')）"
