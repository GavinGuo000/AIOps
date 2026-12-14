"""训练任务业务逻辑：异步训练编排（线程池）+ 状态机 + 日志/指标落库 + 模型自动注册。

状态机：PENDING → RUNNING → SUCCESS/FAILED/STOPPED；
FAILED/STOPPED 可再次 start（attempt 递增，每次启动一条 ml_training_run）。
训练执行委托 ml_platform.training.UnifiedTrainer（真实训练，禁止假结果）。
"""

from __future__ import annotations

import logging
import threading
import traceback
import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ml_platform.algorithms import get_algorithm_meta
from ml_platform.training import TrainConfig, TrainResult, UnifiedTrainer

from ..core.config import settings
from ..core.database import get_session_factory
from ..core.response import ApiError
from ..models.ml import MlDataset, MlFeature, MlModel, MlModelVersion, MlTrainingRun, MlTrainingTask
from . import dataset_service

logger = logging.getLogger(__name__)

# parameters JSON 中的保留键（训练执行选项，非算法超参数，执行前剥离）
OPT_REGISTER_NAME = "registerModelName"
OPT_UPLOAD_MINIO = "uploadMinio"
OPT_EXPERIMENT = "experimentName"


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _utc(dt: datetime | None) -> datetime | None:
    """统一为 UTC aware（sqlite 返回 naive，其存储值即 UTC 字段）。"""
    if dt is None:
        return None
    return dt if dt.tzinfo is not None else dt.replace(tzinfo=timezone.utc)


def get_task(db: Session, task_id: str) -> MlTrainingTask:
    """按业务 taskId（UUID）取任务，不存在抛 40400。"""
    task = db.scalars(
        select(MlTrainingTask).where(MlTrainingTask.task_id == task_id, MlTrainingTask.deleted == 0)
    ).first()
    if task is None:
        raise ApiError(40400, f"训练任务不存在: {task_id}")
    return task


def _latest_run(db: Session, task_pk: int) -> MlTrainingRun | None:
    return db.scalars(
        select(MlTrainingRun)
        .where(MlTrainingRun.task_id == task_pk, MlTrainingRun.deleted == 0)
        .order_by(MlTrainingRun.id.desc())
    ).first()


def _validate_refs(db: Session, algorithm: str, dataset_id: int, feature_id: int | None) -> None:
    """校验算法/数据集/特征引用（算法未知 → 40000，引用缺失 → 40400）。"""
    try:
        get_algorithm_meta(algorithm)
    except KeyError as exc:
        raise ApiError(40000, f"未知算法: {algorithm}") from exc
    dataset_service.get_dataset(db, dataset_id)
    if feature_id is not None:
        feat = db.get(MlFeature, feature_id)
        if feat is None or feat.deleted:
            raise ApiError(40400, f"特征工程不存在: {feature_id}")


def list_tasks(db: Session, page_no: int, size: int, status: str | None = None,
               algorithm: str | None = None, name: str | None = None) -> tuple[list[dict], int]:
    stmt = select(MlTrainingTask).where(MlTrainingTask.deleted == 0)
    if status:
        stmt = stmt.where(MlTrainingTask.status == status)
    if algorithm:
        stmt = stmt.where(MlTrainingTask.algorithm == algorithm)
    if name:
        stmt = stmt.where(MlTrainingTask.task_name.like(f"%{name}%"))
    total = db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    rows = db.scalars(stmt.order_by(MlTrainingTask.id.desc()).offset((page_no - 1) * size).limit(size)).all()
    return [r.to_dict() for r in rows], total


def create_task(db: Session, payload, username: str) -> MlTrainingTask:
    """创建训练任务（PENDING）。执行选项合并进 parameters 保留键。"""
    _validate_refs(db, payload.algorithm, payload.dataset_id, payload.feature_id)
    params = dict(payload.parameters or {})
    if payload.register_model_name:
        params[OPT_REGISTER_NAME] = payload.register_model_name
    params[OPT_UPLOAD_MINIO] = payload.upload_minio
    params[OPT_EXPERIMENT] = payload.experiment_name
    task = MlTrainingTask(
        task_id=uuid.uuid4().hex,
        task_name=payload.task_name,
        algorithm=payload.algorithm,
        dataset_id=payload.dataset_id,
        dataset_version=payload.dataset_version,
        feature_id=payload.feature_id,
        target_column=payload.target_column,
        feature_columns=payload.feature_columns,
        parameters=params,
        split_config=payload.split_config.model_dump(by_alias=False) if payload.split_config else None,
        status="PENDING",
        create_by=username,
        update_by=username,
    )
    db.add(task)
    db.commit()
    db.refresh(task)
    return task


