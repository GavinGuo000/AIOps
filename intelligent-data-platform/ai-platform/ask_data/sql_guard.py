"""SQL 安全校验器：基于 sqlglot AST（禁止仅字符串黑名单）。

校验规则：
1. 仅单条语句，且必须是 SELECT（含 UNION/CTE/子查询）；
2. 禁止任何 DDL/DML/事务/会话命令节点（任意层级）；
3. 禁止危险函数（sleep/benchmark/load_file 等）与 INTO/OUTFILE/锁子句；
4. 表级权限白名单（支持 db.table / table / db.* 三种粒度）；
5. 字段级权限白名单（配置后禁止 SELECT * 通配，COUNT(*) 除外）；
6. 强制 LIMIT（缺失补默认值，超限截断到 max_rows）；
7. 注入 SET_VAR(query_timeout) 超时提示（AST 级，非字符串拼接）；
8. 输出为 AST 重新生成的 SQL（天然剥离注释类注入载荷）。
"""
from __future__ import annotations

import logging
from dataclasses import dataclass, field
from typing import Dict, List, Optional, Set

import sqlglot
from sqlglot import exp

logger = logging.getLogger(__name__)

# 系统库默认禁止访问（除非显式加入白名单）
_SYSTEM_DATABASES = {"information_schema", "mysql", "__internal_schema", "sys", "performance_schema"}

# 危险函数（任意位置出现即拒绝）
_DANGEROUS_FUNCTIONS = {
    "sleep", "benchmark", "load_file", "sys_exec", "sys_eval",
    "outfile", "dumpfile", "exec", "execute", "xp_cmdshell",
}


class SQLSecurityError(Exception):
    """SQL 安全校验失败（对应业务错误 400xx）。"""

    def __init__(self, reason: str, sql: str = ""):
        super().__init__(reason)
        self.reason = reason
        self.sql = sql


@dataclass
class ValidationResult:
    """校验通过结果。"""

    sql: str                       # 重新生成的安全 SQL（含 LIMIT 与超时提示）
    tables: List[str] = field(default_factory=list)
    columns: List[str] = field(default_factory=list)
    limit: int = 0
    timeout_seconds: int = 30
    warnings: List[str] = field(default_factory=list)


def _forbidden_node_types() -> tuple:
    """禁止出现在任意层级的节点类型（防御性取存在的类型）。"""
    names = [
        "Insert", "Update", "Delete", "Drop", "Create", "Alter",
        "TruncateTable", "Command", "Grant", "Revoke", "Transaction",
        "Commit", "Rollback", "Set", "SetItem", "Use", "Into", "Copy",
        "Show", "Describe", "Lock", "Merge", "Export", "LoadData",
    ]
    types = []
    for name in names:
        cls = getattr(exp, name, None)
        if cls is not None and isinstance(cls, type):
            types.append(cls)
    return tuple(types)


_FORBIDDEN_NODES = _forbidden_node_types()


