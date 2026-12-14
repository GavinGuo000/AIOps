/**
 * 机器学习域核心类型（契约 §9 ml/**、§10 ml-api/model-serving；规范 9.3 ml_* 表）
 * 供 frontend-ml-ai 代理扩展对应页面与 API 时复用。
 */

/** 训练/任务状态机（契约 §10） */
export type MlTaskStatus = 'PENDING' | 'RUNNING' | 'SUCCESS' | 'FAILED' | 'STOPPED';

/** 数据集（ml_dataset） */
export interface MlDataset {
  id: number;
  name: string;
  description?: string;
  /** 数据格式：CSV / PARQUET / ICEBERG 等 */
  format?: string;
  storagePath?: string;
  rowCount?: number;
  columnCount?: number;
  versionCount?: number;
  createTime?: string;
  updateTime?: string;
}

/** 数据集版本（ml_dataset_version） */
export interface MlDatasetVersion {
  id: number;
  datasetId: number;
  version: string;
  storagePath?: string;
  rowCount?: number;
  /** 版本统计信息（缺失率/分布等） */
  stats?: Record<string, unknown>;
  createTime?: string;
}

/** 特征工程类型（sklearn Pipeline：缺失值/异常值/标准化/归一化/编码/选择/统计） */
export type FeatureTransformType =
  | 'IMPUTE'
  | 'OUTLIER'
  | 'STANDARDIZE'
  | 'NORMALIZE'
  | 'ENCODE'
  | 'SELECT'
  | 'STATS';

/** 特征（ml_feature） */
export interface MlFeature {
  id: number;
  name: string;
  datasetId?: number;
  transformType: FeatureTransformType;
  /** 变换参数（JSON） */
  params?: Record<string, unknown>;
  version?: string;
  status?: string;
  description?: string;
  createTime?: string;
}

/** 算法参数说明 */
export interface AlgorithmParam {
  name: string;
  label?: string;
  type: 'int' | 'float' | 'string' | 'bool' | 'select';
  defaultValue?: unknown;
  options?: unknown[];
  description?: string;
}

/** 算法元数据（/ml/algorithms） */
export interface MlAlgorithm {
  id: string;
  name: string;
  /** 算法库：sklearn / xgboost / pytorch / spark-ml */
  category: 'sklearn' | 'xgboost' | 'pytorch' | 'spark-ml';
  /** 任务类型 */
  taskType: 'classification' | 'regression' | 'clustering' | 'deep-learning';
  params?: AlgorithmParam[];
  description?: string;
}

/** 训练任务（ml_training_task） */
export interface MlTrainingTask {
  id: number;
  name: string;
  datasetId: number;
  datasetName?: string;
  datasetVersion?: string;
  algorithmId: string;
  algorithmName?: string;
  /** 超参数（JSON） */
  hyperParams?: Record<string, unknown>;
  status: MlTaskStatus;
  /** 进度 0-100 */
  progress?: number;
  startTime?: string;
  endTime?: string;
  createTime?: string;
}

/** 训练运行记录（ml_training_run：日志与指标） */
export interface MlTrainingRun {
  id: number;
  taskId: number;
  status: MlTaskStatus;
  /** 训练指标，如 accuracy/loss */
  metrics?: Record<string, number>;
  logPath?: string;
  modelVersionId?: number;
  startTime?: string;
  endTime?: string;
}

/** 模型评估结果（分类/回归/聚类全套指标） */
export interface MlEvaluation {
  id: number;
  modelId?: number;
  modelVersionId?: number;
  datasetId?: number;
  taskType?: string;
  /** accuracy/precision/recall/f1/auc/mse/rmse/mae/r2/silhouette 等 */
  metrics: Record<string, number>;
  createTime?: string;
}

/** 实验（MLflow Experiment 封装） */
export interface MlExperiment {
  id: number;
  name: string;
  mlflowExperimentId?: string;
  runCount?: number;
  description?: string;
  createTime?: string;
}

