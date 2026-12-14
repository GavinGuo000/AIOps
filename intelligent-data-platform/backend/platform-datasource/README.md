# platform-datasource（数据源管理）

> 本轮交付：pom（依赖齐全）+ src 骨架 + README；业务源码由 backend-business 域代理填充，无需改 pom。

## 职责

de_datasource CRUD、连接测试、数据库/数据表/字段元数据查询（契约 §9）。
支持 MySQL/PostgreSQL（Doris 走 MySQL 协议）。

## 启动方式

非启动模块，由 `platform-web-api` 统一启动（`mvn -pl platform-web-api -am spring-boot:run`）。

## 配置

数据源记录存 de_datasource 表（sql/postgres/02_data_engineering.sql）；
示例源 mysql:3306/shop（种子 05_seed.sql）。连接密码生产须加密存储。

## API（前缀 /api/v1，权限 de:datasource:*）

- GET/POST /datasources、GET/PUT/DELETE /datasources/{id}
- POST /datasources/{id}/test
- GET /datasources/{id}/databases
- GET /datasources/{id}/tables?database=
- GET /datasources/{id}/columns?database=&table=

## 依赖

platform-common/auth、mysql-connector-j 8.3.0、postgresql 42.7.3。

## 测试要求

JUnit5 + Mockito + MockMvc（standalone），连接测试用 mock DataSource/DriverManager 封装，不依赖外部服务。
