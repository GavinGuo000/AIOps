"""推理服务 ORM 模型（ml_model / ml_model_version / ml_inference_log）。

与 sql/postgres/03_ml.sql 对应；推理服务只读模型元数据、写推理日志，
不写 ml-api 归属的其他表（契约 §7 表所有权）。
"""

from __future__ import annotations

from datetime import datetime

from sqlalchemy import BigInteger, DateTime, Integer, SmallInteger, String, Text, func
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column
from sqlalchemy.types import JSON

from ..core.database import Base

PK = BigInteger().with_variant(Integer, "sqlite")
JSONType = JSON().with_variant(JSONB, "postgresql")


def _camel(name: str) -> str:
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


class MlModel(SerializeMixin, AuditMixin, Base):
    """模型（只读）。"""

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
    """模型版本（只读）。"""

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


class MlInferenceLog(SerializeMixin, Base):
    """推理日志（写入；无 deleted/update_time，保留 90 天）。"""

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