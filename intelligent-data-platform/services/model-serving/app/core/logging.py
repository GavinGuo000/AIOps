"""日志配置（契约 §5：traceId 写入每条日志，异常必须打日志）。"""

from __future__ import annotations

import logging
import sys

from .response import trace_id_var


class TraceFilter(logging.Filter):
    """把当前请求 traceId 注入日志记录（无请求上下文时为 '-'）。"""

    def filter(self, record: logging.LogRecord) -> bool:
        record.trace_id = trace_id_var.get() or "-"
        return True


def setup_logging(level: str = "INFO") -> None:
    """初始化根日志器：stdout 输出 + traceId 字段。"""
    handler = logging.StreamHandler(sys.stdout)
    handler.setFormatter(
        logging.Formatter("%(asctime)s %(levelname)s [%(trace_id)s] %(name)s: %(message)s")
    )
    handler.addFilter(TraceFilter())
    root = logging.getLogger()
    root.setLevel(level.upper())
    root.handlers = [handler]