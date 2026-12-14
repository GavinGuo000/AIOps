"""XGBoost 分类（xgboost.XGBClassifier）。

参数说明: 见 get_params_spec()（n_estimators/max_depth/learning_rate/subsample/
          colsample_bytree/reg_lambda/objective/eval_metric/random_state/n_jobs）。
输入格式: X 数值矩阵；y 离散标签 0..K-1（二分类 objective=binary:logistic，
          多分类自动切换 multi:softprob 以支持概率输出）。
输出格式: predict → 类别标签 ndarray；predict_proba → (n_samples, n_classes)；
          evaluate → 分类全套指标（含 ROC-AUC）。
训练入口: train(X, y)；评估入口: evaluate(X, y)。
"""

from __future__ import annotations

import numpy as np
from xgboost import XGBClassifier

from ..base import EstimatorAlgorithm


class XGBClassifierAlgorithm(EstimatorAlgorithm):
    """梯度提升分类树。"""

    name = "xgb_classifier"
    framework = "xgboost"
    task_type = "classification"

    def __init__(self, **params):
        super().__init__(**params)
        self._num_classes: int | None = None

    def _build_estimator(self):
        p = self.params
        objective = p["objective"]
        extra: dict = {}
        # 多分类（>2 类）时 binary:logistic 不适用，自动切换 multi:softprob
        if self._num_classes is not None and self._num_classes > 2:
            objective = "multi:softprob"
            extra["num_class"] = self._num_classes
        return XGBClassifier(
            n_estimators=int(p["n_estimators"]),
            max_depth=int(p["max_depth"]),
            learning_rate=float(p["learning_rate"]),
            subsample=float(p["subsample"]),
            colsample_bytree=float(p["colsample_bytree"]),
            reg_lambda=float(p["reg_lambda"]),
            objective=objective,
            eval_metric=p["eval_metric"],
            random_state=int(p["random_state"]),
            n_jobs=int(p["n_jobs"]),
            tree_method="hist",
            **extra,
        )

    def train(self, X, y=None, **kwargs) -> dict:
        self._num_classes = len(np.unique(np.asarray(y))) if y is not None else None
        info = super().train(X, y, **kwargs)
        info["classes"] = self.model.classes_.tolist()
        info["featureImportances"] = self.model.feature_importances_.tolist()
        return info

    def predict_proba(self, X) -> np.ndarray:
        """类别概率 (n_samples, n_classes)。"""
        self._check_fitted()
        return self.model.predict_proba(X)
