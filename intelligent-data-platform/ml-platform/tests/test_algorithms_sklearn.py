"""Scikit-learn 系列 7 个算法：小数据真实训练/评估/预测/保存加载。"""

from __future__ import annotations

import numpy as np
import pytest

from ml_platform.algorithms import get_algorithm, get_algorithm_class, get_algorithm_meta, list_algorithms
from ml_platform.exceptions import ModelLoadError


def test_catalog_consistency():
    metas = list_algorithms()
    assert len(metas) == 20  # sklearn 7 + xgboost 2 + pytorch 6 + spark-ml 5
    sklearn_names = {m["name"] for m in list_algorithms(framework="sklearn")}
    assert sklearn_names == {
        "linear_regression", "logistic_regression", "decision_tree", "random_forest",
        "kmeans", "pca", "isolation_forest",
    }
    for meta in metas:
        assert meta["params"], f"{meta['name']} 缺少参数说明"
        assert meta["description"]
    with pytest.raises(KeyError):
        get_algorithm_meta("not_exist")


def test_unknown_param_rejected():
    with pytest.raises(ValueError):
        get_algorithm("linear_regression", not_a_param=1)


def test_linear_regression(regression_df, tmp_path):
    algo = get_algorithm("linear_regression")
    X, y = regression_df[["x1", "x2"]], regression_df["y"]
    info = algo.train(X, y)
    assert info["nSamples"] == len(regression_df)
    metrics = algo.evaluate(X, y)
    assert metrics["r2"] > 0.99  # 线性关系应几乎完美拟合
    preds = algo.predict(X.head(5))
    assert preds.shape == (5,)
    path = str(tmp_path / "lr.joblib")
    algo.save(path)
    loaded = get_algorithm_class("linear_regression").load(path)
    np.testing.assert_allclose(loaded.predict(X.head(5)), preds)


def test_logistic_regression(classification_df, tmp_path):
    algo = get_algorithm("logistic_regression", max_iter=500)
    X, y = classification_df[["x1", "x2"]], classification_df["y"]
    algo.train(X, y)
    metrics = algo.evaluate(X, y)
    assert metrics["accuracy"] > 0.9
    assert metrics["rocAuc"] is not None
    path = str(tmp_path / "logit.joblib")
    algo.save(path)
    loaded = get_algorithm_class("logistic_regression").load(path)
    np.testing.assert_array_equal(loaded.predict(X), algo.predict(X))


def test_decision_tree_classification_and_regression(classification_df, regression_df):
    clf = get_algorithm("decision_tree", task="classification", max_depth=4)
    clf.train(classification_df[["x1", "x2"]], classification_df["y"])
    assert clf.evaluate(classification_df[["x1", "x2"]], classification_df["y"])["accuracy"] > 0.9

    reg = get_algorithm("decision_tree", task="regression", max_depth=6)
    reg.train(regression_df[["x1", "x2"]], regression_df["y"])
    assert reg.evaluate(regression_df[["x1", "x2"]], regression_df["y"])["r2"] > 0.8


def test_random_forest(classification_df, regression_df):
    clf = get_algorithm("random_forest", task="classification", n_estimators=10, max_depth=4)
    clf.train(classification_df[["x1", "x2"]], classification_df["y"])
    assert clf.evaluate(classification_df[["x1", "x2"]], classification_df["y"])["accuracy"] > 0.9

    reg = get_algorithm("random_forest", task="regression", n_estimators=10, max_depth=6)
    reg.train(regression_df[["x1", "x2"]], regression_df["y"])
    assert reg.evaluate(regression_df[["x1", "x2"]], regression_df["y"])["r2"] > 0.8


def test_kmeans(cluster_df):
    algo = get_algorithm("kmeans", n_clusters=3, n_init=3)
    info = algo.train(cluster_df)
    assert info["supervised"] is False
    labels = algo.predict(cluster_df)
    assert set(np.unique(labels)) == {0, 1, 2}
    metrics = algo.evaluate(cluster_df)
    assert metrics["silhouette"] > 0.8


def test_pca(regression_df):
    algo = get_algorithm("pca", n_components=1)
    X = regression_df[["x1", "x2"]]
    algo.train(X)
    out = algo.predict(X)
    assert out.shape == (len(X), 1)
    metrics = algo.evaluate(X)
    assert 0.0 < metrics["cumulativeExplainedVariance"] <= 1.0


def test_isolation_forest(regression_df):
    X = regression_df[["x1", "x2"]].copy()
    # 追加明显异常点
    X.loc[len(X)] = [1000.0, -1000.0]
    X.loc[len(X)] = [-900.0, 900.0]
    algo = get_algorithm("isolation_forest", n_estimators=50, contamination=0.05, random_state=42)
    algo.train(X)
    preds = algo.predict(X)
    assert set(np.unique(preds)) <= {-1, 1}
    metrics = algo.evaluate(X)
    assert metrics["anomalyCount"] >= 1
    assert metrics["anomalyCount"] + metrics["normalCount"] == len(X)


def test_load_missing_file(tmp_path):
    with pytest.raises(ModelLoadError):
        get_algorithm_class("linear_regression").load(str(tmp_path / "none.joblib"))


def test_unfitted_predict_rejected():
    algo = get_algorithm("linear_regression")
    with pytest.raises(ModelLoadError):
        algo.predict([[1.0, 2.0]])