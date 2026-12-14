"""算法中心注册表：元数据列表 + 懒加载实例化。

用法:
    from ml_platform.algorithms import list_algorithms, get_algorithm
    metas = list_algorithms()                       # 不导入重依赖
    algo = get_algorithm("xgb_regressor", n_estimators=50)
    algo.train(X, y); algo.evaluate(X_val, y_val); algo.save("model.joblib")
"""

from __future__ import annotations

import importlib

from .catalog import ALGORITHM_CATALOG, get_meta


def list_algorithms(framework: str | None = None) -> list[dict]:
    """列出算法元数据（含参数说明）。framework 可选过滤：sklearn/xgboost/pytorch/spark-ml。"""
    result = []
    for name, meta in ALGORITHM_CATALOG.items():
        if framework and meta["framework"] != framework:
            continue
        result.append({"name": name, **{k: v for k, v in meta.items() if k not in ("module", "class")}})
    return result


def get_algorithm_meta(name: str) -> dict:
    """单个算法元数据（含参数说明）。"""
    meta = get_meta(name)
    return {"name": name, **{k: v for k, v in meta.items() if k not in ("module", "class")}}


def get_algorithm_class(name: str):
    """按名称懒加载算法类（不实例化）。"""
    meta = get_meta(name)
    module = importlib.import_module(meta["module"], package=__name__)
    return getattr(module, meta["class"])


def get_algorithm(name: str, **params):
    """按名称懒加载算法类并实例化（避免一次性导入 torch/pyspark 等重依赖）。"""
    return get_algorithm_class(name)(**params)


__all__ = ["ALGORITHM_CATALOG", "list_algorithms", "get_algorithm_meta", "get_algorithm", "get_algorithm_class"]
