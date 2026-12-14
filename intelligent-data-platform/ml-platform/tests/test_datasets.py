"""数据集子模块测试：CSV/Parquet 加载、预览、统计、划分、SQL 安全校验。"""

from __future__ import annotations

import pandas as pd
import pytest

from ml_platform.datasets import (
    dataset_stats,
    load_csv,
    load_dataset,
    load_parquet,
    preview,
    split_dataset,
)
from ml_platform.datasets.loader import validate_select_sql
from ml_platform.exceptions import DatasetLoadError


def test_load_csv(csv_path, regression_df):
    df = load_csv(csv_path)
    assert df.shape == regression_df.shape
    assert list(df.columns) == ["x1", "x2", "y"]
    assert load_csv(csv_path, limit=5).shape[0] == 5


def test_load_csv_missing(tmp_path):
    with pytest.raises(DatasetLoadError):
        load_csv(str(tmp_path / "not-exist.csv"))


def test_load_parquet(tmp_path, regression_df):
    path = str(tmp_path / "data.parquet")
    regression_df.to_parquet(path, index=False)
    df = load_parquet(path)
    assert df.shape == regression_df.shape
    assert load_parquet(path, limit=3).shape[0] == 3


def test_load_dataset_dispatch(csv_path, tmp_path, regression_df):
    df = load_dataset("CSV", {"path": csv_path})
    assert len(df) == len(regression_df)
    pq = str(tmp_path / "d.parquet")
    regression_df.to_parquet(pq, index=False)
    assert len(load_dataset("parquet", {"path": pq})) == len(regression_df)
    with pytest.raises(DatasetLoadError):
        load_dataset("UNKNOWN", {})


def test_preview_json_safe(regression_df):
    df = regression_df.copy()
    df.loc[0, "x1"] = float("nan")
    result = preview(df, limit=5, offset=2)
    assert result["total"] == len(df)
    assert len(result["rows"]) == 5
    assert result["offset"] == 2
    assert result["columns"][0]["name"] == "x1"
    assert result["rows"][0][0] is None  # NaN → None（JSON 安全）


def test_dataset_stats(regression_df):
    stats = dataset_stats(regression_df)
    assert stats["rowCount"] == len(regression_df)
    assert stats["columnCount"] == 3
    names = [c["name"] for c in stats["columns"]]
    assert names == ["x1", "x2", "y"]


def test_split_dataset(regression_df):
    splits = split_dataset(regression_df, 0.7, 0.15, 0.15, seed=42)
    total = len(regression_df)
    assert len(splits["train"]) + len(splits["val"]) + len(splits["test"]) == total
    assert len(splits["train"]) > len(splits["val"]) > 0
    # 相同种子可复现
    again = split_dataset(regression_df, 0.7, 0.15, 0.15, seed=42)
    pd.testing.assert_frame_equal(splits["train"], again["train"])


def test_split_stratify(classification_df):
    splits = split_dataset(classification_df, stratify_column="y")
    for part in splits.values():
        counts = part["y"].value_counts()
        assert counts.min() >= 1


def test_split_invalid(regression_df):
    with pytest.raises(DatasetLoadError):
        split_dataset(regression_df, 0.5, 0.2, 0.2)  # 和 != 1
    with pytest.raises(DatasetLoadError):
        split_dataset(regression_df.head(5))  # 行数不足
    with pytest.raises(DatasetLoadError):
        split_dataset(regression_df, stratify_column="not_exist")


def test_validate_select_sql():
    assert validate_select_sql("SELECT * FROM t;") == "SELECT * FROM t"
    for bad in ("", "DELETE FROM t", "SELECT 1; DROP TABLE t", "UPDATE t SET a=1"):
        with pytest.raises(DatasetLoadError):
            validate_select_sql(bad)