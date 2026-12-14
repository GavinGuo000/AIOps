#!/usr/bin/env bash
# ============================================================
# E2E 步骤 7：XGBoost 训练 + 预测（规范 14.5-7 / 13.3）
# 流程：登录取 JWT → ml-api 上传 CSV 数据集 → 创建训练任务(xgb_regressor)
#       → start → 轮询 SUCCESS → model-serving 在线预测
# ============================================================
source "$(dirname "${BASH_SOURCE[0]}")/../common.sh"

log "步骤7：XGBoost 训练与预测"
get_token

wait_url "$ML_API_URL/health" 120
wait_url "$SERVING_URL/health" 120

# ---------- 构造销售额预测训练样本（近7日/近30日/滞后特征 → 当日销售额） ----------
CSV=$(mktemp /tmp/e2e_sales_XXXX.csv)
trap 'rm -f "$CSV"' EXIT
{
  echo "product_id,lag_1d,roll_7d,roll_30d,dow,target_amount"
  for d in $(seq 1 60); do
    p=$(( (d % 3) + 2001 ))
    lag=$(( 800 + (d * 37 % 400) ))
    r7=$(( 900 + (d * 53 % 300) ))
    r30=$(( 950 + (d * 71 % 200) ))
    dow=$(( d % 7 ))
    target=$(( lag + r7 / 2 + dow * 15 ))
    echo "$p,$lag,$r7,$r30,$dow,$target"
  done
} > "$CSV"

# ---------- 上传数据集 ----------
RESP=$(curl -sf -m 60 -X POST "$ML_API_URL/api/v1/ml/datasets/upload" \
  -H "Authorization: Bearer $TOKEN" \
  -F "file=@$CSV" -F "name=e2e-sales-$(date +%s)") \
  || die "ml-api 数据集上传失败"
DATASET_ID=$(echo "$RESP" | sed -n 's/.*"id":\([0-9]*\).*/\1/p')
[ -n "$DATASET_ID" ] || die "数据集响应无 id: $RESP"
log "数据集 id=${DATASET_ID}"

# ---------- 创建并启动训练任务（契约 §10：xgb_regressor，注册模型名） ----------
RESP=$(api POST "$ML_API_URL/api/v1/ml/training" "{
  \"taskName\": \"e2e-xgb-$(date +%s)\",
  \"algorithm\": \"xgb_regressor\",
  \"datasetId\": ${DATASET_ID},
  \"targetColumn\": \"target_amount\",
  \"featureColumns\": [\"product_id\",\"lag_1d\",\"roll_7d\",\"roll_30d\",\"dow\"],
  \"parameters\": {\"n_estimators\": 30, \"max_depth\": 3, \"learning_rate\": 0.2},
  \"splitConfig\": {\"train\": 0.7, \"val\": 0.15, \"test\": 0.15, \"seed\": 42},
  \"registerModelName\": \"${E2E_MODEL_NAME}\",
  \"uploadMinio\": true,
  \"experimentName\": \"${E2E_EXPERIMENT}\"
}") || die "创建训练任务失败"
TASK_ID=$(echo "$RESP" | sed -n 's/.*"id":\([0-9]*\).*/\1/p')
[ -n "$TASK_ID" ] || die "训练任务响应无 id: $RESP"

api POST "$ML_API_URL/api/v1/ml/training/${TASK_ID}/start" >/dev/null || die "启动训练失败"

# ---------- 轮询状态（PENDING→RUNNING→SUCCESS/FAILED，契约 §10） ----------
STATUS=""
for _ in $(seq 1 60); do
  RESP=$(api GET "$ML_API_URL/api/v1/ml/training/${TASK_ID}") || true
  STATUS=$(echo "$RESP" | sed -n 's/.*"status":"\([^"]*\)".*/\1/p')
  case "$STATUS" in
    SUCCESS) break ;;
    FAILED|STOPPED) api GET "$ML_API_URL/api/v1/ml/training/${TASK_ID}/logs" | tail -20; die "训练失败：status=$STATUS" ;;
  esac
  sleep 5
done
[ "$STATUS" = "SUCCESS" ] || die "训练超时未完成（最后状态 ${STATUS:-未知}）"
log "训练成功 task=${TASK_ID}"

# ---------- model-serving 在线预测 ----------
RESP=$(curl -sf -m 60 -X POST "$SERVING_URL/api/v1/ml/inference/predict" \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d "{\"modelName\":\"${E2E_MODEL_NAME}\",\"features\":[{\"product_id\":2001,\"lag_1d\":900,\"roll_7d\":1000,\"roll_30d\":1050,\"dow\":3}]}") \
  || die "model-serving 预测失败（模型 ${E2E_MODEL_NAME} 是否已注册？）"
echo "$RESP" | grep -q '"code":200' || die "预测响应异常: $RESP"
log "步骤7 通过：预测响应 $RESP"
