"""推理统计：基于 ml_inference_log 记录聚合（真实数据，无记录时返回零值并标注）。

输入记录字段兼容 snake_case 与 camelCase（latency_ms/latencyMs、model_name/modelName、
status、create_time/createTime）。
"""

from __future__ import annotations

import numpy as np


def _get(record: dict, *keys, default=None):
    for key in keys:
        if key in record and record[key] is not None:
            return record[key]
    return default


def summarize_inference_logs(records: list[dict]) -> dict:
    """聚合推理日志。

    输出:
    {
      "total", "success", "failed", "errorRate",
      "latency": {"avg","p50","p95","p99","max"} | None,
      "byModel": {model: {"total","failed","avgLatencyMs"}},
      "timeRange": {"from","to"} | None,
      "empty": bool
    }
    """
    total = len(records)
    if total == 0:
        return {
            "total": 0, "success": 0, "failed": 0, "errorRate": 0.0,
            "latency": None, "byModel": {}, "timeRange": None, "empty": True,
        }
    success = sum(1 for r in records if str(_get(r, "status", default="SUCCESS")).upper() == "SUCCESS")
    failed = total - success
    latencies = [float(_get(r, "latency_ms", "latencyMs", default=0) or 0) for r in records]
    lat_arr = np.asarray(latencies, dtype=float)
    latency = {
        "avg": round(float(lat_arr.mean()), 3),
        "p50": round(float(np.percentile(lat_arr, 50)), 3),
        "p95": round(float(np.percentile(lat_arr, 95)), 3),
        "p99": round(float(np.percentile(lat_arr, 99)), 3),
        "max": round(float(lat_arr.max()), 3),
    }
    by_model: dict = {}
    for r in records:
        model = str(_get(r, "model_name", "modelName", default="unknown"))
        entry = by_model.setdefault(model, {"total": 0, "failed": 0, "latencies": []})
        entry["total"] += 1
        if str(_get(r, "status", default="SUCCESS")).upper() != "SUCCESS":
            entry["failed"] += 1
        entry["latencies"].append(float(_get(r, "latency_ms", "latencyMs", default=0) or 0))
    for model, entry in by_model.items():
        lats = entry.pop("latencies")
        entry["avgLatencyMs"] = round(float(np.mean(lats)), 3) if lats else 0.0

    times = [str(_get(r, "create_time", "createTime")) for r in records
             if _get(r, "create_time", "createTime") is not None]
    time_range = {"from": min(times), "to": max(times)} if times else None
    return {
        "total": total,
        "success": success,
        "failed": failed,
        "errorRate": round(failed / total, 6),
        "latency": latency,
        "byModel": by_model,
        "timeRange": time_range,
        "empty": False,
    }
