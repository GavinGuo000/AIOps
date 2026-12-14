"""孤立森林（sklearn.ensemble.IsolationForest，无监督异常检测）。

参数说明: 见 get_params_spec()（n_estimators/contamination/max_samples/random_state）。
输入格式: X 数值矩阵 (n_samples, n_features)，无需 y。
输出格式: predict → ndarray，1 正常 / -1 异常；
          decision_scores → 异常得分（越小越异常）；
          evaluate → {anomalyCount, normalCount, anomalyRate}（提供 y 时附分类指标，y 约定 1/-1）。
训练入口: train(X)；评估入口: evaluate(X[, y])。
"""

from __future__ import annotations

import numpy as np
from sklearn.ensemble import IsolationForest

from ..base import EstimatorAlgorithm


class IsolationForestAlgorithm(EstimatorAlgorithm):
    """孤立森林异常检测。"""

    name = "isolation_forest"
    framework = "sklearn"
    task_type = "anomaly"

    def _build_estimator(self):
        p = self.params
        contamination = p["contamination"]
        if contamination != "auto":
            contamination = float(contamination)
        max_samples = p["max_samples"]
        if max_samples != "auto":
            max_samples = int(max_samples)
        return IsolationForest(
            n_estimators=int(p["n_estimators"]),
            contamination=contamination,
            max_samples=max_samples,
            random_state=int(p["random_state"]),
        )

    def decision_scores(self, X) -> np.ndarray:
        """异常得分（decision_function，越小越异常）。"""
        self._check_fitted()
        return np.asarray(self.model.decision_function(X))
