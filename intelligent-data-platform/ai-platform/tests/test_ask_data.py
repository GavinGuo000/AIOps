"""智能问数流水线测试（fake LLM + Doris MockTransport + 审计 sink）。"""
from __future__ import annotations

import json

import httpx
import pytest

from ask_data.doris_client import DorisClient
from ask_data.pipeline import AskDataPipeline, AskDataRequest
from observability import ExecutionRecorder
from tests.conftest import ScriptedLLM, doris_mock_transport


def _doris():
    return DorisClient(client=httpx.Client(transport=doris_mock_transport()))


def test_ask_data_success_flow():
    records = []
    llm = ScriptedLLM(responses=[
        "SELECT product_id, SUM(amount) AS total FROM ads.ads_order_detail "
        "GROUP BY product_id ORDER BY total DESC LIMIT 10",
        "最近30天销售额最高的是商品2001。",
    ])
    pipe = AskDataPipeline(llm, _doris(),
                           recorder=ExecutionRecorder(local_sink=records.append))
    result = pipe.run(AskDataRequest(
        question="最近30天销售额最高的10个商品是什么?",
        user_id="1", username="admin", roles=["admin"],
        allowed_tables={"ads.ads_order_detail"}, trace_id="t-1"))
    assert result.status == "SUCCESS"
    assert "LIMIT 10" in result.sql.upper() and "SET_VAR" in result.sql
    assert result.columns == ["product_id", "total"] and result.row_count == 2
    assert result.analysis == "最近30天销售额最高的是商品2001。"
    assert result.echarts_option.get("series")
    for stage in ("metadata_ms", "sql_generation_ms", "validate_ms",
                  "query_ms", "mask_ms", "analysis_ms", "total_ms"):
        assert stage in result.timings
    # 审计落库
    assert len(records) == 1
    audit = records[0]
    assert audit["scene"] == "ask_data" and audit["user_id"] == "1"
    assert audit["sql_text"] == result.sql and audit["status"] == "SUCCESS"
    assert audit["trace_id"] == "t-1"


def test_ask_data_unsafe_sql_fails_and_audits():
    records = []
    llm = ScriptedLLM(responses=["DROP TABLE ads.ads_order_detail"])
    pipe = AskDataPipeline(llm, _doris(),
                           recorder=ExecutionRecorder(local_sink=records.append))
    result = pipe.run(AskDataRequest(question="删表", user_id="2",
                                     allowed_tables={"ads.ads_order_detail"}))
    assert result.status == "FAILED" and "SQLSecurityError" in result.error_msg
    assert records[0]["status"] == "FAILED" and records[0]["user_id"] == "2"


def test_ask_data_masking_applied():
    def handler(request):
        body = json.loads(request.content)
        if "information_schema.columns" in body["stmt"] or body["stmt"].startswith("SHOW"):
            data = {"column_names": ["x"], "rows": [["ads_order_detail"]]}
        else:
            data = {"column_names": ["user_id", "phone", "amount"],
                    "rows": [["U001", "13812345678", 100]]}
        return httpx.Response(200, json={"code": 0, "data": data})

    doris = DorisClient(client=httpx.Client(transport=httpx.MockTransport(handler)))
    llm = ScriptedLLM(responses=["SELECT user_id, phone, amount FROM ads.ads_order_detail LIMIT 5",
                                 "分析"])
    pipe = AskDataPipeline(llm, doris)
    result = pipe.run(AskDataRequest(question="查询", user_id="3", roles=["analyst"],
                                     allowed_tables={"ads.ads_order_detail"}))
    assert result.status == "SUCCESS"
    assert result.rows[0][1] == "138****5678"
    assert "phone" in result.masked_columns


def test_doris_error_degrades():
    def handler(request):
        raise httpx.ConnectError("refused", request=request)

    doris = DorisClient(client=httpx.Client(transport=httpx.MockTransport(handler)))
    pipe = AskDataPipeline(ScriptedLLM(), doris)
    result = pipe.run(AskDataRequest(question="查询", user_id="4"))
    assert result.status == "FAILED" and "Doris" in result.error_msg
