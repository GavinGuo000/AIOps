#!/usr/bin/env bash
# ============================================================
# E2E 公共函数库（被 run-e2e.sh 与 steps/*.sh source）
# 在 Docker 宿主机执行（契约 §13）；变量默认值与根 .env.example 一致
# ============================================================
set -euo pipefail

E2E_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
E2E_REPO="$(cd "$E2E_ROOT/../.." && pwd)"
cd "$E2E_REPO"

# 读取根 .env（存在则覆盖默认值）
if [ -f "$E2E_REPO/.env" ]; then
  set -a; . "$E2E_REPO/.env"; set +a
fi

# ---------- 常量 ----------
E2E_ORDER_ID="${E2E_ORDER_ID:-9000001}"
E2E_MODEL_NAME="${E2E_MODEL_NAME:-e2e-sales-forecast}"
E2E_EXPERIMENT="${E2E_EXPERIMENT:-idap-e2e}"
MYSQL_ROOT_PASSWORD="${MYSQL_ROOT_PASSWORD:-mysql_dev_pwd}"
BACKEND_URL="${BACKEND_URL:-http://localhost:8080}"
ML_API_URL="${ML_API_URL:-http://localhost:8002}"
AI_API_URL="${AI_API_URL:-http://localhost:8001}"
SERVING_URL="${SERVING_URL:-http://localhost:8003}"
MLFLOW_URL="${MLFLOW_URL:-http://localhost:5000}"

log()  { echo "[e2e] $*"; }
die()  { echo "[e2e] 失败：$*" >&2; exit 1; }

# 轮询 HTTP 直到 2xx（超时秒数默认 60）
wait_url() {
  local url="$1" timeout="${2:-60}" i=0
  until curl -sf -m 5 -o /dev/null "$url"; do
    i=$((i + 5)); [ "$i" -ge "$timeout" ] && die "等待超时：$url"
    sleep 5
  done
}

# 登录 backend 获取 JWT（契约 §6 admin/admin123）
get_token() {
  local resp
  resp=$(curl -sf -m 10 -X POST "$BACKEND_URL/api/v1/auth/login" \
    -H 'Content-Type: application/json' \
    -d '{"username":"admin","password":"admin123"}') \
    || die "backend 登录失败（确认 make backend-up 与种子数据）"
  TOKEN=$(echo "$resp" | sed -n 's/.*"token":"\([^"]*\)".*/\1/p')
  [ -n "$TOKEN" ] || die "登录响应无 token: $resp"
  export TOKEN
}

# 带认证的 API 调用（$1=方法 $2=URL $3=BODY，输出响应体）
api() {
  local method="$1" url="$2" body="${3:-}"
  if [ -n "$body" ]; then
    curl -sf -m 60 -X "$method" "$url" -H "Authorization: Bearer $TOKEN" \
      -H 'Content-Type: application/json' -d "$body"
  else
    curl -sf -m 60 -X "$method" "$url" -H "Authorization: Bearer $TOKEN"
  fi
}

# Doris 查询（容器方式，无需宿主机 mysql）
doris_query() {
  docker run --rm --network idap-net mysql:8.0.36 \
    mysql -h doris-fe -P 9030 -uroot ${DORIS_PASSWORD:+-p"$DORIS_PASSWORD"} -N -e "$1"
}

# PostgreSQL 查询
pg_query() {
  docker exec postgres psql -U "${POSTGRES_USER:-idap}" -d "${POSTGRES_DB:-idap}" -tAc "$1"
}
