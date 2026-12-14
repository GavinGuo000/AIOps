# platform-system（系统管理模块）

## 职责

契约 §9 system API 与 RBAC：

- 用户：CRUD + 重置密码（BCrypt），分页含角色装配（批量查询避免 N+1）
- 角色：CRUD + 分配权限（全量覆盖）；已分配用户的角色禁止删除
- 权限：列表（按模块过滤，运行期只读，编码由种子/迁移维护）
- 菜单：树（规范 8.3 菜单结构，内存构建）
- 操作日志：分页查询；`@OperationLog(module,operation)` 注解 + `OperationLogAspect` 切面写入（参数密码脱敏、IP、耗时、失败原因；日志失败不阻断业务）
- `LoginUserLoaderImpl`：实现 auth 模块接口，用户+角色+权限联查装配 LoginUser

## 启动方式

非启动模块，由 `platform-web-api` 统一启动。依赖 platform-common、platform-auth。

## 配置

无独立环境变量；数据源/逻辑删除/公共字段填充使用全局配置。
操作日志保留 90 天（归档脚本见 scripts/migration，infra 域）。

## API（前缀 /api/v1，权限编码见 05_seed.sql）

| API | 权限 |
| --- | --- |
| GET /system/users、GET /system/users/{id} | system:user:list |
| POST /system/users | system:user:create |
| PUT /system/users/{id} | system:user:edit |
| DELETE /system/users/{id} | system:user:delete |
| PUT /system/users/{id}/password | system:user:reset |
| GET /system/roles、/all、/{id}、/{id}/permissions | system:role:list |
| POST /system/roles | system:role:create |
| PUT /system/roles/{id} | system:role:edit |
| DELETE /system/roles/{id} | system:role:delete |
| PUT /system/roles/{id}/permissions | system:role:assign |
| GET /system/permissions | system:permission:list |
| GET /system/menus/tree | system:menu:list |
| GET /system/logs | system:log:list |

## 测试

`mvn -pl platform-system test`：SysUserServiceImpl（Mockito：BCrypt/用户名唯一/重置密码/删除）、
SysUserController（standalone MockMvc：统一响应结构/参数校验 40000），不依赖外部服务。
