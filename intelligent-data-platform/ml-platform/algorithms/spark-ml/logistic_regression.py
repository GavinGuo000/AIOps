"""Spark MLlib 逻辑回归示例（分布式二分类/多分类）。

参数说明: max_iter/reg_param/elastic_net_param/family/label_col。
输入格式: pandas/Spark DataFrame（数值特征列 + 标签列 label，int 类别）。
输出格式: predict → Spark DataFrame（prediction/probability 列）；
          evaluate → {accuracy,f1,weightedPrecision,weightedRecall}。
训练入口: train(X, y)；评估入口: evaluate(X, y)。需要 pyspark==3.5.1 与 Java。
"""

from __future__ import annotations

from .base import SparkAlgorithmBase


class SparkLogisticRegressionAlgorithm(SparkAlgorithmBase):
    """Spark LogisticRegression 封装。"""

    name = "spark_logistic_regression"
    task_type = "classification"

    def _build_estimator(self):
        from pyspark.ml.classification import LogisticRegression

        p = self.params
        return LogisticRegression(
            featuresCol="features",
            labelCol=self.label_col_,
            maxIter=int(p["max_iter"]),
            regParam=float(p["reg_param"]),
            elasticNetParam=float(p["elastic_net_param"]),
            family=p["family"],
        )
