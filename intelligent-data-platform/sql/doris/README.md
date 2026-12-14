# sql/doris — Doris ADS 服务层初始化

## 职责
在 Doris 2.1.3 中创建 `ads` 库与四张 **Unique Key 模型**（merge-on-write）表，
支持幂等 upsert（重复写入同主键为覆盖更新）：

| 表 | Unique Key | 写入方 |
| --- | --- | --- |
| ads_order_detail | order_id | OdsToDwdJob（经 DorisSyncJob）/ 历史补数 |
| ads_product_sales | product_id + stat_date | DwdToDwsJob（分钟窗口→按日累计） |
| ads_order_daily | stat_date + product_id | Spark OrderDailySummaryJob / HistoryBackfillJob |
| ads_sales_forecast | product_id + forecast_date | ml model-serving 推理结果 |

只读账号 `idap_reader`（dev 密码 `reader_dev_pwd`）仅授予 `ads.*` 的 `SELECT_PRIV`，
供后端 serving 查询与 AI 智能问数使用。

## 执行方式
```bash
mysql -h 127.0.0.1 -P 9030 -u root < 01_ads.sql
```
（Doris FE 查询端口 9030，MySQL 协议；root 默认空密码，见 .env.example）

## 端口约定（契约 §3）
- 查询：`doris-fe:9030`（宿主机 9030）
- Stream Load：`http://doris-fe:8030/api/{db}/{table}/_stream_load`（FE 307 重定向到 BE 8040）

## 注意
- 单 BE 部署，`replication_allocation` 副本数为 1。
- 密码为 dev 默认值，生产必须替换。