def update_task(db: Session, task_id: str, payload, username: str) -> MlTrainingTask:
    """更新任务配置（RUNNING 中禁止修改）。"""
    task = get_task(db, task_id)
    if task.status == "RUNNING":
        raise ApiError(40000, "训练进行中，禁止修改任务配置")
    data = payload.model_dump(exclude_unset=True, by_alias=False)
    params = dict(task.parameters or {})
    for key in ("register_model_name", "upload_minio", "experiment_name"):
        if key in data:
            value = data.pop(key)
            opt = {"register_model_name": OPT_REGISTER_NAME, "upload_minio": OPT_UPLOAD_MINIO,
                   "experiment_name": OPT_EXPERIMENT}[key]
            if value is not None:
                params[opt] = value
    if "parameters" in data:
        # 用户超参数整体替换，但保留执行选项键
        new_params = dict(data.pop("parameters") or {})
        for opt in (OPT_REGISTER_NAME, OPT_UPLOAD_MINIO, OPT_EXPERIMENT):
            if opt in params:
                new_params[opt] = params[opt]
        params = new_params
    for key, value in data.items():
        setattr(task, key, value)
    task.parameters = params
    task.update_by = username
    db.commit()
    db.refresh(task)
    return task


def delete_task(db: Session, task_id: str, username: str) -> None:
    task = get_task(db, task_id)
    if task.status == "RUNNING":
        raise ApiError(40000, "训练进行中，请先停止再删除")
    task.deleted = 1
    task.update_by = username
    db.commit()


