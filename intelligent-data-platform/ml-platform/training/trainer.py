"""统一训练器（规范 5.4 / 13.3）。

链路: 读数据集 → 特征 Pipeline → 算法训练 → 评估 → MLflow 记录 → 模型保存（MinIO/本地）
      → 可选模型注册（MLflow Model Registry）。

特性:
- 异步友好：run() 为同步阻塞函数，由服务层线程池调度；
- 停止支持：stop_event（threading.Event）在阶段间与 PyTorch 每批检查；
- 降级透明：MLflow/MinIO 不可用时明确记录日志并降级本地保存，禁止假结果；
- 产物 bundle 目录：model 文件 + pipeline.joblib + metadata.json + metrics.json。
"""

from __future__ import annotations

import json
import logging
import os
import traceback
import uuid
from dataclasses import dataclass, field
from datetime import datetime, timezone

import numpy as np

from .. import env, storage
from ..algorithms import get_algorithm, get_algorithm_meta
from ..datasets import load_dataset, split_dataset
from ..exceptions import TrainingStoppedError, ServiceUnavailableError
from ..experiments import ExperimentManager
from ..features import build_feature_pipeline, load_pipeline, save_pipeline
from ..registry import ModelRegistry

logger = logging.getLogger(__name__)


@dataclass
class TrainConfig:
    """训练配置。

    dataset_source: {"source_type": "CSV|PARQUET|ICEBERG|DORIS", "source_config": {...}}
    feature_pipeline: 特征工程配置 {"steps": [...]}（与 feature_pipeline_path 二选一）
    feature_pipeline_path: 已拟合 Pipeline 的 joblib 路径（来自特征版本管理）
    split: {"train":0.7,"val":0.15,"test":0.15,"seed":42,"stratify_column":None}
    """

    algorithm: str
    dataset_source: dict
    target_column: str | None = None
    feature_columns: list[str] | None = None
    parameters: dict = field(default_factory=dict)
    feature_pipeline: dict | None = None
    feature_pipeline_path: str | None = None
    split: dict = field(default_factory=lambda: {"train": 0.7, "val": 0.15, "test": 0.15, "seed": 42})
    experiment_name: str = "idap-default"
    run_name: str | None = None
    output_dir: str | None = None
    register_model_name: str | None = None
    upload_minio: bool = True
    task_id: str | None = None


@dataclass
class TrainResult:
    """训练结果（状态/指标/产物路径/MLflow 信息/日志）。"""

    status: str = "SUCCESS"  # SUCCESS / FAILED / STOPPED
    metrics: dict = field(default_factory=dict)
    model_path: str | None = None
    local_path: str | None = None
    pipeline_path: str | None = None
    experiment_id: str | None = None
    run_id: str | None = None
    model_name: str | None = None
    model_version: str | None = None
    storage: str = "local"  # local / minio
    minio_uri: str | None = None
    logs: list[str] = field(default_factory=list)
    error: str | None = None
    feature_columns: list[str] = field(default_factory=list)
    training_info: dict = field(default_factory=dict)
    algorithm: str = ""
    framework: str = ""
    task_type: str = ""


