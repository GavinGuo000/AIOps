"""环境变量读取封装（契约 §4：Python 用 os.environ 封装，提供 dev 默认值）。

所有密钥只从环境变量读取，禁止硬编码真实值；此处默认值与根 .env.example 一致，
仅用于开发环境。
"""

from __future__ import annotations

import os


def env(key: str, default: str = "") -> str:
    """读取字符串环境变量（去除首尾空白）。"""
    return os.environ.get(key, default).strip()


def env_int(key: str, default: int) -> int:
    """读取整型环境变量，非法时回退默认值。"""
    try:
        return int(os.environ.get(key, str(default)))
    except (TypeError, ValueError):
        return default


def env_bool(key: str, default: bool = False) -> bool:
    """读取布尔环境变量（1/true/yes/on 视为真）。"""
    raw = os.environ.get(key)
    if raw is None:
        return default
    return raw.strip().lower() in ("1", "true", "yes", "on")


# ---------- PostgreSQL ----------
def postgres_host() -> str:
    return env("POSTGRES_HOST", "postgres")


def postgres_port() -> int:
    return env_int("POSTGRES_PORT", 5432)


def postgres_user() -> str:
    return env("POSTGRES_USER", "idap")


def postgres_password() -> str:
    return env("POSTGRES_PASSWORD", "idap_dev_pwd")


# ---------- MLflow ----------
def mlflow_tracking_uri() -> str:
    """MLflow Tracking URI；未配置时使用本地文件存储（开发降级，真实记录）。"""
    return env("MLFLOW_TRACKING_URI", "file:./mlruns")


def mlflow_artifact_root() -> str:
    return env("MLFLOW_ARTIFACT_ROOT", "s3://mlflow-artifacts/")


def mlflow_s3_endpoint_url() -> str:
    return env("MLFLOW_S3_ENDPOINT_URL", env("MINIO_ENDPOINT", "http://minio:9000"))


# ---------- MinIO / S3 ----------
def minio_endpoint() -> str:
    return env("MINIO_ENDPOINT", "http://minio:9000")


def minio_access_key() -> str:
    return env("AWS_ACCESS_KEY_ID", env("MINIO_ROOT_USER", "minioadmin"))


def minio_secret_key() -> str:
    return env("AWS_SECRET_ACCESS_KEY", env("MINIO_ROOT_PASSWORD", "minioadmin_dev_pwd"))


def minio_region() -> str:
    return env("AWS_REGION", "us-east-1")


def model_bucket() -> str:
    """模型文件桶：默认复用 MLflow artifact 桶。"""
    return env("ML_MODEL_BUCKET", env("MINIO_BUCKET_MLFLOW", "mlflow-artifacts"))


def model_local_dir() -> str:
    """模型本地保存根目录。"""
    return env("ML_MODEL_LOCAL_DIR", "./data/ml/models")


# ---------- Spark / Iceberg ----------
def spark_master() -> str:
    """Spark master：默认 local[*]（无集群时可本地运行），集群用 spark://spark-master:7077。"""
    return env("SPARK_MASTER_URL", "local[*]")


def iceberg_catalog_uri() -> str:
    return env(
        "ICEBERG_CATALOG_URI",
        f"jdbc:postgresql://{postgres_host()}:{postgres_port()}/{env('ICEBERG_CATALOG_DB', 'iceberg_catalog')}",
    )


def iceberg_warehouse() -> str:
    return env("ICEBERG_WAREHOUSE", f"s3://{env('MINIO_BUCKET_WAREHOUSE', 'warehouse')}/")


def iceberg_catalog_name() -> str:
    return env("ICEBERG_CATALOG_NAME", "idap")


# ---------- Doris ----------
def doris_fe_host() -> str:
    return env("DORIS_FE_HOST", "doris-fe")


def doris_query_port() -> int:
    return env_int("DORIS_QUERY_PORT", 9030)


def doris_http_port() -> int:
    return env_int("DORIS_HTTP_PORT", 8030)


def doris_user() -> str:
    return env("DORIS_USER", "root")


def doris_password() -> str:
    return env("DORIS_PASSWORD", "")


def doris_readonly_user() -> str:
    return env("DORIS_READONLY_USER", "idap_reader")


def doris_readonly_password() -> str:
    return env("DORIS_READONLY_PASSWORD", "reader_dev_pwd")
