"""统一模型加载与预测器。

支持的模型来源:
1. 本地 bundle 目录（统一训练器产物：metadata.json + model 文件 + pipeline.joblib）；
2. s3:// bundle 目录（先下载到本地缓存再加载）；
3. models:/{name}/{version|stage} 与 runs:/{run_id}/...（MLflow：优先下载 model_bundle
   artifact 还原完整链路；无 bundle 时降级 mlflow.pyfunc 加载）；
4. 本地 .joblib（本库 save 产物或裸估计器）/ .pt（PyTorch 产物）/ MLmodel 目录（pyfunc）。

预测输入: list[dict]（记录）/ list[list] / ndarray / DataFrame；
输出: numpy 数组（回归连续值/分类标签/簇标签/异常 1|-1/降维矩阵）。
"""

from __future__ import annotations

import hashlib
import json
import logging
import os

import joblib
import numpy as np
import pandas as pd

from .. import env, storage
from ..algorithms import get_algorithm_class
from ..exceptions import ModelLoadError, ServiceUnavailableError
from ..features import load_pipeline

logger = logging.getLogger(__name__)


class Predictor:
    """统一预测器：原始特征 → (可选 Pipeline 变换) → 算法预测。"""

    def __init__(self, algorithm=None, pipeline=None, pyfunc_model=None,
                 metadata: dict | None = None, estimator=None):
        self.algorithm = algorithm          # BaseAlgorithm 实例（bundle 加载）
        self.pipeline = pipeline            # 已拟合特征 Pipeline（可空）
        self.pyfunc_model = pyfunc_model    # MLflow pyfunc 模型（降级路径）
        self.estimator = estimator          # 裸估计器（joblib 直接保存的 sklearn 模型）
        self.metadata = metadata or {}

    @property
    def feature_columns(self) -> list[str]:
        return list(self.metadata.get("featureColumns") or [])

    @property
    def task_type(self) -> str:
        if self.algorithm is not None:
            return self.algorithm.task_type
        return self.metadata.get("taskType", "unknown")

    @property
    def framework(self) -> str:
        if self.algorithm is not None:
            return self.algorithm.framework
        return self.metadata.get("framework", "unknown")

    def _to_frame(self, features) -> pd.DataFrame:
        """输入规范化为 DataFrame（列顺序按 featureColumns）。"""
        if isinstance(features, pd.DataFrame):
            df = features
        elif isinstance(features, np.ndarray):
            cols = self.feature_columns or [f"f{i}" for i in range(features.shape[1])]
            df = pd.DataFrame(features, columns=cols)
        elif isinstance(features, list) and features and isinstance(features[0], dict):
            df = pd.DataFrame(features)
        elif isinstance(features, list):
            cols = self.feature_columns or [f"f{i}" for i in range(len(features[0]))]
            df = pd.DataFrame(features, columns=cols)
        else:
            raise ModelLoadError(f"不支持的预测输入类型: {type(features)}")
        if self.feature_columns:
            missing = [c for c in self.feature_columns if c not in df.columns]
            if missing:
                raise ModelLoadError(f"预测输入缺少特征列: {missing}")
            df = df[self.feature_columns]
        return df

    def predict(self, features) -> np.ndarray:
        """执行预测，返回 ndarray。"""
        df = self._to_frame(features)
        if self.algorithm is not None:
            X = self.pipeline.transform(df) if self.pipeline is not None else df
            preds = self.algorithm.predict(X)
            if isinstance(preds, pd.DataFrame):
                # Spark 预测 DataFrame → prediction 列
                return preds.toPandas()["prediction"].to_numpy()
            if hasattr(preds, "toPandas"):
                return preds.toPandas()["prediction"].to_numpy()
            return np.asarray(preds)
        if self.estimator is not None:
            X = self.pipeline.transform(df) if self.pipeline is not None else df
            return np.asarray(self.estimator.predict(X))
        if self.pyfunc_model is not None:
            X = self.pipeline.transform(df) if self.pipeline is not None else df
            if isinstance(X, np.ndarray):
                X = pd.DataFrame(X)
            return np.asarray(self.pyfunc_model.predict(X))
        raise ModelLoadError("预测器未加载任何模型")

    def predict_records(self, features) -> list:
        """预测并返回 JSON 安全的 Python 列表。"""
        preds = self.predict(features)
        if preds.ndim > 1:
            return preds.tolist()
        return [p.item() if hasattr(p, "item") else p for p in preds]


def _cache_dir(key: str) -> str:
    """模型下载缓存目录（按 URI 哈希隔离）。"""
    root = env.env("ML_MODEL_CACHE_DIR", "./data/ml/model-cache")
    digest = hashlib.sha256(key.encode("utf-8")).hexdigest()[:16]
    path = os.path.join(root, digest)
    os.makedirs(path, exist_ok=True)
    return path


def _load_bundle(bundle_dir: str) -> Predictor:
    """加载本地 bundle 目录。"""
    meta_path = os.path.join(bundle_dir, "metadata.json")
    if not os.path.isfile(meta_path):
        raise ModelLoadError(f"bundle 缺少 metadata.json: {bundle_dir}")
    with open(meta_path, encoding="utf-8") as fh:
        metadata = json.load(fh)
    algo_name = metadata.get("algorithm")
    framework = metadata.get("framework")
    model_file = os.path.join(bundle_dir, metadata.get("modelFile", "model.joblib"))
    try:
        algo_cls = get_algorithm_class(algo_name)
        algorithm = algo_cls.load(model_file)
    except ServiceUnavailableError:
        raise
    except Exception as exc:
        raise ModelLoadError(f"bundle 模型加载失败: {bundle_dir}: {exc}") from exc
    pipeline = None
    pipeline_file = metadata.get("pipelineFile")
    if pipeline_file:
        pipeline, _ = load_pipeline(os.path.join(bundle_dir, pipeline_file))
    return Predictor(algorithm=algorithm, pipeline=pipeline, metadata=metadata)


