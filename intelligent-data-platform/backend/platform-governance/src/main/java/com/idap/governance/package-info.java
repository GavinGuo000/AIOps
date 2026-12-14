/**
 * 数据治理模块（platform-governance）。
 *
 * <p>职责：质量规则（NOT_NULL/UNIQUE/GREATER_THAN/LESS_THAN/RANGE/REGEX/TIMELINESS，
 * severity ERROR 阻断/WARN 告警）CRUD 与执行、质量结果、元数据、血缘（de_lineage）。
 * 分层：controller / service / mapper / entity / dto，源码由 backend-business 域填充。
 * API 前缀：/api/v1/governance（契约 §9）。</p>
 */
package com.idap.governance;
