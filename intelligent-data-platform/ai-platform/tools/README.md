# tools — 工具白名单注册

- `registry.py`：`ToolRegistry`（register/get/list_tools/execute）。
  `execute(name, args, allowed)` 强制白名单校验；记录每次调用耗时/错误（执行日志载体）；
  `needs_confirmation` 判断高风险工具（risk_level=high 或 requires_confirmation）。
- `doris_tools.py`：doris_metadata（库表结构）、doris_query（AST 校验+白名单+LIMIT+超时+脱敏）。
- `knowledge_tools.py`：knowledge_search（复用 RAG 检索阶段）。
- `report_tools.py`：report_generate（LLM 生成 Markdown 报告）。
- `echarts_tools.py`：echarts_option（确定性图表配置生成）。

工具以原生 callable 注册（不依赖 langchain Tool 抽象），白名单来自 ai_agent_tool 表。

测试：白名单用例见 `tests/test_agents.py`。
