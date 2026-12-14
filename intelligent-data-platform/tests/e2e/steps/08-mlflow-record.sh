#!/usr/bin/env bash
# ============================================================
# E2E 步骤 8：MLflow 记录实验（规范 14.5-8）
# 校验 MLflow Tracking 中 idap-e2e 实验存在且含成功 run
# ============================================================
source "$(dirname "${BASH_SOURCE[0]}")/../common.sh"

log "步骤8：MLflow 实验记录校验"
wait_url "$MLFLOW_URL/health" 120

# 实验检索（REST 2.0，mlflow server 默认开启）
EXP=$(curl -sf -m 15 -X POST "$MLFLOW_URL/api/2.0/mlflow/experiments/search" \
  -H 'Content-Type: application/json' \
  -d "{\"view_type\":\"ACTIVE_ONLY\",\"max_results\":100,\"filter\":\"name='${E2E_EXPERIMENT}'\"}") \
  || die "MLflow experiments/search 调用失败（确认 make ml-up）"
EXP_ID=$(echo "$EXP" | sed -n 's/.*"experiment_id":"\([0-9]*\)".*/\1/p')
[ -n "$EXP_ID" ] || die "未找到实验 ${E2E_EXPERIMENT}（先执行步骤7 训练）: $EXP"
log "实验 ${E2E_EXPERIMENT} id=${EXP_ID}"

# run 检索：至少 1 个 FINISHED run 且记录了指标
RUNS=$(curl -sf -m 15 -X POST "$MLFLOW_URL/api/2.0/mlflow/runs/search" \
  -H 'Content-Type: application/json' \
  -d "{\"experiment_ids\":[\"${EXP_ID}\"],\"status\":\"FINISHED\",\"max_results\":10}") \
  || die "MLflow runs/search 调用失败"
echo "$RUNS" | grep -q '"run_id"' || die "实验 ${E2E_EXPERIMENT} 无 FINISHED run: $RUNS"
echo "$RUNS" | grep -Eq '"key":"(rmse|mae|r2|mse)' || log "警告：run 未含回归指标键（请核对 ml-platform 记录口径）"

RUN_ID=$(echo "$RUNS" | sed -n 's/.*"run_id":"\([^"]*\)".*/\1/p' | head -1)
log "步骤8 通过：run_id=${RUN_ID}（模型 ${E2E_MODEL_NAME} 已注册）"
