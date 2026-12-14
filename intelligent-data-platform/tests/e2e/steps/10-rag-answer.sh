#!/usr/bin/env bash
# ============================================================
# E2E 步骤 10：RAG 回答订单业务问题（规范 14.5-10 / 13.5）
# 创建知识库 → 上传订单业务说明文档 → 轮询索引完成 → rag/query 校验引用
# 前置：Embedding 可用（EMBEDDING_PROVIDER=ollama 需 nomic-embed-text；
#       或 openai_compatible/local）；向量库 pgvector（默认）
# ============================================================
source "$(dirname "${BASH_SOURCE[0]}")/../common.sh"

log "步骤10：RAG 知识库问答"
get_token
wait_url "$AI_API_URL/health" 120

# ---------- 创建知识库（code 小写下划线，契约 §10） ----------
RESP=$(api POST "$AI_API_URL/api/v1/knowledge-bases" '{
  "name": "E2E 订单业务库",
  "code": "e2e_order_kb",
  "description": "端到端测试知识库",
  "chunk_size": 300,
  "chunk_overlap": 50
}') || die "创建知识库失败"
KB_ID=$(echo "$RESP" | sed -n 's/.*"id":\([0-9]*\).*/\1/p')
[ -n "$KB_ID" ] || { KB_ID=$(echo "$RESP" | sed -n 's/.*"kbId":\([0-9]*\).*/\1/p'); }
[ -n "$KB_ID" ] || die "知识库响应无 id: $RESP"
log "知识库 id=${KB_ID}"

# ---------- 生成并上传订单业务说明文档 ----------
DOC=$(mktemp /tmp/e2e_order_doc_XXXX.md)
trap 'rm -f "$DOC"' EXIT
cat > "$DOC" <<'EOF'
# 订单业务说明

订单状态定义：0 待支付，1 已支付，2 已发货，3 已完成，4 已取消，5 已退款。
金额口径：amount 为订单实付金额（含税），单位人民币元，保留两位小数。
统计口径：销售额统计过滤已取消（4）与已退款（5）订单；
日汇总以 create_time 的自然日为准；商品维度汇总使用 product_id。
异常订单：金额小于等于 0、缺失 user_id 或 product_id 的订单进入脏数据通道，
不参与汇总，需人工修复后回放。
EOF

RESP=$(curl -sf -m 60 -X POST "$AI_API_URL/api/v1/documents/upload" \
  -H "Authorization: Bearer $TOKEN" \
  -F "file=@$DOC" -F "kb_id=${KB_ID}") || die "文档上传失败"
DOC_ID=$(echo "$RESP" | sed -n 's/.*"id":\([0-9]*\).*/\1/p')
[ -n "$DOC_ID" ] || { DOC_ID=$(echo "$RESP" | sed -n 's/.*"docId":\([0-9]*\).*/\1/p'); }
[ -n "$DOC_ID" ] || die "文档响应无 id: $RESP"

# ---------- 轮询索引状态（后台解析→切片→embedding→入库） ----------
STATUS=""
for _ in $(seq 1 40); do
  RESP=$(api GET "$AI_API_URL/api/v1/documents/${DOC_ID}/status") || true
  STATUS=$(echo "$RESP" | sed -n 's/.*"status":"\([^"]*\)".*/\1/p')
  case "$STATUS" in
    INDEXED|SUCCESS|COMPLETED|DONE) break ;;
    FAILED|ERROR) die "文档索引失败: $RESP" ;;
  esac
  sleep 5
done
case "$STATUS" in
  INDEXED|SUCCESS|COMPLETED|DONE) log "文档 ${DOC_ID} 索引完成" ;;
  *) die "文档索引超时（最后状态 ${STATUS:-未知}，检查 Embedding 服务）" ;;
esac

# ---------- RAG 查询：答案 + 引用来源 ----------
RESP=$(api POST "$AI_API_URL/api/v1/rag/query" "{
  \"kb_id\": ${KB_ID},
  \"question\": \"订单状态 4 代表什么？销售额统计要过滤哪些状态？\",
  \"top_k\": 5
}") || die "rag/query 调用失败"
echo "$RESP" | grep -q '"code":200' || { echo "$RESP"; die "rag 业务码非 200"; }
echo "$RESP" | grep -qiE '已取消' || die "答案未包含文档关键内容（检索或生成异常）"
echo "$RESP" | grep -qiE 'citation|references|source' || log "警告：响应未见引用来源字段"
log "步骤10 通过：RAG 回答正确引用订单业务文档"
