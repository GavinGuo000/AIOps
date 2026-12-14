"""ai-api 应用入口：中间件（链路/指标/访问日志）+ 全局异常映射 + 运维端点。

契约要点：
- 统一响应 {code,message,data,timestamp,traceId}，HTTP 状态码 = code//100；
- traceId 透传上游合法 X-Trace-Id，否则 uuid4hex，响应头回写 X-Trace-Id；
- 外部依赖不可达 → 50300，服务不崩溃；启动不连库（engine 惰性创建）；
- /health 与 /metrics 免认证（运维探针/抓取），业务路由统一 JWT 认证。
"""
from __future__ import annotations

import logging
import time
from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI, Request
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse, Response
from prometheus_client import CONTENT_TYPE_LATEST, Counter, Histogram, generate_latest
from sqlalchemy.exc import DBAPIError, IntegrityError, OperationalError, SQLAlchemyError

from app import __version__
from app.api.v1 import api_router
from app.core.config import get_settings
from app.core.db import db_available
from app.core.deps import get_current_user
from app.core.logging import resolve_trace_id, setup_logging, trace_id_var, user_id_var
from app.core.response import (
    BizError, CODE_BAD_REQUEST, CODE_FORBIDDEN, CODE_INTERNAL_ERROR,
    CODE_SERVICE_UNAVAILABLE, R, http_status,
)
from app.services import assembly

logger = logging.getLogger("app.access")

# Prometheus 指标（path 使用路由模板，避免基数爆炸）
REQUEST_COUNT = Counter(
    "ai_api_requests_total", "ai-api 请求总数", ["method", "path", "status"])
REQUEST_LATENCY = Histogram(
    "ai_api_request_duration_seconds", "ai-api 请求耗时（秒）", ["method", "path"])


@asynccontextmanager
async def lifespan(app: FastAPI):
    """启动不连库；关闭时释放 AI 组件底层连接。"""
    settings = get_settings()
    setup_logging(settings.log_level)
    logging.getLogger(__name__).info(
        "ai-api 启动: env=%s version=%s vector_store=%s",
        settings.app_env, __version__, settings.vector_store)
    yield
    assembly.close_all()
    logging.getLogger(__name__).info("ai-api 已关闭")


