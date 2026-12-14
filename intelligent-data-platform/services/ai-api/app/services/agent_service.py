"""Agent 服务：列表/详情/运行/人工确认/工具白名单/检查点状态。

身份安全：
- user_id 一律取认证用户，禁止 extra_state 覆盖（防审计伪造）；
- confirm/state 先读检查点校验归属（本人或 admin），否则 40300；
- Agent 实例进程内缓存（MemorySaver 检查点按 thread_id 隔离会话）。
"""
from __future__ import annotations

import uuid
from typing import Optional

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.response import BizError, CODE_BAD_REQUEST, CODE_FORBIDDEN, CODE_NOT_FOUND
from app.models.ai import AiAgent, to_dict
from app.schemas.agent import AgentConfirmRequest, AgentRunRequest
from app.services import assembly

# 运行结果响应子集（完整状态含中间变量，不外泄）
_PAYLOAD_KEYS = (
    "status", "answer", "report", "citations", "rows", "columns", "echarts",
    "sql", "analysis", "timings", "thread_id", "error", "validation_error", "user_id",
)


def _state_payload(state: dict) -> dict:
    """检查点状态 → API 响应子集（tool_calls 去除原始结果，保留审计摘要）。"""
    payload = {key: state.get(key) for key in _PAYLOAD_KEYS if key in state}
    payload["tool_calls"] = [
        {"tool": c.get("tool"), "args": c.get("args"), "ok": c.get("ok", True),
         "error": c.get("error", ""), "latency_ms": c.get("latency_ms", 0)}
        for c in state.get("tool_calls", [])
    ]
    return payload


def _check_thread_owner(values: dict, user) -> None:
    """检查点归属校验：本人或 admin，否则 40300。"""
    owner = values.get("user_id", "")
    if owner and owner != user.user_id and not user.is_admin:
        raise BizError(CODE_FORBIDDEN, "无权访问该运行状态")


def list_agents(db: Session) -> list:
    rows = db.execute(
        select(AiAgent).where(AiAgent.deleted == 0).order_by(AiAgent.id)
    ).scalars().all()
    return [to_dict(r) for r in rows]


def get_agent_detail(db: Session, code: str) -> dict:
    row = db.execute(
        select(AiAgent).where(AiAgent.code == code, AiAgent.deleted == 0)
    ).scalar_one_or_none()
    if row is None:
        raise BizError(CODE_NOT_FOUND, f"Agent 不存在: {code}")
    return to_dict(row)


