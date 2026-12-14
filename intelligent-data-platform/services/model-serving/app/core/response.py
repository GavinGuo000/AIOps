"""统一响应与错误码（契约 §5，与 Java R<T> 完全一致）。

响应结构: {code, message, data, timestamp(毫秒), traceId}
错误码:   200 成功 / 40000 参数或业务错误 / 40100 未认证 / 40300 无权限
          40400 不存在 / 50300 依赖服务未连接 / 50000 内部错误
HTTP 状态码与 code 对应: 200/400/401/403/404/503/500。
"""

from __future__ import annotations

import time
from contextvars import ContextVar
from typing import Any

# 当前请求的 traceId（中间件写入，日志 Filter 与响应体读取）
trace_id_var: ContextVar[str] = ContextVar("trace_id", default="")

# 业务码 → HTTP 状态码
CODE_HTTP: dict[int, int] = {
    200: 200,
    40000: 400,
    40100: 401,
    40300: 403,
    40400: 404,
    50300: 503,
    50000: 500,
}


def now_ms() -> int:
    """当前毫秒时间戳（契约 timestamp 字段）。"""
    return int(time.time() * 1000)


def success(data: Any = None, message: str = "success") -> dict:
    """成功响应体。"""
    return {
        "code": 200,
        "message": message,
        "data": data,
        "timestamp": now_ms(),
        "traceId": trace_id_var.get(),
    }


def fail(code: int, message: str, data: Any = None) -> dict:
    """失败响应体。"""
    return {
        "code": code,
        "message": message,
        "data": data,
        "timestamp": now_ms(),
        "traceId": trace_id_var.get(),
    }


def page(records: list, total: int, page_no: int, size: int) -> dict:
    """分页 data 结构（契约 §5：records/total/page/size）。"""
    return {"records": records, "total": total, "page": page_no, "size": size}


class ApiError(Exception):
    """业务异常（携带错误码，由全局异常处理器转换为统一响应）。"""

    def __init__(self, code: int, message: str, data: Any = None):
        super().__init__(message)
        self.code = code
        self.message = message
        self.data = data

    @property
    def http_status(self) -> int:
        return CODE_HTTP.get(self.code, 500)