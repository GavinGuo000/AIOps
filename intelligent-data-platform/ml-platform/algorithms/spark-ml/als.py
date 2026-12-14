"""Spark MLlib ALS 协同过滤示例（评分预测/推荐）。

参数说明: rank/max_iter/reg_param/user_col/item_col/rating_col/cold_start_strategy。
输入格式: 评分 DataFrame（pandas/Spark），三列：user_id(int)/item_id(int)/rating(float)。
输出格式:
    predict(X) → 对 (user,item) 对评分预测的 Spark DataFrame（prediction 列）；
    recommend_for_user(user_id, n) → 推荐列表 DataFrame；
    evaluate(X) → {rmse,mse,mae}（RegressionEvaluator）。
训练入口: train(ratings_df)；评估入口: evaluate(ratings_df)。需要 pyspark 与 Java。
"""

from __future__ import annotations

import json
import logging
import os

import pandas as pd

from ...exceptions import ModelLoadError
from .base import SparkAlgorithmBase

logger = logging.getLogger(__name__)


class SparkALSAlgorithm(SparkAlgorithmBase):
    """ALS 封装（不使用 VectorAssembler，直接三元组训练）。"""

    name = "spark_als"
    task_type = "recommendation"

    def _build_estimator(self):
        from pyspark.ml.recommendation import ALS

        p = self.params
        return ALS(
            userCol=p["user_col"],
            itemCol=p["item_col"],
            ratingCol=p["rating_col"],
            rank=int(p["rank"]),
            maxIter=int(p["max_iter"]),
            regParam=float(p["reg_param"]),
            coldStartStrategy=p["cold_start_strategy"],
            nonnegative=True,
        )

    def _to_ratings_df(self, X):
        """校验并转换评分数据（三列整数 ID + float 评分）。"""
        spark = self._get_spark()
        from pyspark.sql import DataFrame as SparkDataFrame

        p = self.params
        cols = [p["user_col"], p["item_col"], p["rating_col"]]
        if isinstance(X, SparkDataFrame):
            missing = [c for c in cols if c not in X.columns]
            if missing:
                raise ValueError(f"ALS 输入缺少列: {missing}")
            return X
        if not isinstance(X, pd.DataFrame):
            raise ValueError("ALS 输入需为 DataFrame（user/item/rating 三列）")
        missing = [c for c in cols if c not in X.columns]
        if missing:
            raise ValueError(f"ALS 输入缺少列: {missing}")
        pdf = X[cols].copy()
        pdf[p["user_col"]] = pdf[p["user_col"]].astype("int64")
        pdf[p["item_col"]] = pdf[p["item_col"]].astype("int64")
        pdf[p["rating_col"]] = pdf[p["rating_col"]].astype("float64")
        return spark.createDataFrame(pdf)

    def train(self, X, y=None, **kwargs) -> dict:
        """训练入口：X 为评分 DataFrame（y 忽略）。"""
        sdf = self._to_ratings_df(X)
        self.model = self._build_estimator().fit(sdf)
        self.is_fitted = True
        self.training_info = {
            "algorithm": self.name,
            "nRatings": int(sdf.count()),
            "rank": int(self.params["rank"]),
        }
        logger.info("ALS 训练完成: ratings=%s", self.training_info["nRatings"])
        return dict(self.training_info)

    def predict(self, X):
        """对 (user,item) 对预测评分，返回 Spark DataFrame。"""
        self._check_fitted()
        return self.model.transform(self._to_ratings_df(X))

    def recommend_for_user(self, user_id: int, n: int = 10):
        """为单个用户生成 TopN 推荐（Spark DataFrame: user_id/item_id/rating）。"""
        self._check_fitted()
        spark = self._get_spark()
        users = spark.createDataFrame([(int(user_id),)], [self.params["user_col"]])
        return self.model.recommendForUserSubset(users, int(n))

    def evaluate(self, X, y=None) -> dict:
        """评估入口：评分 RMSE/MSE/MAE。"""
        self._check_fitted()
        from pyspark.ml.evaluation import RegressionEvaluator

        predicted = self.predict(X)
        rating_col = self.params["rating_col"]
        result = {}
        for metric in ("rmse", "mse", "mae"):
            ev = RegressionEvaluator(labelCol=rating_col, predictionCol="prediction", metricName=metric)
            result[metric] = float(ev.evaluate(predicted))
        return result

    def save(self, path: str) -> str:
        """ALSModel 原生保存 + idap_meta.json。"""
        self._check_fitted()
        os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
        self.model.write().overwrite().save(path)
        meta = {
            "algorithm": self.name,
            "framework": self.framework,
            "taskType": self.task_type,
            "params": self.params,
            "trainingInfo": self.training_info,
        }
        with open(os.path.join(path, "idap_meta.json"), "w", encoding="utf-8") as fh:
            json.dump(meta, fh, ensure_ascii=False, indent=2)
        return path

    @classmethod
    def load(cls, path: str, spark=None) -> "SparkALSAlgorithm":
        """加载 ALSModel。"""
        from pyspark.ml.recommendation import ALSModel

        if not os.path.isdir(path):
            raise ModelLoadError(f"ALS 模型目录不存在: {path}")
        meta: dict = {}
        meta_path = os.path.join(path, "idap_meta.json")
        if os.path.isfile(meta_path):
            with open(meta_path, encoding="utf-8") as fh:
                meta = json.load(fh)
        instance = cls(**meta.get("params", {}))
        instance._spark = spark
        try:
            instance.model = ALSModel.load(path)
        except Exception as exc:
            raise ModelLoadError(f"ALS 模型加载失败: {path}: {exc}") from exc
        instance.training_info = meta.get("trainingInfo", {})
        instance.is_fitted = True
        return instance
