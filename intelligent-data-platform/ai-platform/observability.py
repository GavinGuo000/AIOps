"""执行记录与 Langfuse 可选集成。

- 配置了 LANGFUSE_HOST/PUBLIC_KEY/SECRET_KEY 时，通过 Langfuse Ingestion API
  （POST /api/public/ingestion，Basic Auth）上报 trace + generation；
- 未配置或上报失败时降级为本地记录：local_sink（ai-api 写 ai_execution_log）
  + 结构化日志。禁止吞异常：失败必须打日志。
"""
from __future__ import annotations

import json
import logging
import os
import uuid
from dataclasses import asdict, dataclass, field
from datetime import datetime, timezone
from typing import Callable, Optional

import httpx

logger = logging.getLogger(__name__)


@dataclass
class ExecutionRecord:
    """一次 LLM/RAG/Agent/问数执行记录。"""

    trace_id: str = ""
    user_id: str = ""
    scene: str = "chat"            # chat | rag | agent | ask_data | embedding | model_test
    agent_code: str = ""
    model_name: str = ""
    input_text: str = ""
    output_text: str = ""
    sql_text: str = ""
    prompt_tokens: int = 0
    completion_tokens: int = 0
    total_tokens: int = 0
    latency_ms: int = 0
    status: str = "SUCCESS"        # SUCCESS | FAILED
    error_msg: str = ""
    extra: dict = field(default_factory=dict)


class ExecutionRecorder:
    """执行记录器：本地 sink 必走，Langfuse 可选。"""

    def __init__(self, local_sink: Optional[Callable[[dict], None]] = None,
                 langfuse_host: Optional[str] = None,
                 langfuse_public_key: Optional[str] = None,
                 langfuse_secret_key: Optional[str] = None,
                 client: Optional[httpx.Client] = None):
        self.local_sink = local_sink
        self.langfuse_host = (langfuse_host if langfuse_host is not None
                              else os.environ.get("LANGFUSE_HOST", "")).rstrip("/")
        self.langfuse_public_key = (langfuse_public_key if langfuse_public_key is not None
                                    else os.environ.get("LANGFUSE_PUBLIC_KEY", ""))
        self.langfuse_secret_key = (langfuse_secret_key if langfuse_secret_key is not None
                                    else os.environ.get("LANGFUSE_SECRET_KEY", ""))
        self._client = client or httpx.Client(timeout=10)

    @property
    def langfuse_enabled(self) -> bool:
        return bool(self.langfuse_host and self.langfuse_public_key and self.langfuse_secret_key)

    def record(self, record: ExecutionRecord) -> None:
        """记录一次执行。本地 sink 失败打日志不中断业务；Langfuse 失败降级。"""
        data = asdict(record)
        if not data["trace_id"]:
            data["trace_id"] = uuid.uuid4().hex
        # 1. 本地记录（ai_execution_log）
        if self.local_sink is not None:
            try:
                self.local_sink(data)
            except Exception:
                logger.exception("本地执行日志写入失败: trace_id=%s", data["trace_id"])
        else:
            logger.info("execution_log(local): %s", json.dumps(data, ensure_ascii=False, default=str))
        # 2. Langfuse（可选）
        if self.langfuse_enabled:
            try:
                self._send_langfuse(data)
            except Exception:
                logger.exception("Langfuse 上报失败，已降级本地日志: trace_id=%s", data["trace_id"])

    def _send_langfuse(self, data: dict) -> None:
        now = datetime.now(timezone.utc).isoformat()
        trace_id = data["trace_id"]
        batch = [
            {
                "id": uuid.uuid4().hex, "type": "trace-create", "timestamp": now,
                "body": {
                    "id": trace_id, "name": data["scene"],
                    "userId": data["user_id"] or None,
                    "input": data["input_text"], "output": data["output_text"],
                    "metadata": {
                        "agent_code": data["agent_code"], "sql": data["sql_text"],
                        "latency_ms": data["latency_ms"], "status": data["status"],
                        **data["extra"],
                    },
                },
            },
            {
                "id": uuid.uuid4().hex, "type": "generation-create", "timestamp": now,
                "body": {
                    "id": uuid.uuid4().hex, "traceId": trace_id,
                    "name": data["scene"], "model": data["model_name"] or None,
                    "input": data["input_text"], "output": data["output_text"],
                    "usage": {
                        "input": data["prompt_tokens"],
                        "output": data["completion_tokens"],
                        "total": data["total_tokens"],
                    },
                    "metadata": {"latency_ms": data["latency_ms"],
                                 "error": data["error_msg"] or None},
                },
            },
        ]
        resp = self._client.post(
            f"{self.langfuse_host}/api/public/ingestion",
            json={"batch": batch},
            auth=(self.langfuse_public_key, self.langfuse_secret_key),
        )
        if resp.status_code not in (200, 207):
            raise RuntimeError(f"Langfuse ingestion 返回 {resp.status_code}: {resp.text[:200]}")

    def close(self) -> None:
        self._client.close()
