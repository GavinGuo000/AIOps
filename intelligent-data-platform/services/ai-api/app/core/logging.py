"""日志与链路上下文（契约：traceId 贯穿日志/响应头/执行日志）。

- trace_id_var / user_id_var：请求级上下文（contextvars，异步安全）；
- resolve_trace_id：优先透传上游合法 X-Trace-Id（与 Java TraceIdFilter 同规则）；
- TraceFilter：把 traceId/userId 注入每条日志记录。
"""
from __future__ import annotations

import logging
import re
import uuid
from contextvars import ContextVar
from typing import Optional

# 请求链路上下文（中间件/依赖注入写入，请求结束清理）
trace_id_var: ContextVar[str] = ContextVar("trace_id", default="")
user_id_var: ContextVar[str] = ContextVar("user_id", default="")

_TRACE_ID_RE = re.compile(r"^[A-Za-z0-9\-]+$")
_MAX_TRACE_ID_LENGTH = 64

LOG_FORMAT = ("%(asctime)s %(levelname)s [trace=%(trace_id)s user=%(user_id)s] "
              "%(name)s - %(message)s")


def resolve_trace_id(incoming: Optional[str]) -> str:
    """复用上游合法 traceId，否则生成 UUID（去连字符，与 Java 侧一致）。"""
    if (incoming and len(incoming) <= _MAX_TRACE_ID_LENGTH
            and _TRACE_ID_RE.match(incoming)):
        return incoming
    return uuid.uuid4().hex


class TraceFilter(logging.Filter):
    """把链路上下文注入日志记录（供 %(trace_id)s / %(user_id)s 输出）。"""

    def filter(self, record: logging.LogRecord) -> bool:
        record.trace_id = trace_id_var.get("") or "-"
        record.user_id = user_id_var.get("") or "-"
        return True


def setup_logging(level: str = "INFO") -> None:
    """初始化根日志（幂等：重复调用只更新级别与过滤器）。"""
    root = logging.getLogger()
    root.setLevel(getattr(logging, level.upper(), logging.INFO))
    if not root.handlers:
        handler = logging.StreamHandler()
        handler.setFormatter(logging.Formatter(LOG_FORMAT))
        root.addHandler(handler)
    for handler in root.handlers:
        if not any(isinstance(f, TraceFilter) for f in handler.filters):
            handler.addFilter(TraceFilter())