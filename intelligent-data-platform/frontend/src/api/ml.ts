/**
 * 机器学习域 API（契约 §9：/ml/** 由 Java 代理透传 ml-api / model-serving）
 * - ml-api 响应 camelCase（ORM to_dict）；算法元数据例外：task_type 为 snake_case（catalog 直出）
 * - 训练任务对外主键为 taskId（UUID），非自增 id
 * - 推理相关（predict/batch/models/cache）透传 model-serving
 */
import { del, get, post, put } from './client';
import type { PageParams, PageResult } from '@/types/api';
import type {
  MlAlgorithmMeta,
  MlCacheInfo,
  MlClassificationMetrics,
  MlClusteringMetrics,
  MlDatasetCreatePayload,
  MlDatasetPreview,
  MlDatasetRow,
  MlDatasetStats,
  MlDatasetUpdatePayload,
  MlDatasetVersionRow,
  MlDeploymentCreatePayload,
  MlDeploymentHealth,
  MlDeploymentRow,
  MlExperimentRow,
  MlFeatureCreatePayload,
  MlFeatureRow,
  MlFeatureStats,
  MlFeatureVersion,
  MlInferenceLogRow,
  MlModelCreatePayload,
  MlModelEvalPayload,
  MlModelEvalResult,
  MlModelRow,
  MlModelVersionCreatePayload,
  MlModelVersionRow,
  MlPredictPayload,
  MlPredictResult,
  MlRegistryModel,
  MlRegistryVersion,
  MlRegressionMetrics,
  MlRunDetail,
  MlRunRow,
  MlSplitPayload,
  MlSplitResult,
  MlTaskLogs,
  MlTaskMetrics,
  MlTrainingCreatePayload,
  MlTrainingTaskRow,
} from '@/types/ml';

/* ---------------- 数据集 ---------------- */

/** 数据集分页列表（name 模糊 / sourceType 过滤） */
export function listDatasets(params: PageParams<{ name?: string; sourceType?: string }>): Promise<PageResult<MlDatasetRow>> {
  return get('/ml/datasets', params);
}

/** 数据集详情 */
export function getDataset(id: number): Promise<MlDatasetRow> {
  return get(`/ml/datasets/${id}`);
}

/** 创建数据集（元数据登记） */
export function createDataset(payload: MlDatasetCreatePayload): Promise<MlDatasetRow> {
  return post('/ml/datasets', payload);
}

/** 更新数据集 */
export function updateDataset(id: number, payload: MlDatasetUpdatePayload): Promise<MlDatasetRow> {
  return put(`/ml/datasets/${id}`, payload);
}

/** 删除数据集（逻辑删除） */
export function deleteDataset(id: number): Promise<void> {
  return del(`/ml/datasets/${id}`);
}

/** 上传文件创建数据集（multipart：file/name/description） */
export function uploadDataset(file: File, name: string, description?: string): Promise<MlDatasetRow> {
  const form = new FormData();
  form.append('file', file);
  form.append('name', name);
  if (description) form.append('description', description);
  return post('/ml/datasets/upload', form);
}

/** 向已有数据集上传新版本文件（multipart：file） */
export function uploadToDataset(id: number, file: File): Promise<MlDatasetRow> {
  const form = new FormData();
  form.append('file', file);
  return post(`/ml/datasets/${id}/upload`, form);
}

/** 刷新数据集（重新读取源并登记新版本） */
export function refreshDataset(id: number): Promise<MlDatasetRow> {
  return post(`/ml/datasets/${id}/refresh`);
}

/** 数据集版本列表 */
export function listDatasetVersions(id: number): Promise<MlDatasetVersionRow[]> {
  return get(`/ml/datasets/${id}/versions`);
}

/** 数据预览（真实读取，支持版本与偏移） */
export function previewDataset(id: number, params: { limit?: number; offset?: number; version?: string }): Promise<MlDatasetPreview> {
  return get(`/ml/datasets/${id}/preview`, params);
}

/** 数据统计（缺失率/分布/分位数等） */
export function datasetStats(id: number): Promise<MlDatasetStats> {
  return get(`/ml/datasets/${id}/stats`);
}