class TrainingService:
    """训练执行器：懒加载线程池 + 每任务停止事件。"""

    def __init__(self):
        self._executor: ThreadPoolExecutor | None = None
        self._stop_events: dict[int, threading.Event] = {}
        self._lock = threading.Lock()

    def _get_executor(self) -> ThreadPoolExecutor:
        with self._lock:
            if self._executor is None:
                self._executor = ThreadPoolExecutor(
                    max_workers=settings.training_workers, thread_name_prefix="ml-train"
                )
            return self._executor

    def start(self, db: Session, task_id: str, username: str) -> MlTrainingTask:
        """启动训练：登记执行记录（attempt+1）→ 提交线程池异步执行。"""
        task = get_task(db, task_id)
        if task.status not in ("PENDING", "FAILED", "STOPPED"):
            raise ApiError(40000, f"当前状态不可启动: {task.status}（仅 PENDING/FAILED/STOPPED）")
        _validate_refs(db, task.algorithm, task.dataset_id, task.feature_id)
        # 提前解析数据来源（版本不存在等配置错误立即失败）
        ds = dataset_service.get_dataset(db, task.dataset_id)
        dataset_service.resolve_source(db, ds, task.dataset_version)

        attempt = (db.scalar(
            select(func.count(MlTrainingRun.id)).where(MlTrainingRun.task_id == task.id)
        ) or 0) + 1
        run = MlTrainingRun(
            task_id=task.id,
            attempt=attempt,
            status="RUNNING",
            params={"algorithm": task.algorithm, "parameters": task.parameters,
                    "splitConfig": task.split_config, "datasetVersion": task.dataset_version},
            start_time=_now(),
            create_by=username,
            update_by=username,
        )
        db.add(run)
        task.status = "RUNNING"
        task.start_time = _now()
        task.end_time = None
        task.error_message = None
        task.update_by = username
        db.commit()
        db.refresh(task)

        stop_event = threading.Event()
        self._stop_events[task.id] = stop_event
        self._get_executor().submit(self._run_training, task.id, run.id, stop_event)
        return task

    def stop(self, db: Session, task_id: str) -> MlTrainingTask:
        """请求停止（仅 RUNNING 有效；训练线程在阶段间/批内响应）。"""
        task = get_task(db, task_id)
        if task.status != "RUNNING":
            raise ApiError(40000, f"仅 RUNNING 状态可停止，当前: {task.status}")
        event = self._stop_events.get(task.id)
        if event is not None:
            event.set()
        return task

    def _build_config(self, db: Session, task: MlTrainingTask) -> TrainConfig:
        """由任务行构建 TrainConfig（剥离执行选项保留键）。"""
        ds = dataset_service.get_dataset(db, task.dataset_id)
        source = dataset_service.resolve_source(db, ds, task.dataset_version)
        params = dict(task.parameters or {})
        register_name = params.pop(OPT_REGISTER_NAME, None)
        upload_minio = bool(params.pop(OPT_UPLOAD_MINIO, True))
        experiment_name = params.pop(OPT_EXPERIMENT, "idap-default")
        feature_pipeline = None
        feature_pipeline_path = None
        if task.feature_id is not None:
            feat = db.get(MlFeature, task.feature_id)
            if feat is not None and not feat.deleted:
                if feat.artifact_path and feat.status == "FITTED":
                    feature_pipeline_path = feat.artifact_path
                else:
                    feature_pipeline = feat.pipeline_config
        return TrainConfig(
            algorithm=task.algorithm,
            dataset_source=source,
            target_column=task.target_column,
            feature_columns=task.feature_columns,
            parameters=params,
            feature_pipeline=feature_pipeline,
            feature_pipeline_path=feature_pipeline_path,
            split=task.split_config or {"train": 0.7, "val": 0.15, "test": 0.15, "seed": 42},
            experiment_name=experiment_name,
            run_name=f"{task.task_name}-{task.task_id[:8]}",
            register_model_name=register_name,
            upload_minio=upload_minio,
            task_id=task.task_id,
        )

    def _run_training(self, task_pk: int, run_pk: int, stop_event: threading.Event) -> None:
        """线程体：独立会话执行训练，日志每 10 行落库，结束更新状态并注册模型。"""
        factory = get_session_factory()
        db = factory()
        try:
            task = db.get(MlTrainingTask, task_pk)
            run = db.get(MlTrainingRun, run_pk)
            if task is None or run is None:
                logger.error("训练线程找不到任务/执行记录: task=%s run=%s", task_pk, run_pk)
                return
            buffer: list[str] = []

            def log_callback(line: str) -> None:
                buffer.append(line)
                if len(buffer) >= 10:
                    run.logs = (run.logs or "") + "\n".join(buffer) + "\n"
                    buffer.clear()
                    db.commit()

            try:
                config = self._build_config(db, task)
                result = UnifiedTrainer().run(config, stop_event=stop_event, log_callback=log_callback)
            except Exception as exc:
                logger.exception("训练执行异常: task=%s", task.task_id)
                result = TrainResult(status="FAILED", error=f"{type(exc).__name__}: {exc}")
                result.logs.append(traceback.format_exc())

            # 日志全文落库（result.logs 为权威全文）
            run.logs = "\n".join(result.logs) + ("\n" if result.logs else "")
            run.status = result.status
            run.metrics = result.metrics
            run.mlflow_run_id = result.run_id
            run.error_message = result.error
            run.end_time = _now()
            run.duration_ms = (
                int((_utc(run.end_time) - _utc(run.start_time)).total_seconds() * 1000)
                if run.start_time else None
            )

            task.status = result.status
            task.end_time = _now()
            task.model_path = result.model_path
            task.experiment_id = result.experiment_id
            task.run_id = result.run_id
            task.metrics = result.metrics
            task.error_message = result.error
            if result.status == "SUCCESS":
                model = self._register_model(db, task, result)
                task.model_id = model.id
            db.commit()
            logger.info("训练结束: task=%s status=%s", task.task_id, result.status)
        except Exception:
            logger.exception("训练结果落库失败: task_pk=%s", task_pk)
            db.rollback()
        finally:
            db.close()
            self._stop_events.pop(task_pk, None)

    def _register_model(self, db: Session, task: MlTrainingTask, result: TrainResult) -> MlModel:
        """训练成功后注册模型与版本（名称去重，版本 v{n} 递增）。"""
        params = dict(task.parameters or {})
        name = params.get(OPT_REGISTER_NAME) or f"{task.algorithm}_{task.task_id[:8]}"
        model = db.scalars(
            select(MlModel).where(MlModel.name == name, MlModel.deleted == 0)
        ).first()
        if model is None:
            model = MlModel(
                name=name,
                description=f"训练任务 {task.task_id} 自动注册",
                algorithm=task.algorithm,
                framework=result.framework,
                task_type=result.task_type,
                status="ACTIVE",
                tags={"taskId": task.task_id},
                create_by=task.update_by or task.create_by,
                update_by=task.update_by or task.create_by,
            )
            db.add(model)
            db.flush()
        count = db.scalar(
            select(func.count(MlModelVersion.id)).where(
                MlModelVersion.model_id == model.id, MlModelVersion.deleted == 0
            )
        ) or 0
        version = f"v{count + 1}"
        clean_params = {k: v for k, v in params.items()
                        if k not in (OPT_REGISTER_NAME, OPT_UPLOAD_MINIO, OPT_EXPERIMENT)}
        mv = MlModelVersion(
            model_id=model.id,
            version=version,
            mlflow_model_name=result.model_name,
            mlflow_model_version=result.model_version,
            mlflow_run_id=result.run_id,
            model_path=result.model_path,
            metrics=result.metrics,
            params=clean_params,
            stage="NONE",
            description=f"训练任务 {task.task_id} 产出（storage={result.storage}）",
            create_by=task.update_by or task.create_by,
            update_by=task.update_by or task.create_by,
        )
        db.add(mv)
        model.latest_version = version
        return model

    def shutdown(self) -> None:
        """服务关闭：停止接收新任务（不等待训练完成）。"""
        with self._lock:
            if self._executor is not None:
                self._executor.shutdown(wait=False)
                self._executor = None


