"""JWT 认证单元测试（纯标准库，本地必跑）。

覆盖：签发/校验往返、过期、篡改、错误密钥、alg=none 拒绝、缺 sub、
authenticate 无头 40100 / X-User-Id 不一致 40300 / roles 解析。
"""
from __future__ import annotations

import base64
import json
import time
import unittest

from app.core.response import (
    BizError, CODE_FORBIDDEN, CODE_SERVICE_UNAVAILABLE, CODE_UNAUTHORIZED,
)
from app.core.security import authenticate, decode_token, issue_token

SECRET = "unit-test-secret-0123456789abcdef0123456789abcdef"


def _b64url(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


def _make_token(payload: dict, secret: str, alg: str = "HS256") -> str:
    """手工构造 Token（用于异常载荷测试）。"""
    import hashlib
    import hmac

    header = _b64url(json.dumps({"alg": alg, "typ": "JWT"},
                                separators=(",", ":")).encode("utf-8"))
    body = _b64url(json.dumps(payload, separators=(",", ":")).encode("utf-8"))
    signing_input = f"{header}.{body}"
    if alg == "none":
        return f"{signing_input}."
    signature = _b64url(hmac.new(secret.encode("utf-8"),
                                 signing_input.encode("ascii"), hashlib.sha256).digest())
    return f"{signing_input}.{signature}"


class IssueDecodeTest(unittest.TestCase):
    """签发与校验。"""

    def test_roundtrip(self):
        token = issue_token("u1", "alice", ["admin", "analyst"], SECRET)
        payload = decode_token(token, SECRET)
        self.assertEqual(payload["sub"], "u1")
        self.assertEqual(payload["username"], "alice")
        self.assertEqual(payload["roles"], ["admin", "analyst"])
        self.assertGreater(payload["exp"], payload["iat"])
        self.assertIn("jti", payload)

    def test_expired(self):
        token = issue_token("u1", expire_minutes=-1, secret=SECRET)
        with self.assertRaises(BizError) as ctx:
            decode_token(token, SECRET)
        self.assertEqual(ctx.exception.code, CODE_UNAUTHORIZED)

    def test_tampered_signature(self):
        token = issue_token("u1", secret=SECRET)
        tampered = token[:-4] + ("aaaa" if token[-4:] != "aaaa" else "bbbb")
        with self.assertRaises(BizError) as ctx:
            decode_token(tampered, SECRET)
        self.assertEqual(ctx.exception.code, CODE_UNAUTHORIZED)

    def test_tampered_payload(self):
        token = issue_token("u1", secret=SECRET)
        header, _, signature = token.split(".")
        forged_body = _b64url(json.dumps({"sub": "admin", "exp": time.time() + 3600},
                                         separators=(",", ":")).encode("utf-8"))
        with self.assertRaises(BizError) as ctx:
            decode_token(f"{header}.{forged_body}.{signature}", SECRET)
        self.assertEqual(ctx.exception.code, CODE_UNAUTHORIZED)

    def test_wrong_secret(self):
        token = issue_token("u1", secret=SECRET)
        with self.assertRaises(BizError) as ctx:
            decode_token(token, "another-secret-0123456789abcdef0123456789")
        self.assertEqual(ctx.exception.code, CODE_UNAUTHORIZED)

    def test_alg_none_rejected(self):
        token = _make_token({"sub": "u1", "exp": time.time() + 3600}, SECRET, alg="none")
        with self.assertRaises(BizError) as ctx:
            decode_token(token, SECRET)
        self.assertEqual(ctx.exception.code, CODE_UNAUTHORIZED)

    def test_missing_sub(self):
        token = _make_token({"username": "alice", "exp": time.time() + 3600}, SECRET)
        with self.assertRaises(BizError) as ctx:
            decode_token(token, SECRET)
        self.assertEqual(ctx.exception.code, CODE_UNAUTHORIZED)

    def test_malformed_token(self):
        with self.assertRaises(BizError) as ctx:
            decode_token("not-a-jwt", SECRET)
        self.assertEqual(ctx.exception.code, CODE_UNAUTHORIZED)

    def test_secret_not_configured(self):
        with self.assertRaises(BizError) as ctx:
            issue_token("u1", secret="")
        self.assertEqual(ctx.exception.code, CODE_SERVICE_UNAVAILABLE)
        token = issue_token("u1", secret=SECRET)
        with self.assertRaises(BizError) as ctx:
            decode_token(token, "")
        self.assertEqual(ctx.exception.code, CODE_SERVICE_UNAVAILABLE)


class AuthenticateTest(unittest.TestCase):
    """请求头认证。"""

    def setUp(self):
        self.token = issue_token("u1", "alice", ["admin"], SECRET)

    def test_missing_authorization(self):
        with self.assertRaises(BizError) as ctx:
            authenticate({}, SECRET)
        self.assertEqual(ctx.exception.code, CODE_UNAUTHORIZED)

    def test_non_bearer_scheme(self):
        with self.assertRaises(BizError) as ctx:
            authenticate({"Authorization": f"Basic {self.token}"}, SECRET)
        self.assertEqual(ctx.exception.code, CODE_UNAUTHORIZED)

    def test_valid(self):
        user = authenticate({"Authorization": f"Bearer {self.token}"}, SECRET)
        self.assertEqual(user.user_id, "u1")
        self.assertEqual(user.username, "alice")
        self.assertTrue(user.is_admin)

    def test_header_case_insensitive(self):
        user = authenticate({"authorization": f"Bearer {self.token}"}, SECRET)
        self.assertEqual(user.user_id, "u1")

    def test_forwarded_user_mismatch(self):
        with self.assertRaises(BizError) as ctx:
            authenticate({"Authorization": f"Bearer {self.token}",
                          "X-User-Id": "u2"}, SECRET)
        self.assertEqual(ctx.exception.code, CODE_FORBIDDEN)

    def test_forwarded_user_match(self):
        user = authenticate({"Authorization": f"Bearer {self.token}",
                             "X-User-Id": "u1"}, SECRET)
        self.assertEqual(user.user_id, "u1")

    def test_roles_non_list_normalized(self):
        token = _make_token({"sub": "u9", "roles": "admin",
                             "exp": time.time() + 3600}, SECRET)
        user = authenticate({"Authorization": f"Bearer {token}"}, SECRET)
        self.assertEqual(user.roles, [])
        self.assertFalse(user.is_admin)

    def test_username_fallback_header(self):
        token = _make_token({"sub": "u9", "exp": time.time() + 3600}, SECRET)
        user = authenticate({"Authorization": f"Bearer {token}",
                             "X-Username": "bob"}, SECRET)
        self.assertEqual(user.username, "bob")


if __name__ == "__main__":
    unittest.main()