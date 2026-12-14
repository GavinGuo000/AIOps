#!/usr/bin/env bash
# ============================================================
# PostgreSQL 初始化校验/补执行（可重入）
# 正常流程由 compose.infra.yml 首次启动自动执行 sql/postgres（挂载 initdb.d）。
# 本脚本用于：① 等待就绪并校验库表；② 数据卷非首次创建时（initdb.d 不执行）
#   手工按序补执行 00→05 + 血缘种子（脚本均幂等）。
# 用法：bash scripts/init/init-postgres.sh [force]
#   force：跳过"表已存在"检查，强制按序重放全部脚本（依赖脚本自身幂等性）
# ============================================================
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
PG_USER="${POSTGRES_USER:-idap}"
PG_DB="${POSTGRES_DB:-idap}"
MAX_WAIT="${MAX_WAIT:-120}"
FORCE="${1:-}"

echo "[init-postgres] 等待 postgres 就绪（容器 ${PG_USER}@${PG_DB}）..."
i=0
until docker exec postgres pg_isready -U "$PG_USER" -d "$PG_DB" >/dev/null 2>&1; do
  i=$((i + 1)); [ "$i" -ge "$MAX_WAIT" ] && { echo "[init-postgres] 错误：postgres 未就绪" >&2; exit 1; }
  sleep 5
done
echo "[init-postgres] postgres 已就绪"

psql_run() { docker exec -i postgres psql -v ON_ERROR_STOP=1 -U "$PG_USER" -d "$1" < "$2"; }

# 三个库必须存在（00_databases.sql 创建 mlflow / iceberg_catalog）
for db in "$PG_DB" mlflow iceberg_catalog; do
  if ! docker exec postgres psql -U "$PG_USER" -d postgres -tAc "SELECT 1 FROM pg_database WHERE datname='$db'" | grep -q 1; then
    echo "[init-postgres] 库 $db 不存在，执行 00_databases.sql"
    psql_run postgres "$ROOT/sql/postgres/00_databases.sql"
  fi
done

# 表存在性检查：sys_user 存在则默认跳过（01~05 均含 IF NOT EXISTS/幂等种子）
if [ "$FORCE" != "force" ] && docker exec postgres psql -U "$PG_USER" -d "$PG_DB" -tAc \
  "SELECT 1 FROM information_schema.tables WHERE table_name='sys_user'" | grep -q 1; then
  echo "[init-postgres] 平台表已存在，跳过建表（如需重放请传参数 force）"
else
  # 按文件名顺序执行（契约 §7）
  for f in "$ROOT"/sql/postgres/0*.sql; do
    echo "[init-postgres] 执行 $(basename "$f")"
    psql_run "$PG_DB" "$f"
  done
fi

# 血缘种子（幂等，契约 §11/§12.4）
echo "[init-postgres] 写入数据血缘种子 lineage-seed.sql"
docker exec -i postgres psql -v ON_ERROR_STOP=1 -U "$PG_USER" -d "$PG_DB" \
  < "$ROOT/data-engineering/governance/lineage/lineage-seed.sql"

# 校验
CNT=$(docker exec postgres psql -U "$PG_USER" -d "$PG_DB" -tAc "SELECT count(*) FROM de_lineage WHERE deleted=0")
echo "[init-postgres] 完成：de_lineage 血缘边 ${CNT} 条"
