"""MLflow Tracking 封装（规范 5.6）。

能力：Experiment 创建/查询/删除、Run 创建、参数/指标记录、Artifact 保存、
模型记录（sklearn/xgboost/pytorch flavor）、Run 查询。

配置（契约 §4，全部来自环境变量）:
- MLFLOW_TRACKING_URI       Tracking 服务地址（未配置时降级本地 file:./mlruns，真实记录）
- MLFLOW_ARTIFACT_ROOT      Artifact 存储根（s3://mlflow-artifacts/）
- MLFLOW_S3_ENDPOINT_URL    MinIO S3 端点
- AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY / AWS_REGION

外部服务不可用时抛 ServiceUnavailableError（is_connected() 可先探测），禁止假结果。
"""

from __future__ import annotations

import logging
import os
from contextlib import contextmanager

from .. import env
from ..exceptions import ServiceUnavailableError

logger = logging.getLogger(__name__)


def _setup_mlflow_env(tracking_uri: str | None = None) -> str:
    """设置 MLflow 环境变量并返回生效的 tracking uri。"""
    import mlflow

    uri = tracking_uri or env.mlflow_tracking_uri()
    mlflow.set_tracking_uri(uri)
    # S3/MinIO artifact 访问配置（仅 http(s) tracking 或 s3 artifact 时需要）
    os.environ.setdefault("MLFLOW_S3_ENDPOINT_URL", env.mlflow_s3_endpoint_url())
    os.environ.setdefault("AWS_ACCESS_KEY_ID", env.minio_access_key())
    os.environ.setdefault("AWS_SECRET_ACCESS_KEY", env.minio_secret_key())
    os.environ.setdefault("AWS_REGION", env.minio_region())
    return uri


