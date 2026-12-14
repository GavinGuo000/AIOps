#!/usr/bin/env bash
# ============================================================
# IDAP Kafka Topic 初始化（Kafka 3.6.1，KRaft 单节点）
# 创建契约 §11 全部 topic + 脏数据 topic dwd.order_detail_dirty
# 用法：
#   容器内：docker exec kafka bash /path/init-topics.sh
#   宿主机：BOOTSTRAP_SERVERS=localhost:29092 KAFKA_BIN=/path/kafka/bin bash init-topics.sh
# 环境变量：
#   BOOTSTRAP_SERVERS  默认 kafka:9092（容器间）；宿主机用 localhost:29092
#   KAFKA_BIN          默认 /opt/kafka/bin（apache/kafka:3.6.1 镜像路径）
#   TOPIC_PARTITIONS   默认 3
#   TOPIC_REPLICATION  默认 1（单节点 KRaft，副本数只能为 1）
#   RETENTION_MS       默认 604800000（7 天）
# ============================================================
set -euo pipefail

BOOTSTRAP_SERVERS="${BOOTSTRAP_SERVERS:-kafka:9092}"
KAFKA_BIN="${KAFKA_BIN:-/opt/kafka/bin}"
TOPIC_PARTITIONS="${TOPIC_PARTITIONS:-3}"
TOPIC_REPLICATION="${TOPIC_REPLICATION:-1}"
RETENTION_MS="${RETENTION_MS:-604800000}"

# 契约 §11 全部 topic + 脏数据通道
TOPICS=(
  "ods.orders"
  "ods.users"
  "ods.products"
  "dwd.order_detail"
  "dwd.user_detail"
  "dwd.order_detail_dirty"
  "dws.order_summary"
  "dws.sales_summary"
)

echo "[init-topics] bootstrap=${BOOTSTRAP_SERVERS} partitions=${TOPIC_PARTITIONS} replication=${TOPIC_REPLICATION} retention.ms=${RETENTION_MS}"

for topic in "${TOPICS[@]}"; do
  echo "[init-topics] 创建 topic: ${topic}"
  "${KAFKA_BIN}/kafka-topics.sh" \
    --bootstrap-server "${BOOTSTRAP_SERVERS}" \
    --create --if-not-exists \
    --topic "${topic}" \
    --partitions "${TOPIC_PARTITIONS}" \
    --replication-factor "${TOPIC_REPLICATION}" \
    --config "retention.ms=${RETENTION_MS}" \
    --config "cleanup.policy=delete"
done

echo "[init-topics] 当前 topic 列表："
"${KAFKA_BIN}/kafka-topics.sh" --bootstrap-server "${BOOTSTRAP_SERVERS}" --list

echo "[init-topics] 完成"
