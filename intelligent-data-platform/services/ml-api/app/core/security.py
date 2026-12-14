"""JWT 认证（契约 §6：HS256，与 Java 共享 JWT_SECRET）。

使用标准库 hmac/hashlib/base64 实现 HS256 签发与校验（不引入 PyJWT，
载荷 sub=userId、username、roles，与 jjwt 0.12.5 生成的令牌互通）。
Java→Python 内部调用透传 Authorization 与 X-User-Id/X-Username。
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import time

from fastapi import Request

from .config import settings
from .response import ApiError


def _b64url_encode(raw: bytes) -> str:
    """base64url 编码（去掉填充，JWT 规范）。"""
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


def _b64url_decode(text: str) -> bytes:
    """base64url 解码（补齐填充）。"""
    padding = "=" * (-len(text) % 4)
    return base64.urlsafe_b64decode(text + padding)


def create_token(user_id: int | str, username: str, roles: list[str],
                 expire_minutes: int | None = None) -> str:
    """签发 HS256 JWT（测试与内部调用使用；正式登录由 Java auth 模块负责）。"""
    minutes = expire_minutes if expire_minutes is not None else settings.jwt_expire_minutes
    now = int(time.time())
    header = {"alg": "HS256", "typ": "JWT"}
    payload = {
        "sub": str(user_id),
        "username": username,
        "roles": roles,
        "iat": now,
        "exp": now + minutes * 60,
    }
    signing_input = (
        _b64url_encode(json.dumps(header, separators=(",", ":")).encode("utf-8"))
        + "."
        + _b64url_encode(json.dumps(payload, separators=(",", ":")).encode("utf-8"))
    )
    signature = hmac.new(
        settings.jwt_secret.encode("utf-8"), signing_input.encode("ascii"), hashlib.sha256
    ).digest()
    return signing_input + "." + _b64url_encode(signature)


def decode_token(token: str) -> dict:
    """校验并解析 JWT；非法/过期抛 ApiError(40100)。"""
    try:
        parts = token.split(".")
        if len(parts) != 3:
            raise ValueError("令牌格式非法")
        header = json.loads(_b64url_decode(parts[0]))
        if header.get("alg") != "HS256":
            raise ValueError("仅支持 HS256 算法")
        expected = hmac.new(
            settings.jwt_secret.encode("utf-8"),
            (parts[0] + "." + parts[1]).encode("ascii"),
            hashlib.sha256,
        ).digest()
        if not hmac.compare_digest(expected, _b64url_decode(parts[2])):
            raise ValueError("签名校验失败")
        payload = json.loads(_b64url_decode(parts[1]))
    except ApiError:
        raise
    except Exception as exc:
        raise ApiError(40100, f"令牌无效: {exc}") from exc
    if int(payload.get("exp", 0)) < int(time.time()):
        raise ApiError(40100, "令牌已过期")
    return payload


def authenticate_request(request: Request) -> dict:
    """从 Authorization: Bearer 头解析用户身份，写入 request.state.user。"""
    auth = request.headers.get("Authorization", "")
    if not auth.startswith("Bearer "):
        raise ApiError(40100, "缺少认证令牌（Authorization: Bearer）")
    payload = decode_token(auth[len("Bearer "):].strip())
    user = {
        "id": payload.get("sub", ""),
        "username": payload.get("username", ""),
        "roles": payload.get("roles", []),
    }
    request.state.user = user
    return user


def current_user(request: Request) -> dict:
    """读取当前请求用户（未认证时为空 dict）。"""
    return getattr(request.state, "user", None) or {}


def audit_name(request: Request) -> str:
    """审计用户名：JWT username 优先，其次内部透传头 X-Username。"""
    user = current_user(request)
    return user.get("username") or request.headers.get("X-Username") or "anonymous"