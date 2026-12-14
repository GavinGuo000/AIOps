# platform-auth（认证模块）

## 职责

契约 §6/§8 认证与权限：

- `jwt/JwtUtil`：jjwt 0.12.5，HS256，密钥 `JWT_SECRET`（≥32 字节）；载荷 sub=userId、username、roles、jti、iat/exp
- `config/SecurityConfig`：无状态 JWT 过滤链；白名单 `/api/v1/auth/login`、`/actuator/health`、`/swagger-ui/**`、`/v3/api-docs/**`（另放行 `/error`）；BCrypt PasswordEncoder；401/403 统一 R 响应
- `filter/JwtAuthenticationFilter`：Bearer 解析 → 登出黑名单检查 → `LoginUserLoader.loadById` 刷新用户/角色/权限 → authorities（权限编码 + ROLE_角色）
- `service/AuthService`：login（Redis 失败计数锁定）、logout（jti 黑名单，TTL=剩余有效期）、me
- `service/LoginUserLoader`：用户装配接口，由 platform-system 实现（auth 不直接访问 sys_* 表）
- `provider/SecurityOperatorProvider`：为 common 公共字段填充提供当前操作人
- `util/SecurityUtil`：当前登录用户工具

## 启动方式

非启动模块，由 `platform-web-api` 统一启动。

## 配置（环境变量，默认值见 web-api application.yml）

| 配置 | 环境变量 | 默认 |
| --- | --- | --- |
| idap.jwt.secret | JWT_SECRET | 开发默认（生产必须替换） |
| idap.jwt.expire-minutes | JWT_EXPIRE_MINUTES | 720 |
| idap.auth.login-max-fail-count | LOGIN_MAX_FAIL_COUNT | 5 |
| idap.auth.login-lock-minutes | LOGIN_LOCK_MINUTES | 15 |

Redis 键：`auth:login:fail:{username}`（计数）、`auth:login:lock:{username}`（锁定）、`auth:logout:{jti}`（黑名单）。

## API（前缀 /api/v1）

- `POST /auth/login` {username,password} → {token,expiresIn,user:{id,username,nickname,roles[],permissions[]}}
- `POST /auth/logout`（Bearer Token 拉黑）
- `GET /auth/me`

默认账号 admin/admin123（BCrypt 存储，种子见 sql/postgres/05_seed.sql）。

## 测试

`mvn -pl platform-auth test`：JwtUtil（签发/解析/篡改/过期/弱密钥）、AuthServiceImpl（Mockito：成功/失败计数/锁定/禁用/登出），不依赖外部服务。
