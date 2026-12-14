"""Agent 公共基础：State / 安全节点 / 图构建 / Checkpoint / 执行日志 / 人工确认。

LangGraph 0.0.30：
- StateGraph + TypedDict 状态；
- MemorySaver 检查点（进程内，thread_id 隔离会话）；
- 人工确认用 interrupt_before=["human_confirm"] 实现：
  图在确认节点前暂停 → update_state(approved) → invoke(None) 恢复。
"""
from __future__ import annotations

import functools
import logging
import uuid
from typing import Callable, List, Optional, TypedDict

from langgraph.graph import END, StateGraph

try:  # 不同小版本 MemorySaver 路径兼容
    from langgraph.checkpoint.memory import MemorySaver
except ImportError:  # pragma: no cover
    from langgraph.checkpoint import MemorySaver

try:
    from langgraph.graph import START
except ImportError:  # pragma: no cover - 旧版本用 set_entry_point
    START = None

from llm.base import BaseLLM
from observability import ExecutionRecord, ExecutionRecorder
from tools.registry import ToolRegistry

logger = logging.getLogger(__name__)


class AgentState(TypedDict, total=False):
    """Agent 统一状态（各 Agent 按需使用字段）。"""

    question: str
    user_id: str
    username: str
    session_id: str
    thread_id: str
    kb_id: str
    database: str
    sql: str
    schema_text: str
    plan: dict
    steps: int
    retries: int
    max_steps: int
    need_confirm: bool
    approved: bool
    confirm_feedback: str
    tool_calls: list
    hits: list
    context: str
    data: dict
    columns: list
    rows: list
    analysis: str
    answer: str
    citations: list
    echarts: dict
    report: str
    error: str
    validation_error: str
    status: str          # running | waiting_confirm | success | failed | cancelled
    timings: dict
    messages: list


def safe_node(fn: Callable) -> Callable:
    """节点错误处理装饰器：异常转入 error 状态，由 error_handler 节点收尾。"""

    @functools.wraps(fn)
    def wrapper(state: dict) -> dict:
        try:
            return fn(state)
        except Exception as exc:
            logger.exception("Agent 节点执行失败: node=%s", fn.__name__)
            return {"error": f"{type(exc).__name__}: {exc}", "status": "failed"}

    return wrapper


def error_router(next_node: str) -> Callable:
    """条件边：有错误走 error_handler，否则走下一节点。"""

    def route(state: dict) -> str:
        return "error_handler" if state.get("error") else next_node

    return route


def compile_graph(nodes: dict, edges: list, conditional_edges: list,
                  entry: str, interrupt_before: Optional[List[str]] = None,
                  checkpointer=None):
    """构建并编译 LangGraph 图。

    nodes: {名称: 节点函数}；edges: [(源, 目标)]；
    conditional_edges: [(源, 路由函数, 路径映射)]。
    """
    graph = StateGraph(AgentState)
    for name, fn in nodes.items():
        graph.add_node(name, fn)
    for src, dst in edges:
        graph.add_edge(src, dst)
    for src, path, mapping in conditional_edges:
        graph.add_conditional_edges(src, path, mapping)
    if START is not None:
        graph.add_edge(START, entry)
    else:  # pragma: no cover
        graph.set_entry_point(entry)
    return graph.compile(checkpointer=checkpointer,
                         interrupt_before=list(interrupt_before or []))


