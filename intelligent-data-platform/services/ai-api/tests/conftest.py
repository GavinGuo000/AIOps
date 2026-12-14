"""pytest 公共夹具：注入测试环境变量（不连接任何外部服务）。

unittest discover 不加载本文件；test_app 在 setUpClass 内自行注入等价环境。
"""
from __future__ import annotations

import os

# 测试专用密钥（≥32 字节，仅测试使用）
os.environ.setdefault("JWT_SECRET", "ai-api-test-secret-0123456789abcdef0123456789")
# 指向拒绝连接的端口：验证 50300 降级路径，不依赖真实 PostgreSQL
os.environ.setdefault("POSTGRES_HOST", "127.0.0.1")
os.environ.setdefault("POSTGRES_PORT", "1")
os.environ.setdefault("DB_CONNECT_TIMEOUT", "1")
os.environ.setdefault("APP_ENV", "test")