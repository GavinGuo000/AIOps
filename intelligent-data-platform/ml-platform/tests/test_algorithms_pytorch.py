"""PyTorch 系列 6 个算法：CPU 小数据真实训练（少轮数）/评估/保存加载/停止事件。"""

from __future__ import annotations

import threading

import numpy as np
import pytest

pytest.importorskip("torch")

from ml_platform.algorithms import get_algorithm, get_algorithm_class  # noqa: E402
from ml_platform.exceptions import TrainingStoppedError  # noqa: E402

# 公共小训练参数（CPU 秒级完成）
COMMON = {"epochs": 3, "batch_size": 16, "early_stop_patience": 0, "random_state": 42}


@pytest.fixture
def flat_data():
    """扁平回归数据 (48, 4)：y = 特征和。"""
    rng = np.random.default_rng(5)
    X = rng.uniform(-1, 1, (48, 4)).astype(np.float32)
    y = X.sum(axis=1)
    return X, y


@pytest.fixture
def seq_data():
    """序列回归数据 (48, 6, 2)：y = 最后时刻两维之和。"""
    rng = np.random.default_rng(6)
    X = rng.uniform(-1, 1, (48, 6, 2)).astype(np.float32)
    y = X[:, -1, :].sum(axis=1)
    return X, y


def _check_train_predict_save(algo, X, y, tmp_path, filename):
    info = algo.train(X, y)
    assert info["epochsRun"] == 3
    assert info["device"] == "cpu"
    assert len(info["lossHistory"]) == 3
    preds = algo.predict(X)
    assert preds.shape == (len(X),)
    metrics = algo.evaluate(X, y)
    assert "mse" in metrics and np.isfinite(metrics["mse"])
    path = str(tmp_path / filename)
    algo.save(path)
    loaded = get_algorithm_class(algo.name).load(path)
    np.testing.assert_allclose(loaded.predict(X), preds, rtol=1e-4, atol=1e-4)


def test_torch_mlp(flat_data, tmp_path):
    X, y = flat_data
    algo = get_algorithm("torch_mlp", hidden_dims=[8], dropout=0.0, **COMMON)
    _check_train_predict_save(algo, X, y, tmp_path, "mlp.pt")


def test_torch_mlp_classification(classification_df):
    algo = get_algorithm("torch_mlp", task="classification", num_classes=2,
                         hidden_dims=[8], dropout=0.0, **COMMON)
    X = classification_df[["x1", "x2"]].to_numpy(dtype=np.float32)
    y = classification_df["y"].to_numpy()
    algo.train(X, y)
    preds = algo.predict(X)
    assert set(np.unique(preds)) <= {0, 1}
    proba = algo.predict_proba(X)
    assert proba.shape == (len(X), 2)
    np.testing.assert_allclose(proba.sum(axis=1), 1.0, atol=1e-5)
    metrics = algo.evaluate(X, y)
    assert "accuracy" in metrics


def test_torch_cnn(flat_data, tmp_path):
    X, y = flat_data
    # 扁平输入 (48, 4) 视为单通道序列；加长序列以容纳两层卷积+池化
    rng = np.random.default_rng(8)
    X_seq = rng.uniform(-1, 1, (48, 16)).astype(np.float32)
    y_seq = X_seq.sum(axis=1)
    algo = get_algorithm("torch_cnn", num_filters=4, kernel_size=3, hidden_dim=8, dropout=0.0, **COMMON)
    _check_train_predict_save(algo, X_seq, y_seq, tmp_path, "cnn.pt")


def test_torch_rnn(seq_data, tmp_path):
    X, y = seq_data
    algo = get_algorithm("torch_rnn", hidden_dim=8, **COMMON)
    _check_train_predict_save(algo, X, y, tmp_path, "rnn.pt")


def test_torch_lstm(seq_data, tmp_path):
    X, y = seq_data
    algo = get_algorithm("torch_lstm", hidden_dim=8, **COMMON)
    _check_train_predict_save(algo, X, y, tmp_path, "lstm.pt")


def test_torch_gru(seq_data, tmp_path):
    X, y = seq_data
    algo = get_algorithm("torch_gru", hidden_dim=8, **COMMON)
    _check_train_predict_save(algo, X, y, tmp_path, "gru.pt")


def test_torch_transformer(seq_data, tmp_path):
    X, y = seq_data
    algo = get_algorithm("torch_transformer", d_model=8, nhead=2, num_layers=1,
                         dim_feedforward=16, dropout=0.0, **COMMON)
    _check_train_predict_save(algo, X, y, tmp_path, "transformer.pt")


def test_stop_event_interrupts_training(flat_data):
    X, y = flat_data
    algo = get_algorithm("torch_mlp", hidden_dims=[8], epochs=100, batch_size=8,
                         early_stop_patience=0, random_state=42)
    stop = threading.Event()
    stop.set()  # 预先置位：第一批即中断
    with pytest.raises(TrainingStoppedError):
        algo.train(X, y, stop_event=stop)


def test_supervised_requires_y(flat_data):
    X, _ = flat_data
    algo = get_algorithm("torch_mlp", **COMMON)
    with pytest.raises(ValueError):
        algo.train(X, None)