"""销售额预测端到端示例测试（规范 13.3）。

外部依赖全部走降级路径：Iceberg 不可用→本地 Parquet；Spark 不可用→pandas；
MLflow 用临时 file store；跳过 MinIO/Doris。训练与预测为真实计算。
"""

from __future__ import annotations

import os

import pandas as pd
import pytest

from ml_platform import spark_session
from ml_platform.examples import sales_forecast
from ml_platform.exceptions import ServiceUnavailableError


@pytest.fixture
def offline_external(monkeypatch):
    """模拟 Iceberg/Spark 不可用，验证显式降级路径（不伪造外部结果）。"""

    def _no_iceberg(*args, **kwargs):
        raise ServiceUnavailableError("测试环境：Iceberg 不可用")

    def _no_spark(*args, **kwargs):
        raise ServiceUnavailableError("测试环境：Spark 不可用")

    monkeypatch.setattr(sales_forecast, "load_iceberg", _no_iceberg)
    monkeypatch.setattr(spark_session, "get_spark_session", _no_spark)


def test_generate_demo_orders_schema():
    df = sales_forecast.generate_demo_orders(days=10, products=2, seed=1)
    assert list(df.columns) == ["order_id", "user_id", "product_id", "amount", "status", "create_time", "update_time"]
    assert len(df) > 0
    assert (df["amount"] > 0).all()
    assert df["order_id"].is_unique


def test_pandas_daily_features():
    orders = sales_forecast.generate_demo_orders(days=30, products=2, seed=2)
    daily = sales_forecast._pandas_daily_features(orders)
    assert len(daily) > 0
    for col in sales_forecast.FEATURE_COLUMNS + [sales_forecast.TARGET_COLUMN, "stat_date"]:
        assert col in daily.columns
    assert not daily[["lag_1", "lag_7", "rolling_mean_7"]].isna().any().any()


def test_run_sales_forecast_offline(tmp_path, offline_external):
    # 小规模演示数据：45 天 × 2 商品
    orders = sales_forecast.generate_demo_orders(days=45, products=2, seed=42)
    local_parquet = str(tmp_path / "orders.parquet")
    orders.to_parquet(local_parquet, index=False)
    output_dir = str(tmp_path / "forecast-out")

    summary = sales_forecast.run_sales_forecast(
        local_parquet=local_parquet,
        output_dir=output_dir,
        days=3,
        write_doris=False,
        upload_minio=False,
    )

    # 降级标注真实透明
    assert "本地 Parquet" in summary["orderSource"]
    assert "pandas" in summary["featureEngineering"]
    # 训练真实成功（MLflow 临时 file store）
    training = summary["training"]
    assert training["status"] == "SUCCESS", training["error"]
    assert training["storage"] == "local"
    assert training["runId"]
    assert training["modelName"] == "sales_forecast_xgboost"
    assert "test" in training["metrics"]
    # 预测：2 商品 × 3 天
    forecast = summary["forecast"]
    assert forecast["rows"] == 6
    assert os.path.isfile(forecast["localPath"])
    result_df = pd.read_parquet(forecast["localPath"])
    assert list(result_df.columns) == ["product_id", "forecast_date", "forecast_amount"]
    assert (result_df["forecast_amount"] >= 0).all()
    assert result_df["forecast_date"].nunique() == 3
    # Doris 按配置跳过（不伪造写入成功）
    assert summary["doris"] == {"written": False, "skipped": True}


def test_forecast_future_nonnegative(tmp_path, offline_external):
    orders = sales_forecast.generate_demo_orders(days=40, products=2, seed=3)
    daily = sales_forecast._pandas_daily_features(orders)
    # 用真实训练的小模型做递归预测
    from ml_platform.training import TrainConfig, UnifiedTrainer
    from ml_platform.inference import load_predictor

    train_path = str(tmp_path / "features.parquet")
    daily.to_parquet(train_path, index=False)
    result = UnifiedTrainer().run(TrainConfig(
        algorithm="xgb_regressor",
        dataset_source={"source_type": "PARQUET", "source_config": {"path": train_path}},
        target_column=sales_forecast.TARGET_COLUMN,
        feature_columns=sales_forecast.FEATURE_COLUMNS,
        parameters={"n_estimators": 20, "max_depth": 3},
        output_dir=str(tmp_path / "model-out"),
        upload_minio=False,
        task_id="forecast-unit",
        experiment_name="forecast-unit-test",
    ))
    assert result.status == "SUCCESS", result.error
    predictor = load_predictor(result.local_path)
    forecast = sales_forecast.forecast_future(predictor, daily, days=2)
    assert len(forecast) == daily["product_id"].nunique() * 2
    assert (forecast["forecast_amount"] >= 0).all()