"""算法统一接口基类（规范 5.3：参数说明/输入输出格式/训练入口/评估入口/保存加载）。

所有算法封装实现：
- get_params_spec()  参数说明（来自 catalog，单一事实来源）
- train(X, y=None)   训练入口，返回训练信息 dict
- evaluate(X, y)     评估入口，按 task_type 分派指标
- predict(X)         预测入口，返回 numpy 数组（Spark 系列返回 DataFrame）
- save(path)/load(path)  模型持久化（joblib；PyTorch/Spark 各自覆写）
"""

from __future__ import annotations

import logging
from abc import ABC, abstractmethod

import joblib
import numpy as np

from ..evaluation import classification_metrics, clustering_metrics, regression_metrics
from ..exceptions import ModelLoadError
from .catalog import get_meta

logger = logging.getLogger(__name__)


class BaseAlgorithm(ABC):
    """算法抽象基类。

    子类必须声明类属性 name/framework/task_type（与 catalog 一致），
    并实现 train/predict。
    """

    name: str = ""
    framework: str = ""
    task_type: str = ""

    def __init__(self, **params):
        spec = self.get_params_spec()
        defaults = {p["name"]: p.get("default") for p in spec}
        unknown = set(params) - set(defaults)
        if unknown:
            raise ValueError(f"算法 {self.name} 不支持参数: {sorted(unknown)}")
        self.params: dict = {**defaults, **params}
        self.model = None
        self.is_fitted: bool = False
        self.training_info: dict = {}

    # ---------- 参数 ----------
    @classmethod
    def get_params_spec(cls) -> list[dict]:
        """参数说明列表：[{name,type,default,description,choices?,min?,max?}]。"""
        return get_meta(cls.name)["params"]

    def get_params(self) -> dict:
        """当前超参数（含默认值）。"""
        return dict(self.params)

    def set_params(self, **params) -> "BaseAlgorithm":
        """更新超参数（重新校验合法性）。"""
        merged = {**self.params, **params}
        spec_names = {p["name"] for p in self.get_params_spec()}
        unknown = set(merged) - spec_names
        if unknown:
            raise ValueError(f"算法 {self.name} 不支持参数: {sorted(unknown)}")
        self.params = merged
        return self

    # ---------- 训练 / 预测 / 评估 ----------
    @abstractmethod
    def train(self, X, y=None, **kwargs) -> dict:
        """训练入口。

        输入: X 特征（DataFrame/ndarray，Spark 系列为 DataFrame），y 目标（无监督可 None）
        输出: 训练信息 dict（样本数/特征数/算法特有信息）
        """

    @abstractmethod
    def predict(self, X):
        """预测入口。输出: numpy 数组（Spark 系列为预测 DataFrame）。"""

    def evaluate(self, X, y=None) -> dict:
        """评估入口：按 task_type 自动分派指标（规范 5.5）。"""
        self._check_fitted()
        if self.task_type == "regression":
            if y is None:
                raise ValueError("回归评估需要真实目标 y")
            return regression_metrics(y, self.predict(X))
        if self.task_type == "classification":
            if y is None:
                raise ValueError("分类评估需要真实标签 y")
            y_score = None
            if hasattr(self.model, "predict_proba"):
                try:
                    y_score = self.model.predict_proba(X)
                except Exception:
                    y_score = None
            return classification_metrics(y, self.predict(X), y_score=y_score)
        if self.task_type == "clustering":
            return clustering_metrics(X, self.predict(X))
        if self.task_type == "anomaly":
            preds = self.predict(X)
            result = {
                "anomalyCount": int(np.sum(preds == -1)),
                "normalCount": int(np.sum(preds == 1)),
                "anomalyRate": float(np.mean(preds == -1)) if len(preds) else 0.0,
            }
            if y is not None:
                # 约定 y 与 predict 输出一致：1 正常 / -1 异常
                result.update(classification_metrics(y, preds))
            return result
        if self.task_type == "decomposition":
            return self._evaluate_decomposition(X)
        raise ValueError(f"任务类型 {self.task_type} 需覆写 evaluate()")

    def _evaluate_decomposition(self, X) -> dict:
        """降维算法默认评估：解释方差（子类可覆写）。"""
        if hasattr(self.model, "explained_variance_ratio_"):
            ratios = self.model.explained_variance_ratio_.tolist()
            return {
                "explainedVarianceRatio": ratios,
                "cumulativeExplainedVariance": float(np.sum(ratios)),
                "nComponents": int(len(ratios)),
            }
        raise ValueError(f"算法 {self.name} 未实现降维评估")

    # ---------- 持久化 ----------
    def save(self, path: str) -> str:
        """保存模型（joblib 包装：算法名/参数/模型对象/训练信息）。"""
        import os

        self._check_fitted()
        os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
        joblib.dump(
            {
                "algorithm": self.name,
                "framework": self.framework,
                "taskType": self.task_type,
                "params": self.params,
                "model": self.model,
                "trainingInfo": self.training_info,
            },
            path,
        )
        logger.info("模型已保存: %s (%s)", path, self.name)
        return path

    @classmethod
    def load(cls, path: str) -> "BaseAlgorithm":
        """从 joblib 文件加载模型。"""
        import os

        if not os.path.isfile(path):
            raise ModelLoadError(f"模型文件不存在: {path}")
        try:
            payload = joblib.load(path)
        except Exception as exc:
            raise ModelLoadError(f"模型反序列化失败: {path}: {exc}") from exc
        if not isinstance(payload, dict) or "model" not in payload:
            raise ModelLoadError(f"模型文件格式不识别（需本库 save 产物）: {path}")
        instance = cls(**payload.get("params", {}))
        instance.model = payload["model"]
        instance.is_fitted = True
        instance.training_info = payload.get("trainingInfo", {})
        return instance

    # ---------- 内部 ----------
    def _check_fitted(self):
        if not self.is_fitted or self.model is None:
            raise ModelLoadError(f"算法 {self.name} 尚未训练/加载")


class EstimatorAlgorithm(BaseAlgorithm):
    """Scikit-learn 风格估计器通用封装（sklearn/xgboost 共用）。

    子类实现 _build_estimator() 返回未拟合估计器；
    train/predict/save/load 由本类统一实现。
    """

    #: 无监督任务类型（fit 不传 y）
    _UNSUPERVISED = ("clustering", "decomposition", "anomaly")

    @abstractmethod
    def _build_estimator(self):
        """根据 self.params 构造估计器。"""

    def train(self, X, y=None, **kwargs) -> dict:
        """训练：fit(X[, y])。kwargs 透传给估计器 fit（如 eval_set）。"""
        estimator = self._build_estimator()
        if self.task_type in self._UNSUPERVISED or y is None:
            estimator.fit(X, **kwargs)
        else:
            estimator.fit(X, y, **kwargs)
        self.model = estimator
        self.is_fitted = True
        n_samples = X.shape[0] if hasattr(X, "shape") else len(X)
        n_features = X.shape[1] if hasattr(X, "shape") and getattr(X, "ndim", 2) > 1 else 1
        self.training_info = {
            "algorithm": self.name,
            "nSamples": int(n_samples),
            "nFeatures": int(n_features),
            "supervised": y is not None,
        }
        logger.info("训练完成: %s samples=%s", self.name, n_samples)
        return dict(self.training_info)

    def predict(self, X):
        """预测：estimator.predict(X) → ndarray。"""
        self._check_fitted()
        return np.asarray(self.model.predict(X))
