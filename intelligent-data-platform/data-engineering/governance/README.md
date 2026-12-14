# governance — 数据治理（质量 / 元数据 / 血缘）

## 职责
契约 §12.3/§12.4 的数据治理落地，结果统一写入 PG idap 库 de_* 表
（表结构见 `sql/postgres/02_data_engineering.sql`，后端 governance 模块读写 API）：

| 子模块 | 内容 | 落库 |
| --- | --- | --- |
| quality/ | rules.yaml（7 类规则）+ run_quality.py（Doris/Iceberg 双引擎检查，ERROR 阻断 exit 2） | de_quality_rule / de_quality_result |
| metadata/ | collect_metadata.py（MySQL/Doris information_schema + Iceberg DESCRIBE 采集） | de_metadata |
| lineage/ | lineage-seed.sql（全链路血缘种子，幂等） | de_lineage |

## 运行环境
Python 3.11 + psycopg2-binary 2.9.9（quality 另需 PyYAML 6.0.1，契约矩阵外偏差已注明）；
执行客户端：mysql CLI（Doris FE 9030 / MySQL 3306）、spark-sql（Spark 3.5.1 + Iceberg 1.5.2）。
**开发机禁止安装依赖/执行**，脚本在运行环境容器内由后端 scheduler 或人工触发。

## 快速开始
```bash
# 质量检查（ERROR 失败 exit 2 阻断下游；--dry-run 仅打印 SQL）
python3 quality/run_quality.py

# 元数据采集（按表全量刷新）
python3 metadata/collect_metadata.py

# 血缘初始化（幂等）
psql -h postgres -U idap -d idap -f lineage/lineage-seed.sql
```

## 与流式质量检查的关系
- 本模块为**批量/事后**检查（表级统计，结果落库供 API/前端展示）。
- 流式**记录级**检查见 `streaming/flink-jobs` QualityCheckJob 与 `streaming/flink-sql/03_quality_check.sql`
  （异常路由脏数据双通道，ERROR 策略 route-dirty/fail-job）。