"""Spark MLlib K-Means 示例（分布式聚类）。

参数说明: k/max_iter/seed。
输入格式: pandas/Spark DataFrame（数值特征列，无需标签）。
输出格式: predict → Spark DataFrame（prediction 簇标签列）；
          evaluate → {silhouette}（ClusteringEvaluator）。
训练入口: train(X)；评估入口: evaluate(X)。需要 pyspark 与 Java。
"""

from __future__ import annotations

from .base import SparkAlgorithmBase


class SparkKMeansAlgorithm(SparkAlgorithmBase):
    """Spark KMeans 封装。"""

    name = "spark_kmeans"
    task_type = "clustering"

    def _build_estimator(self):
        from pyspark.ml.clustering import KMeans

        p = self.params
        return KMeans(
            featuresCol="features",
            predictionCol="prediction",
            k=int(p["k"]),
            maxIter=int(p["max_iter"]),
            seed=int(p["seed"]),
        )

    def train(self, X, y=None, **kwargs) -> dict:
        info = super().train(X, None, **kwargs)
        # 簇中心（KMeansModel 为 Pipeline 最后一个 stage）
        kmeans_model = self.model.stages[-1]
        info["clusterCenters"] = [c.tolist() for c in kmeans_model.clusterCenters()]
        return info
