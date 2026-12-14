"""回归评估指标：MSE / RMSE / MAE / R²。

输入: y_true, y_pred（array-like，等长）
输出: {"mse","rmse","mae","r2"}（float，JSON 安全）
"""

from __future__ import annotations

import numpy as np
from sklearn.metrics import mean_absolute_error, mean_squared_error, r2_score


def regression_metrics(y_true, y_pred) -> dict:
    """计算回归全套指标。"""
    y_true = np.asarray(y_true, dtype=float)
    y_pred = np.asarray(y_pred, dtype=float)
    if y_true.shape[0] != y_pred.shape[0]:
        raise ValueError("y_true 与 y_pred 长度不一致")
    if y_true.size == 0:
        raise ValueError("评估数据为空")
    mse = float(mean_squared_error(y_true, y_pred))
    return {
        "mse": mse,
        "rmse": float(np.sqrt(mse)),
        "mae": float(mean_absolute_error(y_true, y_pred)),
        "r2": float(r2_score(y_true, y_pred)) if y_true.size >= 2 else None,
    }