class ExperimentManager:
    """MLflow 实验/运行管理器。"""

    def __init__(self, tracking_uri: str | None = None):
        self.tracking_uri = _setup_mlflow_env(tracking_uri)

    # ---------- 连接 ----------
    def is_connected(self) -> bool:
        """探测 Tracking 是否可用（http 用短超时探测，file 存储恒可用）。"""
        import mlflow

        if self.tracking_uri.startswith("file:") or not self.tracking_uri.startswith("http"):
            return True
        try:
            import httpx

            resp = httpx.get(f"{self.tracking_uri.rstrip('/')}/health", timeout=3.0)
            if resp.status_code < 500:
                return True
        except Exception:
            pass
        try:
            mlflow.search_experiments(max_results=1)
            return True
        except Exception as exc:
            logger.warning("MLflow Tracking 不可用: %s", exc)
            return False

    def _client(self):
        from mlflow.tracking import MlflowClient

        return MlflowClient(tracking_uri=self.tracking_uri)

    # ---------- Experiment ----------
    def create_experiment(self, name: str, artifact_location: str | None = None) -> str:
        """创建实验（已存在则复用），返回 experiment_id。"""
        import mlflow
        from mlflow.utils.mlflow_tags import MLFLOW_EXPERIMENT_NAME

        try:
            existing = mlflow.get_experiment_by_name(name)
            if existing is not None:
                return existing.experiment_id
            return mlflow.create_experiment(
                name, artifact_location=artifact_location or None
            )
        except Exception as exc:
            raise ServiceUnavailableError(f"MLflow 创建实验失败: {name}: {exc}") from exc

    def get_experiment(self, name_or_id: str) -> dict | None:
        """按名称或 ID 查询实验。"""
        import mlflow

        exp = None
        if str(name_or_id).isdigit():
            exp = mlflow.get_experiment(str(name_or_id))
        else:
            exp = mlflow.get_experiment_by_name(name_or_id)
        if exp is None:
            return None
        return {
            "experimentId": exp.experiment_id,
            "name": exp.name,
            "artifactLocation": exp.artifact_location,
            "lifecycleStage": exp.lifecycle_stage,
            "creationTime": exp.creation_time,
        }

    def list_experiments(self) -> list[dict]:
        """列出全部实验。"""
        import mlflow

        try:
            exps = mlflow.search_experiments()
        except Exception as exc:
            raise ServiceUnavailableError(f"MLflow 查询实验失败: {exc}") from exc
        return [
            {
                "experimentId": e.experiment_id,
                "name": e.name,
                "artifactLocation": e.artifact_location,
                "lifecycleStage": e.lifecycle_stage,
            }
            for e in exps
        ]

    def delete_experiment(self, experiment_id: str) -> None:
        """删除实验（逻辑删除，MLflow 标记 deleted）。"""
        try:
            self._client().delete_experiment(experiment_id)
        except Exception as exc:
            raise ServiceUnavailableError(f"MLflow 删除实验失败: {experiment_id}: {exc}") from exc

    # ---------- Run ----------
    @contextmanager
    def start_run(self, experiment_id: str | None = None, experiment_name: str | None = None,
                  run_name: str | None = None, nested: bool = False):
        """开启 Run 的上下文管理器，yield mlflow.ActiveRun。"""
        import mlflow

        if experiment_id is None and experiment_name:
            experiment_id = self.create_experiment(experiment_name)
        try:
            with mlflow.start_run(experiment_id=experiment_id, run_name=run_name, nested=nested) as run:
                yield run
        except ServiceUnavailableError:
            raise
        except Exception as exc:
            raise ServiceUnavailableError(f"MLflow 启动 Run 失败: {exc}") from exc

    def log_params(self, params: dict) -> None:
        """批量记录参数（值转字符串，MLflow 限制）。"""
        import mlflow

        mlflow.log_params({k: str(v) for k, v in params.items()})

    def log_metrics(self, metrics: dict, step: int | None = None) -> None:
        """批量记录指标（仅数值）。"""
        import mlflow

        numeric = {k: float(v) for k, v in metrics.items() if isinstance(v, (int, float)) and v is not None}
        if numeric:
            mlflow.log_metrics(numeric, step=step)

    def log_metric(self, key: str, value: float, step: int | None = None) -> None:
        """记录单个指标（支持 step 曲线）。"""
        import mlflow

        mlflow.log_metric(key, float(value), step=step)

    def log_artifact(self, local_path: str, artifact_path: str | None = None) -> None:
        """保存单个 Artifact 文件。"""
        import mlflow

        mlflow.log_artifact(local_path, artifact_path=artifact_path)

    def log_artifacts(self, local_dir: str, artifact_path: str | None = None) -> None:
        """保存目录 Artifact。"""
        import mlflow

        mlflow.log_artifacts(local_dir, artifact_path=artifact_path)

    def log_text(self, text: str, filename: str) -> None:
        """记录文本 Artifact。"""
        import mlflow

        mlflow.log_text(text, filename)

    def log_model(self, model, flavor: str, artifact_path: str = "model", **kwargs) -> None:
        """按框架 flavor 记录模型（sklearn/xgboost/pytorch）。

        spark-ml 无 pyfunc flavor，调用方应改用 log_artifacts 保存模型目录。
        """
        import mlflow

        if flavor == "sklearn":
            mlflow.sklearn.log_model(model, artifact_path=artifact_path, **kwargs)
        elif flavor == "xgboost":
            mlflow.xgboost.log_model(model, artifact_path=artifact_path, **kwargs)
        elif flavor == "pytorch":
            mlflow.pytorch.log_model(model, artifact_path=artifact_path, **kwargs)
        else:
            raise ValueError(f"不支持的模型 flavor: {flavor}（spark-ml 请用 log_artifacts）")

    def list_runs(self, experiment_id: str, filter_string: str = "", max_results: int = 1000) -> list[dict]:
        """查询实验下 Run 列表（含参数/指标/状态）。"""
        import mlflow

        try:
            runs = mlflow.search_runs(
                experiment_ids=[experiment_id],
                filter_string=filter_string or None,
                max_results=max_results,
            )
        except Exception as exc:
            raise ServiceUnavailableError(f"MLflow 查询 Run 失败: {exc}") from exc
        result = []
        for _, row in runs.iterrows():
            result.append({
                "runId": row.get("run_id"),
                "experimentId": row.get("experiment_id"),
                "status": row.get("status"),
                "startTime": row.get("start_time").isoformat() if row.get("start_time") is not None else None,
                "endTime": row.get("end_time").isoformat() if row.get("end_time") is not None else None,
                "runName": row.get("tags.mlflow.runName"),
                "params": {k[7:]: v for k, v in row.items() if k.startswith("params.")},
                "metrics": {k[8:]: v for k, v in row.items() if k.startswith("metrics.")},
            })
        return result

    def get_run(self, run_id: str) -> dict:
        """查询单个 Run 详情（info/params/metrics/artifact 列表）。"""
        try:
            client = self._client()
            run = client.get_run(run_id)
            artifacts = [f.path for f in client.list_artifacts(run_id)]
        except Exception as exc:
            raise ServiceUnavailableError(f"MLflow 查询 Run 失败: {run_id}: {exc}") from exc
        return {
            "runId": run.info.run_id,
            "experimentId": run.info.experiment_id,
            "status": run.info.status,
            "startTime": run.info.start_time,
            "endTime": run.info.end_time,
            "artifactUri": run.info.artifact_uri,
            "runName": run.data.tags.get("mlflow.runName"),
            "params": dict(run.data.params),
            "metrics": dict(run.data.metrics),
            "artifacts": artifacts,
        }

    def terminate_run(self, run_id: str, status: str = "KILLED") -> None:
        """终止 Run（FINISHED/FAILED/KILLED）。"""
        try:
            self._client().set_terminated(run_id, status=status)
        except Exception as exc:
            logger.warning("MLflow 终止 Run 失败（忽略）: %s %s", run_id, exc)