/** 数据集划分（train/val/test，真实执行） */
export function splitDataset(id: number, payload: MlSplitPayload): Promise<MlSplitResult> {
  return post(`/ml/datasets/${id}/split`, payload);
}

/* ---------------- 特征工程 ---------------- */

/** 特征分页列表 */
export function listFeatures(params: PageParams<{ name?: string; datasetId?: number }>): Promise<PageResult<MlFeatureRow>> {
  return get('/ml/features', params);
}

/** 特征详情 */
export function getFeature(id: number): Promise<MlFeatureRow> {
  return get(`/ml/features/${id}`);
}

/** 创建特征工程（Pipeline 配置） */
export function createFeature(payload: MlFeatureCreatePayload): Promise<MlFeatureRow> {
  return post('/ml/features', payload);
}

/** 更新特征工程 */
export function updateFeature(id: number, payload: Partial<MlFeatureCreatePayload>): Promise<MlFeatureRow> {
  return put(`/ml/features/${id}`, payload);
}

/** 删除特征工程 */
export function deleteFeature(id: number): Promise<void> {
  return del(`/ml/features/${id}`);
}

/** 拟合 Pipeline（版本号递增，产物 joblib 保留） */
export function fitFeature(id: number): Promise<MlFeatureRow> {
  return post(`/ml/features/${id}/fit`);
}

/** 特征统计（拟合后缓存 / 未拟合实时计算） */
export function featureStats(id: number): Promise<MlFeatureStats> {
  return get(`/ml/features/${id}/stats`);
}

/** 特征产物版本列表 */
export function listFeatureVersions(id: number): Promise<MlFeatureVersion[]> {
  return get(`/ml/features/${id}/versions`);
}

/* ---------------- 算法中心 ---------------- */

/** 算法元数据列表（framework 过滤；非分页） */
export function listAlgorithms(framework?: string): Promise<MlAlgorithmMeta[]> {
  return get('/ml/algorithms', framework ? { framework } : undefined);
}

/** 单个算法元数据（含参数说明） */
export function getAlgorithm(name: string): Promise<MlAlgorithmMeta> {
  return get(`/ml/algorithms/${name}`);
}

/* ---------------- 模型训练 ---------------- */

/** 训练任务分页列表（status/algorithm/name 过滤） */
export function listTrainingTasks(
  params: PageParams<{ status?: string; algorithm?: string; name?: string }>,
): Promise<PageResult<MlTrainingTaskRow>> {
  return get('/ml/training/tasks', params);
}

/** 训练任务详情（taskId 为 UUID） */
export function getTrainingTask(taskId: string): Promise<MlTrainingTaskRow> {
  return get(`/ml/training/tasks/${taskId}`);
}

/** 创建训练任务 */
export function createTrainingTask(payload: MlTrainingCreatePayload): Promise<MlTrainingTaskRow> {
  return post('/ml/training/tasks', payload);
}

/** 更新训练任务 */
export function updateTrainingTask(taskId: string, payload: Partial<MlTrainingCreatePayload>): Promise<MlTrainingTaskRow> {
  return put(`/ml/training/tasks/${taskId}`, payload);
}

/** 删除训练任务 */
export function deleteTrainingTask(taskId: string): Promise<void> {
  return del(`/ml/training/tasks/${taskId}`);
}

/** 启动训练（PENDING/FAILED/STOPPED 可启动，attempt 递增） */
export function startTrainingTask(taskId: string): Promise<MlTrainingTaskRow> {
  return post(`/ml/training/tasks/${taskId}/start`);
}

/** 停止训练 */
export function stopTrainingTask(taskId: string): Promise<MlTrainingTaskRow> {
  return post(`/ml/training/tasks/${taskId}/stop`);
}

/** 最近一次执行日志 */
export function trainingTaskLogs(taskId: string): Promise<MlTaskLogs> {
  return get(`/ml/training/tasks/${taskId}/logs`);
}

