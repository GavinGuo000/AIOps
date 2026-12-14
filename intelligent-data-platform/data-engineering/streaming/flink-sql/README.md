# streaming/flink-sql — 三个作业的 Flink SQL 等价脚本

## 职责
供 sql-client 直接使用的 SQL 版本，与 `flink-jobs` 三个 DataStream 作业语义等价：

| 脚本 | 等价作业 | 链路 |
| --- | --- | --- |
| 01_ods_to_dwd.sql | OdsToDwdJob | ods.orders → Iceberg dwd.order_detail（upsert/物理删除）+ Kafka dwd.order_detail + 脏数据双通道 |
| 02_dwd_to_dws.sql | DwdToDwsJob | dwd.order_detail → 1 分钟窗口（乱序 10s）→ Kafka dws.sales_summary + Doris ads_product_sales + Kafka dws.order_summary |
| 03_quality_check.sql | QualityCheckJob | dwd.order_detail → 规则检查 → 脏数据双通道 + 通过计数 |

## 前置依赖（flink/lib，版本按契约 §2）
- flink-sql-connector-kafka-3.1.0-1.18.jar
- iceberg-flink-runtime-1.18-1.5.2.jar + iceberg-aws-bundle-1.5.2.jar
- postgresql-42.7.3.jar、hadoop-common（或 HADOOP_CLASSPATH）
- flink-doris-connector-1.18-1.6.1.jar（02 脚本写 Doris）
- sql/iceberg 建表脚本已执行（01_catalog.sql + 03_dwd.sql）

## 启动方式
```bash
# flink-jobmanager 容器内；-i 初始化 catalog，-f 执行作业脚本
./bin/sql-client.sh -i /opt/flink-jobs/sql/01_catalog.sql -f /opt/flink-jobs/sql/01_ods_to_dwd.sql
./bin/sql-client.sh -i /opt/flink-jobs/sql/01_catalog.sql -f /opt/flink-jobs/sql/02_dwd_to_dws.sql
./bin/sql-client.sh -i /opt/flink-jobs/sql/01_catalog.sql -f /opt/flink-jobs/sql/03_quality_check.sql
```
checkpoint 间隔 30s、EXACTLY_ONCE、外部化保留，均在脚本内 SET。

## 与 DataStream 版的差异（等价性边界）
1. **窗口字段时间格式**：SQL 版 window_start/window_end 为 TIMESTAMP（JSON 输出 ISO 字符串）；
   DataStream 版为 epoch 毫秒。`contracts/dws-summary.schema.json` 对两者均兼容。
2. **脏数据位点**：SQL 的 raw/json 格式拿不到 partition/offset，填 -1；DataStream 版精确记录。
3. **质量阻断策略**：SQL 版等价 `route-dirty`（记录级阻断+留存）；`fail-job` 链路级阻断
   与规则级 pass/fail 指标请使用 DataStream 版 QualityCheckJob。
4. **Doris 写入**：SQL 版用 flink-doris-connector（Stream Load）；DataStream 版用 JDBC。
   两者对 Unique Key 表均为幂等 upsert。
5. **Iceberg 删除**：SQL 版通过"按 order_id 去重（LAST_VALUE）+ op=d 过滤回撤"产生 -D，
   upsert sink 生成 equality delete，与 DataStream 版 RowKind.DELETE 等价。
