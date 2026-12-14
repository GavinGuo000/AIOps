"""特征版本管理：joblib 保存/加载 Pipeline 与元数据（规范 5.2 特征版本管理）。

保存格式（单个 .joblib 文件）:
{"pipeline": Pipeline, "metadata": {"version", "createdAt", "config", "featureColumns",
 "targetColumn", "numericColumns", "categoricalColumns", "stats"}}
"""

from __future__ import annotations

import logging
import os
import re
from datetime import datetime, timezone

import joblib

from ..exceptions import FeaturePipelineError

logger = logging.getLogger(__name__)


def save_pipeline(pipeline, path: str, metadata: dict | None = None) -> str:
    """保存已拟合 Pipeline 到 joblib 文件（自动创建父目录），返回路径。"""
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    payload = {
        "pipeline": pipeline,
        "metadata": {
            "createdAt": datetime.now(timezone.utc).isoformat(),
            **(metadata or {}),
        },
    }
    joblib.dump(payload, path)
    logger.info("特征 Pipeline 已保存: %s (version=%s)", path, payload["metadata"].get("version"))
    return path


def load_pipeline(path: str) -> tuple:
    """加载 joblib 文件，返回 (pipeline, metadata)。

    兼容两种格式：本模块保存的 dict 包装；裸 Pipeline/estimator 对象。
    """
    if not os.path.isfile(path):
        raise FeaturePipelineError(f"特征文件不存在: {path}")
    try:
        obj = joblib.load(path)
    except Exception as exc:
        raise FeaturePipelineError(f"特征文件反序列化失败: {path}: {exc}") from exc
    if isinstance(obj, dict) and "pipeline" in obj:
        return obj["pipeline"], obj.get("metadata", {})
    return obj, {}


def list_pipeline_versions(directory: str) -> list[dict]:
    """列出目录下所有特征版本文件（v{n}.joblib），按版本号升序。"""
    if not os.path.isdir(directory):
        return []
    versions = []
    for fname in os.listdir(directory):
        match = re.fullmatch(r"v(\d+)\.joblib", fname)
        if not match:
            continue
        path = os.path.join(directory, fname)
        try:
            _, meta = load_pipeline(path)
        except FeaturePipelineError:
            meta = {}
        versions.append({
            "version": int(match.group(1)),
            "path": path,
            "createdAt": meta.get("createdAt"),
            "metadata": meta,
        })
    versions.sort(key=lambda v: v["version"])
    return versions