class BaseAgent:
    """Agent 基类：Checkpoint(MemorySaver) + 白名单工具 + 执行日志 + 人工确认。"""

    code: str = "base"
    name: str = "Base Agent"

    def __init__(self, llm: BaseLLM, tool_registry: ToolRegistry,
                 tool_whitelist: List[str],
                 recorder: Optional[ExecutionRecorder] = None,
                 max_steps: int = 10, require_confirmation: bool = False,
                 system_prompt: str = "", checkpointer=None):
        self.llm = llm
        self.tools = tool_registry
        self.tool_whitelist = list(tool_whitelist)
        self.recorder = recorder
        self.max_steps = max_steps
        self.require_confirmation = require_confirmation
        self.system_prompt = system_prompt
        self.checkpointer = checkpointer or MemorySaver()
        self.graph = self.build_graph()

    def build_graph(self):
        """子类实现：返回编译后的图。"""
        raise NotImplementedError

    # ---- 运行与人工确认 ----
    def _config(self, thread_id: str) -> dict:
        return {"configurable": {"thread_id": thread_id}}

    def initial_state(self, question: str, user_id: str = "",
                      extra_state: Optional[dict] = None) -> dict:
        state = {
            "question": question, "user_id": user_id,
            "steps": 0, "retries": 0, "max_steps": self.max_steps,
            "need_confirm": self.require_confirmation,
            "approved": not self.require_confirmation,
            "tool_calls": [], "hits": [], "citations": [],
            "status": "running", "timings": {}, "messages": [],
            "error": "", "validation_error": "",
        }
        state.update(extra_state or {})
        return state

    def run(self, question: str, user_id: str = "", thread_id: Optional[str] = None,
            extra_state: Optional[dict] = None) -> dict:
        """执行 Agent。人工确认场景返回 waiting_confirm 状态（图已暂停）。"""
        thread_id = thread_id or uuid.uuid4().hex
        state = self.initial_state(question, user_id, extra_state)
        state["thread_id"] = thread_id
        result = self.graph.invoke(state, self._config(thread_id))
        result["thread_id"] = thread_id
        return result

    def get_state(self, thread_id: str) -> dict:
        """读取检查点状态（含待执行节点）。"""
        snapshot = self.graph.get_state(self._config(thread_id))
        return {"values": dict(snapshot.values), "next": list(snapshot.next)}

    def confirm(self, thread_id: str, approved: bool, feedback: str = "") -> dict:
        """人工确认：更新检查点并恢复执行。

        as_node="human_confirm"：把状态更新归属到确认节点，
        恢复时沿确认节点的出边路由（同意→执行；拒绝→收尾）。
        """
        config = self._config(thread_id)
        self.graph.update_state(config, {
            "approved": approved, "confirm_feedback": feedback,
            "status": "running" if approved else "cancelled",
        }, as_node="human_confirm")
        result = self.graph.invoke(None, config)
        result["thread_id"] = thread_id
        return result

    # ---- 执行日志 ----
    def log_execution(self, state: dict, status: str, error: str = "") -> None:
        if self.recorder is None:
            return
        self.recorder.record(ExecutionRecord(
            trace_id=state.get("thread_id", ""),
            user_id=state.get("user_id", ""),
            scene="agent", agent_code=self.code,
            model_name=self.llm.model,
            input_text=state.get("question", ""),
            output_text=state.get("answer", "") or state.get("report", ""),
            sql_text=state.get("sql", ""),
            latency_ms=state.get("timings", {}).get("total_ms", 0),
            status=status, error_msg=error or state.get("error", ""),
            extra={
                "tool_calls": [
                    {"tool": c.get("tool"), "ok": c.get("ok", True),
                     "latency_ms": c.get("latency_ms", 0), "error": c.get("error", "")}
                    for c in state.get("tool_calls", [])
                ],
                "steps": state.get("steps", 0),
                "timings": state.get("timings", {}),
            },
        ))

    def error_handler_node(self, state: dict) -> dict:
        """统一错误处理节点：记录日志并置失败状态。"""
        error = state.get("error", "未知错误")
        logger.error("Agent 执行失败: code=%s thread=%s err=%s",
                     self.code, state.get("thread_id"), error)
        self.log_execution(state, "FAILED", error)
        return {"status": "failed", "answer": f"执行失败: {error}"}

    def call_tool(self, state: dict, name: str, args: dict) -> dict:
        """白名单内调用工具并记录调用日志。"""
        result = self.tools.execute(name, args, allowed=self.tool_whitelist,
                                    user_id=state.get("user_id", ""))
        calls = list(state.get("tool_calls", []))
        calls.append({
            "tool": result.tool, "args": result.args, "ok": result.ok,
            "error": result.error, "latency_ms": result.latency_ms,
            "result": result.result,
        })
        if not result.ok:
            return {"tool_calls": calls, "error": f"工具 {name} 执行失败: {result.error}"}
        return {"tool_calls": calls}
