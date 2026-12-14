/**
 * Doris 数据服务模块（platform-serving）。
 *
 * <p>职责：Doris 库/表/表结构查询、SQL 编辑器执行（强制 SELECT 校验+LIMIT+超时，
 * 只读账号 idap_reader）、查询历史、Stream Load 写入（HTTP PUT FE 8030，跟随 307 到 BE）。
 * 集成：jdbc:mysql://doris-fe:9030（MySQL 协议）。
 * 分层：controller / service / mapper / entity / dto，源码由 backend-business 域填充。
 * API 前缀：/api/v1/serving（契约 §9）。</p>
 */
package com.idap.serving;
