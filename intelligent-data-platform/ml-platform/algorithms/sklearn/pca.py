"""主成分分析 PCA（sklearn.decomposition.PCA，无监督降维）。

参数说明: 见 get_params_spec()（n_components/whiten/svd_solver）。
输入格式: X 数值矩阵 (n_samples, n_features)，无需 y。
输出格式: predict → 降维矩阵 ndarray (n_samples, n_components)；
          evaluate → {explainedVarianceRatio, cumulativeExplainedVariance, nComponents}。
训练入口: train(X)；评估入口: evaluate(X)。
"""

from __future__ import annotations

import numpy as np
from sklearn.decomposition import PCA

from ..base import EstimatorAlgorithm


class PCAAlgorithm(EstimatorAlgorithm):
    """PCA 降维（predict 即 transform）。"""

    name = "pca"
    framework = "sklearn"
    task_type = "decomposition"

    def _build_estimator(self):
        p = self.params
        n_components = p["n_components"]
        # 支持整数成分数或 (0,1) 浮点（累计解释方差比例）
        if isinstance(n_components, float) and 0 < n_components < 1:
            comp = n_components
        else:
            comp = int(n_components)
        return PCA(n_components=comp, whiten=bool(p["whiten"]), svd_solver=p["svd_solver"])

    def predict(self, X):
        """降维变换（PCA 无类别预测，统一接口返回主成分得分）。"""
        self._check_fitted()
        return np.asarray(self.model.transform(X))

    def train(self, X, y=None, **kwargs) -> dict:
        info = super().train(X, y, **kwargs)
        info["explainedVarianceRatio"] = self.model.explained_variance_ratio_.tolist()
        info["nComponents"] = int(self.model.n_components_)
        return info
