"""Prometheus 指标（契约 §2：prometheus-client 0.20.0，/metrics 暴露）。"""

from __future__ import annotations

from prometheus_client import Counter, Histogram, make_asgi_app

from .config import settings

# HTTP 请求计数（service 标签区分 ml-api / model-serving）
REQUEST_COUNT = Counter(
    "idap_http_requests_total",
    "HTTP 请求总数",
    ["service", "method", "path", "status"],
)

# HTTP 请求耗时分布
REQUEST_LATENCY = Histogram(
    "idap_http_request_duration_seconds",
    "HTTP 请求耗时（秒）",
    ["service", "path"],
)


def make_metrics_app():
    """构建 /metrics ASGI 子应用（挂载到主应用）。"""
    return make_asgi_app()


def observe_request(method: str, path: str, status: int, duration_seconds: float) -> None:
    """记录一次请求的计数与耗时。"""
    REQUEST_COUNT.labels(settings.service_name, method, path, str(status)).inc()
    REQUEST_LATENCY.labels(settings.service_name, path).observe(duration_seconds)