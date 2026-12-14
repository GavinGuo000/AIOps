"""MLOps 域 ORM 模型（与 sql/postgres/03_ml.sql 九张表一一对应）。

约定：
- 主键 BIGINT（sqlite 测试降级 INTEGER 以支持自增）；
- 公共字段 create_time/update_time/create_by/update_by/deleted（日志表除外）；
- to_dict() 输出 camelCase（前端契约），datetime 转 ISO 字符串。
"""

from __future__ import annotations

from datetime import datetime

from sqlalchemy import BigInteger, DateTime, Integer, SmallInteger, String, Text, func
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column
from sqlalchemy.types import JSON

from ..core.database import Base

# 主键类型：PostgreSQL BIGSERIAL，sqlite 测试用 INTEGER（自增兼容）
PK = BigInteger().with_variant(Integer, "sqlite")
# JSON 列：PostgreSQL 用 JSONB，其他方言（sqlite）用通用 JSON
JSONType = JSON().with_variant(JSONB, "postgresql")


def _camel(name: str) -> str:
    """snake_case → camelCase。"""
    head, *rest = name.split("_")
    return head + "".join(part.capitalize() for part in rest)


class SerializeMixin:
    """to_dict()：列名 camelCase，datetime → ISO 字符串。"""

    def to_dict(self) -> dict:
        out: dict = {}
        for col in self.__table__.columns:
            value = getattr(self, col.name)
            if isinstance(value, datetime):
                value = value.isoformat()
            out[_camel(col.name)] = value
        return out


class AuditMixin:
    """公共审计字段（契约 §7）。"""

    create_time: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    update_time: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )
    create_by: Mapped[str | None] = mapped_column(String(64))
    update_by: Mapped[str | None] = mapped_column(String(64))
    deleted: Mapped[int] = mapped_column(SmallInteger, default=0, server_default="0")


class MlDataset(SerializeMixin, AuditMixin, Base):
    """数据集（来源 CSV/PARQUET/ICEBERG/DORIS）。"""

    __tablename__ = "ml_dataset"

    id: Mapped[int] = mapped_column(PK, primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(String(128), nullable=False)
    description: Mapped[str | None] = mapped_column(String(512))
    source_type: Mapped[str] = mapped_column(String(16), nullable=False)
    source_config: Mapped[dict | None] = mapped_column(JSONType)
    storage_path: Mapped[str | None] = mapped_column(String(512))
    file_format: Mapped[str | None] = mapped_column(String(16))
    row_count: Mapped[int | None] = mapped_column(BigInteger)
    column_count: Mapped[int | None] = mapped_column(Integer)
    schema_json: Mapped[list | None] = mapped_column(JSONType)
    stats_json: Mapped[dict | None] = mapped_column(JSONType)
    current_version: Mapped[str | None] = mapped_column(String(32))
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="INIT")


class MlDatasetVersion(SerializeMixin, AuditMixin, Base):
    """数据集版本（每次上传/刷新产生）。"""

    __tablename__ = "ml_dataset_version"

    id: Mapped[int] = mapped_column(PK, primary_key=True, autoincrement=True)
    dataset_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    version: Mapped[str] = mapped_column(String(32), nullable=False)
    storage_path: Mapped[str | None] = mapped_column(String(512))
    source_config: Mapped[dict | None] = mapped_column(JSONType)
    row_count: Mapped[int | None] = mapped_column(BigInteger)
    column_count: Mapped[int | None] = mapped_column(Integer)
    schema_json: Mapped[list | None] = mapped_column(JSONType)
    change_log: Mapped[str | None] = mapped_column(String(512))


class MlFeature(SerializeMixin, AuditMixin, Base):
    """特征工程定义（Pipeline 配置与版本）。"""

    __tablename__ = "ml_feature"

    id: Mapped[int] = mapped_column(PK, primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(String(128), nullable=False)
    description: Mapped[str | None] = mapped_column(String(512))
    dataset_id: Mapped[int | None] = mapped_column(BigInteger)
    target_column: Mapped[str | None] = mapped_column(String(64))
    feature_columns: Mapped[list | None] = mapped_column(JSONType)
    pipeline_config: Mapped[dict] = mapped_column(JSONType, nullable=False)
    artifact_path: Mapped[str | None] = mapped_column(String(512))
    version: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    stats_json: Mapped[dict | None] = mapped_column(JSONType)
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="DRAFT")


