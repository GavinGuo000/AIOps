# scripts — 运维脚本

所有脚本 `set -euo pipefail`、可重入、中文注释；在 Docker 宿主机（仓库根目录）执行。

| 目录 | 脚本 | 用途 |
| --- | --- | --- |
| init/ | init-all.sh | 总初始化：PostgreSQL 就绪 → MinIO 建桶 → Kafka Topic → Doris 建表 → 血缘种子 |
| init/ | init-postgres.sh / init-minio.sh / init-doris.sh | 分步初始化（被 init-all 编排，可单独执行） |
| start/ | start-all.sh / start-infra.sh / start-data.sh / start-ml.sh / start-ai.sh | 按服务域分批启动（等价 make 目标） |
| stop/ | stop-all.sh | 按反向依赖顺序停止全部服务 |
| health/ | check-all.sh | 全部服务健康端点检查，表格输出，失败非零退出 |
| migration/ | archive-logs.sql | 日志表（操作日志/质量结果/推理日志/AI 执行日志）90 天归档 |

## 使用

```bash
cp .env.example .env
make network && make up     # 或 scripts/start/start-all.sh
bash scripts/init/init-all.sh      # 等价 make init
bash scripts/health/check-all.sh   # 等价 make health
```

依赖：docker、curl、psql（或 docker exec postgres）、mysql 客户端（或 docker exec mysql）。
跨容器操作优先使用 `docker exec`，宿主机无需安装客户端。
