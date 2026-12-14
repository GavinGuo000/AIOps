"""商品销售额预测端到端示例（规范 13.3 / 5.8）。

链路:
    Iceberg 历史订单 → (Spark|pandas) 特征工程 → XGBoost 训练 → MLflow 实验记录
    → 模型注册 → 预测未来 N 天销售额 → 预测结果写入 Doris ads_sales_forecast

降级策略（外部不可用时明确标注，禁止假结果）:
    1. Iceberg 不可用 → 读取本地 Parquet（--local-parquet 或 examples/data/sales_orders.parquet）；
    2. 本地 Parquet 也不存在 → 生成“模拟示例数据”（仅用于链路演示，输出中明确标注）；
    3. Spark 不可用 → pandas 特征工程（标注降级）；
    4. MLflow/MinIO 不可用 → 本地记录/本地模型（统一训练器内部标注）；
    5. Doris 不可用 → 预测结果保存本地 Parquet（标注降级）。

运行（安装依赖后）:
    python -m ml_platform.examples.sales_forecast --days 7 --output-dir ./data/ml/sales-forecast
    python -m ml_platform.examples.sales_forecast --local-parquet /path/orders.parquet --no-doris
"""

from __future__ import annotations

import argparse
import json
import logging
import os
from datetime import datetime, timedelta, timezone

import numpy as np
import pandas as pd

from .. import env
from ..datasets import load_iceberg, load_parquet
from ..doris import stream_load
from ..exceptions import ServiceUnavailableError
from ..inference import load_predictor
from ..training import TrainConfig, UnifiedTrainer

logger = logging.getLogger(__name__)

# 特征列（与 Doris 写入/推理输入保持一致）
FEATURE_COLUMNS = ["product_id", "dayofweek", "lag_1", "lag_7", "rolling_mean_7", "order_count", "avg_amount"]
TARGET_COLUMN = "total_amount"
DEFAULT_DATA_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "data")


# ------------------------------------------------------------
# 1. 历史订单加载（Iceberg → 本地 Parquet → 模拟示例）
# ------------------------------------------------------------
def generate_demo_orders(days: int = 120, products: int = 5, seed: int = 42) -> pd.DataFrame:
    """生成模拟订单示例数据（明确标注 demo，仅用于链路演示，非真实业务数据）。

    字段遵循契约 §11 shop.orders：order_id/user_id/product_id/amount/status/create_time/update_time。
    """
    rng = np.random.default_rng(seed)
    end = datetime.now(timezone.utc).replace(hour=0, minute=0, second=0, microsecond=0)
    rows = []
    order_id = 100000
    base_sales = {2001 + i: rng.uniform(800, 3000) for i in range(products)}
    for day_offset in range(days, 0, -1):
        date = end - timedelta(days=day_offset)
        weekday = date.weekday()
        for i in range(products):
            product_id = 2001 + i
            # 周季节性 + 缓慢趋势 + 噪声
            season = 1.0 + 0.35 * np.sin(2 * np.pi * weekday / 7.0)
            trend = 1.0 + 0.002 * (days - day_offset)
            daily_total = base_sales[product_id] * season * trend * rng.uniform(0.85, 1.15)
            n_orders = int(rng.integers(5, 25))
            amounts = rng.uniform(0.5, 1.5, n_orders)
            amounts = amounts / amounts.sum() * daily_total
            for amount in amounts:
                order_id += 1
                ts = date + timedelta(hours=int(rng.integers(0, 24)), minutes=int(rng.integers(0, 60)))
                rows.append({
                    "order_id": order_id,
                    "user_id": f"U{int(rng.integers(1, 500)):04d}",
                    "product_id": product_id,
                    "amount": round(float(amount), 2),
                    "status": 1,
                    "create_time": ts.strftime("%Y-%m-%d %H:%M:%S"),
                    "update_time": ts.strftime("%Y-%m-%d %H:%M:%S"),
                })
    return pd.DataFrame(rows)


