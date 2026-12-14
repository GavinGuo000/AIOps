"""智能问数流水线。

Doris 元数据读取 → LLM 生成 SQL → sqlglot AST 校验（只读/白名单/LIMIT/超时）
→ 只读账号执行 → 结果脱敏 → LLM 分析 → 文字 + 表格 + ECharts option。
全过程审计落 ai_execution_log（通过 ExecutionRecorder）。
"""
from __future__ import annotations

import json
import logging
import time
from dataclasses import dataclass, field
from typing import Dict, List, Optional, Set

from llm.base import BaseLLM, ChatMessage, LLMError
from observability import ExecutionRecord, ExecutionRecorder
from prompts.manager import PromptManager

from .doris_client import DorisClient, DorisError
from .echarts import build_echarts_option
from .masking import DataMasker
from .sql_guard import SQLGuard, SQLSecurityError, extract_sql

logger = logging.getLogger(__name__)


@dataclass
class AskDataRequest:
    """问数请求。"""

    question: str
    user_id: str = ""
    username: str = ""
    roles: List[str] = field(default_factory=list)
    database: str = "ads"
    tables: Optional[List[str]] = None          # 限定参与生成的表
    max_rows: int = 1000
    timeout_seconds: int = 30
    allowed_tables: Optional[Set[str]] = None   # 表级白名单
    allowed_columns: Optional[Dict[str, Set[str]]] = None  # 字段级白名单
    sensitive_columns: Optional[Dict[str, str]] = None     # 显式敏感列
    trace_id: str = ""


@dataclass
class AskDataResult:
    """问数结果。"""

    status: str                     # SUCCESS | FAILED
    question: str
    sql: str = ""
    columns: List[str] = field(default_factory=list)
    rows: List[list] = field(default_factory=list)
    row_count: int = 0
    analysis: str = ""
    echarts_option: dict = field(default_factory=dict)
    masked_columns: List[str] = field(default_factory=list)
    error_msg: str = ""
    timings: dict = field(default_factory=dict)
    total_tokens: int = 0


class AskDataPipeline:
    """智能问数核心流水线。"""

    def __init__(self, llm: BaseLLM, doris: DorisClient,
                 masker: Optional[DataMasker] = None,
                 prompt_manager: Optional[PromptManager] = None,
                 recorder: Optional[ExecutionRecorder] = None):
        self.llm = llm
        self.doris = doris
        self.masker = masker or DataMasker()
        self.prompts = prompt_manager or PromptManager()
        self.recorder = recorder

    def run(self, request: AskDataRequest) -> AskDataResult:
        timings: dict = {}
        total_start = time.perf_counter()
        total_tokens = 0
        generated_sql = ""
        safe_sql = ""
        try:
            # 1. Doris 元数据
            start = time.perf_counter()
            schema_text = self.doris.metadata_text(request.database, request.tables)
            timings["metadata_ms"] = int((time.perf_counter() - start) * 1000)
            if not schema_text.strip():
                raise DorisError(f"库 {request.database} 无可用表元数据")

            # 2. LLM 生成 SQL
            start = time.perf_counter()
            prompt = self.prompts.render(
                "sql_generation", schema=schema_text,
                question=request.question, max_rows=request.max_rows)
            gen = self.llm.chat([ChatMessage(role="user", content=prompt)],
                                temperature=0.0, max_tokens=1024)
            total_tokens += gen.total_tokens
            generated_sql = extract_sql(gen.content)
            timings["sql_generation_ms"] = int((time.perf_counter() - start) * 1000)

            # 3. AST 安全校验
            start = time.perf_counter()
            guard = SQLGuard(
                allowed_tables=request.allowed_tables,
                allowed_columns=request.allowed_columns,
                max_rows=request.max_rows,
                timeout_seconds=request.timeout_seconds,
            )
            validated = guard.validate(generated_sql)
            safe_sql = validated.sql
            timings["validate_ms"] = int((time.perf_counter() - start) * 1000)

            # 4. 只读账号执行
            start = time.perf_counter()
            query_result = self.doris.query(
                safe_sql, database=request.database,
                timeout_seconds=request.timeout_seconds)
            timings["query_ms"] = int((time.perf_counter() - start) * 1000)

            # 5. 脱敏（admin 角色豁免）
            start = time.perf_counter()
            masker = self.masker
            if "admin" in request.roles:
                masker = DataMasker(enabled=False)
            elif request.sensitive_columns:
                masker = DataMasker(sensitive_columns=request.sensitive_columns)
            masked_rows, masked_columns = masker.mask_rows(
                query_result.columns, query_result.rows)
            timings["mask_ms"] = int((time.perf_counter() - start) * 1000)

            # 6. LLM 分析
            start = time.perf_counter()
            result_json = json.dumps(
                {"columns": query_result.columns, "rows": masked_rows[:50]},
                ensure_ascii=False, default=str)
            analysis_prompt = self.prompts.render(
                "ask_data_analysis", question=request.question,
                sql=safe_sql, result=result_json)
            analysis = self.llm.chat([ChatMessage(role="user", content=analysis_prompt)])
            total_tokens += analysis.total_tokens
            timings["analysis_ms"] = int((time.perf_counter() - start) * 1000)

            # 7. ECharts option
            option = build_echarts_option(query_result.columns, masked_rows,
                                          title=request.question[:50])
            timings["total_ms"] = int((time.perf_counter() - total_start) * 1000)

            result = AskDataResult(
                status="SUCCESS", question=request.question, sql=safe_sql,
                columns=query_result.columns, rows=masked_rows,
                row_count=len(masked_rows), analysis=analysis.content,
                echarts_option=option, masked_columns=masked_columns,
                timings=timings, total_tokens=total_tokens,
            )
            self._audit(request, result, generated_sql, safe_sql, total_tokens)
            return result
        except Exception as exc:
            timings["total_ms"] = int((time.perf_counter() - total_start) * 1000)
            error_msg = f"{type(exc).__name__}: {exc}"
            logger.warning("问数失败: user=%s question=%s err=%s",
                           request.user_id, request.question, error_msg)
            result = AskDataResult(
                status="FAILED", question=request.question,
                sql=safe_sql or generated_sql, error_msg=error_msg,
                timings=timings, total_tokens=total_tokens,
            )
            self._audit(request, result, generated_sql, safe_sql, total_tokens)
            return result

    def _audit(self, request: AskDataRequest, result: AskDataResult,
               generated_sql: str, safe_sql: str, total_tokens: int) -> None:
        """SQL 审计落 ai_execution_log（含用户身份）。"""
        if self.recorder is None:
            return
        self.recorder.record(ExecutionRecord(
            trace_id=request.trace_id, user_id=request.user_id,
            scene="ask_data", model_name=self.llm.model,
            input_text=request.question,
            output_text=result.analysis or result.error_msg,
            sql_text=safe_sql or generated_sql,
            total_tokens=total_tokens,
            latency_ms=result.timings.get("total_ms", 0),
            status=result.status, error_msg=result.error_msg,
            extra={
                "username": request.username, "database": request.database,
                "generated_sql": generated_sql, "row_count": result.row_count,
                "masked_columns": result.masked_columns, "timings": result.timings,
            },
        ))
