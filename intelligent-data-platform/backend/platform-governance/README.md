# platform-governance（数据治理）

## 职责

de_quality_rule CRUD、质量检查执行（Doris 聚合 SQL / Iceberg 抽样内存评估）、
de_quality_result 查询、de_metadata 元数据查询、de_lineage 血缘图（契约 §9）。

## 启动方式

非启动模块，由 `platform-web-api` 统一启动。

## 配置

| 环境变量 | 默认 | 说明 |
| --- | --- | --- |
| DORIS_FE_HOST / DORIS_QUERY_PORT | doris-fe / 9030 | 质量检查 JDBC（只读账号） |
| DORIS_READONLY_USER / DORIS_READONLY_PASSWORD | idap_reader / … | 检查 SQL 执行账号 |
| IDAP_QUALITY_SAMPLE_LIMIT | 1000 | Iceberg 抽样内存评估行数 |

## API（前缀 /api/v1）

- `/governance/rules` CRUD（de:quality:list/create/edit/delete）
- `POST /governance/rules/{id}/execute`（de:quality:execute）→ 返回本次 QualityResult
- `GET /governance/results?ruleId=&status=&tableName=`（de:quality:list）
- `GET /governance/metadata?sourceType=&databaseName=&tableName=&columnName=`（de:metadata:list）
- `GET /governance/lineage?table=`（de:lineage:list）→ `{table,nodes,edges}` 一跳上下游

## 执行分流（按 target_type）

- **DORIS**：`QualitySqlGenerator` 按规则类型生成单行聚合 SQL
  （`SELECT COUNT(*) AS total_count, <pass 表达式> AS pass_count FROM db.tbl`）：
  NOT_NULL→`COUNT(col)`、UNIQUE→`COUNT(DISTINCT col)`、GREATER_THAN/LESS_THAN→
  `SUM(CASE WHEN col >|< 阈值 ...)`、RANGE→`BETWEEN min AND max`、REGEX→`col REGEXP '...'`、
  TIMELINESS→`col >= NOW() - INTERVAL n MINUTE`；标识符白名单校验防注入。
- **ICEBERG**：复用 lakehouse `LakehouseService.sampleRows`（Parquet 扫描抽样
  ≤IDAP_QUALITY_SAMPLE_LIMIT 行）内存评估同语义谓词。
- 结果写 de_quality_result：total/pass/fail、pass_rate（2 位小数）、
  status（fail=0→PASS；severity=ERROR→FAIL（阻断）；否则 WARN）、
  detail_json（checkSql/mode/errorSamples/blocking/sampled）。
- 规则列表附带最近一次结果（status/lastRunAt/lastPassRate）。

## 说明与偏差

- KAFKA/MYSQL 目标类型暂不支持执行（返回 40000 明确提示），登记信息仍可保存。
- TIMELINESS 阈值语义 = 字段最大值不早于 NOW()-N 分钟（聚合 SQL 按行计数）。
- Iceberg 评估基于抽样行数（非全表），detail_json.sampled 标注；
  equality delete 表抽样可能含已删除行（lakehouse 扫描局限，见其 README）。
- 血缘为一跳（direct upstream/downstream），多跳展开由前端递归请求。
- pom 新增 platform-lakehouse 依赖（复用 Iceberg 抽样，避免重复实现扫描器）。

## 测试

```bash
mvn -pl platform-governance test   # 在 Docker 构建阶段或 CI 执行（开发机禁止构建）
```

覆盖：七类规则 SQL 模板与注入拒绝、Doris 聚合执行落库、severity 阻断、
Iceberg 抽样内存评估（NOT_NULL/RANGE）、血缘图组装、50300/40400、控制器权限注解。
