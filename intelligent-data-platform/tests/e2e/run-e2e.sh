#!/usr/bin/env bash
# ============================================================
# IDAP 端到端测试编排（契约 §13 / 规范 14.5 十步链路）
# 在 Docker 宿主机执行；每步独立脚本、真实校验、失败即明确退出。
# 用法（仓库根目录）：
#   bash tests/e2e/run-e2e.sh              顺序执行全部 10 步
#   ONLY=6 bash tests/e2e/run-e2e.sh       仅执行第 6 步
#   FROM=7 bash tests/e2e/run-e2e.sh       从第 7 步开始
# 前置：make up && make init；CDC/Flink 作业已提交（见 tests/e2e/README.md）
# ============================================================
set -euo pipefail

E2E_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
STEPS_DIR="$E2E_DIR/steps"
ONLY="${ONLY:-}"
FROM="${FROM:-1}"

STEPS=(
  "01-mysql-insert.sh|插入 MySQL 订单"
  "02-kafka-ods.sh|Kafka 接收订单事件"
  "03-flink-dwd.sh|Flink 清洗订单"
  "04-iceberg-query.sh|Iceberg 保存订单"
  "05-spark-summary.sh|Spark 汇总订单"
  "06-doris-query.sh|Doris 查询结果"
  "07-ml-training-predict.sh|XGBoost 训练预测"
  "08-mlflow-record.sh|MLflow 记录实验"
  "09-ai-ask-data.sh|AI 智能问数"
  "10-rag-answer.sh|RAG 回答订单业务问题"
)

FAILED_STEPS=""
STARTED=$(date +%s)

for idx in "${!STEPS[@]}"; do
  n=$((idx + 1))
  file="${STEPS[$idx]%%|*}"
  desc="${STEPS[$idx]#*|}"
  [ -n "$ONLY" ] && [ "$ONLY" != "$n" ] && continue
  [ "$n" -lt "$FROM" ] && continue
  echo ""
  echo "==================== 步骤 ${n}/10：${desc} ===================="
  if bash "$STEPS_DIR/$file"; then
    echo "---- 步骤 ${n} ✔ ${desc}"
  else
    echo "---- 步骤 ${n} ✘ ${desc}（失败）"
    FAILED_STEPS="${FAILED_STEPS} ${n}"
    # 单步失败不掩盖后续可独立验证的步骤；全链路失败汇总后非零退出
  fi
done

END=$(date +%s)
echo ""
echo "==================== E2E 结果汇总（耗时 $((END - STARTED))s）===================="
if [ -n "$FAILED_STEPS" ]; then
  echo "失败步骤:${FAILED_STEPS}" >&2
  echo "排障：docker ps / docker logs <容器> / bash scripts/health/check-all.sh" >&2
  exit 1
fi
echo "全部 10 步通过 ✔（MySQL→Kafka→Flink→Iceberg→Spark→Doris→XGBoost→MLflow→AI 问数→RAG）"
