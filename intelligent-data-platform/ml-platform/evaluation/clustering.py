"""聚类评估指标：Silhouette Score / Davies-Bouldin Index。

输入:
    X: 特征矩阵（array-like，n_samples × n_features）
    labels: 聚类标签（array-like）
输出:
    {"silhouette": float|None, "daviesBouldin": float|None,
     "nClusters": int, "valid": bool, "reason": str|None}

说明: 轮廓系数要求 2 <= 簇数 <= n_samples-1；不满足时显式返回 None 与原因，
禁止伪造指标值。
"""

from __future__ import annotations

import numpy as np
from sklearn.metrics import davies_bouldin_score, silhouette_score


def clustering_metrics(X, labels) -> dict:
    """计算聚类指标。"""
    X = np.asarray(X, dtype=float)
    labels = np.asarray(labels)
    if X.shape[0] != labels.shape[0]:
        raise ValueError("X 与 labels 长度不一致")
    n_clusters = int(len(np.unique(labels)))
    result: dict = {
        "silhouette": None,
        "daviesBouldin": None,
        "nClusters": n_clusters,
        "valid": False,
        "reason": None,
    }
    if not 2 <= n_clusters <= X.shape[0] - 1:
        result["reason"] = f"簇数 {n_clusters} 不满足 2 <= k <= n_samples-1（样本数 {X.shape[0]}）"
        return result
    result["silhouette"] = float(silhouette_score(X, labels))
    result["daviesBouldin"] = float(davies_bouldin_score(X, labels))
    result["valid"] = True
    return result
