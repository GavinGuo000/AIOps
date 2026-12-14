# IDAP 后端（Spring Boot 模块化单体）

契约基准：`docs/development/engineering-contracts.md`（§2 版本、§5 响应、§6 认证、§7 数据库、§8 Java 契约、§9 API 目录）。

## 模块结构

| 模块 | 职责 | 本轮状态 |
| --- | --- | --- |
| platform-common | 统一响应 R/PageResult、BizException/GlobalExceptionHandler、TraceIdFilter、MyBatis-Plus 配置、公共字段填充 | 完整源码+测试 |
| platform-auth | JWT（jjwt 0.12.5 HS256）、SecurityConfig、login/logout/me、Redis 登录失败锁定 | 完整源码+测试 |
| platform-system | 用户/角色/权限/菜单/操作日志、@OperationLog AOP、RBAC 权限装配 | 完整源码+测试 |
| platform-datasource | 数据源管理 | pom+骨架（源码由 backend-business 填充） |
| platform-ingestion | CDC 采集 + Kafka 管理 | pom+骨架 |
| platform-streaming | Flink 作业管理 | pom+骨架 |
| platform-lakehouse | Iceberg 湖仓管理 | pom+骨架 |
| platform-batch | Spark 作业管理 | pom+骨架 |
| platform-serving | Doris 查询/Stream Load | pom+骨架 |
| platform-governance | 质量/元数据/血缘 | pom+骨架 |
| platform-scheduler | DolphinScheduler 集成 | pom+骨架 |
| platform-ml | 代理 ml-api / model-serving | pom+骨架 |
| platform-ai | 代理 ai-api | pom+骨架 |
| platform-web-api | 唯一启动模块（聚合全部模块）+ Dashboard | 完整源码 |

依赖方向：`system → auth → common`；业务模块 → `common/auth`；`web-api → 全部`。
auth 不直接访问 sys_* 表：定义 `LoginUserLoader` 接口，由 system 的 `LoginUserLoaderImpl` 实现（用户+角色+权限联查）。

## 技术版本（契约 §2 固定，禁止 latest）

Java 21 / Spring Boot 3.2.5 / MyBatis-Plus 3.5.5（spring-boot3-starter）/ jjwt 0.12.5 /
springdoc 2.3.0 / mysql-connector-j 8.3.0 / postgresql 42.7.3 / Iceberg 1.5.2 /
kafka-clients 3.6.1 / httpclient 4.5.14 / maven-shade 3.5.1。

## 启动方式

唯一启动类：`platform-web-api` 的 `com.idap.web.IdapApplication`
（`scanBasePackages="com.idap"`、`@MapperScan("com.idap.**.mapper")`）。

```bash
# 本机开发（需先启动 postgres/redis，见 infrastructure/compose.infra.yml）
mvn -pl platform-web-api -am spring-boot:run

# 打包（产物 platform-web-api/target/idap-backend.jar）
mvn clean package -DskipTests

# 容器方式（镜像由 infra 域构建，多阶段 maven:3.9-eclipse-temurin-21）
docker compose -f infrastructure/compose.app.yml up -d backend
```

> 注意：代码不在开发机运行（契约约束），本仓库开发机禁止安装依赖/构建/启动服务；
> 上述命令在 Docker 宿主机或 CI 中执行。

## 配置

全部配置位于 `platform-web-api/src/main/resources/application.yml`，
一律 `${ENV:default}` 占位，环境变量以根 `.env.example` 为准：

- 数据源：`POSTGRES_HOST/PORT/DB/USER/PASSWORD`（idap 库）
- Redis：`REDIS_HOST/PORT/PASSWORD`
- 认证：`JWT_SECRET`（≥32 字节）、`JWT_EXPIRE_MINUTES`、`LOGIN_MAX_FAIL_COUNT`、`LOGIN_LOCK_MINUTES`
- 集成探测：`ML_API_BASE_URL`、`AI_API_BASE_URL`、`KAFKA_BOOTSTRAP_SERVERS`、`FLINK_JOBMANAGER_HOST/FLINK_REST_PORT`、`DORIS_FE_HOST/DORIS_HTTP_PORT`
- 端口：`BACKEND_PORT`（默认 8080）

## API 概览（前缀 /api/v1，详见契约 §9 与 Swagger）

- 认证：`POST /auth/login`、`POST /auth/logout`、`GET /auth/me`
- 系统：`/system/users`（CRUD + `PUT /{id}/password`）、`/system/roles`（CRUD + `PUT /{id}/permissions`）、`/system/permissions`、`/system/menus/tree`、`/system/logs`
- Dashboard：`GET /dashboard/overview`（sys_*/de_* 真实 COUNT + ml-api/ai-api/kafka/flink/doris 连通性探测，不可达 `connected:false`）
- 业务 API 由后续 backend-business 代理按契约 §9 填充。

统一响应：`{code,message,data,timestamp,traceId}`；错误码 200/400xx/40100/40300/40400/50300/50000；
traceId 经 MDC 输出日志并写响应头 `X-Trace-Id`。

安全白名单：`/api/v1/auth/login`、`/actuator/health`、`/swagger-ui/**`、`/v3/api-docs/**`（另放行容器 `/error` 转发）。
接口权限：`@PreAuthorize("hasAuthority('...')")`，权限编码见 `sql/postgres/05_seed.sql`。

## 测试

JUnit5 + Mockito + MockMvc（standalone），不依赖外部服务：

```bash
mvn test
```

- common：R 结构/错误码映射/全局异常处理
- auth：JwtUtil 签发/校验/过期/篡改、登录服务（成功/失败计数/锁定/禁用/登出黑名单）
- system：用户服务（BCrypt/唯一性/重置密码/删除）、用户控制器 MockMvc（统一响应/参数校验）

## 数据库

初始化脚本：`sql/postgres/00_databases.sql`（mlflow/iceberg_catalog 库 + pgvector）、
`01_system.sql`（7 张 sys 表）、`02_data_engineering.sql`（11 张 de 表）、`05_seed.sql`（admin/admin123 等）。
默认账号 `admin/admin123`（BCrypt），生产必须修改。

## 已知注意事项

- `/actuator/info`、`/actuator/prometheus` 按契约不在白名单内，Prometheus 抓取需由 infra 域
  配置认证或经网关放行（契约白名单仅 health）。
- JWT 过滤器每请求经 `LoginUserLoader` 刷新权限（角色/权限变更即时生效），依赖数据库可用。
- 登出通过 Redis 黑名单（jti，TTL=Token 剩余有效期）实现。
