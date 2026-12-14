"""Doris 工具：元数据读取 + 只读查询（AST 校验 + 白名单 + LIMIT + 超时 + 脱敏）。"""
from __future__ import annotations

from typing import Dict, List, Optional, Set

from ask_data.doris_client import DorisClient
from ask_data.masking import DataMasker
from ask_data.sql_guard import SQLGuard

from .registry import ToolSpec


def make_doris_metadata_tool(client: DorisClient) -> ToolSpec:
    """元数据工具：列出库/表/表结构。"""

    def doris_metadata(database: str = "ads", table: Optional[str] = None) -> dict:
        if table:
            return {"database": database, "table": table,
                    "columns": client.table_schema(database, table)}
        return {"database": database, "tables": client.list_tables(database)}

    return ToolSpec(
        name="doris_metadata",
        description="读取 Doris 库表结构与元数据（只读）",
        func=doris_metadata,
        permission_code="ai:askdata:query",
        risk_level="low",
    )


def make_doris_query_tool(client: DorisClient,
                          allowed_tables: Optional[Set[str]] = None,
                          allowed_columns: Optional[Dict[str, Set[str]]] = None,
                          max_rows: int = 1000, timeout_seconds: int = 30,
                          masker: Optional[DataMasker] = None) -> ToolSpec:
    """只读查询工具：先 AST 校验再执行，结果脱敏。"""

    def doris_query(sql: str, database: str = "ads") -> dict:
        guard = SQLGuard(allowed_tables=allowed_tables,
                         allowed_columns=allowed_columns,
                         max_rows=max_rows, timeout_seconds=timeout_seconds)
        validated = guard.validate(sql)
        result = client.query(validated.sql, database=database,
                              timeout_seconds=timeout_seconds)
        rows, masked_columns = (masker or DataMasker()).mask_rows(
            result.columns, result.rows)
        return {
            "sql": validated.sql, "columns": result.columns, "rows": rows,
            "row_count": len(rows), "masked_columns": masked_columns,
            "latency_ms": result.latency_ms,
        }

    return ToolSpec(
        name="doris_query",
        description="Doris 只读查询（sqlglot AST 校验+表/字段白名单+强制 LIMIT+超时+脱敏）",
        func=doris_query,
        permission_code="ai:askdata:query",
        risk_level="medium",
    )
