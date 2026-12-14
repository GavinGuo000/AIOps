# Agent 页面（pages/agent）

## 职责
LangGraph 智能体（data / sql / knowledge / report）的运行、人工确认、工具白名单查看，
以及基于 reactflow 的工作流图编排。

## 页面清单
| 文件 | 路由 | 说明 |
| --- | --- | --- |
| `list.tsx` | /agent/list | Agent 列表（非分页）+ 运行面板：runAgent 同步返回状态载荷 → 执行轨迹（tool_calls）/ 答案与报告（Markdown）/ 引用 / 动态表格（columns+rows）/ ECharts / timings；`waiting_confirm` 时批准/拒绝调 confirmAgent；getAgentRunState 按 thread_id 刷新检查点；listAgentTools 工具白名单抽屉 |
| `workflow.tsx` | /agent/workflow | reactflow 11 画布：LLM/RETRIEVAL/TOOL/CONDITION/HUMAN_CONFIRM 节点、属性抽屉（label + params JSON 校验）、保存（PUT 失败降级 localStorage 草稿 key `idap-agent-workflow-drafts`）、JSON 导出/导入、选择 Agent 时按配置初始化画布 |

## 使用 API（src/api/agent.ts，响应 snake_case）
`listAgents/getAgent/runAgent/confirmAgent/listAgentTools/getAgentRunState/saveAgentWorkflow`；
运行面板另用 `knowledgeApi.listKnowledgeBases` 填充知识库下拉。

## 权限码（与 05_seed.sql 一致）
`ai:agent:list|execute`（create/edit/delete 预留但后端无写接口）、`ai:workflow:list|edit`。

## 偏差
- **ai-api 未实现 Agent CRUD**：workflow 页保存调用 `PUT /ai/agents/{code}` 预期报错，
  页面捕获后提示并仍保存本地草稿（不造假成功），后端补齐后可直接提交。
- Agent 运行为**同步返回**（非流式），无实时 token 推送；执行日志以返回的 `tool_calls` 渲染。
- 工作流后端无独立存储端点，草稿仅存浏览器 localStorage，导出 JSON 可跨环境迁移。