def create_agent(db: Session, req) -> dict:
    """创建 Agent 配置（code 唯一，重复 40000）。"""
    if not req.code or not req.name:
        raise BizError(CODE_BAD_REQUEST, "创建 Agent 必须提供 code 与 name")
    exists = db.execute(
        select(AiAgent).where(AiAgent.code == req.code, AiAgent.deleted == 0)
    ).scalar_one_or_none()
    if exists is not None:
        raise BizError(CODE_BAD_REQUEST, f"Agent 编码已存在: {req.code}")
    row = AiAgent(
        name=req.name, code=req.code,
        description=req.description or "",
        model_config_id=req.model_config_id,
        system_prompt=req.system_prompt or "",
        tool_whitelist=req.tool_whitelist or [],
        workflow_config=req.workflow or {},
        max_steps=req.max_steps or 10,
        require_confirmation=req.require_confirmation or 0,
        enabled=req.enabled if req.enabled is not None else 1,
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return to_dict(row)


def update_agent(db: Session, code: str, req) -> dict:
    """更新 Agent 配置（工作流设计器保存入口，仅覆盖请求中提供的字段）。"""
    row = db.execute(
        select(AiAgent).where(AiAgent.code == code, AiAgent.deleted == 0)
    ).scalar_one_or_none()
    if row is None:
        raise BizError(CODE_NOT_FOUND, f"Agent 不存在: {code}")
    if req.name is not None:
        row.name = req.name
    if req.description is not None:
        row.description = req.description
    if req.model_config_id is not None:
        row.model_config_id = req.model_config_id
    if req.system_prompt is not None:
        row.system_prompt = req.system_prompt
    if req.tool_whitelist is not None:
        row.tool_whitelist = req.tool_whitelist
    if req.workflow is not None:
        row.workflow_config = req.workflow
    if req.max_steps is not None:
        row.max_steps = req.max_steps
    if req.require_confirmation is not None:
        row.require_confirmation = req.require_confirmation
    if req.enabled is not None:
        row.enabled = req.enabled
    assembly.touch_update_time(row)
    db.commit()
    db.refresh(row)
    return to_dict(row)


def delete_agent(db: Session, code: str) -> dict:
    """逻辑删除 Agent（内置四类 data/sql/knowledge/report 禁止删除）。"""
    builtin = {"data", "sql", "knowledge", "report"}
    if code in builtin:
        raise BizError(CODE_BAD_REQUEST, f"内置 Agent 不允许删除: {code}")
    row = db.execute(
        select(AiAgent).where(AiAgent.code == code, AiAgent.deleted == 0)
    ).scalar_one_or_none()
    if row is None:
        raise BizError(CODE_NOT_FOUND, f"Agent 不存在: {code}")
    row.deleted = 1
    assembly.touch_update_time(row)
    db.commit()
    return {"code": code, "deleted": True}


def run(db: Session, code: str, req: AgentRunRequest, user) -> dict:
    """运行 Agent：waiting_confirm 表示图已暂停，等待人工确认。"""
    agent = assembly.get_agent(db, code)
    extra_state = dict(req.extra_state)
    extra_state.pop("user_id", None)  # 身份以认证用户为准
    extra_state["username"] = user.username
    extra_state["kb_id"] = str(req.kb_id) if req.kb_id is not None else ""
    extra_state["database"] = req.database
    extra_state["sql"] = req.sql or ""
    thread_id = req.thread_id or uuid.uuid4().hex
    state = agent.run(req.question, user_id=user.user_id,
                      thread_id=thread_id, extra_state=extra_state)
    return _state_payload(state)


def confirm(db: Session, code: str, req: AgentConfirmRequest, user) -> dict:
    """人工确认：校验归属与待确认状态后恢复执行。"""
    agent = assembly.get_agent(db, code)
    snapshot = agent.get_state(req.thread_id)
    values = snapshot.get("values") or {}
    if not values:
        raise BizError(CODE_NOT_FOUND, f"运行状态不存在: {req.thread_id}")
    _check_thread_owner(values, user)
    if "human_confirm" not in (snapshot.get("next") or []):
        raise BizError(CODE_BAD_REQUEST, "当前状态无待确认任务")
    state = agent.confirm(req.thread_id, req.approved, req.feedback)
    return _state_payload(state)


def list_tools(db: Session, code: str) -> dict:
    """Agent 工具白名单（含风险级别/确认标记/权限编码）。"""
    agent = assembly.get_agent(db, code)
    whitelist = set(agent.tool_whitelist)
    tools = [t for t in agent.tools.list_tools() if t["name"] in whitelist]
    return {"agent_code": code, "whitelist": agent.tool_whitelist, "tools": tools}


def get_run_state(db: Session, thread_id: str, agent_code: Optional[str], user) -> dict:
    """读取检查点状态；未指定 agent_code 时遍历注册表定位。"""
    if agent_code:
        candidates = [assembly.get_agent(db, agent_code)]
    else:
        registry = assembly.get_agent_registry(db)
        candidates = [assembly.get_agent(db, item["code"])
                      for item in registry.list_agents()]
    for agent in candidates:
        snapshot = agent.get_state(thread_id)
        values = snapshot.get("values") or {}
        if not values:
            continue
        _check_thread_owner(values, user)
        return {"agent_code": agent.code, "thread_id": thread_id,
                "values": _state_payload(values), "next": snapshot.get("next") or []}
    raise BizError(CODE_NOT_FOUND, f"运行状态不存在: {thread_id}")