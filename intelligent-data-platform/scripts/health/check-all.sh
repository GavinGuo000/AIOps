#!/usr/bin/env bash
# ============================================================
# IDAP 全栈健康检查（make health；契约 §13：所有服务健康检查）
# 在 Docker 宿主机执行；HTTP 端点 curl，中间件走容器内探针/TCP。
# 输出表格；任一必需项失败则非零退出（WARN 项不计失败）。
# 用法：bash scripts/health/check-all.sh [超时秒数，默认 8]
# ============================================================
set -euo pipefail

TIMEOUT="${1:-8}"
FAIL=0
ROWS=""

# 记录一行结果：名称 状态 详情（第 4 参 optional 不计失败）
add() {
  ROWS="${ROWS}$(printf '%-22s | %-8s | %s\n' "$1" "$2" "$3")\n"
  if [ "$2" = "FAIL" ] && [ "${4:-required}" != "optional" ]; then
    FAIL=1
  fi
  return 0
}

# HTTP GET 检查（期望 2xx；可标 optional）
http_check() {
  local name="$1" url="$2" expect="${3:-200}" level="${4:-required}"
  local code
  code=$(curl -s -o /dev/null -m "$TIMEOUT" -w '%{http_code}' "$url" 2>/dev/null || echo 000)
  if [ "$code" = "$expect" ] || { [ "$expect" = "2xx" ] && [ "$code" -ge 200 ] 2>/dev/null && [ "$code" -lt 300 ]; }; then
    add "$name" "OK" "$url -> $code"
  else
    add "$name" "FAIL" "$url -> $code" "$level"
  fi
}

# TCP 检查（bash /dev/tcp）
tcp_check() {
  local name="$1" host="$2" port="$3"
  if (exec 3<>"/dev/tcp/${host}/${port}") 2>/dev/null; then
    exec 3<&- 3>&- 2>/dev/null || true
    add "$name" "OK" "${host}:${port} 可连接"
  else
    add "$name" "FAIL" "${host}:${port} 不可连接"
  fi
}

# 容器健康状态检查
container_check() {
  local name="$1"
  local state health
  state=$(docker inspect -f '{{.State.Status}}' "$name" 2>/dev/null || echo missing)
  health=$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' "$name" 2>/dev/null || echo missing)
  if [ "$state" = "running" ] && { [ "$health" = "healthy" ] || [ "$health" = "none" ]; }; then
    add "$name" "OK" "state=$state health=$health"
  elif [ "$state" = "exited" ] && [ "$(docker inspect -f '{{.State.ExitCode}}' "$name" 2>/dev/null || echo 1)" = "0" ]; then
    add "$name" "OK" "一次性容器已正常退出"
  else
    add "$name" "FAIL" "state=$state health=$health"
  fi
}

echo "================ IDAP 健康检查（超时 ${TIMEOUT}s）================"

# ---------- 应用层 ----------
http_check "frontend(门户)"    "http://localhost:3000/health" "200"
http_check "backend(Actuator)" "http://localhost:8080/actuator/health" "200"
http_check "ml-api"            "http://localhost:8002/health" "200"
http_check "ai-api"            "http://localhost:8001/health" "200"
http_check "model-serving"     "http://localhost:8003/health" "200"
http_check "mlflow"            "http://localhost:5000/health" "200"

# ---------- 数据工程 ----------
container_check "kafka"
if docker exec kafka /opt/kafka/bin/kafka-broker-api-versions.sh --bootstrap-server localhost:9092 >/dev/null 2>&1; then
  add "kafka(9092)" "OK" "broker 响应"
else
  add "kafka(9092)" "FAIL" "broker 无响应"
fi
http_check "flink-jobmanager"  "http://localhost:8081/overview" "200"
http_check "flink-sql-gateway" "http://localhost:8083/v1/sessions" "2xx" optional
http_check "spark-master(UI)"  "http://localhost:8082/" "200"
http_check "spark-master(REST)" "http://localhost:6066/v1/version" "200"
http_check "doris-fe(HTTP)"    "http://localhost:8030/api/health" "200"
tcp_check  "doris-fe(MySQL)"   "127.0.0.1" "9030"
tcp_check  "doris-be(HTTP)"    "127.0.0.1" "8040"

# ---------- 基础设施 ----------
container_check "postgres"
container_check "redis"
container_check "minio"
container_check "mysql"
container_check "doris-init"

# ---------- 监控 ----------
http_check "prometheus"  "http://localhost:9090/-/healthy" "200"
http_check "grafana"     "http://localhost:3001/api/health" "200"
http_check "loki"        "http://localhost:3100/ready" "200"
http_check "mlflow-ui"   "http://localhost:5000/" "200" optional

# ---------- 可选 profile 服务（失败不阻塞） ----------
if docker ps --format '{{.Names}}' | grep -q '^ollama$'; then
  http_check "ollama(可选)" "http://localhost:11434/api/tags" "200" optional
else
  add "ollama(可选)" "SKIP" "未启用 profile ollama" optional
fi
if docker ps --format '{{.Names}}' | grep -q '^milvus$'; then
  tcp_check "milvus(可选)" "127.0.0.1" "19530"
else
  add "milvus(可选)" "SKIP" "未启用 profile milvus" optional
fi

printf '%-22s | %-8s | %s\n' "服务" "状态" "详情"
printf '%s\n' "-----------------------+----------+------------------------------"
printf "%b" "$ROWS"

if [ "$FAIL" -ne 0 ]; then
  echo "结果：存在失败项（查看对应容器日志：docker logs <容器>）"
  exit 1
fi
echo "结果：全部必需服务健康 ✔"
