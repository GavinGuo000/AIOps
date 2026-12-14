"""XGBoost 回归（xgboost.XGBRegressor）。

参数说明: 见 get_params_spec()（n_estimators/max_depth/learning_rate/subsample/
          colsample_bytree/reg_lambda/objective/random_state/n_jobs）。
输入格式: X 数值矩阵 (n_samples, n_features)（DataFrame/ndarray）；y 连续目标。
输出格式: predict → ndarray (n_samples,) 连续预测值；evaluate → {mse,rmse,mae,r2}。
训练入口: train(X, y)（kwargs 可透传 eval_set 等 fit 参数）；评估入口: evaluate(X, y)。
业务案例: 商品销售额预测（examples/sales_forecast.py）默认算法。
"""

from __future__ import annotations

from xgboost import XGBRegressor

from ..base import EstimatorAlgorithm


class XGBRegressorAlgorithm(EstimatorAlgorithm):
    """梯度提升回归树。"""

    name = "xgb_regressor"
    framework = "xgboost"
    task_type = "regression"

    def _build_estimator(self):
        p = self.params
        return XGBRegressor(
            n_estimators=int(p["n_estimators"]),
            max_depth=int(p["max_depth"]),
            learning_rate=float(p["learning_rate"]),
            subsample=float(p["subsample"]),
            colsample_bytree=float(p["colsample_bytree"]),
            reg_lambda=float(p["reg_lambda"]),
            objective=p["objective"],
            random_state=int(p["random_state"]),
            n_jobs=int(p["n_jobs"]),
            tree_method="hist",  # CPU 高效直方图算法
        )

    def train(self, X, y=None, **kwargs) -> dict:
        info = super().train(X, y, **kwargs)
        info["featureImportances"] = self.model.feature_importances_.tolist()
        info["bestIteration"] = getattr(self.model, "best_iteration", None)
        return info
