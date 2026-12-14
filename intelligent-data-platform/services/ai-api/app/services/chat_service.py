"""对话服务：会话 CRUD（归属校验）+ 消息发送（Agent/RAG/直连三分支）+ 反馈。

路由规则（会话绑定决定回复来源）：
- agent_code 非空 → LangGraph Agent（thread_id=chat-{session_id}，自带审计）；
- 否则 kb_id 非空 → RAG 流水线（scene=rag 审计）；
- 否则 → LLM 直连（中文系统提示，scene=chat 审计）。
每次发送持久化 user+assistant 两条消息，message_count+=2，首条消息自动生成标题。
"""
from __future__ import annotations

import time
from datetime import datetime, timezone

from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.core.logging import trace_id_var
from app.core.response import BizError, CODE_BAD_REQUEST, CODE_FORBIDDEN, CODE_INTERNAL_ERROR
from app.models.ai import (
    AiAgent, AiChatMessage, AiChatSession, AiKnowledgeBase, to_dict,
)
from app.schemas.chat import FeedbackRequest, SendMessageRequest, SessionCreate, SessionUpdate
from app.services import assembly
from app.services.agent_service import _state_payload
from app.services.common import get_or_404, paginate, soft_delete

# 多轮上下文携带的历史消息条数
_HISTORY_LIMIT = 12

_SYSTEM_PROMPT = (
    "你是 IDAP 智能数据平台的中文助手，回答准确、简洁、使用中文。"
    "涉及数据结论时说明依据，不确定时明确告知，不要编造。"
)


def _check_owner(session: AiChatSession, user) -> None:
    """会话归属校验：本人或 admin，否则 40300。"""
    if session.user_id != user.user_id and not user.is_admin:
        raise BizError(CODE_FORBIDDEN, "无权访问该会话")


def _get_session(db: Session, session_id: int, user) -> AiChatSession:
    session = get_or_404(db, AiChatSession, session_id, "会话")
    _check_owner(session, user)
    return session


def _recent_history(db: Session, session_id: int) -> list:
    rows = db.execute(
        select(AiChatMessage).where(
            AiChatMessage.session_id == session_id, AiChatMessage.deleted == 0
        ).order_by(AiChatMessage.id.desc()).limit(_HISTORY_LIMIT)
    ).scalars().all()
    return [{"role": m.role, "content": m.content} for m in reversed(rows)]


# ------------------------------------------------------------
# 会话 CRUD
# ------------------------------------------------------------
def create_session(db: Session, data: SessionCreate, user) -> dict:
    if data.agent_code:
        agent_row = db.execute(select(AiAgent).where(
            AiAgent.code == data.agent_code, AiAgent.deleted == 0,
            AiAgent.enabled == 1)).scalar_one_or_none()
        if agent_row is None:
            raise BizError(CODE_BAD_REQUEST, f"Agent 不存在或未启用: {data.agent_code}")
    if data.kb_id is not None:
        get_or_404(db, AiKnowledgeBase, data.kb_id, "知识库")
    if data.model_config_id is not None:
        assembly.load_model_config(db, data.model_config_id)
    session = AiChatSession(user_id=user.user_id, **data.model_dump())
    session.create_by = user.user_id
    session.update_by = user.user_id
    db.add(session)
    db.commit()
    db.refresh(session)
    return to_dict(session)


def list_sessions(db: Session, page: int, size: int, user) -> tuple:
    """会话列表（个人资源，仅本人可见）。"""
    stmt = select(AiChatSession).where(
        AiChatSession.user_id == user.user_id, AiChatSession.deleted == 0
    ).order_by(AiChatSession.id.desc())
    rows, total = paginate(db, stmt, page, size)
    return [to_dict(r) for r in rows], total


def get_session(db: Session, session_id: int, user) -> dict:
    return to_dict(_get_session(db, session_id, user))


def update_session(db: Session, session_id: int, data: SessionUpdate, user) -> dict:
    session = _get_session(db, session_id, user)
    session.title = data.title
    session.update_by = user.user_id
    session.update_time = datetime.now(timezone.utc)
    db.commit()
    db.refresh(session)
    return to_dict(session)


def delete_session(db: Session, session_id: int, user) -> None:
    session = _get_session(db, session_id, user)
    now = datetime.now(timezone.utc)
    db.execute(update(AiChatMessage).where(
        AiChatMessage.session_id == session.id, AiChatMessage.deleted == 0
    ).values(deleted=1, update_by=user.user_id, update_time=now))
    soft_delete(session, user.user_id)
    db.commit()


def list_messages(db: Session, session_id: int, page: int, size: int, user) -> tuple:
    _get_session(db, session_id, user)
    stmt = select(AiChatMessage).where(
        AiChatMessage.session_id == session_id, AiChatMessage.deleted == 0
    ).order_by(AiChatMessage.id.asc())
    rows, total = paginate(db, stmt, page, size)
    return [to_dict(r) for r in rows], total


# ------------------------------------------------------------
# 消息发送
# ------------------------------------------------------------
def _reply_by_agent(db: Session, session: AiChatSession, content: str,
                    history: list, user) -> dict:
    """Agent 分支：thread_id 绑定会话，检查点保留多轮状态。"""
    agent = assembly.get_agent(db, session.agent_code)
    extra_state = {
        "username": user.username,
        "session_id": str(session.id),
        "kb_id": str(session.kb_id) if session.kb_id is not None else "",
        "messages": history,
    }
    state = agent.run(content, user_id=user.user_id,
                      thread_id=f"chat-{session.id}", extra_state=extra_state)
    if state.get("status") == "failed":
        raise BizError(CODE_INTERNAL_ERROR,
                       state.get("error") or "Agent 执行失败")
    answer = state.get("answer") or state.get("report") or ""
    if state.get("status") == "waiting_confirm" and not answer:
        answer = "该请求涉及高风险操作，已暂停等待人工确认，请通过确认接口继续执行。"
    return {
        "answer": answer,
        "citations": state.get("citations") or [],
        "tokens": 0,
        "latency_ms": state.get("timings", {}).get("total_ms", 0),
        "agent_state": _state_payload(state),
    }


