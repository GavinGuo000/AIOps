/**
 * 任务调度模块（platform-scheduler）。
 *
 * <p>职责：DolphinScheduler REST 集成（任务 CRUD/触发/状态）。
 * DOLPHINSCHEDULER_BASE_URL 未配置时返回未连接状态（50300），禁止假数据。
 * 分层：controller / service / mapper / entity / dto，源码由 backend-business 域填充。
 * API 前缀：/api/v1/scheduler（契约 §9）。</p>
 */
package com.idap.scheduler;
