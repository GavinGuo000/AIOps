# platform-serving（Doris 数据服务）

## 职责

Doris 库表元数据、只读 SQL 查询（强制 SELECT 校验 + LIMIT + 超时）、查询历史（de_query_log）、
Stream Load 写入（契约 §8/§9）。

## 启动方式

非启动模块，由 `platform-web-api` 统一启动。

## 配置

| 环境变量 | 默认 | 说明 |
| --- | --- | --- |
| DORIS_FE_HOST | doris-fe | FE 主机 |
| DORIS_QUERY_PORT | 9030 | MySQL 协议查询端口 |
| DORIS_HTTP_PORT | 8030 | Stream Load FE HTTP 端口 |
| DORIS_READONLY_USER / DORIS_READONLY_PASSWORD | idap_reader / … | 查询只读账号（sql/doris/01_ads.sql 创建） |
| DORIS_USER / DORIS_PASSWORD | root / 空 | Stream Load 写入账号 |
| IDAP_SERVING_MAX_ROWS | 5000 | 查询行数硬上限 |
| IDAP_SERVING_MAX_TIMEOUT_SECONDS | 300 | 查询超时硬上限 |

## API（前缀 /api/v1，权限 de:doris:*）

- `GET /serving/doris/databases` / `GET /serving/doris/tables?database=` /
  `GET /serving/doris/table-schema?database=&table=`（de:doris:list）
- `POST /serving/query` {sql,database,limit,timeoutSeconds}（de:doris:query）
- `GET /serving/query-history`（de:doris:query，分页）
- `POST /serving/stream-load`（de:doris:stream-load）

## SQL 只读校验（Java 侧轻量校验）

`ReadOnlySqlValidator`：去注释 → 首关键字白名单（SELECT/SHOW/DESC/DESCRIBE/EXPLAIN/WITH）→
禁多语句（分号仅允许结尾）→ DDL/DML 关键字黑名单；`enforceLimit` 缺 LIMIT 自动补全、
超上限改写。每次执行写 de_query_log（SUCCESS/FAILED/REJECTED，含执行人/耗时/行数）。

> 说明：Java 侧为轻量预处理；智能问数链路在 ai-api 侧另有 sqlglot AST 强校验
> （只读 + 表/字段权限 + LIMIT + 超时），二者互补。

## Stream Load

HTTP PUT `http://doris-fe:8030/{db}/{table}/_stream_load`，头 `Expect:100-continue`、
`label`（缺省自动生成 `idap-{db}-{table}-{ts}`）、`format`（json 附 strip_outer_array=true）、
`columns`/`column_separator` 及自定义 properties。FE 返回 **307 Temporary Redirect** 指向 BE，
客户端禁用自动重定向并显式向 Location 重发同一 PUT（Apache HttpClient 4.5，
JDK HttpClient 禁止设置 Expect 受限头故不用）。响应解析 Doris JSON 结果。

## 依赖

platform-common/auth、mysql-connector-j 8.3.0（Doris FE MySQL 协议）、httpclient 4.5.14。

## 测试

```bash
mvn -pl platform-serving test   # 在 Docker 构建阶段或 CI 执行（开发机禁止构建）
```

覆盖：只读校验（DML/多语句/注释绕过/LIMIT 改写）、查询服务成功/拦截/失败写日志、
Stream Load 307 重定向与请求头断言、50300 降级、控制器统一响应与权限注解。
