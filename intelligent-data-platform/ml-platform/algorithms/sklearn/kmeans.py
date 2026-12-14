"""K-Means 聚类（sklearn.cluster.KMeans，无监督）。

参数说明: 见 get_params_spec()（n_clusters/init/n_init/max_iter/random_state）。
输入格式: X 数值矩阵 (n_samples, n_features)，无需 y。
输出格式: predict → 簇标签 ndarray (n_samples,)，取值 0..k-1；
          evaluate → {silhouette, daviesBouldin, nClusters, valid}。
训练入口: train(X)；评估入口: evaluate(X)。
"""

from __future__ import annotations

from sklearn.cluster import KMeans

from ..base import EstimatorAlgorithm


class KMeansAlgorithm(EstimatorAlgorithm):
    """K-Means 聚类。"""

    name = "kmeans"
    framework = "sklearn"
    task_type = "clustering"

    def _build_estimator(self):
        p = self.params
        return KMeans(
            n_clusters=int(p["n_clusters"]),
            init=p["init"],
            n_init=int(p["n_init"]),
            max_iter=int(p["max_iter"]),
            random_state=int(p["random_state"]),
        )

    def train(self, X, y=None, **kwargs) -> dict:
        info = super().train(X, y, **kwargs)
        info["inertia"] = float(self.model.inertia_)
        info["nIter"] = int(self.model.n_iter_)
        info["clusterCenters"] = self.model.cluster_centers_.tolist()
        return info
