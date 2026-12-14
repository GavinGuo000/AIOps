"""监控子模块测试：推理日志统计、PSI/KS 漂移检测。"""

from __future__ import annotations

import numpy as np
import pandas as pd

from ml_platform.monitoring import detect_drift, ks_statistic, psi, summarize_inference_logs


def test_psi_identical_near_zero():
    rng = np.random.default_rng(1)
    sample = rng.normal(0, 1, 500)
    assert psi(sample, sample) < 0.01


def test_psi_shifted_large():
    rng = np.random.default_rng(2)
    ref = rng.normal(0, 1, 500)
    cur = rng.normal(5, 1, 500)  # 明显分布偏移
    assert psi(ref, cur) > 0.2


def test_ks_statistic():
    a = np.arange(100, dtype=float)
    assert ks_statistic(a, a) == 0.0
    assert ks_statistic(a, a + 1000) > 0.9


def test_detect_drift():
    rng = np.random.default_rng(3)
    reference = pd.DataFrame({"v": rng.normal(0, 1, 300), "cat": rng.choice(["a", "b"], 300)})
    current = pd.DataFrame({"v": rng.normal(6, 1, 300), "cat": rng.choice(["a", "b"], 300)})
    result = detect_drift(reference, current)
    assert result["drifted"] is True
    assert "v" in result["driftedColumns"]
    assert result["columns"]["v"]["psi"] > 0.2
    assert result["columns"]["cat"]["type"] == "categorical"
    assert result["columns"]["cat"]["ks"] is None


def test_detect_drift_stable():
    rng = np.random.default_rng(4)
    reference = pd.DataFrame({"v": rng.normal(0, 1, 400)})
    current = pd.DataFrame({"v": rng.normal(0, 1, 400)})
    result = detect_drift(reference, current)
    assert result["drifted"] is False


def test_summarize_empty():
    result = summarize_inference_logs([])
    assert result["empty"] is True
    assert result["total"] == 0
    assert result["latency"] is None


def test_summarize_records():
    records = [
        {"model_name": "m1", "status": "SUCCESS", "latency_ms": 10, "create_time": "2026-01-01T00:00:00"},
        {"model_name": "m1", "status": "SUCCESS", "latency_ms": 20, "create_time": "2026-01-01T00:01:00"},
        {"model_name": "m2", "status": "FAILED", "latency_ms": 30, "create_time": "2026-01-01T00:02:00"},
    ]
    result = summarize_inference_logs(records)
    assert result["total"] == 3
    assert result["success"] == 2
    assert result["failed"] == 1
    assert result["errorRate"] == round(1 / 3, 6)
    assert result["latency"]["avg"] == 20.0
    assert result["latency"]["max"] == 30.0
    assert result["byModel"]["m1"]["total"] == 2
    assert result["byModel"]["m2"]["failed"] == 1
    assert result["timeRange"]["from"] == "2026-01-01T00:00:00"