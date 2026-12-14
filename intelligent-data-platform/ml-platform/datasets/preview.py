"""数据预览：返回列结构与样例行（JSON 安全）。"""

from __future__ import annotations

import math

import pandas as pd


def _json_safe(value):
    """把 NaN/Inf/numpy 标量等转换为 JSON 可序列化的 Python 值。"""
    if value is None:
        return None
    if isinstance(value, float) and (math.isnan(value) or math.isinf(value)):
        return None
    if hasattr(value, "item"):  # numpy 标量
        try:
            return _json_safe(value.item())
        except (ValueError, AttributeError):
            return str(value)
    if isinstance(value, (pd.Timestamp,)):
        return value.isoformat()
    if isinstance(value, (list, tuple)):
        return [_json_safe(v) for v in value]
    if isinstance(value, dict):
        return {str(k): _json_safe(v) for k, v in value.items()}
    if isinstance(value, (str, int, bool)):
        return value
    return str(value)


def preview(df: pd.DataFrame, limit: int = 20, offset: int = 0) -> dict:
    """预览数据。

    输入: pandas DataFrame
    输出: {"columns": [{"name","dtype"}], "rows": [[...]], "total": 总行数,
           "limit": ..., "offset": ...}
    """
    limit = max(1, min(int(limit), 1000))
    offset = max(0, int(offset))
    page = df.iloc[offset: offset + limit]
    return {
        "columns": [{"name": str(c), "dtype": str(df[c].dtype)} for c in df.columns],
        "rows": [[_json_safe(v) for v in row] for row in page.itertuples(index=False, name=None)],
        "total": int(len(df)),
        "limit": limit,
        "offset": offset,
    }
