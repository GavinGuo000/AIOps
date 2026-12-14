"""统一训练器测试：真实小数据全链路（MLflow 临时 file store，本地模型保存）。"""

from __future__ import annotations

import json
import os
import threading

import pytest

from ml_platform.training import TrainConfig, UnifiedTrainer


def _config(csv_path, tmp_path, **overrides) -> TrainConfig:
    base = dict(
        algorithm="linear_regression",
        dataset_source={"source_type": "CSV", "source_config": {"path": csv_path}},
        target_column="y",
        feature_columns=["x1", "x2"],
        feature_pipeline={"steps": [{"type": "scaler"}]},
        split={"train": 0.7, "val": 0.15, "test": 0.15, "seed": 42},
        experiment_name="trainer-test",
        output_dir=str(tmp_path / "out"),
        upload_minio=False,
        task_id="task-001",
    )
    base.update(overrides)
    return TrainConfig(**base)


def test_train_success_full_chain(csv_path, tmp_path):
    logs: list[str] = []
    config = _config(csv_path, tmp_path, register_model_name="trainer-test-model")
    result = UnifiedTrainer().run(config, log_callback=logs.append)

    assert result.status == "SUCCESS", result.error
    assert result.error is None
    assert result.framework == "sklearn"
    assert result.metrics["val"]["r2"] > 0.99
    assert result.metrics["test"]["r2"] > 0.99
    # MLflow file store 真实记录
    assert result.run_id and result.experiment_id
    # 模型注册
    assert result.model_name == "trainer-test-model"
    assert result.model_version == "v1"
    # 本地 bundle 产物齐全
    bundle = result.local_path
    assert result.storage == "local"
    for fname in ("metadata.json", "metrics.json", "model.joblib", "pipeline.joblib"):
        assert os.path.isfile(os.path.join(bundle, fname)), fname
    with open(os.path.join(bundle, "metadata.json"), encoding="utf-8") as fh:
        meta = json.load(fh)
    assert meta["algorithm"] == "linear_regression"
    assert meta["featureColumns"] == ["x1", "x2"]
    # 日志回调真实收到全链路日志
    assert logs and any("训练任务成功结束" in line for line in logs)


def test_train_failed_missing_target(csv_path, tmp_path):
    config = _config(csv_path, tmp_path, target_column="not_exist")
    result = UnifiedTrainer().run(config)
    assert result.status == "FAILED"
    assert "目标列不存在" in result.error
    assert result.run_id is None  # 失败不产生 MLflow run


def test_train_stopped_by_event(csv_path, tmp_path):
    stop = threading.Event()
    stop.set()
    result = UnifiedTrainer().run(_config(csv_path, tmp_path), stop_event=stop)
    assert result.status == "STOPPED"
    assert "停止" in result.error


def test_train_unknown_algorithm_raises(csv_path, tmp_path):
    # 算法元数据解析在 run 入口即校验（服务层需先验证算法名）
    with pytest.raises(KeyError):
        UnifiedTrainer().run(_config(csv_path, tmp_path, algorithm="not_exist"))


def test_train_without_pipeline(csv_path, tmp_path):
    config = _config(csv_path, tmp_path, feature_pipeline=None)
    result = UnifiedTrainer().run(config)
    assert result.status == "SUCCESS", result.error
    assert result.pipeline_path is None
    assert not os.path.exists(os.path.join(result.local_path, "pipeline.joblib"))