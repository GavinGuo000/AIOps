"""Spark MLlib 随机森林示例（分布式分类/回归）。

参数说明: task/num_trees/max_depth/seed/label_col。
输入格式: pandas/Spark DataFrame（数值特征列 + 标签列）。
输出格式: predict → Spark DataFrame（prediction 列）；evaluate 按 task 分派。
训练入口: train(X, y)；评估入口: evaluate(X, y)。需要 pyspark 与 Java。
"""

from __future__ import annotations

from .base import SparkAlgorithmBase


class SparkRandomForestAlgorithm(SparkAlgorithmBase):
    """Spark RandomForest 封装（task 切换分类/回归）。"""

    name = "spark_random_forest"
    task_type = "classification"

    def __init__(self, **params):
        super().__init__(**params)
        self.task_type = self.params.get("task", "classification")

    def _build_estimator(self):
        p = self.params
        common = {
            "featuresCol": "features",
            "labelCol": self.label_col_,
            "numTrees": int(p["num_trees"]),
            "maxDepth": int(p["max_depth"]),
            "seed": int(p["seed"]),
        }
        if self.task_type == "regression":
            from pyspark.ml.regression import RandomForestRegressor

            return RandomForestRegressor(**common)
        from pyspark.ml.classification import RandomForestClassifier

        return RandomForestClassifier(**common)
