"""统一预测器测试：bundle/joblib/裸估计器/MLflow URI 加载与真实预测。"""

from __future__ import annotations

import joblib
import numpy as np
import pytest
from sklearn.linear_model import LinearRegression

from ml_platform.algorithms import get_algorithm
from ml_platform.exceptions import ModelLoadError
from ml_platform.inference import load_predictor
from ml_platform.training import TrainConfig, UnifiedTrainer


@pytest.fixture
def bundle_path(csv_path, tmp_path) -> str:
    """真实训练产出的 bundle 目录（含特征 Pipeline）。"""
    config = TrainConfig(
        algorithm="linear_regression",
        dataset_source={"source_type": "CSV", "source_config": {"path": csv_path}},
        target_column="y",
        feature_columns=["x1", "x2"],
        feature_pipeline={"steps": [{"type": "scaler"}]},
        output_dir=str(tmp_path / "out"),
        upload_minio=False,
        task_id="infer-bundle",
        experiment_name="infer-test",
    )
    result = UnifiedTrainer().run(config)
    assert result.status == "SUCCESS", result.error
    return result.local_path


def test_predict_bundle_records(bundle_path):
    predictor = load_predictor(bundle_path)
    assert predictor.feature_columns == ["x1", "x2"]
    assert predictor.task_type == "regression"
    records = [{"x1": 1.0, "x2": 2.0}, {"x1": 3.0, "x2": -1.0}]
    preds = predictor.predict_records(records)
    # y = 3*x1 + 2*x2 + 1（训练噪声极小）
    assert preds[0] == pytest.approx(3 * 1 + 2 * 2 + 1, abs=0.5)
    assert preds[1] == pytest.approx(3 * 3 + 2 * -1 + 1, abs=0.5)


def test_predict_bundle_matrix(bundle_path):
    predictor = load_predictor(bundle_path)
    X = np.array([[1.0, 2.0], [0.0, 0.0]])
    preds = predictor.predict(X)
    assert preds.shape == (2,)
    assert preds[1] == pytest.approx(1.0, abs=0.5)


def test_predict_missing_feature_column(bundle_path):
    predictor = load_predictor(bundle_path)
    with pytest.raises(ModelLoadError):
        predictor.predict_records([{"x1": 1.0}])


def test_load_algorithm_joblib(regression_df, tmp_path):
    algo = get_algorithm("linear_regression")
    algo.train(regression_df[["x1", "x2"]], regression_df["y"])
    path = str(tmp_path / "algo.joblib")
    algo.save(path)
    predictor = load_predictor(path)
    preds = predictor.predict([[1.0, 2.0]])
    assert preds[0] == pytest.approx(8.0, abs=0.5)


def test_load_bare_estimator(regression_df, tmp_path):
    est = LinearRegression().fit(regression_df[["x1", "x2"]], regression_df["y"])
    path = str(tmp_path / "bare.joblib")
    joblib.dump(est, path)
    predictor = load_predictor(path)
    assert predictor.predict([[1.0, 2.0]])[0] == pytest.approx(8.0, abs=0.5)


def test_load_mlflow_models_uri(csv_path, tmp_path):
    config = TrainConfig(
        algorithm="linear_regression",
        dataset_source={"source_type": "CSV", "source_config": {"path": csv_path}},
        target_column="y",
        feature_columns=["x1", "x2"],
        output_dir=str(tmp_path / "out"),
        upload_minio=False,
        task_id="infer-mlflow",
        experiment_name="infer-mlflow-test",
        register_model_name="infer-mlflow-model",
    )
    result = UnifiedTrainer().run(config)
    assert result.status == "SUCCESS", result.error
    # models:/ URI → 下载 model_bundle artifact 还原完整链路
    predictor = load_predictor("models:/infer-mlflow-model/1")
    preds = predictor.predict_records([{"x1": 2.0, "x2": 0.0}])
    assert preds[0] == pytest.approx(7.0, abs=0.5)


def test_load_invalid_path(tmp_path):
    with pytest.raises(ModelLoadError):
        load_predictor(str(tmp_path / "missing.joblib"))
    with pytest.raises(ModelLoadError):
        load_predictor("")
    bad = tmp_path / "bad.joblib"
    bad.write_text("not a model")
    with pytest.raises(ModelLoadError):
        load_predictor(str(bad))