class MlTrainingTask(SerializeMixin, AuditMixin, Base):
    """统一训练任务（状态机 PENDING/RUNNING/SUCCESS/FAILED/STOPPED）。"""

    __tablename__ = "ml_training_task"

    id: Mapped[int] = mapped_column(PK, primary_key=True, autoincrement=True)
    task_id: Mapped[str] = mapped_column(String(64), nullable=False, unique=True)
    task_name: Mapped[str] = mapped_column(String(128), nullable=False)
    algorithm: Mapped[str] = mapped_column(String(64), nullable=False)
    dataset_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    dataset_version: Mapped[str | None] = mapped_column(String(32))
    feature_id: Mapped[int | None] = mapped_column(BigInteger)
    target_column: Mapped[str | None] = mapped_column(String(64))
    feature_columns: Mapped[list | None] = mapped_column(JSONType)
    parameters: Mapped[dict | None] = mapped_column(JSONType)
    split_config: Mapped[dict | None] = mapped_column(JSONType)
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="PENDING")
    start_time: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    end_time: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    model_path: Mapped[str | None] = mapped_column(String(512))
    experiment_id: Mapped[str | None] = mapped_column(String(64))
    run_id: Mapped[str | None] = mapped_column(String(64))
    model_id: Mapped[int | None] = mapped_column(BigInteger)
    metrics: Mapped[dict | None] = mapped_column(JSONType)
    error_message: Mapped[str | None] = mapped_column(Text)


class MlTrainingRun(SerializeMixin, AuditMixin, Base):
    """训练执行记录（每次启动一条，日志/指标落库）。"""

    __tablename__ = "ml_training_run"

    id: Mapped[int] = mapped_column(PK, primary_key=True, autoincrement=True)
    task_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    attempt: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    mlflow_run_id: Mapped[str | None] = mapped_column(String(64))
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="RUNNING")
    params: Mapped[dict | None] = mapped_column(JSONType)
    metrics: Mapped[dict | None] = mapped_column(JSONType)
    logs: Mapped[str | None] = mapped_column(Text)
    error_message: Mapped[str | None] = mapped_column(Text)
    start_time: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    end_time: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    duration_ms: Mapped[int | None] = mapped_column(BigInteger)


class MlModel(SerializeMixin, AuditMixin, Base):
    """模型（训练成功自动注册或手工注册）。"""

    __tablename__ = "ml_model"

    id: Mapped[int] = mapped_column(PK, primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(String(128), nullable=False)
    description: Mapped[str | None] = mapped_column(String(512))
    algorithm: Mapped[str | None] = mapped_column(String(64))
    framework: Mapped[str | None] = mapped_column(String(16))
    task_type: Mapped[str | None] = mapped_column(String(32))
    latest_version: Mapped[str | None] = mapped_column(String(32))
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="ACTIVE")
    tags: Mapped[dict | None] = mapped_column(JSONType)


class MlModelVersion(SerializeMixin, AuditMixin, Base):
    """模型版本（对应 MLflow Model Registry 版本）。"""

    __tablename__ = "ml_model_version"

    id: Mapped[int] = mapped_column(PK, primary_key=True, autoincrement=True)
    model_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    version: Mapped[str] = mapped_column(String(32), nullable=False)
    mlflow_model_name: Mapped[str | None] = mapped_column(String(128))
    mlflow_model_version: Mapped[str | None] = mapped_column(String(16))
    mlflow_run_id: Mapped[str | None] = mapped_column(String(64))
    model_path: Mapped[str | None] = mapped_column(String(512))
    metrics: Mapped[dict | None] = mapped_column(JSONType)
    params: Mapped[dict | None] = mapped_column(JSONType)
    stage: Mapped[str] = mapped_column(String(16), nullable=False, default="NONE")
    description: Mapped[str | None] = mapped_column(String(512))


class MlModelDeployment(SerializeMixin, AuditMixin, Base):
    """模型部署（指向 model-serving 推理服务）。"""

    __tablename__ = "ml_model_deployment"

    id: Mapped[int] = mapped_column(PK, primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(String(128), nullable=False)
    model_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    model_version_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    serving_type: Mapped[str] = mapped_column(String(16), nullable=False, default="ONLINE")
    endpoint_url: Mapped[str | None] = mapped_column(String(512))
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="PENDING")
    replicas: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    resource_config: Mapped[dict | None] = mapped_column(JSONType)
    health_status: Mapped[str | None] = mapped_column(String(16))
    last_health_time: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    stopped_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    error_message: Mapped[str | None] = mapped_column(Text)


class MlInferenceLog(SerializeMixin, Base):
    """推理日志（日志表：无 deleted/update_time，保留 90 天）。"""

    __tablename__ = "ml_inference_log"

    id: Mapped[int] = mapped_column(PK, primary_key=True, autoincrement=True)
    trace_id: Mapped[str | None] = mapped_column(String(64))
    model_id: Mapped[int | None] = mapped_column(BigInteger)
    model_name: Mapped[str | None] = mapped_column(String(128))
    model_version: Mapped[str | None] = mapped_column(String(32))
    deployment_id: Mapped[int | None] = mapped_column(BigInteger)
    user_id: Mapped[str | None] = mapped_column(String(64))
    client_ip: Mapped[str | None] = mapped_column(String(64))
    request_type: Mapped[str] = mapped_column(String(16), nullable=False, default="PREDICT")
    batch_size: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    input_json: Mapped[dict | None] = mapped_column(JSONType)
    output_json: Mapped[dict | None] = mapped_column(JSONType)
    latency_ms: Mapped[int | None] = mapped_column(BigInteger)
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="SUCCESS")
    error_message: Mapped[str | None] = mapped_column(Text)
    doris_written: Mapped[int] = mapped_column(SmallInteger, nullable=False, default=0)
    create_time: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())