# 模块级单例（main 生命周期与路由共享）
training_service = TrainingService()


def recover_interrupted() -> None:
    """服务启动时恢复：残留 PENDING/RUNNING 任务与 RUNNING 执行记录置 FAILED。"""
    factory = get_session_factory()
    db = factory()
    try:
        tasks = db.scalars(
            select(MlTrainingTask).where(
                MlTrainingTask.status.in_(["PENDING", "RUNNING"]), MlTrainingTask.deleted == 0
            )
        ).all()
        for task in tasks:
            task.status = "FAILED"
            task.error_message = "服务重启，训练中断"
            task.end_time = _now()
        runs = db.scalars(
            select(MlTrainingRun).where(MlTrainingRun.status == "RUNNING", MlTrainingRun.deleted == 0)
        ).all()
        for run in runs:
            run.status = "FAILED"
            run.error_message = "服务重启，训练中断"
            run.end_time = _now()
        db.commit()
        if tasks or runs:
            logger.warning("已恢复中断训练: %s 个任务 / %s 条执行记录置 FAILED", len(tasks), len(runs))
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()


def task_logs(db: Session, task_id: str) -> dict:
    """最近一次执行的日志与状态。"""
    task = get_task(db, task_id)
    run = _latest_run(db, task.id)
    return {
        "taskId": task.task_id,
        "status": task.status,
        "attempt": run.attempt if run else 0,
        "runStatus": run.status if run else None,
        "logs": run.logs if run else "",
    }


def task_metrics(db: Session, task_id: str) -> dict:
    """任务最终指标 + 最近一次执行指标。"""
    task = get_task(db, task_id)
    run = _latest_run(db, task.id)
    return {
        "taskId": task.task_id,
        "status": task.status,
        "metrics": task.metrics,
        "runMetrics": run.metrics if run else None,
        "durationMs": run.duration_ms if run else None,
    }


def task_model(db: Session, task_id: str) -> dict:
    """任务产出的模型（含版本列表）。"""
    task = get_task(db, task_id)
    if task.model_id is None:
        raise ApiError(40400, f"任务尚未产出模型: {task_id}（status={task.status}）")
    model = db.get(MlModel, task.model_id)
    if model is None or model.deleted:
        raise ApiError(40400, f"模型不存在: {task.model_id}")
    versions = db.scalars(
        select(MlModelVersion)
        .where(MlModelVersion.model_id == model.id, MlModelVersion.deleted == 0)
        .order_by(MlModelVersion.id)
    ).all()
    return {"model": model.to_dict(), "versions": [v.to_dict() for v in versions]}