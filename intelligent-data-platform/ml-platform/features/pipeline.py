"""特征工程 Pipeline 构建（规范 5.2，Scikit-learn Pipeline 实现）。

配置格式（pipeline_config）:
{
  "steps": [
    {"type": "imputer",   "strategy": "mean|median|most_frequent|constant", "fillValue": 0},
    {"type": "outlier",   "method": "iqr|zscore", "factor": 1.5},
    {"type": "scaler"},                       # 标准化 StandardScaler（数值列）
    {"type": "normalizer"},                   # 归一化 MinMaxScaler（数值列）
    {"type": "encoder",   "method": "onehot|ordinal"},   # 类别编码
    {"type": "selector",  "method": "variance|kbest", "threshold": 0.0,
     "k": 10, "scoreFunc": "f_classif|f_regression"}     # 特征选择
  ]
}

步骤顺序即执行顺序；数值/类别列自动推断或由 feature_columns/numeric_columns 指定。
目标列永远不参与变换。
"""

from __future__ import annotations

import logging

import pandas as pd
from sklearn.compose import ColumnTransformer
from sklearn.feature_selection import SelectKBest, VarianceThreshold, f_classif, f_regression
from sklearn.impute import SimpleImputer
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import MinMaxScaler, OneHotEncoder, OrdinalEncoder, StandardScaler

from ..exceptions import FeaturePipelineError
from .transformers import OutlierClipper

logger = logging.getLogger(__name__)


def infer_column_types(df: pd.DataFrame, exclude: list[str] | None = None) -> tuple[list[str], list[str]]:
    """推断数值列与类别列（排除目标列等）。"""
    exclude = set(exclude or [])
    numeric, categorical = [], []
    for col in df.columns:
        if col in exclude:
            continue
        if pd.api.types.is_numeric_dtype(df[col]) and not pd.api.types.is_bool_dtype(df[col]):
            numeric.append(str(col))
        else:
            categorical.append(str(col))
    return numeric, categorical


def _build_numeric_steps(steps: list[dict]) -> list[tuple]:
    """数值列子 Pipeline 步骤。"""
    out: list[tuple] = []
    for step in steps:
        stype = step.get("type")
        if stype == "imputer":
            strategy = step.get("strategy", "mean")
            kwargs = {"strategy": strategy}
            if strategy == "constant":
                kwargs["fill_value"] = step.get("fillValue", 0)
            out.append(("imputer", SimpleImputer(**kwargs)))
        elif stype == "outlier":
            out.append(("outlier", OutlierClipper(method=step.get("method", "iqr"), factor=float(step.get("factor", 1.5)))))
        elif stype == "scaler":
            out.append(("scaler", StandardScaler()))
        elif stype == "normalizer":
            out.append(("normalizer", MinMaxScaler()))
        # encoder/selector 不在数值分支处理
    return out


def _build_categorical_steps(steps: list[dict]) -> list[tuple]:
    """类别列子 Pipeline 步骤。"""
    out: list[tuple] = []
    for step in steps:
        stype = step.get("type")
        if stype == "imputer":
            strategy = step.get("strategy", "most_frequent")
            if strategy not in ("most_frequent", "constant"):
                strategy = "most_frequent"
            kwargs = {"strategy": strategy}
            if strategy == "constant":
                kwargs["fill_value"] = step.get("fillValue", "missing")
            out.append(("imputer", SimpleImputer(**kwargs)))
        elif stype == "encoder":
            method = step.get("method", "onehot")
            if method == "onehot":
                out.append(("encoder", OneHotEncoder(handle_unknown="ignore", sparse_output=False)))
            elif method == "ordinal":
                out.append(("encoder", OrdinalEncoder(handle_unknown="use_encoded_value", unknown_value=-1)))
            else:
                raise FeaturePipelineError(f"不支持的编码方法: {method}")
    return out