/** 注册模型（ml_model / MLflow Model Registry） */
export interface MlModel {
  id: number;
  name: string;
  algorithmId?: string;
  latestVersion?: string;
  versionCount?: number;
  description?: string;
  createTime?: string;
}

/** 模型版本（ml_model_version） */
export interface MlModelVersion {
  id: number;
  modelId: number;
  modelName?: string;
  version: string;
  /** MLflow Registry 阶段 */
  stage?: 'None' | 'Staging' | 'Production' | 'Archived';
  mlflowRunId?: string;
  artifactUri?: string;
  metrics?: Record<string, number>;
  status?: string;
  createTime?: string;
}

/** 模型部署（ml_model_deployment → model-serving） */
export interface MlDeployment {
  id: number;
  modelId: number;
  modelName?: string;
  version: string;
  /** 推理端点，如 http://model-serving:8003/api/v1/ml/inference/predict */
  endpoint?: string;
  status?: string;
  replicas?: number;
  createTime?: string;
  updateTime?: string;
}

/** 推理请求（POST /ml/inference/predict） */
export interface InferenceRequest {
  modelId?: number;
  modelName?: string;
  version?: string;
  /** 单条或多条特征向量 */
  features: unknown[] | unknown[][];
}

/** 推理结果 */
export interface InferenceResult {
  predictions: unknown[];
  probabilities?: number[][];
  modelVersion?: string;
  costMs?: number;
}

/** 推理日志（ml_inference_log） */
export interface MlInferenceLog {
  id: number;
  modelName?: string;
  version?: string;
  input?: string;
  output?: string;
  latencyMs?: number;
  status?: string;
  createTime?: string;
}

/* ==================================================================
 * 以下为 ml-api / model-serving 真实响应类型（camelCase，ORM to_dict 直出）
 * 依据 services/ml-api/app/models/ml.py 与 schemas/ml.py 逐字段对齐。
 * 上方旧接口保留兼容，新页面一律使用本节类型。
 * ================================================================== */

/** 列结构（schema_json / preview.columns 元素） */
export interface MlColumnSchema {
  name: string;
  dtype: string;
}

/** 数据集行（ml_dataset.to_dict()） */
export interface MlDatasetRow {
  id: number;
  name: string;
  description?: string | null;
  /** CSV / PARQUET / ICEBERG / DORIS */
  sourceType: string;
  sourceConfig?: Record<string, unknown> | null;
  storagePath?: string | null;
  fileFormat?: string | null;
  rowCount?: number | null;
  columnCount?: number | null;
  schemaJson?: MlColumnSchema[] | null;
  statsJson?: MlDatasetStats | null;
  currentVersion?: string | null;
  /** INIT / READY / ERROR 等 */
  status: string;
  createTime?: string;
  updateTime?: string;
  createBy?: string | null;
  updateBy?: string | null;
}

/** 数据集创建请求（DatasetCreate，camelCase 别名） */
export interface MlDatasetCreatePayload {
  name: string;
  description?: string;
  sourceType: 'CSV' | 'PARQUET' | 'ICEBERG' | 'DORIS';
  sourceConfig?: Record<string, unknown>;
  storagePath?: string;
  fileFormat?: string;
}

/** 数据集更新请求（DatasetUpdate） */
export interface MlDatasetUpdatePayload {
  name?: string;
  description?: string;
  sourceConfig?: Record<string, unknown>;
  storagePath?: string;
  fileFormat?: string;
}

/** 数据集版本行（ml_dataset_version.to_dict()） */
export interface MlDatasetVersionRow {
  id: number;
  datasetId: number;
  version: string;
  storagePath?: string | null;
  sourceConfig?: Record<string, unknown> | null;
  rowCount?: number | null;
  columnCount?: number | null;
  schemaJson?: MlColumnSchema[] | null;
  changeLog?: string | null;
  createTime?: string;
}

/** 数据预览响应（ml_platform.datasets.preview） */
export interface MlDatasetPreview {
  columns: MlColumnSchema[];
  rows: unknown[][];
  total: number;
  limit: number;
  offset: number;
}