def _register_exception_handlers(app: FastAPI) -> None:
    """全局异常 → 统一错误码（重依赖库异常类在函数内导入）。"""
    from ask_data.doris_client import DorisConnectionError, DorisError
    from ask_data.sql_guard import SQLSecurityError
    from compat import load_hyphen_package
    from embedding.base import EmbeddingConnectionError, EmbeddingError
    from llm.base import LLMAuthError, LLMConnectionError, LLMError, LLMTimeoutError
    from tools.registry import ToolWhitelistError
    from vectorstore.base import VectorStoreConnectionError, VectorStoreError

    ParseError = load_hyphen_package("knowledge-base", "knowledge_base").ParseError

    def fail(request: Request, code: int, message: str, data=None) -> JSONResponse:
        trace_id = getattr(request.state, "trace_id", "") or None
        response = JSONResponse(status_code=http_status(code),
                                content=R.fail(code, message, data, trace_id=trace_id))
        if trace_id:
            response.headers["X-Trace-Id"] = trace_id
        return response

    @app.exception_handler(BizError)
    async def biz_error_handler(request: Request, exc: BizError):
        return fail(request, exc.code, exc.message, exc.data)

    @app.exception_handler(RequestValidationError)
    async def validation_handler(request: Request, exc: RequestValidationError):
        return fail(request, CODE_BAD_REQUEST, "请求参数错误",
                    {"errors": jsonable_encoder(exc.errors())})

    @app.exception_handler(IntegrityError)
    async def integrity_handler(request: Request, exc: IntegrityError):
        logger.warning("数据约束冲突: %s", exc)
        return fail(request, CODE_BAD_REQUEST, "数据冲突或约束违反")

    @app.exception_handler(OperationalError)
    @app.exception_handler(DBAPIError)
    async def db_unavailable_handler(request: Request, exc: DBAPIError):
        logger.exception("数据库不可用")
        return fail(request, CODE_SERVICE_UNAVAILABLE, "数据库不可用")

    @app.exception_handler(SQLAlchemyError)
    async def sqlalchemy_handler(request: Request, exc: SQLAlchemyError):
        logger.exception("数据库操作失败")
        return fail(request, CODE_INTERNAL_ERROR, "服务器内部错误")

    @app.exception_handler(LLMConnectionError)
    @app.exception_handler(LLMTimeoutError)
    @app.exception_handler(LLMAuthError)
    @app.exception_handler(EmbeddingConnectionError)
    @app.exception_handler(DorisConnectionError)
    @app.exception_handler(VectorStoreConnectionError)
    async def dependency_handler(request: Request, exc: Exception):
        logger.error("依赖服务不可达: %s", exc)
        return fail(request, CODE_SERVICE_UNAVAILABLE, f"依赖服务不可达: {exc}")

    @app.exception_handler(ToolWhitelistError)
    async def whitelist_handler(request: Request, exc: ToolWhitelistError):
        return fail(request, CODE_FORBIDDEN, str(exc))

    @app.exception_handler(SQLSecurityError)
    @app.exception_handler(ParseError)
    async def bad_request_handler(request: Request, exc: Exception):
        return fail(request, CODE_BAD_REQUEST, str(exc))

    @app.exception_handler(LLMError)
    @app.exception_handler(EmbeddingError)
    @app.exception_handler(DorisError)
    @app.exception_handler(VectorStoreError)
    async def ai_error_handler(request: Request, exc: Exception):
        logger.exception("AI 组件调用失败")
        return fail(request, CODE_INTERNAL_ERROR, f"AI 组件调用失败: {exc}")

    @app.exception_handler(Exception)
    async def unhandled_handler(request: Request, exc: Exception):
        logger.exception("未处理异常")
        return fail(request, CODE_INTERNAL_ERROR, "服务器内部错误")


def create_app() -> FastAPI:
    """应用工厂（测试可独立构建实例）。"""
    setup_logging(get_settings().log_level)
    app = FastAPI(title="IDAP ai-api", version=__version__, lifespan=lifespan)

    @app.middleware("http")
    async def trace_middleware(request: Request, call_next):
        trace_id = resolve_trace_id(request.headers.get("x-trace-id"))
        request.state.trace_id = trace_id
        trace_token = trace_id_var.set(trace_id)
        user_token = user_id_var.set("")
        start = time.perf_counter()
        status = 500
        try:
            response = await call_next(request)
            status = response.status_code
            response.headers["X-Trace-Id"] = trace_id
            return response
        finally:
            route = request.scope.get("route")
            path = getattr(route, "path", None) or "__unmatched__"
            elapsed = time.perf_counter() - start
            REQUEST_COUNT.labels(request.method, path, str(status)).inc()
            REQUEST_LATENCY.labels(request.method, path).observe(elapsed)
            logger.info("%s %s -> %s %.1fms", request.method, request.url.path,
                        status, elapsed * 1000)
            trace_id_var.reset(trace_token)
            user_id_var.reset(user_token)

    _register_exception_handlers(app)

    @app.get("/health", tags=["运维"], summary="健康检查（免认证）")
    def health():
        settings = get_settings()
        return {
            "status": "ok",
            "service": settings.service_name,
            "version": __version__,
            "env": settings.app_env,
            "components": {
                "db": {"connected": db_available()},
                "vector_store": {"provider": settings.vector_store},
                "llm": {"provider": settings.llm_provider},
                "doris": {"host": settings.doris_fe_host},
            },
        }

    @app.get("/metrics", tags=["运维"], summary="Prometheus 指标（免认证）")
    async def metrics():
        return Response(content=generate_latest(), media_type=CONTENT_TYPE_LATEST)

    app.include_router(api_router, prefix="/api/v1",
                       dependencies=[Depends(get_current_user)])
    return app


app = create_app()