/** 任务指标（最终 + 最近一次执行） */
export function trainingTaskMetrics(taskId: string): Promise<MlTaskMetrics> {
  return get(`/ml/training/tasks/${taskId}/metrics`);
}

/** 任务产出模型（含版本列表；未产出 40400） */
export function trainingTaskModel(taskId: string): Promise<{ model: MlModelRow; versions: MlModelVersionRow[] }> {
  return get(`/ml/training/tasks/${taskId}/model`);
}

/* ---------------- 模型评估 ---------------- */

/** 分类指标（yTrue/yPred/yScore/labels） */
export function evalClassification(payload: { yTrue: unknown[]; yPred: unknown[]; yScore?: number[] | number[][]; labels?: unknown[] }): Promise<MlClassificationMetrics> {
  return post('/ml/evaluation/classification', payload);
}

/** 回归指标 */
export function evalRegression(payload: { yTrue: number[]; yPred: number[] }): Promise<MlRegressionMetrics> {
  return post('/ml/evaluation/regression', payload);
}

/** 聚类指标 */
export function evalClustering(payload: { x: number[][]; labels: number[] }): Promise<MlClusteringMetrics> {
  return post('/ml/evaluation/clustering', payload);
}

/** 模型在数据集上真实评估 */
export function evalModel(payload: MlModelEvalPayload): Promise<MlModelEvalResult> {
  return post('/ml/evaluation/model', payload);
}

/* ---------------- 实验管理（MLflow） ---------------- */

/** 实验列表（非分页，MLflow 直出） */
export function listExperiments(): Promise<MlExperimentRow[]> {
  return get('/ml/experiments');
}

/** 创建实验 */
export function createExperiment(payload: { name: string; artifactLocation?: string }): Promise<MlExperimentRow> {
  return post('/ml/experiments', payload);
}

/** 实验详情 */
export function getExperiment(expId: string): Promise<MlExperimentRow> {
  return get(`/ml/experiments/${expId}`);
}

/** 删除实验 */
export function deleteExperiment(expId: string): Promise<void> {
  return del(`/ml/experiments/${expId}`);
}

/** 实验下 Run 列表（含参数/指标） */
export function listExperimentRuns(expId: string): Promise<MlRunRow[]> {
  return get(`/ml/experiments/${expId}/runs`);
}

/** Run 详情（含 artifacts） */
export function getRun(runId: string): Promise<MlRunDetail> {
  return get(`/ml/experiments/runs/${runId}`);
}

/** 终止 Run（FINISHED/FAILED/KILLED） */
export function terminateRun(runId: string, status: 'FINISHED' | 'FAILED' | 'KILLED' = 'KILLED'): Promise<MlRunDetail> {
  return post(`/ml/experiments/runs/${runId}/terminate`, undefined, { params: { status } });
}

/* ---------------- 模型注册 ---------------- */

/** 平台模型分页列表 */
export function listModels(params: PageParams<{ name?: string; framework?: string; taskType?: string }>): Promise<PageResult<MlModelRow>> {
  return get('/ml/models', params);
}

/** 模型详情 */
export function getModel(id: number): Promise<MlModelRow> {
  return get(`/ml/models/${id}`);
}

/** 注册模型 */
export function createModel(payload: MlModelCreatePayload): Promise<MlModelRow> {
  return post('/ml/models', payload);
}

/** 更新模型（name/description/status/tags） */
export function updateModel(id: number, payload: { name?: string; description?: string; status?: 'ACTIVE' | 'ARCHIVED'; tags?: Record<string, unknown> }): Promise<MlModelRow> {
  return put(`/ml/models/${id}`, payload);
}

/** 删除模型 */
export function deleteModel(id: number): Promise<void> {
  return del(`/ml/models/${id}`);
}

/** 模型版本列表 */
export function listModelVersions(modelId: number): Promise<MlModelVersionRow[]> {
  return get(`/ml/models/${modelId}/versions`);
}

/** 登记模型版本 */
export function createModelVersion(modelId: number, payload: MlModelVersionCreatePayload): Promise<MlModelVersionRow> {
  return post(`/ml/models/${modelId}/versions`, payload);
}