def load_orders(local_parquet: str | None, iceberg_table: str | None,
                demo_days: int, demo_products: int) -> tuple[pd.DataFrame, str]:
    """加载历史订单，返回 (DataFrame, 数据来源标注)。"""
    table = iceberg_table or env.env("SALES_ICEBERG_TABLE", "dwd.order_detail")
    try:
        df = load_iceberg(table, limit=500000)
        if len(df) > 0:
            return df, f"Iceberg 表 {table}（真实链路）"
        logger.warning("Iceberg 表 %s 为空，降级本地数据", table)
    except Exception as exc:
        logger.warning("Iceberg 不可用，降级本地 Parquet: %s", exc)

    candidates = [local_parquet, os.path.join(DEFAULT_DATA_DIR, "sales_orders.parquet")]
    for path in candidates:
        if path and os.path.exists(path):
            return load_parquet(path), f"本地 Parquet 降级: {path}"

    logger.warning("本地 Parquet 不存在，生成模拟示例数据（仅用于链路演示）")
    df = generate_demo_orders(days=demo_days, products=demo_products)
    os.makedirs(DEFAULT_DATA_DIR, exist_ok=True)
    demo_path = os.path.join(DEFAULT_DATA_DIR, "sales_orders.parquet")
    df.to_parquet(demo_path, index=False)
    return df, f"模拟示例数据（Iceberg/本地文件均不可用，仅用于链路演示，已保存 {demo_path}）"


# ------------------------------------------------------------
# 2. 特征工程（Spark 优先，pandas 降级）
# ------------------------------------------------------------
def _pandas_daily_features(orders: pd.DataFrame) -> pd.DataFrame:
    """pandas 实现：按商品×日聚合 + 滞后/滚动/星期特征。"""
    df = orders.copy()
    df["create_time"] = pd.to_datetime(df["create_time"])
    df = df[df["status"] == 1]  # 仅统计有效（已支付）订单
    df["stat_date"] = df["create_time"].dt.strftime("%Y-%m-%d")
    daily = df.groupby(["product_id", "stat_date"], as_index=False).agg(
        total_amount=("amount", "sum"),
        order_count=("order_id", "count"),
        avg_amount=("amount", "mean"),
    ).sort_values(["product_id", "stat_date"])
    grouped = daily.groupby("product_id", group_keys=False)
    daily["lag_1"] = grouped["total_amount"].shift(1)
    daily["lag_7"] = grouped["total_amount"].shift(7)
    daily["rolling_mean_7"] = grouped["total_amount"].transform(lambda s: s.shift(1).rolling(7, min_periods=3).mean())
    daily["dayofweek"] = pd.to_datetime(daily["stat_date"]).dt.dayofweek
    daily = daily.dropna(subset=["lag_1", "lag_7", "rolling_mean_7"]).reset_index(drop=True)
    return daily[["product_id", "stat_date", "dayofweek", "lag_1", "lag_7",
                  "rolling_mean_7", "order_count", "avg_amount", TARGET_COLUMN]]


def _spark_daily_features(orders: pd.DataFrame) -> pd.DataFrame:
    """Spark 实现（规范 13.3 Spark 特征工程）：聚合 + Window 滞后特征。"""
    from pyspark.sql import Window
    from pyspark.sql import functions as F

    from ..spark_session import get_spark_session

    spark = get_spark_session(app_name="idap-sales-features")
    sdf = spark.createDataFrame(orders[["order_id", "product_id", "amount", "status", "create_time"]])
    sdf = sdf.filter(F.col("status") == 1).withColumn("stat_date", F.to_date(F.col("create_time")))
    daily = sdf.groupBy("product_id", "stat_date").agg(
        F.sum("amount").alias("total_amount"),
        F.count("order_id").alias("order_count"),
        F.avg("amount").alias("avg_amount"),
    )
    w = Window.partitionBy("product_id").orderBy("stat_date")
    daily = (
        daily.withColumn("lag_1", F.lag("total_amount", 1).over(w))
        .withColumn("lag_7", F.lag("total_amount", 7).over(w))
        .withColumn("rolling_mean_7", F.avg("lag_1").over(w.rowsBetween(-7, -1)))
        .withColumn("dayofweek", F.dayofweek("stat_date") - 1)  # Spark 周日=1 → 转为周一=0
        .withColumn("stat_date", F.date_format("stat_date", "yyyy-MM-dd"))
        .dropna(subset=["lag_1", "lag_7", "rolling_mean_7"])
    )
    return daily.toPandas()[["product_id", "stat_date", "dayofweek", "lag_1", "lag_7",
                             "rolling_mean_7", "order_count", "avg_amount", TARGET_COLUMN]]


