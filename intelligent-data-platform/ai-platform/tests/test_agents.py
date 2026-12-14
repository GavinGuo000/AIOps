"""LangGraph Agent 测试：图执行 / 工具白名单 / 人工确认(interrupt) / 检查点 / 执行日志。"""
from __future__ import annotations

import httpx
import pytest

pytest.importorskip("langgraph")

from agents.registry import build_default_agents  # noqa: E402
from ask_data.doris_client import DorisClient  # noqa: E402
from observability import ExecutionRecorder  # noqa: E402
from tests.conftest import KeywordEmbedder, ScriptedLLM, doris_mock_transport  # noqa: E402
from tools.registry import ToolWhitelistError  # noqa: E402


def _build(llm, store, doris=None, records=None, confirm=None):
    return build_default_agents(
        llm, KeywordEmbedder(), store, doris_client=doris,
        recorder=ExecutionRecorder(local_sink=records.append) if records is not None else None,
        require_confirmation=confirm or {"sql": True},
        allowed_tables={"ads.ads_order_detail"})


def test_knowledge_agent_graph_execution(memory_store):
    records = []
    llm = ScriptedLLM(responses=["答案：商品A销售额最高 [1]"])
    agents = _build(llm, memory_store, records=records)
    agent = agents.get("knowledge")
    state = agent.run("销售额最高的商品?", user_id="1",
                      extra_state={"kb_id": "1"})
    assert state["status"] == "success"
    assert state["answer"] == "答案：商品A销售额最高 [1]"
    assert state["citations"] and state["citations"][0]["documentName"] == "订单说明.md"
    assert state["tool_calls"][0]["tool"] == "knowledge_search"
    assert records and records[0]["scene"] == "agent" and records[0]["agent_code"] == "knowledge"


def test_sql_agent_human_confirm_approve(memory_store):
    doris = DorisClient(client=httpx.Client(transport=doris_mock_transport()))
    llm = ScriptedLLM(responses=[
        "SELECT product_id, SUM(amount) AS total FROM ads.ads_order_detail "
        "GROUP BY product_id LIMIT 10",
        "分析结论：商品2001销售额最高。",
    ])
    agents = _build(llm, memory_store, doris=doris)
    agent = agents.get("sql")
    state = agent.run("销售额最高的商品?", user_id="1", thread_id="th-approve")
    # interrupt_before 暂停在人工确认节点前
    assert state["status"] == "waiting_confirm"
    snapshot = agent.get_state("th-approve")
    assert "human_confirm" in snapshot["next"]
    assert "SET_VAR" in state["sql"]
    # 人工同意 → 恢复执行
    final = agent.confirm("th-approve", approved=True)
    assert final["status"] == "success"
    assert final["rows"] and final["analysis"] == "分析结论：商品2001销售额最高。"
    assert final["echarts"].get("series")


def test_sql_agent_human_confirm_reject(memory_store):
    doris = DorisClient(client=httpx.Client(transport=doris_mock_transport()))
    llm = ScriptedLLM(responses=[
        "SELECT product_id FROM ads.ads_order_detail LIMIT 10"])
    agents = _build(llm, memory_store, doris=doris)
    agent = agents.get("sql")
    state = agent.run("查询", user_id="1", thread_id="th-reject")
    assert state["status"] == "waiting_confirm"
    final = agent.confirm("th-reject", approved=False, feedback="不允许")
    assert final["status"] == "cancelled"
    assert "取消" in final["answer"]


def test_sql_agent_no_confirm_when_disabled(memory_store):
    doris = DorisClient(client=httpx.Client(transport=doris_mock_transport()))
    llm = ScriptedLLM(responses=[
        "SELECT product_id FROM ads.ads_order_detail LIMIT 10", "分析"])
    agents = _build(llm, memory_store, doris=doris, confirm={"sql": False})
    state = agents.get("sql").run("查询", user_id="1")
    assert state["status"] == "success" and state["rows"]


def test_data_agent_tool_loop(memory_store):
    llm = ScriptedLLM(responses=[
        '{"action": "tool", "tool": "echarts_option", "args": {"columns": ["p"], "rows": [["A", 1]]}}',
        '{"action": "finish"}',
        "分析结论",
    ])
    agents = _build(llm, memory_store)
    state = agents.get("data").run("分析销售额", user_id="1")
    assert state["status"] == "success"
    assert state["steps"] == 1
    assert state["tool_calls"][0]["tool"] == "echarts_option"
    assert state["answer"] == "分析结论"


def test_tool_whitelist_enforced(memory_store):
    llm = ScriptedLLM(responses=['{"action": "tool", "tool": "report_generate", "args": {}}'])
    agents = _build(llm, memory_store)
    agent = agents.get("data")  # 白名单不含 report_generate
    # 直接调用越权工具
    with pytest.raises(ToolWhitelistError):
        agent.tools.execute("report_generate", {}, allowed=agent.tool_whitelist)
    # 图内规划越权工具 → 错误处理节点收尾
    state = agent.run("生成报告", user_id="1")
    assert state["status"] == "failed" and "白名单" in state["error"]


def test_report_agent(memory_store):
    llm = ScriptedLLM(responses=["# 销售报告\n## 概述\n内容"])
    agents = _build(llm, memory_store)
    state = agents.get("report").run("生成销售报告", user_id="1",
                                     extra_state={"kb_id": "1"})
    assert state["status"] == "success"
    assert state["answer"].startswith("# 销售报告")
    tools_used = [c["tool"] for c in state["tool_calls"]]
    assert "knowledge_search" in tools_used and "report_generate" in tools_used


def test_checkpoint_thread_isolation(memory_store):
    llm = ScriptedLLM(responses=["答案1", "答案2"])
    agents = _build(llm, memory_store)
    agent = agents.get("knowledge")
    s1 = agent.run("问题1", thread_id="t1", extra_state={"kb_id": "1"})
    s2 = agent.run("问题2", thread_id="t2", extra_state={"kb_id": "1"})
    assert s1["answer"] == "答案1" and s2["answer"] == "答案2"
    assert agent.get_state("t1")["values"]["answer"] == "答案1"
    assert agent.get_state("t2")["values"]["answer"] == "答案2"


def test_agent_registry_list(memory_store):
    agents = _build(ScriptedLLM(), memory_store)
    codes = {a["code"] for a in agents.list_agents()}
    assert codes == {"data", "sql", "knowledge", "report"}
