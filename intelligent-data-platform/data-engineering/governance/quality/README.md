# governance/quality — 数据质量检查

## 职责
按 `rules.yaml` 对 Doris ADS / Iceberg DWD 执行 7 类质量规则
（NOT_NULL / UNIQUE / GREATER_THAN / LESS_THAN / RANGE / REGEX / TIMELINESS），
结果写入 PG `de_quality_result`，规则自动登记到 `de_quality_rule`
（表结构见 `sql/postgres/02_data_engineering.sql`，后端 /governance/rules、/governance/results 可查）。

## 运行方式（运行环境容器内，开发机禁止安装依赖/执行）
```bash
pip install -r requirements.txt        # psycopg2-binary 2.9.9 + PyYAML 6.0.1
python3 run_quality.py                 # 全部启用规则
python3 run_quality.py --dry-run       # 仅打印 SQL
python3 run_quality.py --engine doris  # 只查 Doris
```
依赖客户端：`mysql`（Doris FE 9030）、`spark-sql`（Iceberg JdbcCatalog，Spark 3.5.1 发行包）。
建议由后端 scheduler 定时触发（如每小时），ERROR 失败时阻断下游任务。

## 阻断策略（契约 §12.3）
- `severity: ERROR` 规则失败或执行异常 → 进程 **exit 2**（调度据此阻断下游）。
- `severity: WARN` 仅记录告警 → exit 0。
- 流式链路的记录级阻断见 `streaming/flink-jobs` QualityCheckJob（route-dirty/fail-job）。

## 判定口径
| 类型 | 违规行判定 |
| --- | --- |
| NOT_NULL | 字段 IS NULL |
| UNIQUE | COUNT(*) - COUNT(DISTINCT 字段) |
| GREATER_THAN | 非空且 <= value |
| LESS_THAN | 非空且 >= value |
| RANGE | 非空且超出 [lo, hi] |
| REGEX | 非空且不匹配（Doris NOT REGEXP / Spark NOT RLIKE） |
| TIMELINESS | 时间 > 当前时间 + value 分钟（未来时间容忍） |

空值不参与比较/正则判定（由 NOT_NULL 规则单独负责）；空表 SUM 为 NULL 按 0 处理，通过率 100%。

## 配置
环境变量缺省为 dev 默认值（与 .env.example 一致）：POSTGRES_*、DORIS_FE_HOST/DORIS_QUERY_PORT/
DORIS_USER/DORIS_PASSWORD、ICEBERG_WAREHOUSE/MINIO_ENDPOINT/MINIO_ROOT_USER/MINIO_ROOT_PASSWORD、
SPARK_MASTER（默认 local[2]）。

## 偏差说明
- PyYAML 6.0.1 不在契约版本矩阵中（rules.yaml 解析必需），已在 requirements.txt 注明。
- 脚本侧主键生成：毫秒时间戳<<20 + 进程内序列（BIGINT），与后端雪花 ID 不冲突；
  规则按 name 幂等登记，重复执行不产生重复规则。