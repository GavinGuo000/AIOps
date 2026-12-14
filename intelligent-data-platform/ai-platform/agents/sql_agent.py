"""SQL Agent：自然语言转 SQL（元数据 → 生成 → AST 校验 → 人工确认 → 执行 → 分析）。

图：read_metadata → generate_sql → validate_sql →
    （校验失败且可重试 → generate_sql；需确认 → human_confirm；否则 → execute）
    human_confirm →（同意 → execute；拒绝 → finalize）
    execute → analyze → finalize；任意节点出错 → error_handler。
人工确认：interrupt_before=["human_confirm"]（检查点暂停/恢复）。
工具白名单：doris_metadata / doris_query。
"""
from __future__ import annotations

import json
import time

from ask_data.echarts import build_echarts_option
from ask_data.sql_guard import SQLGuard, SQLSecurityError, extract_sql
from llm.base import ChatMessage
from prompts.manager import PromptManager

from .base import BaseAgent, compile_graph, error_router, safe_node


class SQLAgent(BaseAgent):
    """自然语言转 SQL Agent。"""

    code = "sql"
    name = "SQL Agent"

    def __init__(self, *args, prompt_manager: PromptManager | None = None,
                 max_rows: int = 1000, timeout_seconds: int = 30,
                 allowed_tables=None, allowed_columns=None, **kwargs):
        self.prompts = prompt_manager or PromptManager()
        self.max_rows = max_rows
        self.timeout_seconds = timeout_seconds
        self.allowed_tables = allowed_tables
        self.allowed_columns = allowed_columns
        super().__init__(*args, **kwargs)

    def build_graph(self):
        nodes = {
            "read_metadata": safe_node(self.read_metadata_node),
            "generate_sql": safe_node(self.generate_sql_node),
            "validate_sql": safe_node(self.validate_sql_node),
            "human_confirm": safe_node(self.human_confirm_node),
            "execute": safe_node(self.execute_node),
            "analyze": safe_node(self.analyze_node),
            "finalize": safe_node(self.finalize_node),
            "error_handler": self.error_handler_node,
        }
        conditional = [
            ("read_metadata", error_router("generate_sql"),
             {"generate_sql": "generate_sql", "error_handler": "error_handler"}),
            ("validate_sql", self.route_after_validate,
             {"generate_sql": "generate_sql", "human_confirm": "human_confirm",
              "execute": "execute", "error_handler": "error_handler"}),
            ("human_confirm", self.route_after_confirm,
             {"execute": "execute", "finalize": "finalize"}),
            ("execute", error_router("analyze"),
             {"analyze": "analyze", "error_handler": "error_handler"}),
            ("analyze", error_router("finalize"),
             {"finalize": "finalize", "error_handler": "error_handler"}),
        ]
        edges = [("generate_sql", "validate_sql"), ("finalize", "__end__")]
        return compile_graph(nodes, edges, conditional, entry="read_metadata",
                             interrupt_before=["human_confirm"],
                             checkpointer=self.checkpointer)

    # ---- 路由 ----
    def route_after_validate(self, state: dict) -> str:
        if state.get("error"):
            return "error_handler"
        if state.get("validation_error"):
            if state.get("retries", 0) < 2:
                return "generate_sql"
            return "error_handler"
        if state.get("need_confirm") and not state.get("approved"):
            return "human_confirm"
        return "execute"

    def route_after_confirm(self, state: dict) -> str:
        return "execute" if state.get("approved") else "finalize"

    # ---- 节点 ----
    def read_metadata_node(self, state: dict) -> dict:
        """白名单工具读取 Doris 元数据并拼装 schema 文本。"""
        start = time.perf_counter()
        database = state.get("database", "ads")
        update = self.call_tool(state, "doris_metadata", {"database": database})
        if update.get("error"):
            return update
        tables = update["tool_calls"][-1]["result"].get("tables", [])
        blocks = []
        for table in tables[:20]:
            sub = self.call_tool({**state, **update}, "doris_metadata",
                                 {"database": database, "table": table})
            if sub.get("error"):
                return sub
            update["tool_calls"] = sub["tool_calls"]
            cols = sub["tool_calls"][-1]["result"].get("columns", [])
            col_text = ", ".join(
                f"{c['column']} {c['type']}" + (f" COMMENT '{c['comment']}'" if c.get("comment") else "")
                for c in cols)
            blocks.append(f"表 {database}.{table} ({col_text})")
        timings = dict(state.get("timings", {}))
        timings["metadata_ms"] = int((time.perf_counter() - start) * 1000)
        update["schema_text"] = "\n".join(blocks)
        update["timings"] = timings
        if not blocks:
            update["error"] = f"库 {database} 无可用表"
        return update

    def generate_sql_node(self, state: dict) -> dict:
        start = time.perf_counter()
        prompt = self.prompts.render(
            "sql_generation", schema=state.get("schema_text", ""),
            question=state["question"], max_rows=self.max_rows)
        if state.get("validation_error"):
            prompt += f"\n\n上次生成的 SQL 未通过安全校验（{state['validation_error']}），请修正。"
        result = self.llm.chat([ChatMessage(role="user", content=prompt)],
                               temperature=0.0, max_tokens=1024)
        timings = dict(state.get("timings", {}))
        timings["sql_generation_ms"] = int((time.perf_counter() - start) * 1000)
        return {"sql": extract_sql(result.content), "timings": timings}

    def validate_sql_node(self, state: dict) -> dict:
        start = time.perf_counter()
        guard = SQLGuard(allowed_tables=self.allowed_tables,
                         allowed_columns=self.allowed_columns,
                         max_rows=self.max_rows, timeout_seconds=self.timeout_seconds)
        timings = dict(state.get("timings", {}))
        try:
            validated = guard.validate(state.get("sql", ""))
            timings["validate_ms"] = int((time.perf_counter() - start) * 1000)
            update = {"sql": validated.sql, "validation_error": "", "timings": timings}
            if state.get("need_confirm") and not state.get("approved"):
                update["status"] = "waiting_confirm"
            return update
        except SQLSecurityError as exc:
            timings["validate_ms"] = int((time.perf_counter() - start) * 1000)
            return {"validation_error": str(exc),
                    "retries": state.get("retries", 0) + 1, "timings": timings}

    def human_confirm_node(self, state: dict) -> dict:
        """人工确认节点（interrupt_before 暂停后由此恢复）。"""
        if state.get("approved"):
            return {"status": "running"}
        return {"status": "cancelled", "answer": "用户已取消 SQL 执行"}

    def execute_node(self, state: dict) -> dict:
        start = time.perf_counter()
        update = self.call_tool(state, "doris_query", {
            "sql": state["sql"], "database": state.get("database", "ads"),
        })
        timings = dict(state.get("timings", {}))
        timings["query_ms"] = int((time.perf_counter() - start) * 1000)
        update["timings"] = timings
        if update.get("error"):
            return update
        result = update["tool_calls"][-1]["result"]
        update["columns"] = result.get("columns", [])
        update["rows"] = result.get("rows", [])
        update["data"] = {"columns": update["columns"], "rows": update["rows"]}
        return update

    def analyze_node(self, state: dict) -> dict:
        start = time.perf_counter()
        result_json = json.dumps(
            {"columns": state.get("columns", []), "rows": state.get("rows", [])[:50]},
            ensure_ascii=False, default=str)
        prompt = self.prompts.render("ask_data_analysis", question=state["question"],
                                     sql=state.get("sql", ""), result=result_json)
        result = self.llm.chat([ChatMessage(role="user", content=prompt)])
        timings = dict(state.get("timings", {}))
        timings["analysis_ms"] = int((time.perf_counter() - start) * 1000)
        return {
            "analysis": result.content,
            "echarts": build_echarts_option(state.get("columns", []),
                                            state.get("rows", []),
                                            title=state["question"][:50]),
            "timings": timings,
        }

    def finalize_node(self, state: dict) -> dict:
        if state.get("status") == "cancelled":
            self.log_execution(state, "FAILED", "用户取消执行")
            return {"status": "cancelled"}
        answer = state.get("analysis") or state.get("answer", "")
        self.log_execution({**state, "answer": answer}, "SUCCESS")
        return {"status": "success", "answer": answer}
