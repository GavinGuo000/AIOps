"""特征统计：缺失率/分布/相关性（规范 5.2 特征统计）。"""

from __future__ import annotations

import pandas as pd

from ..datasets.preview import _json_safe
from ..datasets.stats import column_stats


def feature_stats(df: pd.DataFrame, columns: list[str] | None = None) -> dict:
    """特征统计。

    输入: DataFrame 与可选列清单
    输出: {"columns": [单列统计...], "correlation": {col: {col: 相关系数}}}
    """
    cols = columns or [str(c) for c in df.columns]
    missing_cols = [c for c in cols if c not in df.columns]
    if missing_cols:
        raise KeyError(f"列不存在: {missing_cols}")
    sub = df[cols]
    result: dict = {"columns": [column_stats(sub[c]) for c in cols]}

    numeric = sub.select_dtypes(include="number")
    if numeric.shape[1] >= 2:
        corr = numeric.corr()
        result["correlation"] = {
            str(c): {str(k): _json_safe(v) for k, v in corr[c].items()} for c in corr.columns
        }
    else:
        result["correlation"] = {}
    return result
