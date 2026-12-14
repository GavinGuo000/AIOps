"""pytest 共享夹具。

关键职责：免安装 bootstrap —— 目录名 ml-platform 含连字符无法直接 import，
用 importlib 将本目录注册为 ml_platform 包，并把 algorithms/spark-ml 目录
预注册为合法子包名 ml_platform.algorithms.spark_ml（与 pyproject 映射一致）。
"""

from __future__ import annotations

import importlib
import importlib.util
import os
import sys

import numpy as np
import pandas as pd
import pytest

# ml-platform 根目录（tests 的上一级）
ML_PLATFORM_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def bootstrap_ml_platform(root: str = ML_PLATFORM_ROOT):
    """把 root 目录注册为 ml_platform 包（幂等），返回包模块。"""
    if "ml_platform" in sys.modules:
        return sys.modules["ml_platform"]

    # 1) 根包：submodule_search_locations 指向目录本身，其余子包自动发现
    spec = importlib.util.spec_from_file_location(
        "ml_platform",
        os.path.join(root, "__init__.py"),
        submodule_search_locations=[root],
    )
    pkg = importlib.util.module_from_spec(spec)
    sys.modules["ml_platform"] = pkg
    spec.loader.exec_module(pkg)

    # 2) algorithms 子包（目录名合法，正常导入即可）
    algorithms = importlib.import_module("ml_platform.algorithms")

    # 3) spark-ml 目录名非法：预注册 spark_ml 别名并挂到父包
    spark_dir = os.path.join(root, "algorithms", "spark-ml")
    spark_spec = importlib.util.spec_from_file_location(
        "ml_platform.algorithms.spark_ml",
        os.path.join(spark_dir, "__init__.py"),
        submodule_search_locations=[spark_dir],
    )
    spark_pkg = importlib.util.module_from_spec(spark_spec)
    sys.modules["ml_platform.algorithms.spark_ml"] = spark_pkg
    spark_spec.loader.exec_module(spark_pkg)
    setattr(algorithms, "spark_ml", spark_pkg)
    return pkg


bootstrap_ml_platform()


@pytest.fixture(autouse=True)
def isolated_env(tmp_path, monkeypatch):
    """隔离外部依赖：MLflow 用临时 file store，模型/缓存目录临时化，MinIO 指向不可达地址。"""
    monkeypatch.setenv("MLFLOW_TRACKING_URI", f"file:{tmp_path / 'mlruns'}")
    monkeypatch.setenv("ML_MODEL_LOCAL_DIR", str(tmp_path / "models"))
    monkeypatch.setenv("ML_MODEL_CACHE_DIR", str(tmp_path / "model-cache"))
    monkeypatch.setenv("MINIO_ENDPOINT", "http://127.0.0.1:1")
    monkeypatch.setenv("DORIS_FE_HOST", "127.0.0.1")
    monkeypatch.setenv("DORIS_HTTP_PORT", "1")
    yield


@pytest.fixture
def regression_df() -> pd.DataFrame:
    """小型回归数据：y = 3*x1 + 2*x2 + 1 + 噪声（真实可学习关系）。"""
    rng = np.random.default_rng(42)
    n = 80
    x1 = rng.uniform(0, 10, n)
    x2 = rng.uniform(-5, 5, n)
    y = 3 * x1 + 2 * x2 + 1 + rng.normal(0, 0.1, n)
    return pd.DataFrame({"x1": x1, "x2": x2, "y": y})


@pytest.fixture
def classification_df() -> pd.DataFrame:
    """小型二分类数据：x1+x2 > 0 → 1，否则 0（线性可分）。"""
    rng = np.random.default_rng(7)
    n = 100
    x1 = rng.uniform(-5, 5, n)
    x2 = rng.uniform(-5, 5, n)
    y = (x1 + x2 > 0).astype(int)
    return pd.DataFrame({"x1": x1, "x2": x2, "y": y})


@pytest.fixture
def cluster_df() -> pd.DataFrame:
    """三簇聚类数据（明显分离）。"""
    rng = np.random.default_rng(3)
    centers = [(0, 0), (10, 10), (0, 12)]
    blocks = [rng.normal(loc=c, scale=0.4, size=(30, 2)) for c in centers]
    arr = np.vstack(blocks)
    return pd.DataFrame({"a": arr[:, 0], "b": arr[:, 1]})


@pytest.fixture
def csv_path(tmp_path, regression_df) -> str:
    """回归数据 CSV 文件路径。"""
    path = str(tmp_path / "regression.csv")
    regression_df.to_csv(path, index=False)
    return path