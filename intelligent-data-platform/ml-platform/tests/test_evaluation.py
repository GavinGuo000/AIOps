"""评估指标测试：分类/回归/聚类（用已知答案验证数值正确性）。"""

from __future__ import annotations

import numpy as np
import pytest

from ml_platform.evaluation import classification_metrics, clustering_metrics, regression_metrics


def test_regression_metrics_perfect():
    y = [1.0, 2.0, 3.0, 4.0]
    result = regression_metrics(y, y)
    assert result["mse"] == 0.0
    assert result["rmse"] == 0.0
    assert result["mae"] == 0.0
    assert result["r2"] == 1.0


def test_regression_metrics_known():
    result = regression_metrics([1, 2, 3], [2, 3, 4])
    assert result["mse"] == pytest.approx(1.0)
    assert result["mae"] == pytest.approx(1.0)


def test_regression_invalid():
    with pytest.raises(ValueError):
        regression_metrics([1, 2], [1])
    with pytest.raises(ValueError):
        regression_metrics([], [])


def test_classification_metrics_perfect():
    y_true = [0, 1, 0, 1, 1]
    result = classification_metrics(y_true, y_true, y_score=[0.1, 0.9, 0.2, 0.8, 0.7])
    assert result["accuracy"] == 1.0
    assert result["f1Macro"] == 1.0
    assert result["rocAuc"] == 1.0
    assert result["confusionMatrix"] == [[2, 0], [0, 3]]
    assert result["perClass"]["1"]["support"] == 3


def test_classification_metrics_no_score():
    result = classification_metrics([0, 1, 1, 0], [0, 1, 0, 0])
    assert result["accuracy"] == 0.75
    assert result["rocAuc"] is None  # 未提供概率时不伪造 AUC


def test_classification_invalid():
    with pytest.raises(ValueError):
        classification_metrics([0, 1], [0])


def test_clustering_metrics_separated():
    # 两个完全分离的簇：轮廓系数应接近 1
    X = np.array([[0.0, 0.0], [0.1, 0.0], [10.0, 10.0], [10.1, 10.0]])
    labels = np.array([0, 0, 1, 1])
    result = clustering_metrics(X, labels)
    assert result["silhouette"] > 0.9
    assert result["nClusters"] == 2