/** 单列统计（column_stats） */
export interface MlColumnStats {
  name: string;
  dtype: string;
  missing: number;
  missingRate: number;
  unique: number;
  mean?: number | null;
  std?: number | null;
  min?: number | null;
  max?: number | null;
  p25?: number | null;
  p50?: number | null;
  p75?: number | null;
  topValues?: { value: unknown; count: number }[];
}

/** 整表统计（dataset_stats） */
export interface MlDatasetStats {
  rowCount: number;
  columnCount: number;
  duplicateRows: number;
  memoryBytes: number;
  columns: MlColumnStats[];
}

/** 划分请求（SplitRequest） */
export interface MlSplitPayload {
  train: number;
  val: number;
  test: number;
  seed: number;
  stratifyColumn?: string | null;
}

/** 划分结果：train/val/test 各段行数、列与样例 */
export type MlSplitResult = Record<string, { rowCount: number; columns: string[]; sample: unknown[][] }>;

/** Pipeline 步骤（ml_platform.features.pipeline 配置格式） */
export interface MlPipelineStep {
  type: 'imputer' | 'outlier' | 'scaler' | 'normalizer' | 'encoder' | 'selector';
  /** imputer：mean|median|most_frequent|constant */
  strategy?: string;
  fillValue?: unknown;
  /** outlier：iqr|zscore；encoder：onehot|ordinal；selector：variance|kbest */
  method?: string;
  factor?: number;
  threshold?: number;
  k?: number;
  scoreFunc?: 'f_classif' | 'f_regression';
}

/** Pipeline 配置 */
export interface MlPipelineConfig {
  steps: MlPipelineStep[];
}

/** 特征工程行（ml_feature.to_dict()） */
export interface MlFeatureRow {
  id: number;
  name: string;
  description?: string | null;
  datasetId?: number | null;
  targetColumn?: string | null;
  featureColumns?: string[] | null;
  pipelineConfig: MlPipelineConfig;
  artifactPath?: string | null;
  /** 拟合版本号（整数，每次 fit 递增） */
  version: number;
  statsJson?: MlFeatureStats | null;
  /** DRAFT / FITTED / ERROR */
  status: string;
  createTime?: string;
  updateTime?: string;
}

/** 特征创建请求（FeatureCreate） */
export interface MlFeatureCreatePayload {
  name: string;
  description?: string;
  datasetId?: number | null;
  targetColumn?: string | null;
  featureColumns?: string[] | null;
  pipelineConfig: MlPipelineConfig;
}

/** 特征统计（feature_stats） */
export interface MlFeatureStats {
  columns: MlColumnStats[];
  correlation: Record<string, Record<string, number | null>>;
}

/** 特征产物版本（list_pipeline_versions） */
export interface MlFeatureVersion {
  version: number;
  path: string;
  createdAt?: string | null;
  metadata?: Record<string, unknown>;
}

/** 算法参数说明（catalog._p：注意 default/choices/min/max 命名） */
export interface MlAlgorithmParamSpec {
  name: string;
  type: string;
  default?: unknown;
  description?: string;
  choices?: unknown[];
  min?: number;
  max?: number;
}

/** 算法元数据（/ml/algorithms 直出 catalog：task_type 为 snake_case） */
export interface MlAlgorithmMeta {
  name: string;
  framework: 'sklearn' | 'xgboost' | 'pytorch' | 'spark-ml';
  task_type: string;
  description?: string;
  params?: MlAlgorithmParamSpec[];
}

/** 训练任务行（ml_training_task.to_dict()；对外业务主键为 taskId UUID） */
export interface MlTrainingTaskRow {
  id: number;
  taskId: string;
  taskName: string;
  algorithm: string;
  datasetId: number;
  datasetVersion?: string | null;
  featureId?: number | null;
  targetColumn?: string | null;
  featureColumns?: string[] | null;
  parameters?: Record<string, unknown> | null;
  splitConfig?: MlSplitPayload | null;
  status: MlTaskStatus;
  startTime?: string | null;
  endTime?: string | null;
  modelPath?: string | null;
  experimentId?: string | null;
  runId?: string | null;
  modelId?: number | null;
  metrics?: Record<string, number> | null;
  errorMessage?: string | null;
  createTime?: string;
  updateTime?: string;
}

