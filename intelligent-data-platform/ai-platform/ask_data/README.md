# ask_data — 智能问数核心

流程：Doris 元数据读取 → LLM 生成 SQL → sqlglot AST 安全校验 → 只读账号执行 →
结果脱敏 → LLM 分析 → 文字 + 表格 + ECharts option；SQL 审计落 ai_execution_log。

- `doris_client.py`：Doris FE HTTP Query API（POST /api/query/{db}，Basic Auth 只读账号
  idap_reader）。Python 版本矩阵无 MySQL 驱动，故用 FE 自带 HTTP 查询通道；
  超时双保险（SET_VAR 提示 + httpx 超时）。
- `sql_guard.py`：**AST 级**校验（禁止仅字符串黑名单）：单语句、仅 SELECT（含 UNION/CTE/子查询）、
  禁 DDL/DML/事务/会话命令/危险函数/INTO/锁子句、表级+字段级白名单（字段策略下禁 SELECT *，
  COUNT(*) 除外）、强制 LIMIT（缺失补默认/超限截断）、SET_VAR(query_timeout) 注入、
  输出为 AST 重新生成 SQL（剥离注释载荷）。
- `masking.py`：按列名规则（phone/email/id_card/bank_card/password/address）+ 显式敏感列脱敏；
  admin 角色豁免（服务层决定）。
- `echarts.py`：确定性图表构建（日期→折线；单系列少量类目→饼图；其余→柱状）。
- `pipeline.py`：`AskDataPipeline.run(AskDataRequest)` 全流程 + 审计（用户身份传递）。

测试：`tests/test_sql_guard.py`（注入/DDL/越权表/字段）、`tests/test_ask_data.py`（全流程）。
