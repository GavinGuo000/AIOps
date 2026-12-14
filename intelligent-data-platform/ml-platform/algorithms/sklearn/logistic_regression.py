"""逻辑回归（sklearn.linear_model.LogisticRegression）。

参数说明: 见 get_params_spec()（C/penalty/solver/max_iter）。
输入格式: X 数值矩阵 (n_samples, n_features)；y 离散标签 (n_samples,)。
输出格式: predict → 类别标签 ndarray；predict_proba → (n_samples, n_classes) 概率；
          evaluate → Accuracy/Precision/Recall/F1/ROC-AUC/混淆矩阵。
训练入口: train(X, y)；评估入口: evaluate(X, y)。
"""

from __future__ import annotations

import numpy as np
from sklearn.linear_model import LogisticRegression

from ..base import EstimatorAlgorithm


class LogisticRegressionAlgorithm(EstimatorAlgorithm):
    """线性分类器（L1/L2 正则可选）。"""

    name = "logistic_regression"
    framework = "sklearn"
    task_type = "classification"

    def _build_estimator(self):
        p = self.params
        penalty = p["penalty"]
        solver = p["solver"]
        # penalty 与 solver 兼容性修正（sklearn 约束）
        if penalty == "l1" and solver not in ("liblinear", "saga"):
            solver = "liblinear"
        if penalty == "elasticnet":
            solver = "saga"
        if penalty == "none" and solver not in ("lbfgs", "newton-cg", "sag", "saga"):
            solver = "lbfgs"
        return LogisticRegression(
            C=float(p["C"]),
            penalty=None if penalty == "none" else penalty,
            solver=solver,
            max_iter=int(p["max_iter"]),
        )

    def predict_proba(self, X) -> np.ndarray:
        """类别概率 (n_samples, n_classes)。"""
        self._check_fitted()
        return self.model.predict_proba(X)

    def train(self, X, y=None, **kwargs) -> dict:
        info = super().train(X, y, **kwargs)
        info["classes"] = self.model.classes_.tolist()
        info["nIter"] = self.model.n_iter_.tolist()
        return info
