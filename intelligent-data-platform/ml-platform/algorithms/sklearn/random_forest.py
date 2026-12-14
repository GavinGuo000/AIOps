"""随机森林（sklearn.ensemble，Bagging 集成）。

参数说明: 见 get_params_spec()（task/n_estimators/criterion/max_depth/min_samples_split/random_state/n_jobs）。
输入格式: X 特征矩阵；y 离散标签（分类）或连续值（回归）。
输出格式: predict → 类别/连续值 ndarray；分类可 predict_proba；evaluate 按 task 分派。
训练入口: train(X, y)；评估入口: evaluate(X, y)。
"""

from __future__ import annotations

import numpy as np
from sklearn.ensemble import RandomForestClassifier, RandomForestRegressor

from ..base import EstimatorAlgorithm


class RandomForestAlgorithm(EstimatorAlgorithm):
    """随机森林（task 参数切换分类/回归）。"""

    name = "random_forest"
    framework = "sklearn"
    task_type = "classification"

    def __init__(self, **params):
        super().__init__(**params)
        self.task_type = self.params.get("task", "classification")

    def _build_estimator(self):
        p = self.params
        common = {
            "n_estimators": int(p["n_estimators"]),
            "max_depth": p["max_depth"],
            "min_samples_split": int(p["min_samples_split"]),
            "random_state": int(p["random_state"]),
            "n_jobs": int(p["n_jobs"]),
        }
        if self.task_type == "regression":
            return RandomForestRegressor(criterion="squared_error", **common)
        return RandomForestClassifier(criterion=p["criterion"], **common)

    def predict_proba(self, X) -> np.ndarray:
        """类别概率（仅分类任务）。"""
        self._check_fitted()
        return self.model.predict_proba(X)

    def train(self, X, y=None, **kwargs) -> dict:
        info = super().train(X, y, **kwargs)
        if hasattr(self.model, "feature_importances_"):
            info["featureImportances"] = self.model.feature_importances_.tolist()
        return info
