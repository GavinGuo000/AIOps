# platform-common（公共模块）

## 职责

全仓 Java 公共基础（契约 §5/§7/§8）：

- `api/R<T>`：统一响应 `{code,message,data,timestamp,traceId}`
- `api/PageResult<T>` / `api/PageQuery`：分页响应 `{records,total,page,size}` 与请求 `page/size`
- `exception/BizException` + `ErrorCode` + `GlobalExceptionHandler`：错误码 200/400xx/40100/40300/40400/50300/50000，HTTP 状态与 code 对应
- `filter/TraceIdFilter`：MDC traceId（UUID）+ 响应头 `X-Trace-Id`，透传上游合法 traceId
- `config/MybatisPlusConfig`：分页插件（PostgreSQL 方言，单页上限 1000）+ 防全表更新删除
- `handler/AutoFillMetaObjectHandler`：公共字段自动填充 create_time/update_time/create_by/update_by（操作人经 `OperatorProvider`，auth 模块提供 SecurityContext 实现）
- `entity/BaseEntity`：id（雪花）/createTime/updateTime/createBy/updateBy/deleted（@TableLogic）
- `constant/CommonConstants`：API 前缀、traceId 键、透传头 X-User-Id/X-Username 等

## 启动方式

非启动模块，作为依赖被其他模块引用；由 `platform-web-api` 统一启动。

## 配置

逻辑删除全局配置在 web-api 的 `application.yml`（`mybatis-plus.global-config.db-config.logic-delete-*`）。
本模块无独立环境变量。

## API

无对外 REST API。安全类异常（403/401）由 auth 模块 `SecurityExceptionHandler` 处理。

## 测试

`mvn -pl platform-common test`：R 结构/错误码映射/全局异常处理（JUnit5，无外部依赖）。
