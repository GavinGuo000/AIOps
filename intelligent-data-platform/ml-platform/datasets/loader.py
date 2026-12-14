"""数据集加载器。

来源（规范 5.1）：
- CSV / Parquet：pandas 直接读取本地或已下载文件；
- Iceberg：经 Spark JdbcCatalog（PostgreSQL iceberg_catalog + MinIO warehouse）；
- Doris：经 Spark JDBC（MySQL 协议 jdbc:mysql://doris-fe:9030，mysql-connector-j 8.3.0）。

外部依赖（Spark/Java/网络）不可用时抛 ServiceUnavailableError，
由调用方显式降级（如 sales_forecast 示例降级本地 Parquet），禁止返回假数据。
"""

from __future__ import annotations

import logging
import os
import re

import pandas as pd

from ..exceptions import DatasetLoadError, ServiceUnavailableError
from ..spark_session import (
    MYSQL_CONNECTOR_PACKAGE,
    get_iceberg_spark,
    get_spark_session,
)
from .. import env

logger = logging.getLogger(__name__)

# 只允许 SELECT 语句（契约 §8：SQL 执行强制 SELECT 校验）
_SELECT_RE = re.compile(r"^\s*SELECT\b", re.IGNORECASE)
_FORBIDDEN_RE = re.compile(
    r"\b(INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|TRUNCATE|GRANT|REVOKE|MERGE|CALL)\b",
    re.IGNORECASE,
)


def load_csv(path: str, encoding: str = "utf-8", sep: str = ",", limit: int | None = None) -> pd.DataFrame:
    """读取 CSV 文件为 DataFrame。

    参数:
        path: 本地文件路径
        encoding: 编码（默认 utf-8）
        sep: 分隔符
        limit: 可选最大行数（预览用）
    """
    if not os.path.isfile(path):
        raise DatasetLoadError(f"CSV 文件不存在: {path}")
    try:
        df = pd.read_csv(path, encoding=encoding, sep=sep, nrows=limit)
    except Exception as exc:
        raise DatasetLoadError(f"CSV 解析失败: {path}: {exc}") from exc
    logger.info("加载 CSV: %s shape=%s", path, df.shape)
    return df


def load_parquet(path: str, limit: int | None = None) -> pd.DataFrame:
    """读取 Parquet 文件/目录为 DataFrame（pyarrow 引擎）。"""
    if not os.path.exists(path):
        raise DatasetLoadError(f"Parquet 路径不存在: {path}")
    try:
        df = pd.read_parquet(path, engine="pyarrow")
    except Exception as exc:
        raise DatasetLoadError(f"Parquet 解析失败: {path}: {exc}") from exc
    if limit is not None:
        df = df.head(limit)
    logger.info("加载 Parquet: %s shape=%s", path, df.shape)
    return df


def load_iceberg(
    table: str,
    catalog_name: str | None = None,
    limit: int | None = None,
    snapshot_id: int | None = None,
    spark=None,
) -> pd.DataFrame:
    """经 Spark 读取 Iceberg 表（JdbcCatalog + MinIO）。

    参数:
        table: 完整表名，如 idap.dwd.order_detail（catalog.db.table）或 db.table
        catalog_name: catalog 名（默认环境变量 ICEBERG_CATALOG_NAME=idap）
        limit: 可选行数限制
        snapshot_id: 可选快照 ID（时间旅行）
        spark: 可选已有 SparkSession（复用）
    """
    catalog = catalog_name or env.iceberg_catalog_name()
    full_name = table if table.count(".") >= 2 else f"{catalog}.{table}"
    own_session = spark is None
    if own_session:
        spark = get_iceberg_spark(catalog_name=catalog)
    try:
        reader = spark.read.format("iceberg")
        if snapshot_id is not None:
            reader = reader.option("snapshot-id", str(snapshot_id))
        sdf = reader.load(full_name)
        if limit is not None:
            sdf = sdf.limit(limit)
        df = sdf.toPandas()
        logger.info("加载 Iceberg 表: %s shape=%s", full_name, df.shape)
        return df
    except ServiceUnavailableError:
        raise
    except Exception as exc:
        raise ServiceUnavailableError(f"Iceberg 表读取失败（catalog/表/MinIO 检查）: {full_name}: {exc}") from exc


