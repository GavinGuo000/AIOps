"""决策树（sklearn.tree，CART）。

参数说明: 见 get_params_spec()（task/criterion/max_depth/min_samples_split/min_samples_leaf/random_state）。
输入格式: X 数值/编码后特征矩阵；y 离散标签（分类）或连续值（回归）。
输出格式: predict → 类别/连续值 ndarray；分类 evaluate → 分类全套指标，回归 → 回归指标。
训练入口: train(X, y)；评估入口: evaluate(X, y)。
"""

from __future__ import annotations

from sklearn.tree import DecisionTreeClassifier, DecisionTreeRegressor

from ..base import EstimatorAlgorithm


class DecisionTreeAlgorithm(EstimatorAlgorithm):
    """单棵决策树（task 参数切换分类/回归）。"""

    name = "decision_tree"
    framework = "sklearn"
    task_type = "classification"

    def __init__(self, **params):
        super().__init__(**params)
        # task 参数决定实际任务类型（影响 evaluate 分派）
        self.task_type = self.params.get("task", "classification")

    def _build_estimator(self):
        p = self.params
        common = {
            "max_depth": p["max_depth"],
            "min_samples_split": int(p["min_samples_split"]),
            "min_samples_leaf": int(p["min_samples_leaf"]),
            "random_state": int(p["random_state"]),
        }
        if self.task_type == "regression":
            return DecisionTreeRegressor(criterion="squared_error", **common)
        return DecisionTreeClassifier(criterion=p["criterion"], **common)

    def train(self, X, y=None, **kwargs) -> dict:
        info = super().train(X, y, **kwargs)
        info["treeDepth"] = int(self.model.get_depth())
        info["nLeaves"] = int(self.model.get_n_leaves())
        return info
