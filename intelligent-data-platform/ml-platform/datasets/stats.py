"""数据统计：行数/列数、缺失率、唯一值、数值分布、类别 TopN。"""

from __future__ import annotations

import pandas as pd

from .preview import _json_safe


def column_stats(series: pd.Series, top_n: int = 10) -> dict:
    """单列统计。

    输出: {"name","dtype","missing","missingRate","unique",
           数值列额外: "mean","std","min","max","p25","p50","p75",
           类别列额外: "topValues": [{"value","count"}]}
    """
    total = int(len(series))
    missing = int(series.isna().sum())
    info: dict = {
        "name": str(series.name),
        "dtype": str(series.dtype),
        "missing": missing,
        "missingRate": round(missing / total, 6) if total else 0.0,
        "unique": int(series.nunique(dropna=True)),
    }
    if pd.api.types.is_numeric_dtype(series) and not pd.api.types.is_bool_dtype(series):
        desc = series.describe()
        for key in ("mean", "std", "min", "max"):
            info[key] = _json_safe(desc.get(key))
        quantiles = series.quantile([0.25, 0.5, 0.75])
        info["p25"] = _json_safe(quantiles.get(0.25))
        info["p50"] = _json_safe(quantiles.get(0.5))
        info["p75"] = _json_safe(quantiles.get(0.75))
    else:
        counts = series.value_counts(dropna=True).head(top_n)
        info["topValues"] = [{"value": _json_safe(k), "count": int(v)} for k, v in counts.items()]
    return info


def dataset_stats(df: pd.DataFrame, top_n: int = 10) -> dict:
    """整表统计。

    输出: {"rowCount","columnCount","columns":[column_stats...],
           "duplicateRows": 重复行数, "memoryBytes": 内存占用}
    """
    return {
        "rowCount": int(len(df)),
        "columnCount": int(df.shape[1]),
        "duplicateRows": int(df.duplicated().sum()),
        "memoryBytes": int(df.memory_usage(deep=True).sum()),
        "columns": [column_stats(df[c], top_n=top_n) for c in df.columns],
    }
