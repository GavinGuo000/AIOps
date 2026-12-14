/**
 * 机器学习代理模块（platform-ml）。
 *
 * <p>职责：代理 ml-api（ML_API_BASE_URL，datasets/features/algorithms/training/
 * evaluation/experiments/models/deployments）与 model-serving（MODEL_SERVING_BASE_URL，inference）。
 * 透传 Authorization 与 X-User-Id/X-Username；ml_* 表由 ml-api 读写，本模块不直接访问。
 * 超时与熔断降级返回 50300。源码由 backend-business 域填充。
 * API 前缀：/api/v1/ml（契约 §9）。</p>
 */
package com.idap.ml;
