"""训练/验证/测试集划分（规范 5.1）。

支持随机划分与分层划分（stratify_column，分类任务保持类别比例）。
"""

from __future__ import annotations

import pandas as pd
from sklearn.model_selection import train_test_split

from ..exceptions import DatasetLoadError


def split_dataset(
    df: pd.DataFrame,
    train_ratio: float = 0.7,
    val_ratio: float = 0.15,
    test_ratio: float = 0.15,
    seed: int = 42,
    stratify_column: str | None = None,
) -> dict[str, pd.DataFrame]:
    """按比例划分数据集。

    输入:
        df: 原始 DataFrame
        train_ratio/val_ratio/test_ratio: 三者之和必须≈1（容差 1e-6）
        seed: 随机种子（保证可复现）
        stratify_column: 可选分层列（该列各类别样本数需≥2）

    输出:
        {"train": DataFrame, "val": DataFrame, "test": DataFrame}

    异常:
        DatasetLoadError: 比例非法/数据量不足/分层列不存在。
    """
    ratios = (train_ratio, val_ratio, test_ratio)
    if any(r <= 0 for r in ratios) or abs(sum(ratios) - 1.0) > 1e-6:
        raise DatasetLoadError(f"划分比例非法（需均为正且和为 1）: {ratios}")
    if len(df) < 10:
        raise DatasetLoadError(f"数据量过少（{len(df)} 行），至少 10 行才能三段划分")

    stratify = None
    if stratify_column:
        if stratify_column not in df.columns:
            raise DatasetLoadError(f"分层列不存在: {stratify_column}")
        counts = df[stratify_column].value_counts()
        if counts.min() < 2:
            raise DatasetLoadError(f"分层列 {stratify_column} 存在样本数<2 的类别，无法分层划分")
        stratify = df[stratify_column]

    # 先切出 test，再从剩余中切 val
    train_val, test = train_test_split(
        df, test_size=test_ratio, random_state=seed, stratify=stratify
    )
    stratify_tv = train_val[stratify_column] if stratify_column else None
    val_relative = val_ratio / (train_ratio + val_ratio)
    train, val = train_test_split(
        train_val, test_size=val_relative, random_state=seed, stratify=stratify_tv
    )
    return {"train": train.reset_index(drop=True), "val": val.reset_index(drop=True), "test": test.reset_index(drop=True)}
