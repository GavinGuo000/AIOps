"""线性回归（sklearn.linear_model.LinearRegression）。

参数说明: 见 get_params_spec()（fit_intercept/positive/copy_X）。
输入格式: X 数值矩阵 (n_samples, n_features)（DataFrame/ndarray）；y 连续目标 (n_samples,)。
输出格式: predict → ndarray (n_samples,) 连续预测值；evaluate → {mse,rmse,mae,r2}。
训练入口: train(X, y)；评估入口: evaluate(X, y)。
"""

from __future__ import annotations

from sklearn.linear_model import LinearRegression

from ..base import EstimatorAlgorithm


class LinearRegressionAlgorithm(EstimatorAlgorithm):
    """普通最小二乘线性回归。"""

    name = "linear_regression"
    framework = "sklearn"
    task_type = "regression"

    def _build_estimator(self):
        p = self.params
        return LinearRegression(
            fit_intercept=bool(p["fit_intercept"]),
            positive=bool(p["positive"]),
            copy_X=bool(p["copy_X"]),
        )

    def train(self, X, y=None, **kwargs) -> dict:
        info = super().train(X, y, **kwargs)
        info["coefficients"] = self.model.coef_.tolist()
        info["intercept"] = float(self.model.intercept_)
        return info
