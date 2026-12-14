"""pytest 共享夹具。

关键职责：
1. 免安装 bootstrap —— 向上查找 ml-platform 目录，用 importlib 注册为 ml_platform 包
   （目录名含连字符无法直接 import；spark-ml 子目录预注册为 spark_ml 别名）；
2. 在 import app 之前设置隔离环境变量（临时目录/file 版 MLflow/不可达外部依赖）；
3. sqlite 内存库 + TestClient（Bearer admin 令牌）。
"""

from __future__ import annotations

import importlib
import importlib.util
import os
import sys
import tempfile

# ---- 环境变量必须先于 app 导入（settings 在导入时读取）----
_TMP = tempfile.mkdtemp(prefix="idap-ml-api-test-")
os.environ["JWT_SECRET"] = "test-secret"
os.environ["ML_UPLOAD_DIR"] = os.path.join(_TMP, "uploads")
os.environ["ML_FEATURE_DIR"] = os.path.join(_TMP, "features")
os.environ["ML_MODEL_LOCAL_DIR"] = os.path.join(_TMP, "models")
os.environ["ML_MODEL_CACHE_DIR"] = os.path.join(_TMP, "model-cache")
os.environ["MLFLOW_TRACKING_URI"] = f"file:{os.path.join(_TMP, 'mlruns')}"
os.environ["MINIO_ENDPOINT"] = "http://127.0.0.1:1"
os.environ["DORIS_FE_HOST"] = "127.0.0.1"
os.environ["DORIS_HTTP_PORT"] = "1"
os.environ["MODEL_SERVING_BASE_URL"] = "http://127.0.0.1:1"
os.environ["ML_TRAINING_WORKERS"] = "2"
os.environ["LOG_LEVEL"] = "WARNING"

# 服务根目录（tests 的上一级）加入 sys.path，保证 import app 可用
_SERVICE_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if _SERVICE_ROOT not in sys.path:
    sys.path.insert(0, _SERVICE_ROOT)


def _find_ml_platform_root() -> str:
    """向上查找 ml-platform 目录（services/ml-api/tests → 仓库根）。"""
    here = os.path.dirname(os.path.abspath(__file__))
    for _ in range(6):
        candidate = os.path.join(here, "ml-platform")
        if os.path.isdir(candidate):
            return candidate
        here = os.path.dirname(here)
    raise RuntimeError("未找到 ml-platform 目录（请确认仓库结构完整）")


def _bootstrap_ml_platform(root: str) -> None:
    """把 root 注册为 ml_platform 包（幂等，与 ml-platform/tests/conftest.py 一致）。"""
    if "ml_platform" in sys.modules:
        return
    spec = importlib.util.spec_from_file_location(
        "ml_platform",
        os.path.join(root, "__init__.py"),
        submodule_search_locations=[root],
    )
    pkg = importlib.util.module_from_spec(spec)
    sys.modules["ml_platform"] = pkg
    spec.loader.exec_module(pkg)

    algorithms = importlib.import_module("ml_platform.algorithms")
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


_bootstrap_ml_platform(_find_ml_platform_root())

import numpy as np  # noqa: E402
import pandas as pd  # noqa: E402
import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from sqlalchemy import create_engine  # noqa: E402
from sqlalchemy.pool import StaticPool  # noqa: E402


@pytest.fixture()
def client():
    """每测试独立 sqlite 内存库 + 应用实例（admin 令牌）。"""
    from app.core.database import get_db, get_session_factory, init_db, override_engine
    from app.core.security import create_token
    from app.main import create_app

    engine = create_engine(
        "sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool
    )
    override_engine(engine)
    init_db()
    app = create_app()

    def _override_db():
        db = get_session_factory()()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = _override_db
    with TestClient(app) as c:
        c.headers.update({"Authorization": f"Bearer {create_token(1, 'admin', ['admin'])}"})
        yield c
    override_engine(None)
    engine.dispose()


@pytest.fixture()
def regression_df() -> pd.DataFrame:
    """小型回归数据：y = 3*x1 + 2*x2 + 1 + 噪声。"""
    rng = np.random.default_rng(42)
    n = 80
    x1 = rng.uniform(0, 10, n)
    x2 = rng.uniform(-5, 5, n)
    y = 3 * x1 + 2 * x2 + 1 + rng.normal(0, 0.1, n)
    return pd.DataFrame({"x1": x1, "x2": x2, "y": y})


@pytest.fixture()
def csv_path(tmp_path, regression_df) -> str:
    path = str(tmp_path / "regression.csv")
    regression_df.to_csv(path, index=False)
    return path


@pytest.fixture()
def dataset_id(client, csv_path) -> int:
    """已就绪的 CSV 数据集（真实加载统计）。"""
    resp = client.post("/api/v1/ml/datasets", json={
        "name": f"ds_{os.urandom(4).hex()}",
        "sourceType": "CSV",
        "sourceConfig": {"path": csv_path},
    })
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["code"] == 200
    assert body["data"]["status"] == "READY"
    return body["data"]["id"]