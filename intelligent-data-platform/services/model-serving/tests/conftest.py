"""pytest 共享夹具：免安装 bootstrap ml_platform + sqlite + 真实训练 bundle。"""

from __future__ import annotations

import importlib
import importlib.util
import os
import sys
import tempfile

# ---- 环境变量必须先于 app 导入 ----
_TMP = tempfile.mkdtemp(prefix="idap-model-serving-test-")
os.environ["JWT_SECRET"] = "test-secret"
os.environ["ML_MODEL_LOCAL_DIR"] = os.path.join(_TMP, "models")
os.environ["ML_MODEL_CACHE_DIR"] = os.path.join(_TMP, "model-cache")
os.environ["MLFLOW_TRACKING_URI"] = f"file:{os.path.join(_TMP, 'mlruns')}"
os.environ["MINIO_ENDPOINT"] = "http://127.0.0.1:1"
os.environ["DORIS_FE_HOST"] = "127.0.0.1"
os.environ["DORIS_HTTP_PORT"] = "1"
os.environ["LOG_LEVEL"] = "WARNING"

_SERVICE_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if _SERVICE_ROOT not in sys.path:
    sys.path.insert(0, _SERVICE_ROOT)


def _find_ml_platform_root() -> str:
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
def trained_bundle(tmp_path):
    """真实训练 linear_regression（y = 3*x1 + 2*x2 + 1），返回 TrainResult。"""
    from ml_platform.training import TrainConfig, UnifiedTrainer

    rng = np.random.default_rng(42)
    n = 80
    x1 = rng.uniform(0, 10, n)
    x2 = rng.uniform(-5, 5, n)
    y = 3 * x1 + 2 * x2 + 1 + rng.normal(0, 0.1, n)
    csv = tmp_path / "train.csv"
    pd.DataFrame({"x1": x1, "x2": x2, "y": y}).to_csv(csv, index=False)

    config = TrainConfig(
        algorithm="linear_regression",
        dataset_source={"source_type": "CSV", "source_config": {"path": str(csv)}},
        target_column="y",
        upload_minio=False,
        task_id="serving-test",
        output_dir=str(tmp_path / "models"),
    )
    result = UnifiedTrainer().run(config)
    assert result.status == "SUCCESS", result.error
    return result


@pytest.fixture()
def model_row(client, trained_bundle):
    """登记模型与版本（model_path 指向真实 bundle），返回 (modelId, versionId)。"""
    from app.core.database import get_session_factory
    from app.models.ml import MlModel, MlModelVersion

    db = get_session_factory()()
    try:
        model = MlModel(
            name="serving_lr", algorithm="linear_regression", framework="sklearn",
            task_type="regression", latest_version="v1", status="ACTIVE",
        )
        db.add(model)
        db.flush()
        mv = MlModelVersion(
            model_id=model.id, version="v1",
            model_path=trained_bundle.model_path, stage="NONE",
        )
        db.add(mv)
        db.commit()
        return model.id, mv.id
    finally:
        db.close()