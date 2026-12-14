#!/usr/bin/env bash
# ============================================================
# E2E 步骤 3：Flink 清洗订单（规范 14.5-3）
# 校验 dwd.order_detail topic 出现清洗后的 DWD 事件
# （字段契约 §11：order_id/user_id/product_id/amount/status/etl_time/op）
# 前置：OdsToDwdJob 已提交（data-engineering/streaming/flink-jobs/README.md）
# ============================================================
source "$(dirname "${BASH_SOURCE[0]}")/../common.sh"

log "步骤3：消费 dwd.order_detail 验证清洗结果（最长 120s）"

MSG=""
for _ in $(seq 1 12); do
  MSG=$(docker exec kafka /opt/kafka/bin/kafka-console-consumer.sh \
    --bootstrap-server localhost:9092 --topic dwd.order_detail \
    --from-beginning --timeout-ms 8000 2>/dev/null | grep "\"order_id\":${E2E_ORDER_ID}" | head -1 || true)
  [ -n "$MSG" ] && break
  sleep 8
done

[ -n "$MSG" ] || die "dwd.order_detail 未出现订单 ${E2E_ORDER_ID}（确认 OdsToDwdJob 运行中）"
echo "$MSG" | grep -q "etl_time" || die "DWD 事件缺 etl_time 字段（清洗链路异常）"
echo "$MSG" | grep -q "888.88" || die "DWD 事件金额与源不一致"
# 脏数据通道不应出现该正常订单
DIRTY=$(docker exec kafka /opt/kafka/bin/kafka-console-consumer.sh \
  --bootstrap-server localhost:9092 --topic dwd.order_detail_dirty \
  --from-beginning --timeout-ms 8000 2>/dev/null | grep -c "${E2E_ORDER_ID}" || true)
[ "${DIRTY:-0}" = "0" ] || log "步骤3 警告：该订单同时出现在脏数据通道（请检查清洗规则）"
log "步骤3 通过：${MSG}"