/** 版本详情 */
export function getModelVersion(versionId: number): Promise<MlModelVersionRow> {
  return get(`/ml/models/versions/${versionId}`);
}

/** 切换平台版本阶段（NONE/STAGING/PRODUCTION/ARCHIVED） */
export function setModelVersionStage(versionId: number, stage: string): Promise<MlModelVersionRow> {
  return put(`/ml/models/versions/${versionId}/stage`, { stage });
}

/** MLflow Registry 注册模型列表 */
export function registryList(): Promise<MlRegistryModel[]> {
  return get('/ml/models/registry/list');
}

/** MLflow Registry 模型版本列表 */
export function registryVersions(name: string): Promise<MlRegistryVersion[]> {
  return get(`/ml/models/registry/${name}/versions`);
}

/** MLflow Registry 阶段切换（None/Staging/Production/Archived） */
export function registrySetStage(name: string, version: string, stage: string): Promise<MlRegistryVersion> {
  return put(`/ml/models/registry/${name}/versions/${version}/stage`, { stage });
}

/* ---------------- 模型部署 ---------------- */

/** 部署分页列表 */
export function listDeployments(params: PageParams<{ status?: string; modelId?: number }>): Promise<PageResult<MlDeploymentRow>> {
  return get('/ml/deployments', params);
}

/** 部署详情 */
export function getDeployment(id: number): Promise<MlDeploymentRow> {
  return get(`/ml/deployments/${id}`);
}

/** 创建部署（元数据记录） */
export function createDeployment(payload: MlDeploymentCreatePayload): Promise<MlDeploymentRow> {
  return post('/ml/deployments', payload);
}

/** 更新部署（name/replicas/resourceConfig） */
export function updateDeployment(id: number, payload: { name?: string; replicas?: number; resourceConfig?: Record<string, unknown> }): Promise<MlDeploymentRow> {
  return put(`/ml/deployments/${id}`, payload);
}

/** 删除部署 */
export function deleteDeployment(id: number): Promise<void> {
  return del(`/ml/deployments/${id}`);
}

/** 启动部署（探测 model-serving，不可达 FAILED + 50300） */
export function startDeployment(id: number): Promise<MlDeploymentRow> {
  return post(`/ml/deployments/${id}/start`);
}

/** 停止部署 */
export function stopDeployment(id: number): Promise<MlDeploymentRow> {
  return post(`/ml/deployments/${id}/stop`);
}

/** 部署健康探测 */
export function deploymentHealth(id: number): Promise<MlDeploymentHealth> {
  return get(`/ml/deployments/${id}/health`);
}

/* ---------------- 在线推理（model-serving 透传） ---------------- */

/** 单条/多条在线预测 */
export function predict(payload: MlPredictPayload): Promise<MlPredictResult> {
  return post('/ml/inference/predict', payload);
}

/** 批量预测（受 ML_MAX_BATCH_SIZE 限制） */
export function batchPredict(payload: MlPredictPayload): Promise<MlPredictResult> {
  return post('/ml/inference/batch', payload);
}

/*
 * 缺陷说明：model-serving 的 GET /api/v1/ml/models（已加载模型列表）与 ml-api 的
 * /api/v1/ml/models 路径冲突，契约 §9 将 /ml/models** 路由到 ml-api，
 * 故前端无法经代理访问已加载模型列表；推理页改用平台模型列表 + 缓存统计。
 */

/** LRU 缓存统计 */
export function inferenceCache(): Promise<MlCacheInfo> {
  return get('/ml/inference/cache');
}

/**
 * 推理日志分页查询。
 * 缺陷说明：model-serving 当前仅落库 ml_inference_log，未暴露日志查询端点；
 * 此处按契约 /ml/inference** 约定调用，后端补齐前页面展示错误态（不造假数据）。
 */
export function listInferenceLogs(
  params: PageParams<{ modelName?: string; status?: string; requestType?: string }>,
): Promise<PageResult<MlInferenceLogRow>> {
  return get('/ml/inference/logs', params);
}