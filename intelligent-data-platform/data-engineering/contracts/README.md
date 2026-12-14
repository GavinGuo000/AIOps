# contracts — 数据契约（JSON Schema）

## 职责
数据工程域跨模块/跨域的数据结构契约（契约 §11），JSON Schema draft 2020-12，
字段统一 snake_case。后端 ingestion/streaming/serving 与 ml-platform 消费数据时以此为准。

| Schema | 数据 | 生产方 | 消费方 |
| --- | --- | --- | --- |
| orders.schema.json | 订单业务行（shop.orders / Debezium payload.after） | MySQL CDC | ingestion/flink-cdc、streaming 解析 |
| dwd-event.schema.json | DWD 订单事件（Kafka dwd.order_detail） | OdsToDwdJob | DwdToDwsJob、QualityCheckJob、backend streaming |
| dws-summary.schema.json | 分钟窗口销售汇总（Kafka dws.sales_summary） | DwdToDwsJob | backend serving、ml-platform |

## 约定
- 时间字段：平台 JSON 统一 ISO-8601 字符串；orders.schema.json 额外兼容 Debezium
  DATETIME 的 epoch 毫秒序列化；dws-summary 窗口时间双格式（见下）。
- 金额：number（对应 DECIMAL(18,2)，两位小数）。
- op 枚举：c/u/d/r（Debezium 语义）；op=d 为删除事件，聚合侧过滤。
- 脏数据不走上述契约：原始报文 + 错误原因见 Kafka/Iceberg `dwd.order_detail_dirty`
  （raw/error_type/error_message/order_id/source_topic/source_partition/source_offset/event_time/etl_time）。

## 校验方式
```bash
# 运行环境（Python 3.11）：pip install jsonschema 后
python3 -c "import json,jsonschema; jsonschema.validate(json.load(open('event.json')), json.load(open('dwd-event.schema.json')))"
```
后端 Java 侧可用 networknt json-schema-validator 加载同一份 Schema。

## 偏差说明
- dws-summary 窗口时间：DataStream 作业为 epoch 毫秒，flink-sql 变体为 ISO 字符串，
  Schema 用 oneOf 双格式兼容（消费方须同时支持）。
- flink-sql 变体脏数据位点固定 -1（SQL 无法取 Kafka 元数据），不影响本目录三个 Schema。