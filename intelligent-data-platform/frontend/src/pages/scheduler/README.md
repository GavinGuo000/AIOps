# 任务调度页面（pages/scheduler）

## 职责
DolphinScheduler 工作流映射管理：调度任务 CRUD、立即触发、启停，以及 DS 连接状态横幅。

## 页面清单
| 文件 | 路由 | 说明 |
| --- | --- | --- |
| `index.tsx` | /scheduler | 任务列表（名称/类型/状态过滤）、新建/编辑（Quartz Cron 5-7 段基础校验）、详情抽屉、触发执行、删除；顶部横幅展示 `GET /scheduler/status`，`connected:false` 时给出"未连接"告警与原因 |

## 使用 API（src/api/scheduler.ts，响应 camelCase）
`listSchedulerTasks/getSchedulerTask/createSchedulerTask/updateSchedulerTask/deleteSchedulerTask/triggerSchedulerTask/getSchedulerStatus`。

## 权限码（与 05_seed.sql 一致）
`scheduler:task:list|create|edit|delete|trigger`、`scheduler:status:view`（横幅刷新复用 list）。

## 偏差
- 后端 platform-scheduler 控制器尚未落地（见 types/scheduler.ts 注释），字段按契约与 DS 语义约定，
  联调时以后端 DTO 为准；触发返回的实例字段做了 `instanceId/instance_id` 双兼容展示。
- Cron 仅做前端格式校验，语义合法性由 DolphinScheduler 侧最终校验。