def _reply_by_rag(db: Session, session: AiChatSession, content: str,
                  history: list, user) -> dict:
    """RAG 分支：知识库问答（scene=rag 审计）。"""
    from rag.pipeline import RAGRequest

    kb = get_or_404(db, AiKnowledgeBase, session.kb_id, "知识库")
    pipeline = assembly.get_rag_pipeline(db, session.model_config_id,
                                         kb.embedding_config_id)
    request = RAGRequest(collection=str(kb.id), question=content, history=history)
    start = time.perf_counter()
    try:
        resp = pipeline.query(request)
    except Exception as exc:
        assembly.record_execution(
            scene="rag", user_id=user.user_id, input_text=content,
            status="FAILED", error_msg=f"{type(exc).__name__}: {exc}",
            latency_ms=int((time.perf_counter() - start) * 1000),
            extra={"kb_id": kb.id, "session_id": session.id})
        raise
    assembly.record_execution(
        scene="rag", user_id=user.user_id, model_name=resp.model,
        input_text=content, output_text=resp.answer,
        prompt_tokens=resp.prompt_tokens, completion_tokens=resp.completion_tokens,
        total_tokens=resp.total_tokens,
        latency_ms=resp.timings.get("total_ms", 0),
        extra={"kb_id": kb.id, "session_id": session.id,
               "citations": resp.citations, "timings": resp.timings})
    return {"answer": resp.answer, "citations": resp.citations,
            "tokens": resp.total_tokens,
            "latency_ms": resp.timings.get("total_ms", 0), "agent_state": None}


def _reply_by_llm(db: Session, session: AiChatSession, content: str,
                  history: list, user) -> dict:
    """直连分支：LLM 多轮对话（scene=chat 审计）。"""
    from llm.base import ChatMessage

    llm = assembly.get_llm(db, session.model_config_id)
    messages = [ChatMessage(role="system", content=_SYSTEM_PROMPT)]
    for m in history:
        if m["role"] in ("user", "assistant"):
            messages.append(ChatMessage(role=m["role"], content=m["content"]))
    messages.append(ChatMessage(role="user", content=content))
    start = time.perf_counter()
    try:
        result = llm.chat(messages)
    except Exception as exc:
        assembly.record_execution(
            scene="chat", user_id=user.user_id, model_name=llm.model,
            input_text=content, status="FAILED",
            error_msg=f"{type(exc).__name__}: {exc}",
            latency_ms=int((time.perf_counter() - start) * 1000),
            extra={"session_id": session.id})
        raise
    assembly.record_execution(
        scene="chat", user_id=user.user_id, model_name=result.model,
        input_text=content, output_text=result.content,
        prompt_tokens=result.prompt_tokens, completion_tokens=result.completion_tokens,
        total_tokens=result.total_tokens, latency_ms=result.latency_ms,
        extra={"session_id": session.id})
    return {"answer": result.content, "citations": [], "tokens": result.total_tokens,
            "latency_ms": result.latency_ms, "agent_state": None}


def send_message(db: Session, session_id: int, req: SendMessageRequest, user) -> dict:
    """发送用户消息并生成 assistant 回复（两条消息同事务持久化）。"""
    session = _get_session(db, session_id, user)
    history = _recent_history(db, session.id)
    trace_id = trace_id_var.get("")
    if session.agent_code:
        reply = _reply_by_agent(db, session, req.content, history, user)
    elif session.kb_id is not None:
        reply = _reply_by_rag(db, session, req.content, history, user)
    else:
        reply = _reply_by_llm(db, session, req.content, history, user)

    user_msg = AiChatMessage(session_id=session.id, role="user", content=req.content,
                             trace_id=trace_id, create_by=user.user_id,
                             update_by=user.user_id)
    assistant_msg = AiChatMessage(
        session_id=session.id, role="assistant", content=reply["answer"],
        citations=reply["citations"], tokens=reply["tokens"],
        latency_ms=reply["latency_ms"], trace_id=trace_id,
        create_by=user.user_id, update_by=user.user_id)
    db.add_all([user_msg, assistant_msg])
    session.message_count += 2
    if session.title == "新会话":
        session.title = req.content[:30]
    session.update_by = user.user_id
    session.update_time = datetime.now(timezone.utc)
    db.commit()
    db.refresh(user_msg)
    db.refresh(assistant_msg)
    return {"user_message": to_dict(user_msg),
            "assistant_message": to_dict(assistant_msg),
            "agent_state": reply["agent_state"]}


def feedback(db: Session, message_id: int, req: FeedbackRequest, user) -> dict:
    """消息反馈（1 赞 / -1 踩）：落执行日志与 Langfuse（trace 关联原消息）。"""
    msg = get_or_404(db, AiChatMessage, message_id, "消息")
    session = get_or_404(db, AiChatSession, msg.session_id, "会话")
    _check_owner(session, user)
    payload = {"message_id": message_id, "score": req.score, "comment": req.comment}
    assembly.record_execution(
        scene="chat", user_id=user.user_id, trace_id=msg.trace_id,
        input_text=msg.content[:500], output_text="",
        extra={"feedback": payload, "session_id": session.id})
    return payload