/** 训练任务创建请求（TrainingTaskCreate） */
export interface MlTrainingCreatePayload {
  taskName: string;
  algorithm: string;
  datasetId: number;
  datasetVersion?: string | null;
  featureId?: number | null;
  targetColumn?: string | null;
  featureColumns?: string[] | null;
  parameters?: Record<string, unknown>;
  splitConfig?: MlSplitPayload | null;
  registerModelName?: string | null;
  uploadMinio?: boolean;
  experimentName?: string;
}

/** 训练日志响应（task_logs） */
export interface MlTaskLogs {
  taskId: string;
  status: MlTaskStatus;
  attempt: number;
  runStatus?: string | null;
  logs: string;
}

/** 训练指标响应（task_metrics） */
export interface MlTaskMetrics {
  taskId: string;
  status: MlTaskStatus;
  metrics?: Record<string, number> | null;
  runMetrics?: Record<string, number> | null;
  durationMs?: number | null;
}

/** 分类指标（classification_metrics） */
export interface MlClassificationMetrics {
  accuracy: number;
  precisionMacro: number;
  recallMacro: number;
  f1Macro: number;
  precisionWeighted: number;
  recallWeighted: number;
  f1Weighted: number;
  confusionMatrix: number[][];
  labels: unknown[];
  perClass: Record<string, { precision: number; recall: number; f1: number; support: number }>;
  rocAuc: number | null;
}

/** 回归指标（regression_metrics） */
export interface MlRegressionMetrics {
  mse: number;
  rmse: number;
  mae: number;
  r2: number | null;
}

/** 聚类指标（clustering_metrics） */
export interface MlClusteringMetrics {
  silhouette: number | null;
  daviesBouldin: number | null;
  nClusters: number;
  valid: boolean;
  reason?: string | null;
}

/** 模型真实评估响应（eval_model） */
export interface MlModelEvalResult {
  modelId: number;
  modelName: string;
  modelVersion: string;
  taskType: string;
  rowCount: number;
  predictions: unknown[];
  metrics?: MlClassificationMetrics | MlRegressionMetrics | MlClusteringMetrics;
}

/** 模型评估请求（ModelEvalRequest） */
export interface MlModelEvalPayload {
  modelId?: number;
  modelName?: string;
  modelVersion?: string;
  datasetId: number;
  targetColumn?: string;
  featureColumns?: string[];
  limit?: number;
}

/** MLflow 实验（experiment_service.list_experiments） */
export interface MlExperimentRow {
  experimentId: string;
  name: string;
  artifactLocation?: string;
  lifecycleStage?: string;
  creationTime?: number;
}

/** MLflow Run 列表项（list_runs） */
export interface MlRunRow {
  runId: string;
  experimentId: string;
  status: string;
  startTime?: string | null;
  endTime?: string | null;
  runName?: string | null;
  params: Record<string, string>;
  metrics: Record<string, number>;
}

/** MLflow Run 详情（get_run） */
export interface MlRunDetail extends MlRunRow {
  artifactUri?: string;
  artifacts?: string[];
}

/** 平台模型行（ml_model.to_dict()） */
export interface MlModelRow {
  id: number;
  name: string;
  description?: string | null;
  algorithm?: string | null;
  framework?: string | null;
  taskType?: string | null;
  latestVersion?: string | null;
  /** ACTIVE / ARCHIVED */
  status: string;
  tags?: Record<string, unknown> | null;
  createTime?: string;
  updateTime?: string;
}

/** 模型创建请求（ModelCreate） */
export interface MlModelCreatePayload {
  name: string;
  description?: string;
  algorithm?: string;
  framework?: string;
  taskType?: string;
  tags?: Record<string, unknown>;
}

