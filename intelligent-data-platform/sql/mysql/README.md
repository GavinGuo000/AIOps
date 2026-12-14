# sql/mysql — 电商业务源库初始化

## 职责
初始化 MySQL 8.0.36 示例业务库 `shop`（规范 13.1）：

- `orders`：order_id/user_id/product_id/amount/status/create_time/update_time（字段严格按契约 §11）
- `users`、`products`：配套维表
- 示例数据：订单 **1001/1002/1003**、用户 U001~U003、商品 2001~2003
- 账号：
  - `idap_cdc`（dev 密码 `cdc_dev_pwd`）：`SELECT, REPLICATION SLAVE, REPLICATION CLIENT`，供 Flink CDC 全量+增量采集
  - `shop`（dev 密码 `shop_dev_pwd`）：shop 库业务账号，供平台数据源管理连接

## 执行方式
由 infra 域 `compose.infra.yml` 挂载到 MySQL 容器 `/docker-entrypoint-initdb.d` 首次启动自动执行；
也可手工执行：

```bash
mysql -h 127.0.0.1 -P 3306 -u root -p < 01_shop.sql
```

## CDC 前置条件
MySQL 8.0 默认满足：`log_bin=ON`、`binlog_format=ROW`、`binlog_row_image=FULL`、`server_id>0`。
CDC 账号使用 `mysql_native_password` 以兼容 Flink CDC 3.0.1（Debezium 引擎）。

## 注意
- 密码均为 dev 默认值（与根 `.env.example` 一致），生产必须替换。
- 本目录归属 data-engineering 域；PostgreSQL 脚本（sql/postgres）归属 backend-core，勿在此修改。
