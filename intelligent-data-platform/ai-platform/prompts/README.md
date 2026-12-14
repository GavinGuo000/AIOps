# prompts — 提示词模板管理

- `templates.py`：内置模板 rag_answer / query_rewrite / sql_generation /
  ask_data_analysis / report_generation / data_analysis / rerank_score。
- `manager.py`：`PromptManager`（内置 + 运行时覆盖；render 缺变量抛 PromptError，
  禁止静默产出残缺 Prompt；variables 解析占位符）。

ai-api 用 ai_prompt 表中启用模板覆盖同名内置模板（code 对应）。

测试：`tests/test_prompts.py`。
