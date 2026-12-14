"""Doris 只读客户端（FE HTTP Query API，MySQL 协议之外的只读通道）。

说明：Python 版本矩阵未包含 MySQL 驱动，这里使用 Doris FE 自带的
HTTP 查询接口 POST /api/query/{db}（Basic Auth，只读账号 idap_reader），
与 Java 侧 JDBC 只读账号策略一致。超时双保险：
1. SQL 内 SET_VAR(query_timeout) 提示（由 SQLGuard 注入）；
2. httpx 客户端超时。
"""
from __future__ import annotations

import logging
import os
import time
from dataclasses import dataclass, field
from typing import List, Optional

import httpx

logger = logging.getLogger(__name__)


class DorisError(Exception):
    """Doris 基础异常。"""


class DorisConnectionError(DorisError):
    """Doris 不可达（对应 50300）。"""


class DorisQueryError(DorisError):
    """查询执行失败。"""


@dataclass
class QueryResult:
    """查询结果。"""

    columns: List[str]
    rows: List[list]
    row_count: int = 0
    latency_ms: int = 0


def _sql_literal(value: str) -> str:
    """内部固定语句的字符串字面量转义（防注入）。"""
    return "'" + str(value).replace("\\", "\\\\").replace("'", "''") + "'"


class DorisClient:
    """Doris FE HTTP 查询客户端（只读账号）。"""

    def __init__(self, fe_host: Optional[str] = None, http_port: Optional[int] = None,
                 user: Optional[str] = None, password: Optional[str] = None,
                 timeout_seconds: int = 30, client: Optional[httpx.Client] = None):
        self.fe_host = fe_host or os.environ.get("DORIS_FE_HOST", "doris-fe")
        self.http_port = int(http_port if http_port is not None
                             else os.environ.get("DORIS_HTTP_PORT", "8030"))
        # 只读账号（密钥从环境变量读取）
        self.user = user or os.environ.get("DORIS_READONLY_USER", "idap_reader")
        self.password = password if password is not None else os.environ.get("DORIS_READONLY_PASSWORD", "")
        self.timeout_seconds = timeout_seconds
        self.base_url = f"http://{self.fe_host}:{self.http_port}"
        self._client = client or httpx.Client(timeout=timeout_seconds)

    def query(self, sql: str, database: str = "ads",
              timeout_seconds: Optional[int] = None) -> QueryResult:
        """执行只读查询。调用方必须先通过 SQLGuard 校验。"""
        start = time.perf_counter()
        timeout = timeout_seconds or self.timeout_seconds
        try:
            resp = self._client.post(
                f"{self.base_url}/api/query/{database}",
                json={"stmt": sql},
                auth=(self.user, self.password),
                timeout=timeout,
            )
        except httpx.TimeoutException as exc:
            raise DorisQueryError(f"Doris 查询超时（{timeout}s）: {exc}") from exc
        except httpx.HTTPError as exc:
            raise DorisConnectionError(f"Doris 连接失败: {exc}") from exc
        if resp.status_code in (401, 403):
            raise DorisConnectionError(f"Doris 认证失败 {resp.status_code}（检查只读账号）")
        if resp.status_code != 200:
            raise DorisQueryError(f"Doris HTTP {resp.status_code}: {resp.text[:300]}")
        try:
            data = resp.json()
        except ValueError as exc:
            raise DorisQueryError(f"Doris 响应非法 JSON: {exc}") from exc
        if data.get("code") not in (0, "0"):
            raise DorisQueryError(f"Doris 查询错误: {data.get('msg', data)}")
        payload = data.get("data") or {}
        columns = list(payload.get("column_names") or [])
        rows = [list(r) for r in (payload.get("rows") or [])]
        return QueryResult(columns=columns, rows=rows, row_count=len(rows),
                           latency_ms=int((time.perf_counter() - start) * 1000))

    def list_databases(self) -> List[str]:
        result = self.query("SHOW DATABASES", database="information_schema")
        return [str(r[0]) for r in result.rows if r]

    def list_tables(self, database: str) -> List[str]:
        result = self.query("SHOW TABLES", database=database)
        return [str(r[0]) for r in result.rows if r]

    def table_schema(self, database: str, table: str) -> List[dict]:
        """读取表结构（information_schema，内部固定语句）。"""
        sql = (
            "SELECT column_name, data_type, column_comment "
            "FROM information_schema.columns "
            f"WHERE table_schema = {_sql_literal(database)} "
            f"AND table_name = {_sql_literal(table)} "
            "ORDER BY ordinal_position LIMIT 500"
        )
        result = self.query(sql, database="information_schema")
        return [
            {"column": r[0], "type": r[1], "comment": r[2] if len(r) > 2 else ""}
            for r in result.rows
        ]

    def metadata_text(self, database: str, tables: Optional[List[str]] = None) -> str:
        """生成供 LLM 使用的表结构文本。"""
        names = tables if tables else self.list_tables(database)
        blocks = []
        for name in names:
            cols = self.table_schema(database, name)
            col_text = ", ".join(
                f"{c['column']} {c['type']}" + (f" COMMENT '{c['comment']}'" if c.get("comment") else "")
                for c in cols
            )
            blocks.append(f"表 {database}.{name} ({col_text})")
        return "\n".join(blocks)

    def health_check(self) -> bool:
        try:
            self.query("SELECT 1", database="information_schema", timeout_seconds=5)
            return True
        except DorisError:
            return False

    def close(self) -> None:
        self._client.close()