class UnifiedTrainer:
    """统一训练器：串联数据/特征/算法/评估/MLflow/存储。"""

    def __init__(self, experiment_manager: ExperimentManager | None = None,
                 registry: ModelRegistry | None = None):
        self._manager = experiment_manager
        self._registry = registry

    def run(self, config: TrainConfig, stop_event=None, log_callback=None) -> TrainResult:
        """执行完整训练链路（同步阻塞，供线程池调用）。

        参数:
            config: TrainConfig
            stop_event: 可选停止事件
            log_callback: 可选日志回调 fn(line: str)（服务层实时落库）
        返回:
            TrainResult（FAILED/STOPPED 不抛异常，错误信息在 result.error）
        """
        result = TrainResult(algorithm=config.algorithm)
        meta = get_algorithm_meta(config.algorithm)
        result.framework = meta["framework"]
        result.task_type = meta["task_type"]

        def log(msg: str):
            line = f"[{datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M:%S')}] {msg}"
            result.logs.append(line)
            logger.info(line)
            if log_callback:
                try:
                    log_callback(line)
                except Exception:
                    logger.exception("日志回调失败（忽略）")

        def check_stop():
            if stop_event is not None and stop_event.is_set():
                raise TrainingStoppedError("训练任务已被停止")

        bundle_dir = os.path.join(
            config.output_dir or env.model_local_dir(),
            config.task_id or uuid.uuid4().hex,
        )
        os.makedirs(bundle_dir, exist_ok=True)
        result.local_path = bundle_dir
        result.model_path = bundle_dir

        try:
            # 1. 加载数据集
            check_stop()
            log(f"加载数据集: {config.dataset_source.get('source_type')}")
            df = load_dataset(
                config.dataset_source.get("source_type", ""),
                config.dataset_source.get("source_config", {}),
            )
            log(f"数据集加载完成: {df.shape[0]} 行 × {df.shape[1]} 列")

            # 2. 确定特征/目标列
            target = config.target_column
            if target and target not in df.columns:
                raise ValueError(f"目标列不存在: {target}")
            feature_cols = config.feature_columns or [c for c in df.columns if c != target]
            feature_cols = [c for c in feature_cols if c != target]
            missing = [c for c in feature_cols if c not in df.columns]
            if missing:
                raise ValueError(f"特征列不存在: {missing}")
            if not feature_cols:
                raise ValueError("特征列为空")
            result.feature_columns = [str(c) for c in feature_cols]
            supervised = target is not None and result.task_type in ("regression", "classification")
            if result.task_type in ("regression", "classification") and not supervised:
                log(f"警告: 监督算法 {config.algorithm} 未提供目标列，按无监督方式训练（评估将缺少真实标签）")

            # 3. 划分 train/val/test
            check_stop()
            split_cfg = config.split or {}
            splits = split_dataset(
                df,
                train_ratio=float(split_cfg.get("train", 0.7)),
                val_ratio=float(split_cfg.get("val", 0.15)),
                test_ratio=float(split_cfg.get("test", 0.15)),
                seed=int(split_cfg.get("seed", 42)),
                stratify_column=split_cfg.get("stratify_column") or split_cfg.get("stratifyColumn"),
            )
            log(f"数据划分: train={len(splits['train'])} val={len(splits['val'])} test={len(splits['test'])}")

            def xy(frame):
                X = frame[feature_cols]
                y = frame[target] if supervised else None
                return X, y

            X_train, y_train = xy(splits["train"])
            X_val, y_val = xy(splits["val"])
            X_test, y_test = xy(splits["test"])

            # 4. 特征 Pipeline（可选）
            pipeline = None
            if config.feature_pipeline_path:
                check_stop()
                pipeline, pipe_meta = load_pipeline(config.feature_pipeline_path)
                log(f"加载已拟合特征 Pipeline: {config.feature_pipeline_path} (version={pipe_meta.get('version')})")
            elif config.feature_pipeline:
                check_stop()
                pipeline = build_feature_pipeline(
                    config.feature_pipeline, df=X_train,
                    feature_columns=feature_cols, target_column=target,
                )
                pipeline.fit(X_train, y_train)
                log("特征 Pipeline 拟合完成（仅用训练集，防止数据泄漏）")
            if pipeline is not None:
                pipeline_path = os.path.join(bundle_dir, "pipeline.joblib")
                save_pipeline(pipeline, pipeline_path, metadata={
                    "version": 1,
                    "config": config.feature_pipeline,
                    "featureColumns": result.feature_columns,
                    "targetColumn": target,
                })
                result.pipeline_path = pipeline_path
                X_train = pipeline.transform(X_train)
                X_val = pipeline.transform(X_val)
                X_test = pipeline.transform(X_test)
                log(f"特征变换完成: 训练矩阵形状 {np.asarray(X_train).shape}")

            # 5. 算法训练
            check_stop()
            log(f"开始训练: {config.algorithm} 参数={config.parameters}")
            algo = get_algorithm(config.algorithm, **config.parameters)
            train_kwargs = {}
            if result.framework == "pytorch":
                train_kwargs["stop_event"] = stop_event  # 仅 PyTorch 支持批内停止
            result.training_info = algo.train(X_train, y_train, **train_kwargs)
            log(f"训练完成: {json.dumps({k: v for k, v in result.training_info.items() if k != 'lossHistory'}, ensure_ascii=False, default=str)}")

            # 6. 评估（val + test）
            check_stop()
            metrics: dict = {}
            for name, X_e, y_e in (("val", X_val, y_val), ("test", X_test, y_test)):
                try:
                    metrics[name] = algo.evaluate(X_e, y_e) if supervised else algo.evaluate(X_e)
                except Exception as exc:
                    metrics[name] = {"error": str(exc)}
                    log(f"警告: {name} 集评估失败: {exc}")
            result.metrics = metrics
            log(f"评估指标: {json.dumps(metrics, ensure_ascii=False, default=str)}")

            # 7. 保存模型 bundle（本地）
            check_stop()
            if result.framework == "pytorch":
                model_file = os.path.join(bundle_dir, "model.pt")
            elif result.framework == "spark-ml":
                model_file = os.path.join(bundle_dir, "spark_model")
            else:
                model_file = os.path.join(bundle_dir, "model.joblib")
            algo.save(model_file)
            metadata = {
                "algorithm": config.algorithm,
                "framework": result.framework,
                "taskType": result.task_type,
                "featureColumns": result.feature_columns,
                "targetColumn": target,
                "modelFile": os.path.basename(model_file),
                "pipelineFile": "pipeline.joblib" if pipeline is not None else None,
                "params": algo.get_params(),
                "metrics": metrics,
                "trainingInfo": result.training_info,
                "createdAt": datetime.now(timezone.utc).isoformat(),
            }
            with open(os.path.join(bundle_dir, "metadata.json"), "w", encoding="utf-8") as fh:
                json.dump(metadata, fh, ensure_ascii=False, indent=2, default=str)
            with open(os.path.join(bundle_dir, "metrics.json"), "w", encoding="utf-8") as fh:
                json.dump(metrics, fh, ensure_ascii=False, indent=2, default=str)
            log(f"模型 bundle 已保存: {bundle_dir}")

            # 8. MLflow 记录（不可用时降级本地，明确标注）
            check_stop()
            self._log_mlflow(config, result, algo, bundle_dir, metrics, log)

            # 9. MinIO 上传（不可用时保留本地，明确标注）
            check_stop()
            if config.upload_minio:
                if storage.is_available():
                    try:
                        key_prefix = f"ml-models/{os.path.basename(bundle_dir)}"
                        result.minio_uri = storage.upload_directory(bundle_dir, key_prefix)
                        result.storage = "minio"
                        result.model_path = result.minio_uri
                        log(f"模型已上传 MinIO: {result.minio_uri}")
                    except ServiceUnavailableError as exc:
                        log(f"警告: MinIO 上传失败，保留本地模型: {exc}")
                else:
                    log("MinIO 不可用，模型保留本地存储（storage=local）")
            else:
                log("按配置跳过 MinIO 上传（storage=local）")

            result.status = "SUCCESS"
            log("训练任务成功结束")
        except TrainingStoppedError as exc:
            result.status = "STOPPED"
            result.error = str(exc)
            log(f"训练被停止: {exc}")
        except Exception as exc:
            result.status = "FAILED"
            result.error = f"{type(exc).__name__}: {exc}"
            log(f"训练失败: {result.error}")
            log(traceback.format_exc())
        return result

    # ---------- MLflow ----------
    def _log_mlflow(self, config: TrainConfig, result: TrainResult, algo,
                    bundle_dir: str, metrics: dict, log) -> None:
        """MLflow 实验记录与模型注册（失败降级，不影响训练产物）。"""
        manager = self._manager or ExperimentManager()
        if not manager.is_connected():
            log(f"MLflow Tracking 不可用（{manager.tracking_uri}），降级为本地记录，不产生 experiment/run")
            return
        try:
            with manager.start_run(
                experiment_name=config.experiment_name,
                run_name=config.run_name or f"{config.algorithm}-{config.task_id or uuid.uuid4().hex[:8]}",
            ) as run:
                result.run_id = run.info.run_id
                result.experiment_id = run.info.experiment_id
                manager.log_params({
                    "algorithm": config.algorithm,
                    "framework": result.framework,
                    "taskType": result.task_type,
                    **{f"hp_{k}": v for k, v in config.parameters.items()},
                    "featureCount": len(result.feature_columns),
                    "targetColumn": config.target_column or "",
                    "split": json.dumps(config.split, ensure_ascii=False),
                })
                # 展平数值指标（val_/test_ 前缀）
                flat = {}
                for split_name, split_metrics in metrics.items():
                    for k, v in (split_metrics or {}).items():
                        if isinstance(v, (int, float)) and not isinstance(v, bool):
                            flat[f"{split_name}_{k}"] = float(v)
                manager.log_metrics(flat)
                manager.log_artifacts(bundle_dir, artifact_path="model_bundle")
                # flavor 模型记录（供 MLflow pyfunc 加载与注册）
                if result.framework in ("sklearn", "xgboost", "pytorch"):
                    manager.log_model(algo.model, flavor=result.framework, artifact_path="model")
                else:
                    # spark-ml 无 pyfunc flavor：以 artifact 目录记录
                    spark_dir = os.path.join(bundle_dir, "spark_model")
                    if os.path.isdir(spark_dir):
                        manager.log_artifacts(spark_dir, artifact_path="model")
                log(f"MLflow 记录完成: experiment={result.experiment_id} run={result.run_id}")

                # 模型注册（spark-ml 不支持 pyfunc 加载，跳过并说明）
                if config.register_model_name:
                    if result.framework == "spark-ml":
                        log("spark-ml 模型不支持 MLflow pyfunc 注册，跳过注册（模型以 bundle 保存）")
                    else:
                        registry = self._registry or ModelRegistry()
                        reg = registry.register_model(result.run_id, config.register_model_name)
                        result.model_name = reg["name"]
                        result.model_version = f"v{reg['version']}"
                        log(f"模型已注册: {reg['name']} 版本 {reg['version']}")
        except ServiceUnavailableError as exc:
            log(f"警告: MLflow 记录失败，降级为本地记录: {exc}")
        except Exception as exc:
            log(f"警告: MLflow 记录异常，降级为本地记录: {exc}")
