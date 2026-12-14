"""统一响应包装单元测试（纯标准库，本地必跑）。

覆盖：响应包络字段、毫秒时间戳、traceId 上下文透传、分页结构、
业务码 → HTTP 状态码映射、BizError 默认消息。
"""
from __future__ import annotations

import time
import unittest

from app.core.logging import trace_id_var
from app.core.response import (
    BizError, CODE_BAD_REQUEST, CODE_FORBIDDEN, CODE_INTERNAL_ERROR, CODE_NOT_FOUND,
    CODE_SERVICE_UNAVAILABLE, CODE_SUCCESS, CODE_UNAUTHORIZED, R, http_status,
)


class EnvelopeTest(unittest.TestCase):
    """响应包络。"""

    def test_ok_envelope(self):
        result = R.ok({"a": 1})
        self.assertEqual(set(result.keys()),
                         {"code", "message", "data", "timestamp", "traceId"})
        self.assertEqual(result["code"], CODE_SUCCESS)
        self.assertEqual(result["message"], "success")
        self.assertEqual(result["data"], {"a": 1})

    def test_timestamp_milliseconds(self):
        before = int(time.time() * 1000)
        result = R.ok()
        after = int(time.time() * 1000)
        self.assertIsInstance(result["timestamp"], int)
        self.assertGreaterEqual(result["timestamp"], before)
        self.assertLessEqual(result["timestamp"], after)

    def test_trace_id_from_context(self):
        token = trace_id_var.set("trace-abc-123")
        try:
            self.assertEqual(R.ok()["traceId"], "trace-abc-123")
            self.assertEqual(R.fail(CODE_NOT_FOUND)["traceId"], "trace-abc-123")
        finally:
            trace_id_var.reset(token)

    def test_explicit_trace_id_overrides(self):
        token = trace_id_var.set("context-trace")
        try:
            self.assertEqual(R.ok(trace_id="explicit-trace")["traceId"], "explicit-trace")
        finally:
            trace_id_var.reset(token)

    def test_fail_default_message(self):
        self.assertEqual(R.fail(CODE_NOT_FOUND)["message"], "资源不存在")
        self.assertEqual(R.fail(CODE_UNAUTHORIZED)["message"], "未认证或认证已过期")
        self.assertEqual(R.fail(CODE_BAD_REQUEST, "自定义错误")["message"], "自定义错误")

    def test_page_structure(self):
        result = R.page([{"id": 1}, {"id": 2}], total=2, page=1, size=20)
        self.assertEqual(result["code"], CODE_SUCCESS)
        self.assertEqual(result["data"],
                         {"records": [{"id": 1}, {"id": 2}], "total": 2,
                          "page": 1, "size": 20})


class HttpStatusTest(unittest.TestCase):
    """业务码 → HTTP 状态码（契约：code//100，200 除外）。"""

    def test_mapping(self):
        cases = {
            CODE_SUCCESS: 200,
            CODE_BAD_REQUEST: 400,
            CODE_UNAUTHORIZED: 401,
            CODE_FORBIDDEN: 403,
            CODE_NOT_FOUND: 404,
            CODE_SERVICE_UNAVAILABLE: 503,
            CODE_INTERNAL_ERROR: 500,
        }
        for code, expected in cases.items():
            self.assertEqual(http_status(code), expected, f"code={code}")

    def test_unknown_code_falls_back_500(self):
        self.assertEqual(http_status(99999), 500)


class BizErrorTest(unittest.TestCase):
    """业务异常。"""

    def test_default_message(self):
        exc = BizError(CODE_NOT_FOUND)
        self.assertEqual(exc.code, CODE_NOT_FOUND)
        self.assertEqual(exc.message, "资源不存在")
        self.assertIsNone(exc.data)

    def test_custom_message_and_data(self):
        exc = BizError(CODE_BAD_REQUEST, "参数非法", {"field": "name"})
        self.assertEqual(exc.message, "参数非法")
        self.assertEqual(exc.data, {"field": "name"})
        self.assertEqual(str(exc), "参数非法")


if __name__ == "__main__":
    unittest.main()