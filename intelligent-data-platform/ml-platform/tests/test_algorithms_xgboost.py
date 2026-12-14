"""XGBoost 系列 2 个算法：小数据真实训练/评估/保存加载。"""

from __future__ import annotations

import numpy as np

from ml_platform.algorithms import get_algorithm, get_algorithm_class


def test_xgb_regressor(regression_df, tmp_path):
    algo = get_algorithm("xgb_regressor", n_estimators=30, max_depth=3, learning_rate=0.2)
    X, y = regression_df[["x1", "x2"]], regression_df["y"]
    info = algo.train(X, y)
    assert info["nSamples"] == len(regression_df)
    metrics = algo.evaluate(X, y)
    assert metrics["r2"] > 0.9
    path = str(tmp_path / "xgb_reg.joblib")
    algo.save(path)
    loaded = get_algorithm_class("xgb_regressor").load(path)
    np.testing.assert_allclose(loaded.predict(X.head(5)), algo.predict(X.head(5)), rtol=1e-6)


def test_xgb_classifier(classification_df, tmp_path):
    algo = get_algorithm("xgb_classifier", n_estimators=30, max_depth=3, learning_rate=0.2)
    X, y = classification_df[["x1", "x2"]], classification_df["y"]
    algo.train(X, y)
    metrics = algo.evaluate(X, y)
    assert metrics["accuracy"] > 0.9
    assert metrics["rocAuc"] is not None
    path = str(tmp_path / "xgb_clf.joblib")
    algo.save(path)
    loaded = get_algorithm_class("xgb_classifier").load(path)
    np.testing.assert_array_equal(loaded.predict(X), algo.predict(X))