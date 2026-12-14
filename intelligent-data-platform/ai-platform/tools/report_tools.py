"""报告生成工具：基于数据与知识上下文生成 Markdown 报告。"""
from __future__ import annotations

import json

from llm.base import BaseLLM, ChatMessage
from prompts.manager import PromptManager

from .registry import ToolSpec


def make_report_generate_tool(llm: BaseLLM,
                              prompt_manager: PromptManager | None = None) -> ToolSpec:
    """报告生成工具。"""
    prompts = prompt_manager or PromptManager()

    def report_generate(topic: str, data: object = None, context: str = "") -> dict:
        data_text = data if isinstance(data, str) else json.dumps(
            data, ensure_ascii=False, default=str)
        prompt = prompts.render("report_generation", topic=topic,
                                data=data_text or "（无数据材料）",
                                context=context or "（无知识上下文）")
        result = llm.chat([ChatMessage(role="user", content=prompt)])
        return {
            "topic": topic, "report": result.content,
            "total_tokens": result.total_tokens, "latency_ms": result.latency_ms,
        }

    return ToolSpec(
        name="report_generate",
        description="基于数据与知识上下文生成结构化 Markdown 报告",
        func=report_generate,
        permission_code="ai:agent:run",
        risk_level="low",
    )
