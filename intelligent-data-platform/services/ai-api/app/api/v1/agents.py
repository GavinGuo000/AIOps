"""Agent 路由：列表/详情/运行/人工确认/工具白名单/检查点状态。"""
from __future__ import annotations

from typing import Optional

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.core.deps import CurrentUserDep, DbDep, get_current_user
from app.core.response import R
from app.core.security import CurrentUser
from app.schemas.agent import AgentConfirmRequest, AgentRunRequest, AgentUpsertRequest
from app.services import agent_service

router = APIRouter(prefix="/agents", tags=["Agent"],
                   dependencies=[Depends(get_current_user)])


@router.get("", summary="Agent 列表")
def list_agents(db: Session = DbDep, user: CurrentUser = CurrentUserDep):
    return R.ok(agent_service.list_agents(db))


@router.post("", summary="创建 Agent")
def create_agent(req: AgentUpsertRequest, db: Session = DbDep,
                 user: CurrentUser = CurrentUserDep):
    return R.ok(agent_service.create_agent(db, req))


@router.put("/{code}", summary="更新 Agent（工作流保存）")
def update_agent(code: str, req: AgentUpsertRequest, db: Session = DbDep,
                 user: CurrentUser = CurrentUserDep):
    return R.ok(agent_service.update_agent(db, code, req))


@router.delete("/{code}", summary="删除 Agent（逻辑删除，内置不可删）")
def delete_agent(code: str, db: Session = DbDep, user: CurrentUser = CurrentUserDep):
    return R.ok(agent_service.delete_agent(db, code))


@router.get("/runs/{thread_id}/state", summary="运行状态查询（检查点）")
def get_run_state(thread_id: str, db: Session = DbDep, user: CurrentUser = CurrentUserDep,
                  agent_code: Optional[str] = Query(None, description="缺省遍历注册表定位")):
    return R.ok(agent_service.get_run_state(db, thread_id, agent_code, user))


@router.get("/{code}", summary="Agent 详情")
def get_agent(code: str, db: Session = DbDep, user: CurrentUser = CurrentUserDep):
    return R.ok(agent_service.get_agent_detail(db, code))


@router.post("/{code}/run", summary="运行 Agent")
def run_agent(code: str, req: AgentRunRequest, db: Session = DbDep,
              user: CurrentUser = CurrentUserDep):
    return R.ok(agent_service.run(db, code, req, user))


@router.post("/{code}/confirm", summary="人工确认（同意/拒绝）")
def confirm_agent(code: str, req: AgentConfirmRequest, db: Session = DbDep,
                  user: CurrentUser = CurrentUserDep):
    return R.ok(agent_service.confirm(db, code, req, user))


@router.get("/{code}/tools", summary="Agent 工具白名单")
def list_tools(code: str, db: Session = DbDep, user: CurrentUser = CurrentUserDep):
    return R.ok(agent_service.list_tools(db, code))