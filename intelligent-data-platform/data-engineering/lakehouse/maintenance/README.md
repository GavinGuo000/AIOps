# lakehouse/maintenance — Iceberg 表维护

## 职责
通过 Spark SQL `CALL` 存储过程（Iceberg 1.5.2 + IcebergSparkSessionExtensions）执行表维护：

| 脚本 | 存储过程 | 作用 |
| --- | --- | --- |
| 01_rewrite_data_files.sql | system.rewrite_data_files | 小文件合并（目标 128MB），降低元数据/查询开销 |
| 02_expire_snapshots.sql | system.expire_snapshots | 快照过期（默认保留 7 天且至少 5 个），控制元数据膨胀 |
| 03_remove_orphan_files.sql | system.remove_orphan_files | 清理不被快照引用的孤儿文件（默认 3 天前，防误删在写文件） |

SQL 为占位符模板（`${CATALOG}/${TABLE}/${OLDER_THAN}` 等），由运行器渲染。

## 启动方式
```bash
# 默认维护全部核心表（local[*]；容器内可设 SPARK_MASTER=spark://spark-master:7077）
bash run-maintenance.sh

# 指定表与保留期
TABLES="dwd.order_detail dws.order_daily" RETENTION_DAYS=14 bash run-maintenance.sh
```
依赖：spark-sql 可执行（Spark 3.5.1）、iceberg-spark-runtime-3.5_2.12-1.5.2 与
iceberg-aws-bundle-1.5.2 在 Spark classpath（可用 `--jars` 或放入 spark/jars；
batch/spark 的 fat-jar 已包含，亦可 `spark-sql --jars idap-spark-jobs-1.0.0.jar`）。

## REST 提交方式（后端 lakehouse / scheduler，无需 spark-sql CLI）
三个模板已纳入 batch/spark fat-jar 资源（`src/main/resources/sql/maintenance/`，与本目录内容同步），
init 容器分发到共享卷 `/opt/spark-jobs/sql/maintenance/`，经通用 SQL 运行器提交：
```bash
spark-submit --master spark://spark-master:7077 --deploy-mode cluster \
  --class com.idap.spark.SparkSqlRunnerJob \
  /opt/spark-jobs/idap-spark-jobs-1.0.0.jar \
  --sql-file /opt/spark-jobs/sql/maintenance/01_rewrite_data_files.sql \
  --var TABLE=dwd.order_detail --var TARGET_FILE_SIZE=134217728
```
占位符由 `--var KEY=VALUE` 渲染（CATALOG 缺省 iceberg；时间变量由后端按保留期计算传入）。
REST 6066 提交示例与退出码约定见 `batch/spark/README.md`「通用 SQL 运行器」。

## 调度建议
- 每日低峰执行一次（可由 backend scheduler / DolphinScheduler 触发）。
- 快照保留期与 Time Travel 需求对齐：过期后无法回溯更早版本。
- 孤儿清理保留期必须大于最长写入作业运行时间。

## 配置
Catalog/MinIO/PG 连接均走环境变量（dev 默认值与 .env.example 一致），见脚本头部注释。
