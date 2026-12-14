"""统一响应包装与业务异常（契约 §7.3，与 Java platform-common R/ErrorCode 对齐）。

响应体：{code, message, data, timestamp(毫秒), traceId}
错误码：200 成功；400xx 业务错误；40100 未认证；40300 无权限；
40400 不存在；50300 依赖服务未连接；50000 内部错误。
HTTP 状态码 = code // 100（200 除外）。

本模块仅依赖标准库，可独立单元测试。
"""
from __future__ import annotations

import time
from typing import Any, List, Optional

from app.core.logging import trace_id_var

# 错误码常量（与 Java ErrorCode 枚举一致）
CODE_SUCCESS = 200
CODE_BAD_REQUEST = 40000
CODE_UNAUTHORIZED = 40100
CODE_FORBIDDEN = 40300
CODE_NOT_FOUND = 40400
CODE_SERVICE_UNAVAILABLE = 50300
CODE_INTERNAL_ERROR = 50000

DEFAULT_MESSAGES = {
    CODE_SUCCESS: "success",
    CODE_BAD_REQUEST: "请求参数错误",
    CODE_UNAUTHORIZED: "未认证或认证已过期",
    CODE_FORBIDDEN: "无访问权限",
    CODE_NOT_FOUND: "资源不存在",
    CODE_SERVICE_UNAVAILABLE: "依赖服务未连接",
    CODE_INTERNAL_ERROR: "服务器内部错误",
}


def http_status(code: int) -> int:
    """业务码 → HTTP 状态码（契约：200/400/401/403/404/503/500）。"""
    if code == CODE_SUCCESS:
        return 200
    status = code // 100
    return status if status in (400, 401, 403, 404, 503, 500) else 500


class BizError(Exception):
    """业务异常：携带统一错误码，由全局异常处理器转为统一响应。"""

    def __init__(self, code: int, message: Optional[str] = None,
                 data: Any = None):
        self.code = code
        self.message = message or DEFAULT_MESSAGES.get(code, "未知错误")
        self.data = data
        super().__init__(self.message)


def body(code: int, message: str, data: Any = None,
         trace_id: Optional[str] = None) -> dict:
    """构造统一响应体。trace_id 缺省取当前请求链路上下文。"""
    return {
        "code": code,
        "message": message,
        "data": data,
        "timestamp": int(time.time() * 1000),
        "traceId": trace_id if trace_id is not None else trace_id_var.get(""),
    }


class R:
    """统一响应包装器（对齐 Java R.ok / R.fail）。"""

    @staticmethod
    def ok(data: Any = None, trace_id: Optional[str] = None) -> dict:
        return body(CODE_SUCCESS, DEFAULT_MESSAGES[CODE_SUCCESS], data, trace_id)

    @staticmethod
    def fail(code: int, message: Optional[str] = None,
             data: Any = None, trace_id: Optional[str] = None) -> dict:
        return body(code, message or DEFAULT_MESSAGES.get(code, "未知错误"),
                    data, trace_id)

    @staticmethod
    def page(records: List[Any], total: int, page: int, size: int,
             trace_id: Optional[str] = None) -> dict:
        """分页响应：data = {records, total, page, size}（page 从 1 开始）。"""
        return body(CODE_SUCCESS, DEFAULT_MESSAGES[CODE_SUCCESS],
                    {"records": records, "total": total,
                     "page": page, "size": size}, trace_id)