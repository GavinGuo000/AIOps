"""请求体 Schema（pydantic v2；入参兼容 camelCase 与 snake_case）。"""

from __future__ import annotations

from pydantic import BaseModel, ConfigDict, Field
from pydantic.alias_generators import to_camel


class CamelModel(BaseModel):
    """camelCase 别名基类（前端契约字段风格）。"""

    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)


# ---------- 数据集 ----------

class DatasetCreate(CamelModel):
    name: str = Field(min_length=1, max_length=128)
    description: str | None = None
    source_type: str = Field(pattern="^(CSV|PARQUET|ICEBERG|DORIS)$")
    source_config: dict | None = None
    storage_path: str | None = None
    file_format: str | None = None


class DatasetUpdate(CamelModel):
    name: str | None = None
    description: str | None = None
    source_config: dict | None = None
    storage_path: str | None = None
    file_format: str | None = None


class SplitRequest(CamelModel):
    train: float = 0.7
    val: float = 0.15
    test: float = 0.15
    seed: int = 42
    stratify_column: str | None = None


# ---------- 特征工程 ----------

class FeatureCreate(CamelModel):
    name: str = Field(min_length=1, max_length=128)
    description: str | None = None
    dataset_id: int | None = None
    target_column: str | None = None
    feature_columns: list[str] | None = None
    pipeline_config: dict


class FeatureUpdate(CamelModel):
    name: str | None = None
    description: str | None = None
    dataset_id: int | None = None
    target_column: str | None = None
    feature_columns: list[str] | None = None
    pipeline_config: dict | None = None


# ---------- 训练任务 ----------

class TrainingTaskCreate(CamelModel):
    task_name: str = Field(min_length=1, max_length=128)
    algorithm: str
    dataset_id: int
    dataset_version: str | None = None
    feature_id: int | None = None
    target_column: str | None = None
    feature_columns: list[str] | None = None
    parameters: dict = Field(default_factory=dict)
    split_config: SplitRequest | None = None
    # 训练执行选项（落库于 parameters JSON 的保留键，执行时剥离）
    register_model_name: str | None = None
    upload_minio: bool = True
    experiment_name: str = "idap-default"


class TrainingTaskUpdate(CamelModel):
    task_name: str | None = None
    target_column: str | None = None
    feature_columns: list[str] | None = None
    parameters: dict | None = None
    split_config: SplitRequest | None = None
    register_model_name: str | None = None
    upload_minio: bool | None = None
    experiment_name: str | None = None


# ---------- 评估 ----------

class RegressionEvalRequest(CamelModel):
    y_true: list[float]
    y_pred: list[float]


class ClassificationEvalRequest(CamelModel):
    y_true: list
    y_pred: list
    y_score: list | None = None
    labels: list | None = None


class ClusteringEvalRequest(CamelModel):
    x: list[list[float]]
    labels: list[int]


class ModelEvalRequest(CamelModel):
    model_id: int | None = None
    model_name: str | None = None
    model_version: str | None = None
    dataset_id: int
    target_column: str | None = None
    feature_columns: list[str] | None = None
    limit: int | None = None


# ---------- 实验 ----------

class ExperimentCreate(CamelModel):
    name: str = Field(min_length=1, max_length=128)
    artifact_location: str | None = None


# ---------- 模型 ----------

class ModelCreate(CamelModel):
    name: str = Field(min_length=1, max_length=128)
    description: str | None = None
    algorithm: str | None = None
    framework: str | None = None
    task_type: str | None = None
    tags: dict | None = None


class ModelUpdate(CamelModel):
    name: str | None = None
    description: str | None = None
    status: str | None = Field(default=None, pattern="^(ACTIVE|ARCHIVED)$")
    tags: dict | None = None


class ModelVersionCreate(CamelModel):
    version: str | None = None
    model_path: str | None = None
    description: str | None = None
    metrics: dict | None = None
    params: dict | None = None
    mlflow_run_id: str | None = None
    mlflow_model_name: str | None = None
    mlflow_model_version: str | None = None


class StageUpdate(CamelModel):
    stage: str = Field(pattern="^(NONE|STAGING|PRODUCTION|ARCHIVED|None|Staging|Production|Archived)$")


# ---------- 部署 ----------

class DeploymentCreate(CamelModel):
    name: str = Field(min_length=1, max_length=128)
    model_id: int
    model_version_id: int
    serving_type: str = Field(default="ONLINE", pattern="^(ONLINE|BATCH)$")
    replicas: int = Field(default=1, ge=1, le=64)
    resource_config: dict | None = None


class DeploymentUpdate(CamelModel):
    name: str | None = None
    replicas: int | None = Field(default=None, ge=1, le=64)
    resource_config: dict | None = None