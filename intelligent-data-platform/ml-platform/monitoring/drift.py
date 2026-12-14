"""数据/特征漂移检测：PSI（群体稳定性指数）与 KS 统计量（numpy 实现，无 scipy 依赖）。

经验阈值:
- PSI < 0.1 稳定；0.1~0.2 轻微漂移；> 0.2 显著漂移；
- KS 统计量 > 0.1 视为分布差异明显（大样本下可结合 p 值思路调阈值）。
"""

from __future__ import annotations

import numpy as np
import pandas as pd


def psi(expected, actual, bins: int = 10) -> float:
    """计算 PSI。

    数值序列: 以期望分布的分位数切桶；类别序列: 以类别频率计算。
    空输入返回 0.0（调用方应先校验样本量）。
    """
    exp = np.asarray(expected)
    act = np.asarray(actual)
    if exp.size == 0 or act.size == 0:
        return 0.0

    if np.issubdtype(exp.dtype, np.number) and np.issubdtype(act.dtype, np.number):
        exp_num = exp[~pd.isna(exp)].astype(float)
        act_num = act[~pd.isna(act)].astype(float)
        if exp_num.size == 0 or act_num.size == 0:
            return 0.0
        # 分位数桶边界（去重，避免常量列产生空桶）
        edges = np.unique(np.quantile(exp_num, np.linspace(0, 1, bins + 1)))
        if len(edges) < 2:
            edges = np.array([exp_num.min() - 1.0, exp_num.max() + 1.0])
        edges[0], edges[-1] = -np.inf, np.inf
        exp_counts, _ = np.histogram(exp_num, bins=edges)
        act_counts, _ = np.histogram(act_num, bins=edges)
    else:
        categories = sorted(set(exp.astype(str)) | set(act.astype(str)))
        exp_counts = np.array([np.sum(exp.astype(str) == c) for c in categories], dtype=float)
        act_counts = np.array([np.sum(act.astype(str) == c) for c in categories], dtype=float)

    exp_ratio = exp_counts / max(exp_counts.sum(), 1)
    act_ratio = act_counts / max(act_counts.sum(), 1)
    # 平滑避免除零/ln0
    exp_ratio = np.clip(exp_ratio, 1e-6, None)
    act_ratio = np.clip(act_ratio, 1e-6, None)
    return float(np.sum((act_ratio - exp_ratio) * np.log(act_ratio / exp_ratio)))


def ks_statistic(sample_a, sample_b) -> float:
    """两样本 KS 统计量（经验 CDF 最大差，numpy 实现）。"""
    a = np.sort(np.asarray(sample_a, dtype=float))
    b = np.sort(np.asarray(sample_b, dtype=float))
    if a.size == 0 or b.size == 0:
        return 0.0
    combined = np.concatenate([a, b])
    cdf_a = np.searchsorted(a, combined, side="right") / a.size
    cdf_b = np.searchsorted(b, combined, side="right") / b.size
    return float(np.max(np.abs(cdf_a - cdf_b)))


def detect_drift(reference: pd.DataFrame, current: pd.DataFrame,
                 columns: list[str] | None = None,
                 psi_threshold: float = 0.2, ks_threshold: float = 0.1) -> dict:
    """逐列漂移检测。

    输入: 参考期 DataFrame 与当前期 DataFrame（同名列）
    输出:
    {
      "columns": {col: {"psi","ks","drift","type"}},
      "drifted": bool, "driftedColumns": [...],
      "thresholds": {"psi","ks"},
      "referenceRows","currentRows"
    }
    """
    cols = columns or [c for c in reference.columns if c in current.columns]
    result_cols: dict = {}
    drifted: list[str] = []
    for col in cols:
        ref_series = reference[col].dropna()
        cur_series = current[col].dropna()
        is_numeric = pd.api.types.is_numeric_dtype(ref_series) and pd.api.types.is_numeric_dtype(cur_series)
        p = psi(ref_series.to_numpy(), cur_series.to_numpy())
        k = ks_statistic(ref_series.to_numpy(), cur_series.to_numpy()) if is_numeric else None
        col_drift = p > psi_threshold or (k is not None and k > ks_threshold)
        result_cols[str(col)] = {
            "psi": round(p, 6),
            "ks": round(k, 6) if k is not None else None,
            "drift": bool(col_drift),
            "type": "numeric" if is_numeric else "categorical",
        }
        if col_drift:
            drifted.append(str(col))
    return {
        "columns": result_cols,
        "drifted": bool(drifted),
        "driftedColumns": drifted,
        "thresholds": {"psi": psi_threshold, "ks": ks_threshold},
        "referenceRows": int(len(reference)),
        "currentRows": int(len(current)),
    }
