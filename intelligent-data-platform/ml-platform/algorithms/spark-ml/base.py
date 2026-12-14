"""Spark MLlib 算法通用基类。

- 输入兼容 pandas DataFrame / Spark DataFrame；pandas 自动转 Spark 并 VectorAssembler
  组装 features 向量（标签列默认 label）；
- train 返回训练信息；predict 返回带 prediction 列的 Spark DataFrame；
- evaluate 使用 Spark ML Evaluator（分类/回归/聚类）；
- save/load 使用 Spark ML 原生持久化（目录），附 idap_meta.json 记录列信息。
"""

from __future__ import annotations

import json
import logging
import os
from abc import abstractmethod

import pandas as pd

from ...exceptions import ModelLoadError, ServiceUnavailableError
from ...spark_session import get_spark_session
from ..base import BaseAlgorithm

logger = logging.getLogger(__name__)


class SparkAlgorithmBase(BaseAlgorithm):
    """Spark ML Pipeline 封装基类（Assembler + Estimator）。"""

    framework = "spark-ml"

    def __init__(self, **params):
        super().__init__(**params)
        self._spark = None
        self.feature_cols_: list[str] = []
        self.label_col_: str = self.params.get("label_col", "label")

    # ---------- Spark 会话 ----------
    def _get_spark(self):
        if self._spark is None:
            self._spark = get_spark_session(app_name=f"idap-{self.name}")
        return self._spark

    # ---------- 数据转换 ----------
    def _to_spark_df(self, X, y=None):
        """pandas/Spark DataFrame → Spark DataFrame（含 label 列，若提供 y）。"""
        spark = self._get_spark()
        from pyspark.sql import DataFrame as SparkDataFrame

        if isinstance(X, SparkDataFrame):
            sdf = X
            if y is not None and self.label_col_ not in sdf.columns:
                raise ValueError("Spark DataFrame 输入需自带标签列或改用 pandas 输入")
            return sdf
        if not isinstance(X, pd.DataFrame):
            X = pd.DataFrame(X)
        pdf = X.copy()
        if y is not None:
            pdf[self.label_col_] = list(y)
        # 类型规范化：特征 float，标签按任务类型（避免 numpy 类型导致 createDataFrame 失败）
        for col in pdf.columns:
            if col == self.label_col_ and self.task_type == "classification":
                pdf[col] = pdf[col].astype("int64")
            elif pd.api.types.is_numeric_dtype(pdf[col]):
                pdf[col] = pdf[col].astype("float64")
            else:
                pdf[col] = pdf[col].astype(str)
        pdf = pdf.where(pd.notnull(pdf), None)
        return spark.createDataFrame(pdf)

    # ---------- 子类钩子 ----------
    @abstractmethod
    def _build_estimator(self):
        """构造 Spark ML Estimator（作用于 features 向量列）。"""

    def _build_pipeline(self, feature_cols: list[str]):
        from pyspark.ml import Pipeline
        from pyspark.ml.feature import VectorAssembler

        assembler = VectorAssembler(inputCols=feature_cols, outputCol="features", handleInvalid="keep")
        return Pipeline(stages=[assembler, self._build_estimator()])

    # ---------- 训练 / 预测 ----------
    def train(self, X, y=None, **kwargs) -> dict:
        """训练入口：组装 features 向量并 fit Pipeline。"""
        sdf = self._to_spark_df(X, y)
        self.label_col_ = self.params.get("label_col", "label")
        self.feature_cols_ = [c for c in sdf.columns if c != self.label_col_]
        if not self.feature_cols_:
            raise ValueError("没有可用特征列")
        pipeline = self._build_pipeline(self.feature_cols_)
        self.model = pipeline.fit(sdf)
        self.is_fitted = True
        self.training_info = {
            "algorithm": self.name,
            "nSamples": int(sdf.count()),
            "featureCols": self.feature_cols_,
            "labelCol": self.label_col_,
        }
        logger.info("Spark 训练完成: %s samples=%s", self.name, self.training_info["nSamples"])
        return dict(self.training_info)

    def predict(self, X):
        """预测入口：返回带 prediction 列的 Spark DataFrame。"""
        self._check_fitted()
        sdf = self._to_spark_df(X)
        return self.model.transform(sdf)

    def predict_pandas(self, X) -> pd.DataFrame:
        """便捷方法：预测结果转 pandas（含 prediction 列）。"""
        return self.predict(X).toPandas()

    # ---------- 评估 ----------
    def evaluate(self, X, y=None) -> dict:
        """评估入口：按 task_type 使用 Spark Evaluator。"""
        self._check_fitted()
        sdf = self._to_spark_df(X, y)
        predicted = self.model.transform(sdf)
        label = self.label_col_
        if self.task_type == "classification":
            from pyspark.ml.evaluation import MulticlassClassificationEvaluator

            result = {}
            for metric in ("accuracy", "f1", "weightedPrecision", "weightedRecall"):
                ev = MulticlassClassificationEvaluator(labelCol=label, predictionCol="prediction", metricName=metric)
                result[metric] = float(ev.evaluate(predicted))
            return result
        if self.task_type == "regression":
            from pyspark.ml.evaluation import RegressionEvaluator

            result = {}
            for metric in ("rmse", "mse", "mae", "r2"):
                ev = RegressionEvaluator(labelCol=label, predictionCol="prediction", metricName=metric)
                result[metric] = float(ev.evaluate(predicted))
            return result
        if self.task_type == "clustering":
            from pyspark.ml.evaluation import ClusteringEvaluator

            ev = ClusteringEvaluator(featuresCol="features", predictionCol="prediction")
            return {"silhouette": float(ev.evaluate(predicted))}
        raise ValueError(f"任务类型 {self.task_type} 需覆写 evaluate()")

    # ---------- 持久化 ----------
    def save(self, path: str) -> str:
        """Spark ML 原生保存（目录）+ idap_meta.json（列/参数信息）。"""
        self._check_fitted()
        os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
        self.model.write().overwrite().save(path)
        meta = {
            "algorithm": self.name,
            "framework": self.framework,
            "taskType": self.task_type,
            "params": self.params,
            "featureCols": self.feature_cols_,
            "labelCol": self.label_col_,
            "trainingInfo": self.training_info,
        }
        with open(os.path.join(path, "idap_meta.json"), "w", encoding="utf-8") as fh:
            json.dump(meta, fh, ensure_ascii=False, indent=2)
        logger.info("Spark 模型已保存: %s (%s)", path, self.name)
        return path

    @classmethod
    def load(cls, path: str, spark=None) -> "SparkAlgorithmBase":
        """从 Spark ML 目录加载 PipelineModel。"""
        from pyspark.ml import PipelineModel

        if not os.path.isdir(path):
            raise ModelLoadError(f"Spark 模型目录不存在: {path}")
        meta_path = os.path.join(path, "idap_meta.json")
        meta: dict = {}
        if os.path.isfile(meta_path):
            with open(meta_path, encoding="utf-8") as fh:
                meta = json.load(fh)
        try:
            instance = cls(**meta.get("params", {}))
            instance._spark = spark
            instance.model = PipelineModel.load(path)
        except ServiceUnavailableError:
            raise
        except Exception as exc:
            raise ModelLoadError(f"Spark 模型加载失败: {path}: {exc}") from exc
        instance.feature_cols_ = meta.get("featureCols", [])
        instance.label_col_ = meta.get("labelCol", "label")
        instance.training_info = meta.get("trainingInfo", {})
        instance.is_fitted = True
        return instance
