# platform-scheduler（任务调度）

## 职责

de_scheduler_task CRUD、手动触发（DolphinScheduler 3.2 REST start-process）、
调度器连通性状态（契约 §8/§9）。周期调度本体由 DolphinScheduler 管理，本模块登记映射。

## 启动方式

非启动模块，由 `platform-web-api` 统一启动。

## 配置

| 环境变量 | 默认 | 说明 |
| --- | --- | --- |
| DOLPHINSCHEDULER_BASE_URL | （空） | 如 http://dolphin-apiserver:12345/dolphinscheduler；空=未连接 |
| DOLPHINSCHEDULER_TOKEN | （空） | DS 安全设置生成的 token（请求头 `token`） |

## API（前缀 /api/v1，权限 scheduler:*）

- `GET /scheduler/tasks`、`GET /scheduler/tasks/{id}`、`POST/PUT/DELETE /scheduler/tasks[/{id}]`
- `POST /scheduler/tasks/{id}/trigger`（scheduler:task:trigger）
- `GET /scheduler/status`（scheduler:status:view）→ `{connected,version,taskCount,baseUrl,message}`

## 触发链路（DS 3.2 REST）

1. `DOLPHINSCHEDULER_BASE_URL` 未配置 → 直接 50300「未配置」；
2. 校验任务已绑定 `dsProjectCode`/`dsProcessCode`（缺失 40000）；
3. `GET /projects/{projectCode}/process/definitions/{processCode}` 取流程定义最新版本；
4. `POST /projects/{projectCode}/process-instance/start`（form：processDefinitionVersion、
   tenantCode=default、scheduleTime=当前时刻立即执行、failureStrategy=CONTINUE、
   warningType=NONE、startParams=params_json）；
5. 成功回写 last_trigger_time/last_trigger_status=SUCCESS 并返回 processInstanceId；
   失败回写 FAILED + last_error 后抛出（连接类 50300，业务类 40000）。

`/scheduler/status` 经 `GET /projects/list` 探测连通性（HTTP 200 + success:true）。

## 说明与偏差

- DS 以 HTTP 200 + `success:false` 表达业务错误，客户端已统一转 40000/50300。
- version 字段：/projects/list 不含版本信息，保持 null（connected 为准）。
- cron 仅登记展示，实际调度计划在 DS 侧维护。

## 测试

```bash
mvn -pl platform-scheduler test   # 在 Docker 构建阶段或 CI 执行（开发机禁止构建）
```

覆盖：未配置 50300、start-process 参数与成功/失败回写、status 探测三态、
控制器统一响应与权限注解（与 05_seed.sql 一致）。
