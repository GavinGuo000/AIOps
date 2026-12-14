"""Doris 集成：Stream Load（HTTP PUT FE 8030，跟随 307 到 BE）写入预测结果。

契约 §8：Doris 写入用 Stream Load；查询走 MySQL 协议（本库经 Spark JDBC，见 datasets/loader）。
外部不可用时抛 ServiceUnavailableError，调用方降级为本地文件并明确标注。
"""

from __future__ import annotations

import json
import logging
import uuid

import httpx

from . import env
from .exceptions import ServiceUnavailableError

logger = logging.getLogger(__name__)


def stream_load(
    rows: list[dict],
    table: str,
    database: str = "ads",
    columns: list[str] | None = None,
    timeout: float = 15.0,
    label_prefix: str = "idap_ml",
) -> dict:
    """以 Stream Load（JSON 格式）写入一批数据。

    参数:
        rows: 行记录列表（dict，键为列名）
        table: 目标表名（如 ads_sales_forecast）
        database: 目标库名（默认 ads）
        columns: 可选列映射（Stream Load columns 头）
        timeout: HTTP 超时秒
        label_prefix: Stream Load label 前缀（幂等标识）

    返回:
        Doris Stream Load 响应 JSON（Status=Success 表示成功）。

    异常:
        ServiceUnavailableError: FE 不可达或写入失败（含 Doris 返回的错误信息）。
    """
    if not rows:
        return {"Status": "Success", "Message": "empty rows, nothing to load", "NumberLoadedRows": 0}

    url = f"http://{env.doris_fe_host()}:{env.doris_http_port()}/api/{database}/{table}/_stream_load"
    label = f"{label_prefix}_{uuid.uuid4().hex}"
    headers = {
        "Expect": "100-continue",
        "label": label,
        "format": "json",
        "strip_outer_array": "true",
        "Content-Type": "application/json",
    }
    if columns:
        headers["columns"] = ", ".join(columns)

    payload = json.dumps(rows, ensure_ascii=False, default=str)
    try:
        # Doris FE 返回 307 重定向到 BE，必须跟随；认证用 Basic
        with httpx.Client(
            auth=(env.doris_user(), env.doris_password()),
            follow_redirects=True,
            timeout=timeout,
        ) as client:
            resp = client.put(url, content=payload.encode("utf-8"), headers=headers)
    except httpx.HTTPError as exc:
        raise ServiceUnavailableError(f"Doris Stream Load 连接失败({url}): {exc}") from exc

    if resp.status_code != 200:
        raise ServiceUnavailableError(
            f"Doris Stream Load HTTP {resp.status_code}: {resp.text[:500]}"
        )
    try:
        result = resp.json()
    except ValueError as exc:
        raise ServiceUnavailableError(f"Doris Stream Load 响应非 JSON: {resp.text[:500]}") from exc

    if result.get("Status") not in ("Success", "Publish Timeout"):
        raise ServiceUnavailableError(
            f"Doris Stream Load 失败: {result.get('Message')} | ErrorURL: {result.get('ErrorURL')}"
        )
    logger.info(
        "Doris Stream Load 成功: %s.%s label=%s rows=%s",
        database, table, label, result.get("NumberLoadedRows"),
    )
    return result


def is_available(timeout: float = 3.0) -> bool:
    """探测 Doris FE HTTP 端口是否可达。"""
    url = f"http://{env.doris_fe_host()}:{env.doris_http_port()}/api/bootstrap"
    try:
        resp = httpx.get(url, timeout=timeout)
        return resp.status_code < 500
    except httpx.HTTPError:
        return False
