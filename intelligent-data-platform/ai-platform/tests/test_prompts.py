"""提示词模板管理测试。"""
from __future__ import annotations

import pytest

from prompts.manager import PromptError, PromptManager
from prompts.templates import DEFAULT_TEMPLATES


def test_builtin_templates_present():
    for code in ("rag_answer", "query_rewrite", "sql_generation",
                 "ask_data_analysis", "report_generation", "rerank_score"):
        assert code in DEFAULT_TEMPLATES


def test_render_and_variables():
    pm = PromptManager()
    text = pm.render("rag_answer", context="上下文内容", question="问题内容")
    assert "上下文内容" in text and "问题内容" in text
    assert set(pm.variables("rag_answer")) == {"context", "question"}


def test_missing_variable_raises():
    pm = PromptManager()
    with pytest.raises(PromptError):
        pm.render("rag_answer", context="只有上下文")


def test_override_and_unknown():
    pm = PromptManager(overrides={"rag_answer": "自定义 {question}"})
    assert pm.render("rag_answer", question="q") == "自定义 q"
    with pytest.raises(PromptError):
        pm.get_template("not_exist")


def test_list_templates():
    pm = PromptManager()
    codes = [t["code"] for t in pm.list_templates()]
    assert "sql_generation" in codes
