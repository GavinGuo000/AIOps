"""Spark MLlib 系列 5 个算法测试。

可选依赖：pyspark 未安装时整文件 skip；已安装但会话创建失败（如无 Java）也 skip。
训练均为小数据真实训练（local 模式）。
"""

from __future__ import annotations

import numpy as np
import pandas as pd
import pytest

pytest.importorskip("pyspark")

from ml_platform.algorithms import get_algorithm, get_algorithm_class  # noqa: E402
from ml_platform.exceptions import ServiceUnavailableError  # noqa: E402
from ml_platform.spark_session import get_spark_session  # noqa: E402


@pytest.fixture(scope="module")
def spark():
    """模块级 SparkSession；创建失败（无 Java 等）则跳过全部 Spark 测试。"""
    try:
        session = get_spark_session(
            app_name="idap-ml-tests",
            extra_conf={"spark.sql.shuffle.partitions": "2", "spark.default.parallelism": "2"},
        )
    except ServiceUnavailableError as exc:
        pytest.skip(f"Spark 会话不可用，跳过 Spark MLlib 测试: {exc}")
    yield session
    session.stop()


def test_spark_logistic_regression(spark, classification_df, tmp_path):
    algo = get_algorithm("spark_logistic_regression", max_iter=30)
    X, y = classification_df[["x1", "x2"]], classification_df["y"]
    info = algo.train(X, y)
    assert info["nSamples"] == len(classification_df)
    metrics = algo.evaluate(X, y)
    assert metrics["accuracy"] > 0.85
    predicted = algo.predict_pandas(X.head(5))
    assert "prediction" in predicted.columns
    # 原生持久化 roundtrip
    path = str(tmp_path / "spark_logit")
    algo.save(path)
    loaded = get_algorithm_class("spark_logistic_regression").load(path, spark=spark)
    pd.testing.assert_series_equal(
        loaded.predict_pandas(X.head(5))["prediction"],
        predicted["prediction"],
        check_names=False,
    )


def test_spark_random_forest(spark, classification_df):
    algo = get_algorithm("spark_random_forest", num_trees=5, max_depth=3)
    X, y = classification_df[["x1", "x2"]], classification_df["y"]
    algo.train(X, y)
    assert algo.evaluate(X, y)["accuracy"] > 0.85


def test_spark_gbt_regression(spark, regression_df):
    algo = get_algorithm("spark_gbt", task="regression", max_iter=10, max_depth=3)
    X, y = regression_df[["x1", "x2"]], regression_df["y"]
    algo.train(X, y)
    metrics = algo.evaluate(X, y)
    assert np.isfinite(metrics["rmse"])
    assert metrics["r2"] > 0.5


def test_spark_kmeans(spark, cluster_df):
    algo = get_algorithm("spark_kmeans", k=3, max_iter=10)
    algo.train(cluster_df)
    metrics = algo.evaluate(cluster_df)
    assert metrics["silhouette"] > 0.8
    predicted = algo.predict_pandas(cluster_df)
    assert set(predicted["prediction"].unique()) == {0, 1, 2}


def test_spark_als(spark):
    # 构造有规律的评分数据：rating ≈ user 偏好 + item 质量
    rng = np.random.default_rng(9)
    rows = []
    for user in range(6):
        for item in range(5):
            rating = 1.0 + 0.5 * user + 0.3 * item + rng.normal(0, 0.05)
            rows.append({"user_id": user, "item_id": item, "rating": round(float(rating), 3)})
    ratings = pd.DataFrame(rows)
    algo = get_algorithm("spark_als", rank=4, max_iter=10, reg_param=0.05)
    info = algo.train(ratings)
    assert info["nRatings"] == len(ratings)
    metrics = algo.evaluate(ratings)
    assert metrics["rmse"] < 1.0
    pairs = ratings.head(5)
    predicted = algo.predict(pairs).toPandas()
    assert "prediction" in predicted.columns
    recs = algo.recommend_for_user(0, n=3).toPandas()
    assert len(recs) == 1