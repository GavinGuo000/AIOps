"""自定义特征变换器。

OutlierClipper：异常值处理（IQR 或 Z-Score 截断），保持 DataFrame 列结构，
可放入 Scikit-learn Pipeline 并随 joblib 一起版本化保存。
"""

from __future__ import annotations

import numpy as np
import pandas as pd
from sklearn.base import BaseEstimator, TransformerMixin


class OutlierClipper(BaseEstimator, TransformerMixin):
    """异常值截断器（按列拟合上下界，transform 时 clip）。

    参数:
        method: "iqr"（四分位距）或 "zscore"（标准差）
        factor: IQR 倍数（默认 1.5）或 Z-Score 阈值（默认 3.0）

    输入: DataFrame 或 ndarray（仅数值列）
    输出: 与输入同形状同列名的截断结果
    """

    def __init__(self, method: str = "iqr", factor: float = 1.5):
        self.method = method
        self.factor = factor

    def fit(self, X, y=None):
        """拟合每列的上下界。"""
        df = self._to_frame(X)
        self.columns_ = list(df.columns)
        self.lower_ = {}
        self.upper_ = {}
        for col in self.columns_:
            series = df[col].astype(float)
            if self.method == "iqr":
                q1, q3 = series.quantile(0.25), series.quantile(0.75)
                iqr = q3 - q1
                self.lower_[col] = q1 - self.factor * iqr
                self.upper_[col] = q3 + self.factor * iqr
            elif self.method == "zscore":
                mean, std = series.mean(), series.std()
                std = std if std and std > 0 else 1.0
                self.lower_[col] = mean - self.factor * std
                self.upper_[col] = mean + self.factor * std
            else:
                raise ValueError(f"不支持的异常值处理方法: {self.method}")
        return self

    def transform(self, X):
        """按拟合边界截断。"""
        df = self._to_frame(X)
        result = df.copy()
        for col in self.columns_:
            if col in result.columns:
                result[col] = result[col].astype(float).clip(self.lower_[col], self.upper_[col])
        if isinstance(X, np.ndarray):
            return result.to_numpy()
        return result

    @staticmethod
    def _to_frame(X) -> pd.DataFrame:
        if isinstance(X, pd.DataFrame):
            return X
        arr = np.asarray(X)
        return pd.DataFrame(arr, columns=[f"x{i}" for i in range(arr.shape[1])])