def build_feature_pipeline(
    config: dict,
    df: pd.DataFrame | None = None,
    feature_columns: list[str] | None = None,
    target_column: str | None = None,
    numeric_columns: list[str] | None = None,
    categorical_columns: list[str] | None = None,
) -> Pipeline:
    """根据配置构建 Scikit-learn Pipeline。

    参数:
        config: {"steps": [...]}，见模块文档字符串
        df: 可选样本数据（用于自动推断列类型）
        feature_columns: 参与变换的列（默认除 target 外全部）
        target_column: 目标列（排除）
        numeric_columns/categorical_columns: 显式指定列类型（优先于推断）

    输出:
        sklearn.pipeline.Pipeline（未拟合；fit 后可 transform/save）
    """
    steps_cfg = (config or {}).get("steps") or []
    if not steps_cfg:
        raise FeaturePipelineError("特征工程配置缺少 steps")
    valid_types = {"imputer", "outlier", "scaler", "normalizer", "encoder", "selector"}
    for step in steps_cfg:
        if step.get("type") not in valid_types:
            raise FeaturePipelineError(f"非法特征步骤类型: {step.get('type')}（允许 {sorted(valid_types)}）")

    if feature_columns is None:
        if df is None:
            raise FeaturePipelineError("未指定 feature_columns 时必须提供 df 以推断列")
        feature_columns = [str(c) for c in df.columns if c != target_column]
    feature_columns = [str(c) for c in feature_columns if c != target_column]
    if not feature_columns:
        raise FeaturePipelineError("特征列为空")

    if numeric_columns is None or categorical_columns is None:
        if df is None:
            raise FeaturePipelineError("未显式指定列类型时必须提供 df")
        num, cat = infer_column_types(df[feature_columns])
        numeric_columns = numeric_columns if numeric_columns is not None else num
        categorical_columns = categorical_columns if categorical_columns is not None else cat
    numeric_columns = [c for c in numeric_columns if c in feature_columns]
    categorical_columns = [c for c in categorical_columns if c in feature_columns]

    num_steps = _build_numeric_steps(steps_cfg)
    cat_steps = _build_categorical_steps(steps_cfg)

    transformers = []
    if numeric_columns:
        transformers.append(("num", Pipeline(num_steps) if num_steps else "passthrough", numeric_columns))
    if categorical_columns:
        if not cat_steps:
            # 类别列未配置编码时默认 onehot，避免字符串进入模型
            cat_steps = [("encoder", OneHotEncoder(handle_unknown="ignore", sparse_output=False))]
        transformers.append(("cat", Pipeline(cat_steps), categorical_columns))
    if not transformers:
        raise FeaturePipelineError("没有可处理的特征列")

    pre = ColumnTransformer(transformers=transformers, remainder="drop")
    pipeline_steps: list[tuple] = [("preprocess", pre)]

    # 特征选择放在 ColumnTransformer 之后（作用于变换后的矩阵）
    for step in steps_cfg:
        if step.get("type") != "selector":
            continue
        method = step.get("method", "variance")
        if method == "variance":
            pipeline_steps.append(("selector", VarianceThreshold(threshold=float(step.get("threshold", 0.0)))))
        elif method == "kbest":
            score_func = f_classif if step.get("scoreFunc", "f_classif") == "f_classif" else f_regression
            k = step.get("k", 10)
            pipeline_steps.append(("selector", SelectKBest(score_func=score_func, k=k)))
        else:
            raise FeaturePipelineError(f"不支持的特征选择方法: {method}")

    logger.info(
        "构建特征 Pipeline: 数值列=%s 类别列=%s 步骤=%s",
        numeric_columns, categorical_columns, [s["type"] for s in steps_cfg],
    )
    return Pipeline(pipeline_steps)


def transform_with_pipeline(pipeline: Pipeline, df: pd.DataFrame) -> pd.DataFrame:
    """用已拟合 Pipeline 变换数据，返回 DataFrame（列名尽力还原）。"""
    arr = pipeline.transform(df)
    try:
        names = list(pipeline.get_feature_names_out())
    except Exception:
        names = [f"f{i}" for i in range(arr.shape[1])]
    return pd.DataFrame(arr, columns=names, index=df.index)
