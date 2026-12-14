# platform-web-api（唯一启动模块）

## 职责

契约 §8：聚合全部 13 个模块，统一 REST API 入口。

- `com.idap.web.IdapApplication`：`@SpringBootApplication(scanBasePackages="com.idap")` + `@MapperScan("com.idap.**.mapper")`
- `application.yml`：全部 `${ENV:default}` 占位（数据源 idap 库、Redis、认证、集成地址、actuator、springdoc、MyBatis-Plus）
- `dashboard/DashboardController`：`GET /api/v1/dashboard/overview`
  - sys_*/de_* 表真实 COUNT（用户/角色/数据源/采集任务/Kafka Topic/Flink 作业及运行数/Iceberg Catalog 与表/Spark 作业/质量规则）
  - 外部服务短超时探测：ml-api `/health`、ai-api `/health`、flink `/overview`、doris FE `/api/bootstrap`、kafka AdminClient describeCluster
  - 不可达返回 `connected:false` + error 原因，禁止假数据
  - ml_*/ai_* 表归属 Python 服务，Java 不直接查询（契约 §7 表所有权）；ML/AI 业务统计经 ml/ai 代理模块获取

## 启动方式

```bash
mvn -pl platform-web-api -am spring-boot:run     # 开发（需 postgres/redis 就绪）
mvn clean package -DskipTests                     # 产物 target/idap-backend.jar
java -jar platform-web-api/target/idap-backend.jar
```

容器：`backend/Dockerfile`（infra 域，多阶段 maven:3.9-eclipse-temurin-21 → eclipse-temurin:21-jre-jammy），端口 8080。

## 配置

环境变量以根 `.env.example` 为准：POSTGRES_*、REDIS_*、JWT_SECRET、JWT_EXPIRE_MINUTES、
LOGIN_MAX_FAIL_COUNT、LOGIN_LOCK_MINUTES、ML_API_BASE_URL、AI_API_BASE_URL、
KAFKA_BOOTSTRAP_SERVERS、FLINK_JOBMANAGER_HOST、FLINK_REST_PORT、DORIS_FE_HOST、DORIS_HTTP_PORT、BACKEND_PORT。

actuator 暴露 `health,info,prometheus`；Swagger UI `/swagger-ui.html`，OpenAPI `/v3/api-docs`。

## API

- `GET /api/v1/dashboard/overview`（权限 monitor:overview:view）
- 其余 API 由聚合的各模块提供（契约 §9）。

## 测试

`mvn -pl platform-web-api test`（随全局 `mvn test` 执行；Dashboard 探测逻辑依赖外部服务，集成验证在 Docker 宿主机 e2e 进行）。
