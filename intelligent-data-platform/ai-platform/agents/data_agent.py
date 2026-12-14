"""Data Agent：数据分析（规划 → 白名单工具循环 → 分析结论）。

图：plan →（tool 需确认 → human_confirm；tool → tool_execute；finish → analyze）
    tool_execute →（未达步数上限 → plan；否则 → analyze）
    human_confirm →（同意 → tool_execute；拒绝 → finalize）
    analyze → finalize；任意节点出错 → error_handler。
工具白名单：doris_metadata / doris_query / echarts_option。
"""
from __future__ import annotations

import json
import time

from llm.base import ChatMessage
from prompts.manager import PromptManager

from .base import BaseAgent, compile_graph, error_router, safe_node

_PLAN_PROMPT = (
    "你是数据分析 Agent 的规划器。根据用户问题与已有工具结果决定下一步。\n"
    "可用工具（白名单）：\n{tool_docs}\n\n"
    "用户问题：{question}\n"
    "已执行的工具调用与结果摘要：\n{history}\n\n"
    "只输出 JSON（不要解释）：\n"
    '{{"action": "tool", "tool": "工具名", "args": {{...}}}} 或 {{"action": "finish"}}\n'
    "规则：doris_query 的 args.sql 必须是只读 SELECT 且带 LIMIT；"
    "信息足够时输出 finish。"
)


def _parse_plan(text: str) -> dict:
    """从 LLM 输出解析规划 JSON（失败降级为 finish）。"""
    cleaned = text.strip()
    start = cleaned.find("{")
    end = cleaned.rfind("}")
    if start >= 0 and end > start:
        try:
            plan = json.loads(cleaned[start:end + 1])
            if isinstance(plan, dict) and plan.get("action") in ("tool", "finish"):
                return plan
        except ValueError:
            pass
    return {"action": "finish"}


class DataAgent(BaseAgent):
    """数据分析 Agent。"""

    code = "data"
    name = "Data Agent"

    def __init__(self, *args, prompt_manager: PromptManager | None = None, **kwargs):
        self.prompts = prompt_manager or PromptManager()
        super().__init__(*args, **kwargs)

    def build_graph(self):
        nodes = {
            "plan": safe_node(self.plan_node),
            "human_confirm": safe_node(self.human_confirm_node),
            "tool_execute": safe_node(self.tool_execute_node),
            "analyze": safe_node(self.analyze_node),
            "finalize": safe_node(self.finalize_node),
            "error_handler": self.error_handler_node,
        }
        conditional = [
            ("plan", self.route_plan,
             {"human_confirm": "human_confirm", "tool_execute": "tool_execute",
              "analyze": "analyze", "error_handler": "error_handler"}),
            ("human_confirm", self.route_confirm,
             {"tool_execute": "tool_execute", "finalize": "finalize"}),
            ("tool_execute", self.route_loop,
             {"plan": "plan", "analyze": "analyze", "error_handler": "error_handler"}),
            ("analyze", error_router("finalize"),
             {"finalize": "finalize", "error_handler": "error_handler"}),
        ]
        edges = [("finalize", "__end__")]
        return compile_graph(nodes, edges, conditional, entry="plan",
                             interrupt_before=["human_confirm"],
                             checkpointer=self.checkpointer)

    # ---- 路由 ----
    def route_plan(self, state: dict) -> str:
        if state.get("error"):
            return "error_handler"
        plan = state.get("plan") or {}
        if plan.get("action") != "tool":
            return "analyze"
        tool_name = plan.get("tool", "")
        if self.tools.needs_confirmation(tool_name, self.tool_whitelist) \
                and not state.get("approved"):
            return "human_confirm"
        return "tool_execute"

    def route_confirm(self, state: dict) -> str:
        return "tool_execute" if state.get("approved") else "finalize"

    def route_loop(self, state: dict) -> str:
        if state.get("error"):
            return "error_handler"
        if state.get("steps", 0) >= state.get("max_steps", self.max_steps):
            return "analyze"
        return "plan"

    # ---- 节点 ----
    def plan_node(self, state: dict) -> dict:
        start = time.perf_counter()
        tool_docs = "\n".join(
            f"- {t['name']}: {t['description']}"
            for t in self.tools.list_tools() if t["name"] in self.tool_whitelist
        )
        history = json.dumps(
            [{"tool": c["tool"], "args": c["args"], "ok": c["ok"],
              "result": c.get("result")} for c in state.get("tool_calls", [])],
            ensure_ascii=False, default=str)[:4000] or "（无）"
        prompt = _PLAN_PROMPT.format(tool_docs=tool_docs,
                                     question=state["question"], history=history)
        result = self.llm.chat([ChatMessage(role="user", content=prompt)],
                               temperature=0.0, max_tokens=512)
        plan = _parse_plan(result.content)
        timings = dict(state.get("timings", {}))
        timings["plan_ms"] = timings.get("plan_ms", 0) + int(
            (time.perf_counter() - start) * 1000)
        update = {"plan": plan, "timings": timings}
        if plan.get("action") == "tool" and self.tools.needs_confirmation(
                plan.get("tool", ""), self.tool_whitelist) and not state.get("approved"):
            update["status"] = "waiting_confirm"
        return update

    def human_confirm_node(self, state: dict) -> dict:
        if state.get("approved"):
            return {"status": "running"}
        return {"status": "cancelled", "answer": "用户已取消工具执行"}

    def tool_execute_node(self, state: dict) -> dict:
        plan = state.get("plan") or {}
        update = self.call_tool(state, plan.get("tool", ""), plan.get("args") or {})
        update["steps"] = state.get("steps", 0) + 1
        return update

    def analyze_node(self, state: dict) -> dict:
        start = time.perf_counter()
        data = json.dumps(
            [{"tool": c["tool"], "result": c.get("result")}
             for c in state.get("tool_calls", []) if c["ok"]],
            ensure_ascii=False, default=str)[:8000] or "（无工具数据）"
        prompt = self.prompts.render("data_analysis", question=state["question"],
                                     data=data)
        result = self.llm.chat([
            ChatMessage(role="system",
                        content=self.system_prompt or "你是数据分析助手，回答使用中文。"),
            ChatMessage(role="user", content=prompt),
        ])
        timings = dict(state.get("timings", {}))
        timings["analysis_ms"] = int((time.perf_counter() - start) * 1000)
        return {"answer": result.content, "timings": timings}

    def finalize_node(self, state: dict) -> dict:
        if state.get("status") == "cancelled":
            self.log_execution(state, "FAILED", "用户取消执行")
            return {"status": "cancelled"}
        self.log_execution(state, "SUCCESS")
        return {"status": "success"}
