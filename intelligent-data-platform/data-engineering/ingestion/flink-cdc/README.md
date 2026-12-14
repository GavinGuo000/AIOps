# ingestion/flink-cdc — MySQL → Kafka 实时采集

## 职责
以 Flink CDC（flink-sql-connector-mysql-cdc **3.0.1**，Flink **1.18.1**）采集
MySQL `shop.orders/users/products` 的全量快照 + 增量 Binlog，写入 Kafka ODS topic
（`ods.orders` / `ods.users` / `ods.products`），值格式 **debezium-json**，key 为主键 JSON。

## 文件
- `01_mysql_cdc_to_kafka.sql`：三条链路（STATEMENT SET 一个作业提交）

## 启动方式
前置：`sql/mysql/01_shop.sql` 已执行（含 `idap_cdc` 账号）、Kafka topic 已创建
（`../kafka/init-topics.sh`）、flink/lib 已放入 mysql-cdc 与 kafka sql-connector jar。

```bash
# flink-jobmanager 容器内
./bin/sql-client.sh -f /opt/flink-jobs/sql/01_mysql_cdc_to_kafka.sql
```

也可由后端 ingestion 模块通过 Flink REST（`http://flink-jobmanager:8081`）管理作业
（sql-client 提交的作业同样出现在 /jobs/overview，可 stop/savepoint）。

## 关键参数说明
| 参数 | 值 | 说明 |
| --- | --- | --- |
| execution.checkpointing.interval | 30s | checkpoint 间隔；binlog 位点随 checkpoint 持久化 |
| server-id | 5401-5404 等区间 | 每个并行 subtask 使用区间内唯一 id，避免与其他 CDC 客户端冲突 |
| scan.startup.mode | initial | 先全量快照再无缝切增量；从 checkpoint/savepoint 恢复时自动续读位点 |
| scan.incremental.snapshot.enabled | true | 无锁增量快照，全量阶段可并行、可 checkpoint |
| server-time-zone | Asia/Shanghai | 与 MySQL 会话时区一致，保证 DATETIME 转换正确 |
| sink.delivery-guarantee | exactly-once | Kafka 事务写（transaction.timeout.ms=900000 > checkpoint 间隔） |

### 断点恢复
1. 作业失败：Flink 按重启策略从最近 checkpoint 恢复，CDC 位点（binlog file+pos / GTID）
   保存在状态中，续读不丢不重（配合事务 sink）。
2. 计划内停机：`stop-with-savepoint` 后从 savepoint 恢复，同样续读位点。
3. **无状态重跑**（丢弃状态）：`scan.startup.mode=initial` 会重新全量快照；
   下游 Iceberg upsert / Doris Unique Key 幂等，重跑不产生重复数据。
4. 指定位点重放：可改 `scan.startup.mode='specific-offset'` +
   `scan.startup.specific-offset.file/pos`（或 `timestamp` + 毫秒时间戳）。

## 交付语义（必须明确的边界）
- **MySQL → Flink CDC source**：精确一次。位点与快照切分状态随 checkpoint 一致保存，
  恢复后从位点续读。
- **Flink → Kafka sink**：本脚本配置 `sink.delivery-guarantee=exactly-once`，
  两阶段提交 + Kafka 事务，**端到端精确一次**（读已提交消费者视角）。
  代价：消息可见性延迟到 checkpoint 完成（≤30s）；事务超时需大于 checkpoint 间隔+超时。
- 若将 sink 降级为 `at-least-once`（更低延迟），故障恢复可能产生重复消息；
  下游按主键幂等兜底：Iceberg `dwd.order_detail` 主键 upsert（equality delete）、
  Doris Unique Key 覆盖写，重复消息不影响最终结果。
- **信封说明**：Flink debezium-json 格式输出 `{before,after,op}`；契约 §11 信封中的
  `source/ts_ms` 为原生 Debezium 字段，本链路不产生，下游解析器（OdsToDwdJob）
  将其视为可选字段，两种信封均兼容。

## 配置
连接参数在 SQL 内以 dev 默认值书写（与 `.env.example` 一致）；生产部署时由
backend ingestion 模块按数据源配置渲染同名参数后提交，禁止硬编码真实密钥。
