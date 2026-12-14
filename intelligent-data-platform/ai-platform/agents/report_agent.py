"""Report Agent：自动报告生成（素材收集 → 报告撰写 → 收尾）。

图：prepare →（需确认 → human_confirm；否则 → gather）
    human_confirm →（同意 → gather；拒绝 → finalize）
    gather → write_report → finalize；任意节点出错 → error_handler。
工具白名单：doris_query / knowledge_search / report_generate。
"""
from __future__ import annotations

import json
import time

from .base import BaseAgent, compile_graph, error_router, safe_node


class ReportAgent(BaseAgent):
    """自动报告生成 Agent。"""

    code = "report"
    name = "Report Agent"

    def build_graph(self):
        nodes = {
            "prepare": safe_node(self.prepare_node),
            "human_confirm": safe_node(self.human_confirm_node),
            "gather": safe_node(self.gather_node),
            "write_report": safe_node(self.write_report_node),
            "finalize": safe_node(self.finalize_node),
            "error_handler": self.error_handler_node,
        }
        conditional = [
            ("prepare", self.route_prepare,
             {"human_confirm": "human_confirm", "gather": "gather"}),
            ("human_confirm", self.route_confirm,
             {"gather": "gather", "finalize": "finalize"}),
            ("gather", error_router("write_report"),
             {"write_report": "write_report", "error_handler": "error_handler"}),
            ("write_report", error_router("finalize"),
             {"finalize": "finalize", "error_handler": "error_handler"}),
        ]
        edges = [("finalize", "__end__")]
        return compile_graph(nodes, edges, conditional, entry="prepare",
                             interrupt_before=["human_confirm"],
                             checkpointer=self.checkpointer)

    # ---- 路由 ----
    def route_prepare(self, state: dict) -> str:
        if state.get("need_confirm") and not state.get("approved"):
            return "human_confirm"
        return "gather"

    def route_confirm(self, state: dict) -> str:
        return "gather" if state.get("approved") else "finalize"

    # ---- 节点 ----
    def prepare_node(self, state: dict) -> dict:
        update = {}
        if state.get("need_confirm") and not state.get("approved"):
            update["status"] = "waiting_confirm"
        return update

    def human_confirm_node(self, state: dict) -> dict:
        if state.get("approved"):
            return {"status": "running"}
        return {"status": "cancelled", "answer": "用户已取消报告生成"}

    def gather_node(self, state: dict) -> dict:
        """收集素材：知识库检索（可选）+ Doris 查询（可选，传入 sql 时）。"""
        start = time.perf_counter()
        update = {"tool_calls": list(state.get("tool_calls", []))}
        context_parts = []
        data = {}
        if state.get("kb_id"):
            sub = self.call_tool({**state, **update}, "knowledge_search", {
                "question": state["question"], "kb_id": state["kb_id"], "top_k": 5,
            })
            update["tool_calls"] = sub["tool_calls"]
            if sub.get("error"):
                return sub
            hits = sub["tool_calls"][-1]["result"].get("hits", [])
            context_parts = [h["content"] for h in hits]
        if state.get("sql"):
            sub = self.call_tool({**state, **update}, "doris_query", {
                "sql": state["sql"], "database": state.get("database", "ads"),
            })
            update["tool_calls"] = sub["tool_calls"]
            if sub.get("error"):
                return sub
            result = sub["tool_calls"][-1]["result"]
            data = {"columns": result.get("columns", []),
                    "rows": result.get("rows", [])}
        timings = dict(state.get("timings", {}))
        timings["gather_ms"] = int((time.perf_counter() - start) * 1000)
        update["context"] = "\n\n".join(context_parts)
        update["data"] = data
        update["timings"] = timings
        return update

    def write_report_node(self, state: dict) -> dict:
        start = time.perf_counter()
        update = self.call_tool(state, "report_generate", {
            "topic": state["question"],
            "data": state.get("data") or {},
            "context": state.get("context", ""),
        })
        timings = dict(state.get("timings", {}))
        timings["write_ms"] = int((time.perf_counter() - start) * 1000)
        update["timings"] = timings
        if update.get("error"):
            return update
        result = update["tool_calls"][-1]["result"]
        update["report"] = result.get("report", "")
        return update

    def finalize_node(self, state: dict) -> dict:
        if state.get("status") == "cancelled":
            self.log_execution(state, "FAILED", "用户取消执行")
            return {"status": "cancelled"}
        answer = state.get("report", "")
        self.log_execution({**state, "answer": answer}, "SUCCESS")
        return {"status": "success", "answer": answer}
