"""执行记录与 Langfuse 可选集成测试（MockTransport，无外部服务）。"""
from __future__ import annotations

import json

import httpx

from observability import ExecutionRecord, ExecutionRecorder


def _record():
    return ExecutionRecord(trace_id="t-1", user_id="1", scene="rag",
                           model_name="m", input_text="q", output_text="a",
                           prompt_tokens=1, completion_tokens=2, total_tokens=3,
                           latency_ms=10)


def test_local_sink_always_called():
    records = []
    recorder = ExecutionRecorder(local_sink=records.append)
    assert recorder.langfuse_enabled is False
    recorder.record(_record())
    assert records[0]["trace_id"] == "t-1" and records[0]["scene"] == "rag"


def test_langfuse_ingestion_when_configured():
    captured = {}

    def handler(request):
        captured["auth"] = request.headers.get("Authorization")
        captured["body"] = json.loads(request.content)
        return httpx.Response(200, json={"successes": [], "errors": []})

    records = []
    recorder = ExecutionRecorder(
        local_sink=records.append,
        langfuse_host="http://langfuse:3000",
        langfuse_public_key="pk", langfuse_secret_key="sk",
        client=httpx.Client(transport=httpx.MockTransport(handler)))
    assert recorder.langfuse_enabled is True
    recorder.record(_record())
    assert records  # 本地记录不丢
    types = [e["type"] for e in captured["body"]["batch"]]
    assert "trace-create" in types and "generation-create" in types
    assert captured["auth"].startswith("Basic ")


def test_langfuse_failure_degrades_to_local():
    def handler(request):
        raise httpx.ConnectError("refused", request=request)

    records = []
    recorder = ExecutionRecorder(
        local_sink=records.append,
        langfuse_host="http://langfuse:3000",
        langfuse_public_key="pk", langfuse_secret_key="sk",
        client=httpx.Client(transport=httpx.MockTransport(handler)))
    recorder.record(_record())  # 不抛异常
    assert len(records) == 1


def test_sink_failure_does_not_break_business():
    def bad_sink(data):
        raise RuntimeError("db down")

    recorder = ExecutionRecorder(local_sink=bad_sink)
    recorder.record(_record())  # 不抛异常
