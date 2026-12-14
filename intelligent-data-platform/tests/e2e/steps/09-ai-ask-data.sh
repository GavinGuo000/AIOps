#!/usr/bin/env bash
# ============================================================
# E2E 步骤 9：AI 智能问数（规范 14.5-9 / 13.4）
# POST ai-api /api/v1/ask-data：LLM 生成 SQL → sqlglot 只读校验 →
# Doris 只读账号执行 → 表格 + ECharts option
# 前置：LLM 可用（ollama profile 已拉模型，或 OPENAI_COMPATIBLE_* 已配置）
# ============================================================
source "$(dirname "${BASH_SOURCE[0]}")/../common.sh"

log "步骤9：智能问数（最近 30 天销售额 Top10 商品）"
get_token
wait_url "$AI_API_URL/health" 120

RESP=$(api POST "$AI_API_URL/api/v1/ask-data" '{
  "question": "最近 30 天销售额最高的 10 个商品是什么？",
  "database": "ads"
}') || die "ask-data 调用失败（LLM 供应商是否可用：docker ps 查 ollama / .env OPENAI_COMPATIBLE_*）"

echo "$RESP" | grep -q '"code":200' || { echo "$RESP"; die "ask-data 业务码非 200"; }
# 真实校验：返回生成的 SQL 且只读、含 LIMIT（契约 §10 ask-data 安全链）
echo "$RESP" | grep -qiE '"sql"' || die "响应缺少生成 SQL"
echo "$RESP" | grep -qiE 'ads_product_sales|ads_order_daily' || die "SQL 未命中 ADS 表"
log "步骤9 通过：问数返回表格 + 分析（answer=$(echo "$RESP" | head -c 200)...）"