def validate_select_sql(sql: str) -> str:
    """校验 SQL 为单条只读 SELECT（禁止分号拼接与写操作关键字）。"""
    cleaned = sql.strip().rstrip(";").strip()
    if not cleaned:
        raise DatasetLoadError("SQL 为空")
    if ";" in cleaned:
        raise DatasetLoadError("禁止多语句 SQL")
    if not _SELECT_RE.match(cleaned):
        raise DatasetLoadError("仅允许 SELECT 查询")
    if _FORBIDDEN_RE.search(cleaned):
        raise DatasetLoadError("SQL 含写操作/DDL 关键字，已拒绝")
    return cleaned


def load_doris(
    sql: str | None = None,
    table: str | None = None,
    database: str = "ads",
    limit: int = 10000,
    spark=None,
) -> pd.DataFrame:
    """经 Spark JDBC（MySQL 协议）读取 Doris。

    参数:
        sql: 自定义 SELECT（与 table 二选一；强制 SELECT 校验 + LIMIT）
        table: 表名（生成 SELECT * FROM table LIMIT n）
        database: 库名（默认 ads）
        limit: 行数上限
        spark: 可选已有 SparkSession
    """
    if sql:
        query = validate_select_sql(sql)
        if not re.search(r"\bLIMIT\b", query, re.IGNORECASE):
            query = f"{query} LIMIT {int(limit)}"
    elif table:
        if not re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]*", table):
            raise DatasetLoadError(f"非法表名: {table}")
        query = f"SELECT * FROM {table} LIMIT {int(limit)}"
    else:
        raise DatasetLoadError("sql 与 table 必须提供其一")

    url = f"jdbc:mysql://{env.doris_fe_host()}:{env.doris_query_port()}/{database}"
    own_session = spark is None
    if own_session:
        spark = get_spark_session(app_name="idap-ml-doris", packages=[MYSQL_CONNECTOR_PACKAGE])
    try:
        sdf = (
            spark.read.format("jdbc")
            .option("url", url)
            .option("driver", "com.mysql.cj.jdbc.Driver")
            .option("user", env.doris_readonly_user())
            .option("password", env.doris_readonly_password())
            .option("query", query)
            .option("fetchsize", "1000")
            .load()
        )
        df = sdf.toPandas()
        logger.info("加载 Doris: %s query=%s shape=%s", database, query, df.shape)
        return df
    except ServiceUnavailableError:
        raise
    except Exception as exc:
        raise ServiceUnavailableError(f"Doris JDBC 读取失败（FE/账号/网络检查）: {exc}") from exc


def load_dataset(source_type: str, source_config: dict, limit: int | None = None) -> pd.DataFrame:
    """按来源类型统一加载入口。

    source_config 约定:
        CSV:     {"path": "...", "encoding": "utf-8", "sep": ","}
        PARQUET: {"path": "..."}
        ICEBERG: {"table": "dwd.order_detail", "catalog": "idap", "snapshotId": 可选}
        DORIS:   {"database": "ads", "table": "ads_order_daily"} 或 {"sql": "SELECT ...", "database": "ads"}
    """
    st = (source_type or "").upper()
    cfg = source_config or {}
    if st == "CSV":
        return load_csv(cfg.get("path", ""), encoding=cfg.get("encoding", "utf-8"), sep=cfg.get("sep", ","), limit=limit)
    if st == "PARQUET":
        return load_parquet(cfg.get("path", ""), limit=limit)
    if st == "ICEBERG":
        if not cfg.get("table"):
            raise DatasetLoadError("Iceberg 来源缺少 table 配置")
        return load_iceberg(cfg["table"], catalog_name=cfg.get("catalog"), limit=limit, snapshot_id=cfg.get("snapshotId"))
    if st == "DORIS":
        return load_doris(
            sql=cfg.get("sql"),
            table=cfg.get("table"),
            database=cfg.get("database", "ads"),
            limit=limit or cfg.get("limit", 10000),
        )
    raise DatasetLoadError(f"不支持的数据集来源类型: {source_type}")