def _load_mlflow(uri: str) -> Predictor:
    """加载 MLflow 模型 URI（models:/ 或 runs:/）。

    优先还原 model_bundle（含特征 Pipeline，保证原始特征可直接预测）；
    无 bundle 时降级 pyfunc（输入需为训练时变换后的特征）。
    """
    import mlflow

    from ..registry import ModelRegistry

    registry = ModelRegistry()
    run_id = None
    try:
        if uri.startswith("models:/"):
            parts = uri[len("models:/"):].split("/")
            name = parts[0]
            version = parts[1] if len(parts) > 1 else None
            stage = None
            if version and not version.isdigit():
                stage, version = version, None
            mv = registry.get_version(name, version) if version else None
            if mv is None:
                versions = registry.list_versions(name)
                if stage:
                    versions = [v for v in versions if v["stage"] == stage]
                if not versions:
                    raise ModelLoadError(f"MLflow 模型无可用版本: {uri}")
                mv = max(versions, key=lambda v: int(v["version"]))
            run_id = mv.get("runId")
        elif uri.startswith("runs:/"):
            run_id = uri[len("runs:/"):].split("/")[0]
    except ServiceUnavailableError:
        raise
    except Exception as exc:
        raise ModelLoadError(f"MLflow 模型解析失败: {uri}: {exc}") from exc

    # 尝试下载 model_bundle artifact
    if run_id:
        try:
            local = mlflow.artifacts.download_artifacts(
                run_id=run_id, artifact_path="model_bundle", dst_path=_cache_dir(uri)
            )
            if os.path.isfile(os.path.join(local, "metadata.json")):
                logger.info("从 MLflow model_bundle 加载: %s", uri)
                return _load_bundle(local)
        except Exception as exc:
            logger.warning("model_bundle 下载失败，降级 pyfunc: %s (%s)", uri, exc)

    try:
        pyfunc = mlflow.pyfunc.load_model(uri)
    except Exception as exc:
        raise ModelLoadError(f"MLflow pyfunc 加载失败: {uri}: {exc}") from exc
    return Predictor(pyfunc_model=pyfunc, metadata={"source": uri, "framework": "mlflow-pyfunc"})


def load_predictor(path_or_uri: str, framework: str | None = None) -> Predictor:
    """统一模型加载入口。

    参数:
        path_or_uri: 本地路径 / s3:// URI / models:/ / runs:
        framework: 可选框架提示（spark-ml 加载需要 pyspark）
    """
    if not path_or_uri:
        raise ModelLoadError("模型路径为空")

    # MLflow URI
    if path_or_uri.startswith(("models:/", "runs:/")):
        return _load_mlflow(path_or_uri)

    # S3 bundle：下载后加载
    if path_or_uri.startswith("s3://"):
        local = _cache_dir(path_or_uri)
        if not os.path.isfile(os.path.join(local, "metadata.json")):
            storage.download_directory(path_or_uri, local)
        return _load_bundle(local)

    # 本地目录
    if os.path.isdir(path_or_uri):
        if os.path.isfile(os.path.join(path_or_uri, "metadata.json")):
            return _load_bundle(path_or_uri)
        if os.path.isfile(os.path.join(path_or_uri, "MLmodel")):
            import mlflow

            try:
                pyfunc = mlflow.pyfunc.load_model(path_or_uri)
            except Exception as exc:
                raise ModelLoadError(f"MLmodel 目录加载失败: {path_or_uri}: {exc}") from exc
            return Predictor(pyfunc_model=pyfunc, metadata={"source": path_or_uri})
        raise ModelLoadError(f"目录不是可识别的模型产物: {path_or_uri}")

    # 本地文件
    if not os.path.isfile(path_or_uri):
        raise ModelLoadError(f"模型路径不存在: {path_or_uri}")
    if path_or_uri.endswith((".pt", ".pth")):
        import torch

        payload = torch.load(path_or_uri, map_location="cpu")
        algo_name = payload.get("algorithm") if isinstance(payload, dict) else None
        if not algo_name:
            raise ModelLoadError(f"PyTorch 模型缺少 algorithm 元数据: {path_or_uri}")
        algo = get_algorithm_class(algo_name).load(path_or_uri)
        return Predictor(algorithm=algo, metadata={
            "algorithm": algo_name, "framework": "pytorch",
            "taskType": algo.task_type, "featureColumns": [],
        })
    # joblib：本库 save 产物或裸估计器
    try:
        obj = joblib.load(path_or_uri)
    except Exception as exc:
        raise ModelLoadError(f"模型反序列化失败: {path_or_uri}: {exc}") from exc
    if isinstance(obj, dict) and "algorithm" in obj and "model" in obj:
        algo = get_algorithm_class(obj["algorithm"]).load(path_or_uri)
        return Predictor(algorithm=algo, metadata={
            "algorithm": obj["algorithm"], "framework": obj.get("framework"),
            "taskType": obj.get("taskType"), "featureColumns": [],
        })
    if hasattr(obj, "predict"):
        return Predictor(estimator=obj, metadata={"framework": "sklearn", "featureColumns": []})
    raise ModelLoadError(f"无法识别的模型文件: {path_or_uri}")
