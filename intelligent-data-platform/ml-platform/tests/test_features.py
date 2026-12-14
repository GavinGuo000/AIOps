"""特征工程测试：Pipeline 构建/拟合/变换、异常值截断、统计、版本保存加载。"""

from __future__ import annotations

import numpy as np
import pandas as pd
import pytest

from ml_platform.exceptions import FeaturePipelineError
from ml_platform.features import (
    OutlierClipper,
    build_feature_pipeline,
    feature_stats,
    infer_column_types,
    list_pipeline_versions,
    load_pipeline,
    save_pipeline,
    transform_with_pipeline,
)


@pytest.fixture
def mixed_df() -> pd.DataFrame:
    """数值+类别混合数据（含缺失值与异常值）。"""
    rng = np.random.default_rng(11)
    n = 60
    return pd.DataFrame({
        "num1": rng.normal(10, 2, n),
        "num2": rng.uniform(0, 1, n),
        "cat": rng.choice(["a", "b", "c"], n),
        "target": rng.normal(0, 1, n),
    })


def test_infer_column_types(mixed_df):
    numeric, categorical = infer_column_types(mixed_df, exclude=["target"])
    assert numeric == ["num1", "num2"]
    assert categorical == ["cat"]


def test_pipeline_full_steps(mixed_df):
    mixed_df.loc[0, "num1"] = np.nan
    mixed_df.loc[1, "num1"] = 1000.0  # 异常值
    config = {"steps": [
        {"type": "imputer", "strategy": "median"},
        {"type": "outlier", "method": "iqr", "factor": 1.5},
        {"type": "scaler"},
        {"type": "encoder", "method": "onehot"},
    ]}
    pipe = build_feature_pipeline(config, df=mixed_df, target_column="target")
    X = mixed_df[["num1", "num2", "cat"]]
    pipe.fit(X)
    out = pipe.transform(X)
    arr = np.asarray(out)
    assert arr.shape[0] == len(mixed_df)
    assert not np.isnan(arr).any()  # 缺失值已填充
    # 2 数值列 + 3 类别 onehot
    assert arr.shape[1] == 5
    # 标准化后数值列均值≈0
    assert abs(arr[:, 0].mean()) < 1e-6


def test_pipeline_normalizer_and_selector(mixed_df):
    config = {"steps": [
        {"type": "normalizer"},
        {"type": "selector", "method": "variance", "threshold": 0.0},
    ]}
    pipe = build_feature_pipeline(config, df=mixed_df, target_column="target")
    X = mixed_df[["num1", "num2"]]
    pipe.fit(X)
    arr = np.asarray(pipe.transform(X))
    assert arr.min() >= -1e-9 and arr.max() <= 1 + 1e-9  # MinMax 归一化到 [0,1]


def test_pipeline_kbest(mixed_df):
    config = {"steps": [{"type": "scaler"}, {"type": "selector", "method": "kbest", "k": 1, "scoreFunc": "f_regression"}]}
    pipe = build_feature_pipeline(config, df=mixed_df, target_column="target")
    X = mixed_df[["num1", "num2"]]
    pipe.fit(X, mixed_df["target"])
    assert np.asarray(pipe.transform(X)).shape[1] == 1


def test_pipeline_invalid_config(mixed_df):
    with pytest.raises(FeaturePipelineError):
        build_feature_pipeline({"steps": []}, df=mixed_df)
    with pytest.raises(FeaturePipelineError):
        build_feature_pipeline({"steps": [{"type": "unknown"}]}, df=mixed_df)


def test_outlier_clipper():
    df = pd.DataFrame({"v": [1.0, 2.0, 3.0, 2.5, 1.5, 100.0]})
    clipper = OutlierClipper(method="iqr", factor=1.5)
    out = np.asarray(clipper.fit_transform(df))
    assert out.max() < 100.0  # 异常值被截断
    assert out.min() >= 1.0


def test_feature_stats(mixed_df):
    stats = feature_stats(mixed_df, columns=["num1", "num2"])
    assert len(stats["columns"]) == 2
    assert "num1" in stats["correlation"]
    with pytest.raises(KeyError):
        feature_stats(mixed_df, columns=["not_exist"])


def test_versioning_roundtrip(tmp_path, mixed_df):
    config = {"steps": [{"type": "scaler"}]}
    pipe = build_feature_pipeline(config, df=mixed_df, target_column="target")
    X = mixed_df[["num1", "num2"]]
    pipe.fit(X)
    directory = str(tmp_path / "feature-1")
    for version in (1, 2):
        save_pipeline(pipe, f"{directory}/v{version}.joblib", metadata={"version": version, "config": config})
    loaded, meta = load_pipeline(f"{directory}/v2.joblib")
    assert meta["version"] == 2
    np.testing.assert_allclose(np.asarray(loaded.transform(X)), np.asarray(pipe.transform(X)))
    versions = list_pipeline_versions(directory)
    assert [v["version"] for v in versions] == [1, 2]


def test_transform_with_pipeline(mixed_df):
    pipe = build_feature_pipeline({"steps": [{"type": "scaler"}]}, df=mixed_df, target_column="target")
    X = mixed_df[["num1", "num2"]]
    pipe.fit(X)
    out = transform_with_pipeline(pipe, X)
    assert isinstance(out, pd.DataFrame)
    assert out.shape == X.shape