/** 模型版本行（ml_model_version.to_dict()；stage 大写枚举） */
export interface MlModelVersionRow {
  id: number;
  modelId: number;
  version: string;
  mlflowModelName?: string | null;
  mlflowModelVersion?: string | null;
  mlflowRunId?: string | null;
  modelPath?: string | null;
  metrics?: Record<string, number> | null;
  params?: Record<string, unknown> | null;
  stage: 'NONE' | 'STAGING' | 'PRODUCTION' | 'ARCHIVED' | 'None' | 'Staging' | 'Production' | 'Archived';
  description?: string | null;
  createTime?: string;
}

/** 模型版本创建请求（ModelVersionCreate） */
export interface MlModelVersionCreatePayload {
  version?: string;
  modelPath?: string;
  description?: string;
  metrics?: Record<string, number>;
  params?: Record<string, unknown>;
  mlflowRunId?: string;
  mlflowModelName?: string;
  mlflowModelVersion?: string;
}

/** MLflow Registry 注册模型（registry_list） */
export interface MlRegistryModel {
  name: string;
  creationTimestamp?: number;
  lastUpdatedTimestamp?: number;
  latestVersions?: { version: string; stage: string; status: string }[];
}

/** MLflow Registry 版本（registry_versions / set_stage） */
export interface MlRegistryVersion {
  name: string;
  version: string;
  stage: string;
  status?: string;
  source?: string;
  runId?: string | null;
  creationTimestamp?: number;
  description?: string | null;
}

/** 部署行（ml_model_deployment.to_dict()） */
export interface MlDeploymentRow {
  id: number;
  name: string;
  modelId: number;
  modelVersionId: number;
  /** ONLINE / BATCH */
  servingType: string;
  endpointUrl?: string | null;
  /** PENDING / RUNNING / STOPPED / FAILED */
  status: string;
  replicas: number;
  resourceConfig?: Record<string, unknown> | null;
  /** HEALTHY / UNHEALTHY */
  healthStatus?: string | null;
  lastHealthTime?: string | null;
  startedAt?: string | null;
  stoppedAt?: string | null;
  errorMessage?: string | null;
  createTime?: string;
  updateTime?: string;
}

/** 部署创建请求（DeploymentCreate） */
export interface MlDeploymentCreatePayload {
  name: string;
  modelId: number;
  modelVersionId: number;
  servingType?: 'ONLINE' | 'BATCH';
  replicas?: number;
  resourceConfig?: Record<string, unknown>;
}

/** 部署健康探测响应（health_deployment） */
export interface MlDeploymentHealth {
  deploymentId: number;
  name: string;
  status: string;
  connected: boolean;
  healthStatus: string;
  lastHealthTime?: string | null;
  endpointUrl?: string | null;
}

/** 推理请求（model-serving PredictRequest：features 为记录数组） */
export interface MlPredictPayload {
  modelId?: number;
  modelName?: string;
  modelVersion?: string;
  features: unknown[];
  writeToDoris?: boolean;
}

/** 推理响应（inference_service.predict） */
export interface MlPredictResult {
  modelId: number;
  modelName: string;
  modelVersion: string;
  taskType?: string;
  predictions: unknown[];
  count: number;
  latencyMs: number;
  dorisWritten: boolean;
  dorisError?: string;
}

/** LRU 缓存统计（/ml/inference/cache） */
export interface MlCacheInfo {
  hits: number;
  misses: number;
  currsize: number;
  maxsize: number;
}

/** 推理日志行（ml_inference_log.to_dict()，camelCase） */
export interface MlInferenceLogRow {
  id: number;
  traceId?: string | null;
  modelId?: number | null;
  modelName?: string | null;
  modelVersion?: string | null;
  deploymentId?: number | null;
  userId?: string | null;
  clientIp?: string | null;
  /** PREDICT / BATCH */
  requestType: string;
  batchSize: number;
  inputJson?: Record<string, unknown> | null;
  outputJson?: Record<string, unknown> | null;
  latencyMs?: number | null;
  /** SUCCESS / FAILED */
  status: string;
  errorMessage?: string | null;
  dorisWritten: number;
  createTime?: string;
}