def build_features(orders: pd.DataFrame) -> tuple[pd.DataFrame, str]:
    """特征工程入口：Spark 优先，不可用降级 pandas（明确标注）。"""
    try:
        import pyspark  # noqa: F401

        daily = _spark_daily_features(orders)
        return daily, "Spark 特征工程（真实链路）"
    except Exception as exc:
        logger.warning("Spark 特征工程不可用，降级 pandas: %s", exc)
        return _pandas_daily_features(orders), f"pandas 特征工程（Spark 不可用降级: {type(exc).__name__}）"


# ------------------------------------------------------------
# 3. 递归预测未来 N 天
# ------------------------------------------------------------
def forecast_future(predictor, daily: pd.DataFrame, days: int) -> pd.DataFrame:
    """按商品递归预测未来 days 天销售额。

    未来日的 order_count/avg_amount 用最近已知值延拓（演示假设，输出中标注）。
    """
    last_date = pd.to_datetime(daily["stat_date"]).max()
    rows = []
    for product_id, group in daily.groupby("product_id"):
        group = group.sort_values("stat_date")
        history = list(group[TARGET_COLUMN].astype(float))
        last_order_count = float(group["order_count"].iloc[-1])
        last_avg_amount = float(group["avg_amount"].iloc[-1])
        for step in range(1, days + 1):
            future_date = last_date + timedelta(days=step)
            lag_1 = history[-1]
            lag_7 = history[-7] if len(history) >= 7 else history[0]
            rolling_mean_7 = float(np.mean(history[-7:]))
            record = {
                "product_id": int(product_id),
                "dayofweek": int(future_date.dayofweek),
                "lag_1": lag_1,
                "lag_7": lag_7,
                "rolling_mean_7": rolling_mean_7,
                "order_count": last_order_count,
                "avg_amount": last_avg_amount,
            }
            pred = float(predictor.predict_records([record])[0])
            pred = max(pred, 0.0)  # 销售额非负
            history.append(pred)
            rows.append({
                "product_id": int(product_id),
                "forecast_date": future_date.strftime("%Y-%m-%d"),
                "forecast_amount": round(pred, 2),
            })
    return pd.DataFrame(rows)


