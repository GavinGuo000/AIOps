"""Spark Session 构建辅助（Iceberg 加载 / Spark MLlib 算法共用）。

- Spark 3.5.1（契约 §2），master 从环境变量 SPARK_MASTER_URL 读取，默认 local[*]；
- Iceberg 使用 JdbcCatalog（PostgreSQL iceberg_catalog 库）+ S3FileIO（MinIO）；
- pyspark 未安装或 Java 缺失时抛 ServiceUnavailableError，调用方降级。
"""

from __future__ import annotations

import logging

from . import env
from .exceptions import ServiceUnavailableError

logger = logging.getLogger(__name__)

# 契约固定版本的运行时 jar（按需通过 spark.jars.packages 拉取）
ICEBERG_SPARK_PACKAGE = "org.apache.iceberg:iceberg-spark-runtime-3.5_2.12:1.5.2"
ICEBERG_AWS_PACKAGE = "org.apache.iceberg:iceberg-aws-bundle:1.5.2"
MYSQL_CONNECTOR_PACKAGE = "com.mysql:mysql-connector-j:8.3.0"


def get_spark_session(app_name: str = "idap-ml", packages: list[str] | None = None, extra_conf: dict | None = None):
    """创建/复用 SparkSession。

    参数:
        app_name: 应用名
        packages: 额外 maven 坐标（如 Iceberg runtime、mysql-connector-j）
        extra_conf: 额外 Spark 配置

    异常:
        ServiceUnavailableError: pyspark 未安装或 Spark 会话创建失败（如无 Java）。
    """
    try:
        from pyspark.sql import SparkSession
    except ImportError as exc:
        raise ServiceUnavailableError(
            "pyspark 未安装（可选依赖：pip install pyspark==3.5.1），无法使用 Spark 相关能力"
        ) from exc

    builder = (
        SparkSession.builder.appName(app_name)
        .master(env.spark_master())
        .config("spark.sql.session.timeZone", "Asia/Shanghai")
        .config("spark.ui.enabled", "false")
        .config("spark.driver.host", "127.0.0.1")
    )
    if packages:
        builder = builder.config("spark.jars.packages", ",".join(packages))
    for key, value in (extra_conf or {}).items():
        builder = builder.config(key, value)
    try:
        spark = builder.getOrCreate()
        spark.sparkContext.setLogLevel("WARN")
        return spark
    except Exception as exc:
        raise ServiceUnavailableError(f"Spark 会话创建失败（检查 Java/集群可用性）: {exc}") from exc


def iceberg_spark_conf(catalog_name: str | None = None) -> dict:
    """Iceberg JdbcCatalog + MinIO S3FileIO 的 Spark 配置（契约 §8）。"""
    name = catalog_name or env.iceberg_catalog_name()
    prefix = f"spark.sql.catalog.{name}"
    return {
        f"{prefix}": "org.apache.iceberg.spark.SparkCatalog",
        f"{prefix}.type": "jdbc",
        f"{prefix}.uri": env.iceberg_catalog_uri(),
        f"{prefix}.jdbc.user": env.postgres_user(),
        f"{prefix}.jdbc.password": env.postgres_password(),
        f"{prefix}.warehouse": env.iceberg_warehouse(),
        f"{prefix}.io-impl": "org.apache.iceberg.aws.s3.S3FileIO",
        f"{prefix}.s3.endpoint": env.minio_endpoint(),
        f"{prefix}.s3.path-style-access": "true",
        f"{prefix}.s3.access-key-id": env.minio_access_key(),
        f"{prefix}.s3.secret-access-key": env.minio_secret_key(),
        "spark.sql.extensions": "org.apache.iceberg.spark.extensions.IcebergSparkSessionExtensions",
    }


def get_iceberg_spark(app_name: str = "idap-ml-iceberg", catalog_name: str | None = None):
    """创建带 Iceberg catalog 配置的 SparkSession。"""
    return get_spark_session(
        app_name=app_name,
        packages=[ICEBERG_SPARK_PACKAGE, ICEBERG_AWS_PACKAGE],
        extra_conf=iceberg_spark_conf(catalog_name),
    )
