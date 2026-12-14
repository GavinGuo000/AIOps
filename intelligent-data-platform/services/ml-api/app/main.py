"""ml-api 应用入口：中间件（traceId/认证/指标）+ 全局异常处理 + 生命周期。

契约 §5：统一响应/错误码/traceId；§6：共享 JWT_SECRET 校验；
启动时检查数据库连通（失败仅告警不崩溃）并恢复中断训练。
"""

from __future__ import annotations

import logging
import time
import uuid
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from sqlalchemy import text
from starlette.exceptions import HTTPException as StarletteHTTPException

from ml_platform.exceptions import (
    DatasetLoadError,
    FeaturePipelineError,
    ModelLoadError,
    ServiceUnavailableError,
)

from .api import api_router
from .core.config import settings
from .core.database import get_engine, init_db
from .core.logging import setup_logging
from .core.metrics import make_metrics_app, observe_request
from .core.response import ApiError, fail, success, trace_id_var
from .core.security import authenticate_request
from .services.training_service import recover_interrupted, training_service

logger = logging.getLogger(__name__)

# 认证白名单（健康检查/指标/文档）
AUTH_WHITELIST = {"/health", "/metrics", "/docs", "/redoc", "/openapi.json", "/docs/oauth2-redirect"}


@asynccontextmanager
async def lifespan(app: FastAPI):
    """启动：日志/数据库连通检查/建表/恢复中断训练；关闭：停线程池。"""
    setup_logging(settings.log_level)
    try:
        with get_engine().connect() as conn:
            conn.execute(text("SELECT 1"))
        init_db()
        recover_interrupted()
    except Exception as exc:
        logger.warning("数据库初始化/训练恢复失败（服务继续启动，请求时重试）: %s", exc)
    logger.info("%s v%s 启动完成", settings.service_name, settings.version)
    yield
    training_service.shutdown()


def create_app() -> FastAPI:
    """构建 FastAPI 应用（测试可多次调用）。"""
    app = FastAPI(title="IDAP ml-api", version=settings.version, lifespan=lifespan)

    # ---- 认证中间件（先注册 → 内层）----
    @app.middleware("http")
    async def auth_middleware(request: Request, call_next):
        if request.url.path in AUTH_WHITELIST or request.method == "OPTIONS":
            return await call_next(request)
        try:
            authenticate_request(request)
        except ApiError as exc:
            return JSONResponse(status_code=exc.http_status, content=fail(exc.code, exc.message))
        return await call_next(request)

    # ---- traceId + 指标中间件（后注册 → 外层，覆盖认证错误响应）----
    @app.middleware("http")
    async def trace_middleware(request: Request, call_next):
        trace_id = request.headers.get("X-Trace-Id") or uuid.uuid4().hex
        token = trace_id_var.set(trace_id)
        start = time.perf_counter()
        status_code = 500
        try:
            response = await call_next(request)
            status_code = response.status_code
            response.headers["X-Trace-Id"] = trace_id
            return response
        finally:
            route = request.scope.get("route")
            path = getattr(route, "path", request.url.path)
            observe_request(request.method, path, status_code, time.perf_counter() - start)
            trace_id_var.reset(token)

    # ---- 全局异常处理（契约 §5 错误码映射）----
    @app.exception_handler(ApiError)
    async def api_error_handler(request: Request, exc: ApiError):
        return JSONResponse(status_code=exc.http_status, content=fail(exc.code, exc.message, exc.data))

    @app.exception_handler(RequestValidationError)
    async def validation_handler(request: Request, exc: RequestValidationError):
        return JSONResponse(status_code=400, content=fail(40000, "参数校验失败", jsonable_encoder(exc.errors())))

    @app.exception_handler(StarletteHTTPException)
    async def http_exception_handler(request: Request, exc: StarletteHTTPException):
        code = {400: 40000, 401: 40100, 403: 40300, 404: 40400, 503: 50300}.get(exc.status_code, 50000)
        return JSONResponse(status_code=exc.status_code, content=fail(code, str(exc.detail)))

    @app.exception_handler(ServiceUnavailableError)
    async def service_unavailable_handler(request: Request, exc: ServiceUnavailableError):
        logger.warning("依赖服务不可用: %s", exc)
        return JSONResponse(status_code=503, content=fail(50300, str(exc)))

    @app.exception_handler(DatasetLoadError)
    async def dataset_load_handler(request: Request, exc: DatasetLoadError):
        return JSONResponse(status_code=400, content=fail(40000, str(exc)))

    @app.exception_handler(ModelLoadError)
    async def model_load_handler(request: Request, exc: ModelLoadError):
        return JSONResponse(status_code=404, content=fail(40400, str(exc)))

    @app.exception_handler(FeaturePipelineError)
    async def feature_pipeline_handler(request: Request, exc: FeaturePipelineError):
        return JSONResponse(status_code=400, content=fail(40000, str(exc)))

    @app.exception_handler(Exception)
    async def unhandled_handler(request: Request, exc: Exception):
        logger.exception("未处理异常: %s %s", request.method, request.url.path)
        return JSONResponse(status_code=500, content=fail(50000, "服务内部错误"))

    # ---- 路由与健康检查 ----
    app.include_router(api_router)
    app.mount("/metrics", make_metrics_app())

    @app.get("/health", tags=["health"])
    def health():
        return success({"status": "ok", "service": settings.service_name, "version": settings.version})

    return app


app = create_app()