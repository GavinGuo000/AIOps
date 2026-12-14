"""Agent 注册表与默认装配。

ai-api 按 ai_agent / ai_agent_tool 表配置装配；
build_default_agents 提供开箱即用的默认装配（开发/测试）。
"""
from __future__ import annotations

from typing import Dict, List, Optional

from embedding.base import BaseEmbedder
from llm.base import BaseLLM
from observability import ExecutionRecorder
from prompts.manager import PromptManager
from rag.pipeline import RAGPipeline
from reranker.base import BaseReranker
from reranker.none import NoneReranker
from tools.registry import ToolRegistry
from tools.doris_tools import make_doris_metadata_tool, make_doris_query_tool
from tools.echarts_tools import make_echarts_tool
from tools.knowledge_tools import make_knowledge_search_tool
from tools.report_tools import make_report_generate_tool
from vectorstore.base import BaseVectorStore

from .data_agent import DataAgent
from .knowledge_agent import KnowledgeAgent
from .report_agent import ReportAgent
from .sql_agent import SQLAgent

# 默认工具白名单（与 04_ai.sql 种子一致）
DEFAULT_WHITELISTS = {
    "data": ["doris_metadata", "doris_query", "echarts_option"],
    "sql": ["doris_metadata", "doris_query"],
    "knowledge": ["knowledge_search"],
    "report": ["doris_query", "knowledge_search", "report_generate"],
}


class AgentNotFoundError(Exception):
    """Agent 未注册。"""


class AgentRegistry:
    """Agent 注册表。"""

    def __init__(self):
        self._agents: Dict[str, object] = {}

    def register(self, agent) -> None:
        self._agents[agent.code] = agent

    def get(self, code: str):
        if code not in self._agents:
            raise AgentNotFoundError(f"Agent 不存在: {code}")
        return self._agents[code]

    def list_agents(self) -> List[dict]:
        return [
            {"code": a.code, "name": a.name,
             "tool_whitelist": a.tool_whitelist,
             "require_confirmation": a.require_confirmation}
            for a in self._agents.values()
        ]


def build_tool_registry(llm: BaseLLM, rag_pipeline: RAGPipeline,
                        doris_client=None, prompts: Optional[PromptManager] = None,
                        allowed_tables=None, allowed_columns=None,
                        max_rows: int = 1000, timeout_seconds: int = 30) -> ToolRegistry:
    """装配工具注册表（白名单注册）。"""
    prompts = prompts or PromptManager()
    registry = ToolRegistry()
    registry.register(make_knowledge_search_tool(rag_pipeline))
    registry.register(make_echarts_tool())
    registry.register(make_report_generate_tool(llm, prompts))
    if doris_client is not None:
        registry.register(make_doris_metadata_tool(doris_client))
        registry.register(make_doris_query_tool(
            doris_client, allowed_tables=allowed_tables,
            allowed_columns=allowed_columns, max_rows=max_rows,
            timeout_seconds=timeout_seconds))
    return registry


def build_default_agents(llm: BaseLLM, embedder: BaseEmbedder,
                         vectorstore: BaseVectorStore, doris_client=None,
                         recorder: Optional[ExecutionRecorder] = None,
                         reranker: Optional[BaseReranker] = None,
                         prompt_manager: Optional[PromptManager] = None,
                         whitelists: Optional[Dict[str, List[str]]] = None,
                         require_confirmation: Optional[Dict[str, bool]] = None,
                         allowed_tables=None, allowed_columns=None) -> AgentRegistry:
    """默认装配四个 Agent（MemorySaver 检查点各自独立）。"""
    prompts = prompt_manager or PromptManager()
    rag_pipeline = RAGPipeline(llm, embedder, vectorstore,
                               reranker or NoneReranker(), prompts)
    tools = build_tool_registry(llm, rag_pipeline, doris_client, prompts,
                                allowed_tables=allowed_tables,
                                allowed_columns=allowed_columns)
    wl = whitelists or DEFAULT_WHITELISTS
    confirm = require_confirmation or {"sql": True}
    registry = AgentRegistry()
    registry.register(DataAgent(
        llm, tools, wl.get("data", DEFAULT_WHITELISTS["data"]),
        recorder=recorder, prompt_manager=prompts,
        require_confirmation=confirm.get("data", False)))
    registry.register(SQLAgent(
        llm, tools, wl.get("sql", DEFAULT_WHITELISTS["sql"]),
        recorder=recorder, prompt_manager=prompts,
        require_confirmation=confirm.get("sql", True),
        allowed_tables=allowed_tables, allowed_columns=allowed_columns))
    registry.register(KnowledgeAgent(
        llm, tools, wl.get("knowledge", DEFAULT_WHITELISTS["knowledge"]),
        recorder=recorder, prompt_manager=prompts,
        require_confirmation=confirm.get("knowledge", False)))
    registry.register(ReportAgent(
        llm, tools, wl.get("report", DEFAULT_WHITELISTS["report"]),
        recorder=recorder,
        require_confirmation=confirm.get("report", False)))
    return registry
