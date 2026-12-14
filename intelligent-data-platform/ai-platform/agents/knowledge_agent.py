"""Knowledge Agent：知识库问答（检索 → 上下文 → 带引用回答）。

图：rewrite → retrieve → generate → finalize；任意节点出错 → error_handler。
工具白名单：knowledge_search。
"""
from __future__ import annotations

import time

from llm.base import ChatMessage
from prompts.manager import PromptManager
from rag.context import assemble_context, build_citations
from vectorstore.base import SearchHit

from .base import BaseAgent, compile_graph, error_router, safe_node


class KnowledgeAgent(BaseAgent):
    """知识库问答 Agent。"""

    code = "knowledge"
    name = "Knowledge Agent"

    def __init__(self, *args, prompt_manager: PromptManager | None = None, **kwargs):
        self.prompts = prompt_manager or PromptManager()
        super().__init__(*args, **kwargs)

    def build_graph(self):
        nodes = {
            "rewrite": safe_node(self.rewrite_node),
            "retrieve": safe_node(self.retrieve_node),
            "generate": safe_node(self.generate_node),
            "finalize": safe_node(self.finalize_node),
            "error_handler": self.error_handler_node,
        }
        conditional = [
            ("rewrite", error_router("retrieve"),
             {"retrieve": "retrieve", "error_handler": "error_handler"}),
            ("retrieve", error_router("generate"),
             {"generate": "generate", "error_handler": "error_handler"}),
            ("generate", error_router("finalize"),
             {"finalize": "finalize", "error_handler": "error_handler"}),
        ]
        edges = [("finalize", "__end__")]
        return compile_graph(nodes, edges, conditional, entry="rewrite",
                             checkpointer=self.checkpointer)

    # ---- 节点 ----
    def rewrite_node(self, state: dict) -> dict:
        """多轮对话 Query 改写（无历史直通）。"""
        history = state.get("messages") or []
        if not history:
            return {"hits": [], "context": ""}
        start = time.perf_counter()
        history_text = "\n".join(
            f"{m.get('role', 'user')}: {m.get('content', '')}" for m in history[-6:])
        prompt = self.prompts.render("query_rewrite", history=history_text,
                                     question=state["question"])
        result = self.llm.chat([ChatMessage(role="user", content=prompt)],
                               temperature=0.0, max_tokens=256)
        timings = dict(state.get("timings", {}))
        timings["rewrite_ms"] = int((time.perf_counter() - start) * 1000)
        return {"question": result.content.strip() or state["question"],
                "timings": timings}

    def retrieve_node(self, state: dict) -> dict:
        """白名单工具 knowledge_search 检索。"""
        if not state.get("kb_id"):
            return {"error": "未指定知识库 kb_id"}
        start = time.perf_counter()
        update = self.call_tool(state, "knowledge_search", {
            "question": state["question"], "kb_id": state["kb_id"],
            "top_k": int(state.get("top_k", 5)),
        })
        timings = dict(state.get("timings", {}))
        timings["retrieve_ms"] = int((time.perf_counter() - start) * 1000)
        update["timings"] = timings
        if update.get("error"):
            return update
        tool_result = update["tool_calls"][-1]["result"]
        hits = [
            SearchHit(id=h["chunk_id"], score=h["score"], content=h["content"],
                      metadata={"document_id": h.get("document_id"),
                                "document_name": h.get("document_name", "")})
            for h in tool_result.get("hits", [])
        ]
        context, used = assemble_context(hits)
        update["hits"] = [
            {"chunk_id": h.id, "score": h.score, "content": h.content,
             "metadata": h.metadata} for h in used
        ]
        update["context"] = context
        update["citations"] = build_citations(used)
        return update

    def generate_node(self, state: dict) -> dict:
        """基于上下文生成带引用回答。"""
        start = time.perf_counter()
        context = state.get("context", "")
        if context:
            user_prompt = self.prompts.render("rag_answer", context=context,
                                              question=state["question"])
        else:
            user_prompt = ("知识库中未检索到相关内容。请明确告知用户未找到相关信息，"
                           f"不要编造。问题：{state['question']}")
        messages = [ChatMessage(role="system",
                                content=self.system_prompt or "你是知识库问答助手，回答使用中文。")]
        for m in (state.get("messages") or [])[-6:]:
            if m.get("role") in ("user", "assistant") and m.get("content"):
                messages.append(ChatMessage(role=m["role"], content=m["content"]))
        messages.append(ChatMessage(role="user", content=user_prompt))
        result = self.llm.chat(messages)
        timings = dict(state.get("timings", {}))
        timings["llm_ms"] = int((time.perf_counter() - start) * 1000)
        return {"answer": result.content, "timings": timings}

    def finalize_node(self, state: dict) -> dict:
        self.log_execution(state, "SUCCESS")
        return {"status": "success"}
