"""算法中心路由（/api/v1/ml/algorithms）：元数据来自 ml-platform 注册表。"""

from __future__ import annotations

from fastapi import APIRouter, Query

from ml_platform.algorithms import get_algorithm_meta, list_algorithms

from ..core.response import ApiError, success

router = APIRouter(prefix="/algorithms", tags=["algorithms"])


@router.get("")
def list_algorithms_api(framework: str | None = Query(None)):
    return success(list_algorithms(framework))


@router.get("/{name}")
def get_algorithm_api(name: str):
    try:
        meta = get_algorithm_meta(name)
    except KeyError as exc:
        raise ApiError(40400, f"算法不存在: {name}") from exc
    return success(meta)