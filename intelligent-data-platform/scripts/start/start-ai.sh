#!/usr/bin/env bash
# ============================================================
# 启动 LLMOps 层：ai-api（默认）
# 可选 profile：START_OLLAMA=1 启动 Ollama；START_MILVUS=1 启动 Milvus
# 用法：START_OLLAMA=1 bash scripts/start/start-ai.sh
# ============================================================
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT"

docker network create idap-net 2>/dev/null || true
ARGS=()
[ "${START_OLLAMA:-0}" = "1" ] && ARGS+=(--profile ollama)
[ "${START_MILVUS:-0}" = "1" ] && ARGS+=(--profile milvus)
# ${ARR[@]+...} 兼容 bash 3.2（macOS）set -u 下空数组展开
docker compose -p idap -f infrastructure/compose/compose.ai.yml ${ARGS[@]+"${ARGS[@]}"} up -d --build
docker compose -p idap -f infrastructure/compose/compose.ai.yml ${ARGS[@]+"${ARGS[@]}"} ps
echo "[start-ai] ai-api http://localhost:8001/docs（Ollama 首次需 docker exec ollama ollama pull qwen2.5:7b）"
