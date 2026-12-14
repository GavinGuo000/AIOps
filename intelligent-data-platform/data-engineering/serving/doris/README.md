# serving/doris — Doris 服务层示例与查询

## 职责
Doris 2.1.3 ADS 服务层的导入示例、样例数据与常用查询。建表 DDL 见 `sql/doris/01_ads.sql`
（四张 Unique Key 表：ads_order_detail / ads_product_sales / ads_order_daily / ads_sales_forecast）。

## 端口与账号（契约 §3）
| 用途 | 地址 | 账号 |
| --- | --- | --- |
| 查询（MySQL 协议） | doris-fe:9030（宿主机 localhost:9030） | idap_reader / reader_dev_pwd（只读）；root / 空（dev 管理） |
| Stream Load 导入（HTTP） | doris-fe:8030（307 重定向到 BE 8040） | root（需 LOAD 权限） |

## 文件
| 文件 | 说明 |
| --- | --- |
| stream-load-example.sh | curl Stream Load 示例：导入 sample-orders.json 到 ads.ads_order_detail |
| sample-orders.json | 订单样例 1001/1002/1003（与 sql/mysql/01_shop.sql 一致） |
| queries.sql | 常用查询：近30天Top10商品、日趋势、实时/离线对比、预测vs实际、MAPE 等 |

## 使用
```bash
# 导入示例（容器网络内；宿主机用 DORIS_FE_URL=http://localhost:8030）
bash data-engineering/serving/doris/stream-load-example.sh

# 查询（只读账号）
mysql -h doris-fe -P 9030 -u idap_reader -p'reader_dev_pwd' ads \
  < data-engineering/serving/doris/queries.sql
```

## Stream Load 要点
- `curl --location-trusted`：跟随 FE 307 重定向并保留 Authorization 头。
- `format:json` + `strip_outer_array:true`：导入 JSON 数组。
- `label` 唯一：Doris 以 label 做导入幂等标识，重复 label 返回 Label Already Exists。
- 响应 `Status=Success` 或 `Publish Timeout` 均为成功；失败查看 `Message`/`ErrorURL`。
- 目标表 Unique Key（merge-on-write）：重复导入同主键数据为覆盖更新（幂等）。
- Spark 作业批量导入见 `batch/spark`（DorisStreamLoader，同一协议）。

## 数据来源
- ads_order_detail：OdsToDwdJob 链路 / DorisSyncJob / HistoryBackfillJob
- ads_product_sales：Flink DwdToDwsJob 分钟窗口按日累计 JDBC upsert
- ads_order_daily：Spark OrderDailySummaryJob / HistoryBackfillJob Stream Load
- ads_sales_forecast：ml model-serving 推理后 Stream Load