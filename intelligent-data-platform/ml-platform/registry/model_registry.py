"""MLflow Model Registry 封装（规范 5.6：模型注册/版本查询/模型加载）。

模型 URI 约定:
- runs:/{run_id}/{artifact_path}   注册来源
- models:/{name}/{version}         按版本加载
- models:/{name}/{stage}           按阶段加载（Staging/Production）
"""

from __future__ import annotations

import logging

from ..exceptions import ServiceUnavailableError
from ..experiments.mlflow_client import _setup_mlflow_env

logger = logging.getLogger(__name__)


class ModelRegistry:
    """模型注册表管理器。"""

    def __init__(self, tracking_uri: str | None = None):
        self.tracking_uri = _setup_mlflow_env(tracking_uri)

    def _client(self):
        from mlflow.tracking import MlflowClient

        return MlflowClient(tracking_uri=self.tracking_uri)

    # ---------- 注册 ----------
    def register_model(self, run_id: str, name: str, artifact_path: str = "model",
                       tags: dict | None = None) -> dict:
        """把 Run 中的模型注册为 Registered Model 新版本。

        返回: {"name","version","source","runId","status"}
        """
        import mlflow

        try:
            mv = mlflow.register_model(f"runs:/{run_id}/{artifact_path}", name)
            if tags:
                client = self._client()
                for k, v in tags.items():
                    client.set_model_version_tag(name, mv.version, k, str(v))
        except Exception as exc:
            raise ServiceUnavailableError(f"MLflow 模型注册失败: {name}: {exc}") from exc
        return {
            "name": mv.name,
            "version": str(mv.version),
            "source": mv.source,
            "runId": mv.run_id,
            "status": mv.status,
        }

    # ---------- 查询 ----------
    def list_registered_models(self) -> list[dict]:
        """列出全部注册模型。"""
        try:
            models = self._client().search_registered_models()
        except Exception as exc:
            raise ServiceUnavailableError(f"MLflow 查询注册模型失败: {exc}") from exc
        return [
            {
                "name": m.name,
                "creationTimestamp": m.creation_timestamp,
                "lastUpdatedTimestamp": m.last_updated_timestamp,
                "latestVersions": [
                    {"version": str(v.version), "stage": v.current_stage, "status": v.status}
                    for v in (m.latest_versions or [])
                ],
            }
            for m in models
        ]

    def list_versions(self, name: str) -> list[dict]:
        """查询模型全部版本。"""
        try:
            versions = self._client().search_model_versions(f"name='{name}'")
        except Exception as exc:
            raise ServiceUnavailableError(f"MLflow 查询模型版本失败: {name}: {exc}") from exc
        return [self._version_dict(v) for v in versions]

    def get_version(self, name: str, version: str) -> dict:
        """查询指定版本。"""
        try:
            mv = self._client().get_model_version(name, str(version))
        except Exception as exc:
            raise ServiceUnavailableError(f"MLflow 查询模型版本失败: {name}/{version}: {exc}") from exc
        return self._version_dict(mv)

    @staticmethod
    def _version_dict(mv) -> dict:
        return {
            "name": mv.name,
            "version": str(mv.version),
            "stage": mv.current_stage,
            "status": mv.status,
            "source": mv.source,
            "runId": mv.run_id,
            "creationTimestamp": mv.creation_timestamp,
            "description": mv.description,
        }

    # ---------- 阶段管理 ----------
    def set_stage(self, name: str, version: str, stage: str) -> dict:
        """切换版本阶段：None/Staging/Production/Archived。"""
        if stage not in ("None", "Staging", "Production", "Archived"):
            raise ValueError(f"非法阶段: {stage}")
        try:
            mv = self._client().transition_model_version_stage(name, str(version), stage)
        except Exception as exc:
            raise ServiceUnavailableError(f"MLflow 阶段切换失败: {name}/{version}: {exc}") from exc
        return self._version_dict(mv)

    def delete_version(self, name: str, version: str) -> None:
        """删除模型版本。"""
        try:
            self._client().delete_model_version(name, str(version))
        except Exception as exc:
            raise ServiceUnavailableError(f"MLflow 删除模型版本失败: {name}/{version}: {exc}") from exc

    # ---------- 加载 ----------
    def get_model_uri(self, name: str, version: str | None = None, stage: str | None = None) -> str:
        """构造模型加载 URI（版本优先于阶段）。"""
        if version:
            return f"models:/{name}/{version}"
        if stage:
            return f"models:/{name}/{stage}"
        versions = self.list_versions(name)
        if not versions:
            raise ServiceUnavailableError(f"模型无可用版本: {name}")
        latest = max(versions, key=lambda v: int(v["version"]))
        return f"models:/{name}/{latest['version']}"

    def load_model(self, name: str, version: str | None = None, stage: str | None = None):
        """加载 pyfunc 模型（返回 mlflow.pyfunc.PyFuncModel）。"""
        import mlflow

        uri = self.get_model_uri(name, version=version, stage=stage)
        try:
            return mlflow.pyfunc.load_model(uri)
        except Exception as exc:
            raise ServiceUnavailableError(f"MLflow 模型加载失败: {uri}: {exc}") from exc

    def download_artifacts(self, run_id: str, artifact_path: str, dst_path: str | None = None) -> str:
        """下载 Run Artifact 到本地（返回本地路径）。"""
        import mlflow

        try:
            return mlflow.artifacts.download_artifacts(
                run_id=run_id, artifact_path=artifact_path, dst_path=dst_path
            )
        except Exception as exc:
            raise ServiceUnavailableError(f"MLflow Artifact 下载失败: {run_id}/{artifact_path}: {exc}") from exc
