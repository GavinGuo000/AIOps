/**
 * Iceberg 湖仓管理模块（platform-lakehouse）。
 *
 * <p>职责：Catalog/库/表管理、schema/partitions/snapshots 查看、数据预览与表维护。
 * 集成：Iceberg 1.5.2 JdbcCatalog（jdbc:postgresql://postgres:5432/iceberg_catalog，
 * warehouse=s3://warehouse/，S3 端点 MinIO，path-style=true）。
 * 分层：controller / service / mapper / entity / dto，源码由 backend-business 域填充。
 * API 前缀：/api/v1/lakehouse（契约 §9）。</p>
 */
package com.idap.lakehouse;
