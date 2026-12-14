"""API 路由包（统一前缀 /api/v1/ml）。"""

from fastapi import APIRouter

from . import (
    algorithms,
    datasets,
    deployments,
    evaluation,
    experiments,
    features,
    models,
    training,
)

api_router = APIRouter(prefix="/api/v1/ml")
api_router.include_router(datasets.router)
api_router.include_router(features.router)
api_router.include_router(algorithms.router)
api_router.include_router(training.router)
api_router.include_router(evaluation.router)
api_router.include_router(experiments.router)
api_router.include_router(models.router)
api_router.include_router(deployments.router)