# ------------------------------------------------------------
# 4. 主流程
# ------------------------------------------------------------
def run_sales_forecast(local_parquet: str | None = None, output_dir: str | None = None,
                       days: int = 7, write_doris: bool = True, upload_minio: bool = True,
                       iceberg_table: str | None = None, demo_days: int = 120,
                       demo_products: int = 5) -> dict:
    """执行完整销售额预测链路，返回摘要（训练数据/特征/参数/指标/模型文件/预测结果）。"""
    output_dir = output_dir or os.path.join(env.model_local_dir(), "sales-forecast")
    os.makedirs(output_dir, exist_ok=True)
    summary: dict = {"case": "sales_forecast", "steps": []}

    # 1) 历史订单
    orders, source_label = load_orders(local_parquet, iceberg_table, demo_days, demo_products)
    summary["orderSource"] = source_label
    summary["orderRows"] = int(len(orders))
    summary["steps"].append(f"历史订单加载: {source_label} ({len(orders)} 行)")

    # 2) 特征工程
    daily, feature_label = build_features(orders)
    if len(daily) < 30:
        raise RuntimeError(f"特征样本过少（{len(daily)} 行），无法训练（至少 30 行）")
    summary["featureEngineering"] = feature_label
    summary["featureColumns"] = FEATURE_COLUMNS
    summary["trainingRows"] = int(len(daily))
    summary["steps"].append(f"特征工程: {feature_label} ({len(daily)} 行)")
    train_path = os.path.join(output_dir, "sales_features.parquet")
    daily.to_parquet(train_path, index=False)

    # 3) 统一训练器：XGBoost + MLflow + 注册 + MinIO/本地
    trainer = UnifiedTrainer()
    config = TrainConfig(
        algorithm="xgb_regressor",
        dataset_source={"source_type": "PARQUET", "source_config": {"path": train_path}},
        target_column=TARGET_COLUMN,
        feature_columns=FEATURE_COLUMNS,
        parameters={"n_estimators": 120, "max_depth": 4, "learning_rate": 0.1,
                    "subsample": 0.9, "colsample_bytree": 0.9, "random_state": 42},
        feature_pipeline={"steps": [
            {"type": "imputer", "strategy": "median"},
            {"type": "outlier", "method": "iqr", "factor": 1.5},
            {"type": "scaler"},
        ]},
        split={"train": 0.7, "val": 0.15, "test": 0.15, "seed": 42},
        experiment_name="sales_forecast",
        run_name=f"sales-forecast-xgb-{datetime.now(timezone.utc).strftime('%Y%m%d%H%M%S')}",
        output_dir=output_dir,
        register_model_name="sales_forecast_xgboost",
        upload_minio=upload_minio,
        task_id="sales-forecast",
    )
    result = trainer.run(config)
    summary["training"] = {
        "status": result.status,
        "algorithm": result.algorithm,
        "parameters": config.parameters,
        "metrics": result.metrics,
        "modelPath": result.model_path,
        "localPath": result.local_path,
        "storage": result.storage,
        "experimentId": result.experiment_id,
        "runId": result.run_id,
        "modelName": result.model_name,
        "modelVersion": result.model_version,
        "error": result.error,
    }
    summary["steps"].append(f"XGBoost 训练: {result.status} (storage={result.storage})")
    if result.status != "SUCCESS":
        summary["steps"].append(f"训练未成功，终止链路: {result.error}")
        return summary

    # 4) 预测未来 N 天
    predictor = load_predictor(result.local_path or result.model_path)
    forecast = forecast_future(predictor, daily, days)
    forecast_path = os.path.join(output_dir, "sales_forecast_result.parquet")
    forecast.to_parquet(forecast_path, index=False)
    summary["forecast"] = {
        "days": days,
        "rows": int(len(forecast)),
        "localPath": forecast_path,
        "sample": forecast.head(10).to_dict(orient="records"),
        "assumption": "未来日 order_count/avg_amount 以最近已知值延拓（演示假设）",
    }
    summary["steps"].append(f"预测完成: {len(forecast)} 行（未来 {days} 天 × 商品数）")

    # 5) 写入 Doris ads_sales_forecast（Stream Load）
    if write_doris:
        model_name = result.model_name or "sales_forecast_xgboost"
        model_version = result.model_version or "local"
        predict_time = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")
        rows = [
            {
                "product_id": int(r["product_id"]),
                "forecast_date": r["forecast_date"],
                "forecast_amount": float(r["forecast_amount"]),
                "model_name": model_name,
                "model_version": model_version,
                "predict_time": predict_time,
            }
            for r in forecast.to_dict(orient="records")
        ]
        try:
            load_result = stream_load(rows, table="ads_sales_forecast", database="ads")
            summary["doris"] = {"written": True, "table": "ads.ads_sales_forecast",
                                "loadedRows": load_result.get("NumberLoadedRows")}
            summary["steps"].append("预测结果已写入 Doris ads.ads_sales_forecast（Stream Load）")
        except ServiceUnavailableError as exc:
            summary["doris"] = {"written": False, "error": str(exc),
                                "fallback": f"Doris 不可用，预测结果保留本地 Parquet: {forecast_path}"}
            summary["steps"].append(f"Doris 写入降级: {exc}")
    else:
        summary["doris"] = {"written": False, "skipped": True}
        summary["steps"].append("按配置跳过 Doris 写入")

    return summary


def main():
    """命令行入口。"""
    parser = argparse.ArgumentParser(description="IDAP 商品销售额预测端到端示例（规范 13.3）")
    parser.add_argument("--local-parquet", default=None, help="本地订单 Parquet 路径（Iceberg 不可用时降级）")
    parser.add_argument("--iceberg-table", default=None, help="Iceberg 订单表（默认 dwd.order_detail）")
    parser.add_argument("--output-dir", default=None, help="产物输出目录")
    parser.add_argument("--days", type=int, default=7, help="预测未来天数")
    parser.add_argument("--no-doris", action="store_true", help="跳过 Doris 写入")
    parser.add_argument("--no-minio", action="store_true", help="跳过 MinIO 上传（仅本地保存）")
    parser.add_argument("--demo-days", type=int, default=120, help="模拟示例数据天数")
    parser.add_argument("--demo-products", type=int, default=5, help="模拟示例商品数")
    args = parser.parse_args()

    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
    summary = run_sales_forecast(
        local_parquet=args.local_parquet,
        output_dir=args.output_dir,
        days=args.days,
        write_doris=not args.no_doris,
        upload_minio=not args.no_minio,
        iceberg_table=args.iceberg_table,
        demo_days=args.demo_days,
        demo_products=args.demo_products,
    )
    print(json.dumps(summary, ensure_ascii=False, indent=2, default=str))


if __name__ == "__main__":
    main()
