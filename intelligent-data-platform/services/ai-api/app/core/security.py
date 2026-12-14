"""JWT 认证（HS256，与 Java 后端共享 JWT_SECRET）。

版本矩阵未包含 PyJWT，这里用标准库 hmac/hashlib/base64 实现 HS256 校验，
载荷与 Java JwtUtil 完全对齐：sub=userId、username、roles、jti、iat/exp。

身份传递规则（契约：用户身份用于审计与脱敏）：
- user_id 一律取 JWT sub，不信任请求头单独声明的身份；
- 上游网关透传 X-User-Id 时，必须与 sub 一致，否则 40300；
- X-Username 仅作审计展示兜底，权限判定以 JWT roles 为准。

本模块仅依赖标准库，可独立单元测试。
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import json
import time
import uuid
from dataclasses import dataclass, field
from typing import List, Mapping, Optional

from app.core.response import BizError, CODE_FORBIDDEN, CODE_SERVICE_UNAVAILABLE, CODE_UNAUTHORIZED


@dataclass
class CurrentUser:
    """当前认证用户（审计与脱敏的身份依据）。"""

    user_id: str
    username: str = ""
    roles: List[str] = field(default_factory=list)

    @property
    def is_admin(self) -> bool:
        return "admin" in self.roles


def _b64url_decode(segment: str) -> bytes:
    """base64url 解码（补齐 padding）。"""
    padding = "=" * (-len(segment) % 4)
    return base64.urlsafe_b64decode(segment + padding)


def _b64url_encode(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


def _sign(signing_input: str, secret: str) -> str:
    digest = hmac.new(secret.encode("utf-8"), signing_input.encode("ascii"),
                      hashlib.sha256).digest()
    return _b64url_encode(digest)


def issue_token(user_id: str, username: str = "", roles: Optional[List[str]] = None,
                secret: str = "", expire_minutes: int = 720,
                extra_claims: Optional[dict] = None) -> str:
    """签发 HS256 Token（开发联调/测试用；生产由 Java 认证服务签发）。"""
    if not secret:
        raise BizError(CODE_SERVICE_UNAVAILABLE, "JWT_SECRET 未配置，无法签发 Token")
    now = int(time.time())
    payload = {
        "sub": str(user_id),
        "username": username,
        "roles": list(roles or []),
        "jti": uuid.uuid4().hex,
        "iat": now,
        "exp": now + expire_minutes * 60,
    }
    payload.update(extra_claims or {})
    header = _b64url_encode(json.dumps({"alg": "HS256", "typ": "JWT"},
                                       separators=(",", ":")).encode("utf-8"))
    body = _b64url_encode(json.dumps(payload, separators=(",", ":"),
                                     ensure_ascii=False).encode("utf-8"))
    signing_input = f"{header}.{body}"
    return f"{signing_input}.{_sign(signing_input, secret)}"


def decode_token(token: str, secret: str) -> dict:
    """校验签名与有效期，返回载荷。任何失败统一 40100（不泄露细节）。"""
    if not secret:
        raise BizError(CODE_SERVICE_UNAVAILABLE, "JWT_SECRET 未配置，无法认证")
    parts = token.split(".")
    if len(parts) != 3:
        raise BizError(CODE_UNAUTHORIZED, "Token 格式非法")
    header_b64, payload_b64, signature = parts
    try:
        header = json.loads(_b64url_decode(header_b64))
    except (ValueError, TypeError):
        raise BizError(CODE_UNAUTHORIZED, "Token 头部非法")
    # 仅接受 HS256，拒绝 alg=none / 非对称算法替换攻击
    if not isinstance(header, dict) or header.get("alg") != "HS256":
        raise BizError(CODE_UNAUTHORIZED, "不支持的签名算法")
    expected = _sign(f"{header_b64}.{payload_b64}", secret)
    if not hmac.compare_digest(expected, signature):
        raise BizError(CODE_UNAUTHORIZED, "Token 签名校验失败")
    try:
        payload = json.loads(_b64url_decode(payload_b64))
    except (ValueError, TypeError):
        raise BizError(CODE_UNAUTHORIZED, "Token 载荷非法")
    if not isinstance(payload, dict):
        raise BizError(CODE_UNAUTHORIZED, "Token 载荷非法")
    exp = payload.get("exp")
    if exp is not None:
        try:
            if time.time() >= float(exp):
                raise BizError(CODE_UNAUTHORIZED, "认证已过期")
        except (TypeError, ValueError):
            raise BizError(CODE_UNAUTHORIZED, "Token 有效期非法")
    sub = payload.get("sub")
    if sub is None or str(sub) == "":
        raise BizError(CODE_UNAUTHORIZED, "Token 缺少用户标识")
    return payload


def authenticate(headers: Mapping[str, str], secret: str) -> CurrentUser:
    """从请求头认证当前用户。

    headers 键不区分大小写（Starlette Headers 本身大小写不敏感）。
    失败抛 BizError：40100 未认证 / 40300 身份不一致 / 50300 未配置密钥。
    """
    normalized = {str(k).lower(): str(v) for k, v in headers.items()}
    authorization = normalized.get("authorization", "")
    if not authorization.startswith("Bearer "):
        raise BizError(CODE_UNAUTHORIZED, "缺少 Bearer Token")
    token = authorization[len("Bearer "):].strip()
    if not token:
        raise BizError(CODE_UNAUTHORIZED, "缺少 Bearer Token")
    payload = decode_token(token, secret)
    user_id = str(payload["sub"])
    # 网关透传身份必须与 Token 一致，防止伪造 X-User-Id 越权
    forwarded_user = normalized.get("x-user-id", "")
    if forwarded_user and forwarded_user != user_id:
        raise BizError(CODE_FORBIDDEN, "X-User-Id 与 Token 身份不一致")
    roles = payload.get("roles") or []
    if not isinstance(roles, list):
        roles = []
    username = str(payload.get("username") or normalized.get("x-username", ""))
    return CurrentUser(user_id=user_id, username=username,
                       roles=[str(r) for r in roles])