"""服务配置：全部来自环境变量（契约第十章），禁止硬编码密钥。

版本矩阵未包含 pydantic-settings，这里用 os.environ 轻量封装：
- 属性名小写，对应环境变量大写（如 settings.postgres_host → POSTGRES_HOST）；
- 默认值与 .env.example 保持一致；
- 每次读取动态解析环境变量，便于测试注入与运行时切换。
"""
from __future__ import annotations

import json
import os
from typing import Dict, Optional, Set

# 属性默认值表（类型即转换目标类型）
_DEFAULTS = {
    "APP_ENV": "dev",
    "SERVICE_NAME": "ai-api",
    "SERVICE_VERSION": "1.0.0",
    "LOG_LEVEL": "INFO",
    # PostgreSQL（ai_* 表归属本服务读写）
    "POSTGRES_HOST": "postgres",
    "POSTGRES_PORT": 5432,
    "POSTGRES_DB": "idap",
    "POSTGRES_USER": "idap",
    "POSTGRES_PASSWORD": "",
    "DB_CONNECT_TIMEOUT": 3,
    "DB_POOL_SIZE": 5,
    "DB_MAX_OVERFLOW": 10,
    # 认证（与 Java 后端共享 JWT_SECRET，HS256）
    "JWT_SECRET": "",
    "JWT_EXPIRE_MINUTES": 720,
    # 文档上传（本地目录；生产可挂载持久卷，MinIO 桶 knowledge 为规划目标）
    "UPLOAD_DIR": "/tmp/idap-uploads",
    "MAX_UPLOAD_MB": 50,
    # 向量存储与 Embedding
    "VECTOR_STORE": "pgvector",
    "EMBEDDING_DIM": 768,
    "MILVUS_HOST": "milvus",
    "MILVUS_PORT": 19530,
    # LLM / Embedding / Reranker 环境兜底（数据库无配置行时使用）
    "LLM_PROVIDER": "ollama",
    "OLLAMA_BASE_URL": "http://ollama:11434",
    "OLLAMA_MODEL": "qwen2.5:7b",
    "EMBEDDING_PROVIDER": "ollama",
    "EMBEDDING_MODEL": "nomic-embed-text",
    "RERANKER_PROVIDER": "none",
    # Doris 只读通道（FE HTTP Query API）
    "DORIS_FE_HOST": "doris-fe",
    "DORIS_HTTP_PORT": 8030,
    "DORIS_READONLY_USER": "idap_reader",
    "DORIS_READONLY_PASSWORD": "",
    # 智能问数限制
    "ASK_DATA_DATABASE": "ads",
    "ASK_DATA_MAX_ROWS": 1000,
    "ASK_DATA_TIMEOUT_SECONDS": 30,
    "ASK_DATA_ALLOWED_TABLES": "",      # 逗号分隔，如 ads.ads_order_detail,ads.ads_product_sales
    "ASK_DATA_ALLOWED_COLUMNS": "",     # JSON，如 {"ads_order_detail": ["product_id", "amount"]}
    # Langfuse（可选，未配置降级本地 ai_execution_log）
    "LANGFUSE_HOST": "",
    "LANGFUSE_PUBLIC_KEY": "",
    "LANGFUSE_SECRET_KEY": "",
}


def _convert(raw: str, default):
    """按默认值类型转换环境变量字符串。"""
    if isinstance(default, bool):
        return raw.strip().lower() in ("1", "true", "yes", "on")
    if isinstance(default, int):
        return int(raw)
    if isinstance(default, float):
        return float(raw)
    return raw


class Settings:
    """环境变量配置访问器（属性名小写 → 环境变量大写）。"""

    def __getattr__(self, name: str):
        key = name.upper()
        if key not in _DEFAULTS:
            raise AttributeError(f"未知配置项: {name}")
        default = _DEFAULTS[key]
        raw = os.environ.get(key)
        if raw is None or raw == "":
            return default
        return _convert(raw, default)

    # ---- 组合配置 ----
    @property
    def database_url(self) -> str:
        """SQLAlchemy 连接串（psycopg2 驱动，版本按契约固定）。"""
        from urllib.parse import quote_plus

        return (
            f"postgresql+psycopg2://{quote_plus(self.postgres_user)}:"
            f"{quote_plus(self.postgres_password)}@{self.postgres_host}:"
            f"{self.postgres_port}/{self.postgres_db}"
        )

    @property
    def ask_data_allowed_tables(self) -> Optional[Set[str]]:
        """表级白名单（空配置 → None，仍禁止系统库与写操作）。"""
        raw = os.environ.get("ASK_DATA_ALLOWED_TABLES", "").strip()
        if not raw:
            return None
        return {t.strip().lower() for t in raw.split(",") if t.strip()}

    @property
    def ask_data_allowed_columns(self) -> Optional[Dict[str, Set[str]]]:
        """字段级白名单（JSON：表名 → 列名列表）。"""
        raw = os.environ.get("ASK_DATA_ALLOWED_COLUMNS", "").strip()
        if not raw:
            return None
        try:
            data = json.loads(raw)
        except ValueError:
            return None
        if not isinstance(data, dict):
            return None
        return {str(k).lower(): {str(c).lower() for c in v} for k, v in data.items()}


def get_settings() -> Settings:
    """获取配置访问器（无缓存，动态读环境变量）。"""
    return Settings()