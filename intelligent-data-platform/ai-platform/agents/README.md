# agents — LangGraph 四个 Agent

每个 Agent 具备：State(TypedDict) / Node / Edge / Tool 白名单 / Checkpoint(MemorySaver) /
ErrorHandler / 执行日志 / 人工确认节点（interrupt_before=["human_confirm"]）。

| Agent | 图 | 默认工具白名单 |
| --- | --- | --- |
| Data | plan→(confirm)→tool_execute 循环→analyze→finalize | doris_metadata, doris_query, echarts_option |
| SQL | read_metadata→generate_sql→validate_sql→(confirm)→execute→analyze→finalize | doris_metadata, doris_query |
| Knowledge | rewrite→retrieve→generate→finalize | knowledge_search |
| Report | prepare→(confirm)→gather→write_report→finalize | doris_query, knowledge_search, report_generate |

- 人工确认：图在 human_confirm 前暂停（status=waiting_confirm）；
  `agent.confirm(thread_id, approved)` 通过 `update_state(as_node="human_confirm")` +
  `invoke(None)` 恢复（同意→执行；拒绝→取消收尾）。
- SQL 校验失败自动重试（最多 2 次），仍失败走 error_handler。
- 工具调用必须命中白名单（ToolRegistry.execute 强制），越权抛 ToolWhitelistError。
- `registry.py`：`build_default_agents` 默认装配；ai-api 按 ai_agent/ai_agent_tool 表装配。
- Checkpoint 为进程内 MemorySaver（契约要求），thread_id 隔离会话。

测试：`tests/test_agents.py`（图执行/确认/拒绝/白名单/检查点隔离）。
