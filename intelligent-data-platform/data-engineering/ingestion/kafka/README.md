# ingestion/kafka — Topic 初始化与消息管理约定

## 职责
创建契约 §11 约定的全部 Kafka topic（Kafka 3.6.1，KRaft 单节点）：

| Topic | 用途 | 生产者 |
| --- | --- | --- |
| ods.orders / ods.users / ods.products | CDC 贴源（debezium-json 信封，key=主键 JSON） | flink-cdc 采集作业 |
| dwd.order_detail | 清洗后订单明细事件（扁平 JSON，含 op） | OdsToDwdJob |
| dwd.user_detail | 用户明细事件（预留扩展） | — |
| **dwd.order_detail_dirty** | 脏数据通道（解析/校验/质量异常，不得无条件丢弃） | OdsToDwdJob / QualityCheckJob |
| dws.order_summary | 用户日订单汇总 | DwdToDwsJob |
| dws.sales_summary | 分钟窗口销售汇总（乱序 10s Watermark） | DwdToDwsJob |

## 启动方式
```bash
# 容器内（apache/kafka:3.6.1 镜像，脚本目录 /opt/kafka/bin）
docker exec -i kafka bash < init-topics.sh

# 宿主机（外部监听 29092）
BOOTSTRAP_SERVERS=localhost:29092 KAFKA_BIN=/path/to/kafka/bin bash init-topics.sh
```

## 配置
- 分区数默认 3（`TOPIC_PARTITIONS`），副本数默认 1（`TOPIC_REPLICATION`，单节点 KRaft 只能为 1）。
- 保留期默认 7 天（`RETENTION_MS=604800000`），cleanup.policy=delete。
- 双监听（契约 §3）：容器间 `kafka:9092`，宿主机 `localhost:29092`。

## 消息格式约定
- ODS：`{before,after,op(c/u/d/r)[,source,ts_ms]}`，key 为主键 JSON（如 `{"order_id":1001}`）。
- DWD 事件：`{order_id,user_id,product_id,amount,status,create_time,update_time,etl_time,op}`。
- DWS 汇总：`{window_start,window_end,product_id,user_id,order_count,total_amount,avg_amount}`。
- JSON Schema 见 `data-engineering/contracts/`。

Topic 的日常 CRUD/积压监控由后端 kafka 模块（AdminClient）与前端页面提供，本脚本只做初始化。