class SQLGuard:
    """Doris 只读 SQL 安全校验器。"""

    def __init__(self, allowed_tables: Optional[Set[str]] = None,
                 allowed_columns: Optional[Dict[str, Set[str]]] = None,
                 max_rows: int = 1000, default_limit: int = 200,
                 timeout_seconds: int = 30, dialect: str = "doris"):
        self.allowed_tables = {t.lower() for t in allowed_tables} if allowed_tables else None
        self.allowed_columns = (
            {k.lower(): {c.lower() for c in v} for k, v in allowed_columns.items()}
            if allowed_columns else None
        )
        self.max_rows = max_rows
        self.default_limit = min(default_limit, max_rows)
        self.timeout_seconds = timeout_seconds
        self.dialect = dialect

    # ---- 白名单匹配 ----
    def _table_allowed(self, db: str, name: str) -> bool:
        if self.allowed_tables is None:
            # 未配置白名单时仍禁止系统库
            return db.lower() not in _SYSTEM_DATABASES
        full = f"{db}.{name}".lower() if db else name.lower()
        for entry in self.allowed_tables:
            if entry.endswith(".*"):
                if db and db.lower() == entry[:-2]:
                    return True
            elif "." in entry:
                if full == entry:
                    return True
            else:
                if name.lower() == entry:
                    return True
        return False

    def _columns_for_table(self, table_ref: str) -> Optional[Set[str]]:
        """查某表的字段白名单；None 表示该表无字段级限制。"""
        if self.allowed_columns is None:
            return None
        ref = table_ref.lower()
        if ref in self.allowed_columns:
            return self.allowed_columns[ref]
        # 裸表名匹配 db.table 键
        bare = ref.split(".")[-1]
        for key, cols in self.allowed_columns.items():
            if key.split(".")[-1] == bare:
                return cols
        return None

    # ---- 主校验 ----
    def validate(self, sql: str) -> ValidationResult:
        if not sql or not sql.strip():
            raise SQLSecurityError("SQL 为空", sql)
        warnings: List[str] = []

        # 1. 解析（AST 级，注释载荷在重新生成时被剥离）
        try:
            statements = [s for s in sqlglot.parse(sql, read=self.dialect) if s is not None]
        except sqlglot.errors.ParseError as exc:
            raise SQLSecurityError(f"SQL 解析失败: {exc}", sql) from exc
        if len(statements) != 1:
            raise SQLSecurityError("禁止多语句执行", sql)
        ast = statements[0]

        # 2. 顶层必须是查询
        if not isinstance(ast, (exp.Select, exp.Union, exp.Except, exp.Intersect, exp.Subquery)):
            raise SQLSecurityError(
                f"仅允许 SELECT 查询，检测到 {type(ast).__name__}", sql)

        # 3. 任意层级禁止危险节点
        for node in ast.walk():
            if isinstance(node, _FORBIDDEN_NODES):
                raise SQLSecurityError(
                    f"禁止的语句/节点类型: {type(node).__name__}", sql)
        # 危险函数
        for func in ast.find_all(exp.Anonymous):
            if (func.name or "").lower() in _DANGEROUS_FUNCTIONS:
                raise SQLSecurityError(f"禁止的函数: {func.name}", sql)
        # 锁子句（FOR UPDATE / LOCK IN SHARE MODE）
        if ast.find(exp.Lock) is not None:
            raise SQLSecurityError("禁止锁定子句（只读查询）", sql)

        # 4. 表级权限
        cte_names = {cte.alias_or_name.lower() for cte in ast.find_all(exp.CTE)}
        tables: List[str] = []
        for table in ast.find_all(exp.Table):
            name = table.name
            db = table.db or ""
            if not db and name.lower() in cte_names:
                continue  # CTE 引用不是物理表
            full = f"{db}.{name}" if db else name
            tables.append(full)
            if not self._table_allowed(db, name):
                raise SQLSecurityError(f"越权表: {full}（不在白名单内）", sql)
            if db.lower() in _SYSTEM_DATABASES and self.allowed_tables is not None:
                # 显式白名单也默认不放行系统库，除非精确列出
                if not any(e == f"{db}.{name}".lower() for e in self.allowed_tables):
                    raise SQLSecurityError(f"禁止访问系统库: {db}", sql)

        # 5. 字段级权限
        columns: List[str] = []
        referenced = [t for t in ast.find_all(exp.Table)
                      if t.name.lower() not in cte_names or t.db]
        has_column_policy = self.allowed_columns is not None and any(
            self._columns_for_table(t.name) is not None for t in referenced
        )
        if has_column_policy:
            # 通配符会绕过字段级权限（COUNT(*) 除外）
            for star in ast.find_all(exp.Star):
                if isinstance(star.parent, exp.Count):
                    continue
                raise SQLSecurityError(
                    "已配置字段级权限，禁止 SELECT * 通配，请显式列出字段", sql)
        for col in ast.find_all(exp.Column):
            if isinstance(col.this, exp.Star):
                continue
            col_name = col.name
            columns.append(col_name)
            if self.allowed_columns is None:
                continue
            if col.table:
                allowed = self._columns_for_table(col.table)
                if allowed is not None and "*" not in allowed and col_name.lower() not in allowed:
                    raise SQLSecurityError(
                        f"越权字段: {col.table}.{col_name}", sql)
            else:
                # 无表限定：所有受限制表的并集必须包含该字段
                restricted = [self._columns_for_table(t.name) for t in referenced]
                restricted = [s for s in restricted if s is not None]
                if restricted and not any("*" in s for s in restricted):
                    union = set().union(*restricted)
                    if col_name.lower() not in union:
                        raise SQLSecurityError(f"越权字段: {col_name}", sql)

        # 6. 强制 LIMIT
        limit_value = self._enforce_limit(ast)

        # 7. 超时提示（AST 注入 SET_VAR）
        self._inject_timeout_hint(ast, warnings)

        safe_sql = ast.sql(dialect=self.dialect)
        return ValidationResult(
            sql=safe_sql, tables=sorted(set(tables)),
            columns=sorted(set(columns)), limit=limit_value,
            timeout_seconds=self.timeout_seconds, warnings=warnings,
        )

    def _enforce_limit(self, ast) -> int:
        """缺失补默认 LIMIT，超限截断。返回最终 limit。"""
        if isinstance(ast, exp.Select):
            limit = ast.args.get("limit")
            if limit is None:
                ast.limit(self.default_limit, copy=False)
                return self.default_limit
            value = self._limit_value(limit)
            if value > self.max_rows:
                ast.limit(self.max_rows, copy=False)
                return self.max_rows
            return value
        # UNION/EXCEPT/INTERSECT：整体加 LIMIT
        limit = ast.args.get("limit")
        if limit is None:
            ast.set("limit", exp.Limit(expression=exp.Literal.number(self.default_limit)))
            return self.default_limit
        value = self._limit_value(limit)
        if value > self.max_rows:
            ast.set("limit", exp.Limit(expression=exp.Literal.number(self.max_rows)))
            return self.max_rows
        return value

    def _limit_value(self, limit: exp.Limit) -> int:
        literal = limit.expression
        if not isinstance(literal, exp.Literal) or literal.is_string:
            raise SQLSecurityError("LIMIT 必须为数字字面量")
        try:
            return int(literal.this)
        except (TypeError, ValueError) as exc:
            raise SQLSecurityError("LIMIT 值非法") from exc

    def _inject_timeout_hint(self, ast, warnings: List[str]) -> None:
        """向最外层 SELECT 注入 SET_VAR(query_timeout=N)。"""
        target = ast if isinstance(ast, exp.Select) else ast.find(exp.Select)
        if target is None:
            return
        try:
            hint = exp.Hint(expressions=[
                exp.Anonymous(
                    this="SET_VAR",
                    expressions=[
                        exp.EQ(this=exp.column("query_timeout"),
                               expression=exp.Literal.number(self.timeout_seconds)),
                    ],
                ),
            ])
            target.set("hint", hint)
        except Exception as exc:
            # 注入失败不阻断：客户端超时仍然生效
            warnings.append(f"超时提示注入失败（客户端超时兜底）: {exc}")
            logger.warning("SET_VAR 注入失败: %s", exc)


def extract_sql(text: str) -> str:
    """从 LLM 输出中提取 SQL（剥离 Markdown 代码块与多余说明）。"""
    cleaned = text.strip()
    if cleaned.startswith("```"):
        lines = cleaned.splitlines()
        # 去掉首行 ```sql 与末尾 ```
        if lines and lines[0].startswith("```"):
            lines = lines[1:]
        if lines and lines[-1].strip().startswith("```"):
            lines = lines[:-1]
        cleaned = "\n".join(lines).strip()
    return cleaned
