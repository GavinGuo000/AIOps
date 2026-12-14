"""SQL 安全校验测试：注入 / DDL / DML / 多语句 / 越权表 / 越权字段 / LIMIT / 超时。

必须基于 AST（sqlglot），覆盖字符串黑名单绕不过的载荷。
"""
from __future__ import annotations

import pytest

pytest.importorskip("sqlglot")

from ask_data.sql_guard import SQLGuard, SQLSecurityError, extract_sql  # noqa: E402

ALLOWED_TABLES = {"ads.ads_order_detail", "ads.ads_product_sales"}
ALLOWED_COLUMNS = {"ads_order_detail": {"product_id", "amount", "stat_date", "order_id"}}


def _guard(**kwargs):
    return SQLGuard(allowed_tables=ALLOWED_TABLES, max_rows=100,
                    default_limit=50, timeout_seconds=30, **kwargs)


def test_valid_select_gets_limit_and_timeout():
    result = _guard().validate(
        "SELECT product_id, SUM(amount) AS total FROM ads.ads_order_detail "
        "GROUP BY product_id ORDER BY total DESC LIMIT 10")
    assert "LIMIT 10" in result.sql.upper()
    assert "SET_VAR" in result.sql and "query_timeout" in result.sql
    assert result.limit == 10
    assert "ads.ads_order_detail" in result.tables


def test_missing_limit_injected():
    result = _guard().validate("SELECT product_id FROM ads.ads_order_detail")
    assert result.limit == 50 and "LIMIT 50" in result.sql.upper()


def test_limit_capped_to_max_rows():
    result = _guard().validate("SELECT product_id FROM ads.ads_order_detail LIMIT 99999")
    assert result.limit == 100


def test_ddl_rejected():
    for sql in ("DROP TABLE ads.ads_order_detail",
                "CREATE TABLE t (id INT)",
                "ALTER TABLE ads.ads_order_detail ADD COLUMN x INT",
                "TRUNCATE TABLE ads.ads_order_detail"):
        with pytest.raises(SQLSecurityError):
            _guard().validate(sql)


def test_dml_rejected():
    for sql in ("INSERT INTO ads.ads_order_detail VALUES (1)",
                "UPDATE ads.ads_order_detail SET amount = 0",
                "DELETE FROM ads.ads_order_detail"):
        with pytest.raises(SQLSecurityError):
            _guard().validate(sql)


def test_multi_statement_rejected():
    for sql in ("SELECT 1; DROP TABLE ads.ads_order_detail",
                "SELECT product_id FROM ads.ads_order_detail; SELECT 2"):
        with pytest.raises(SQLSecurityError):
            _guard().validate(sql)


def test_injection_payloads_rejected():
    payloads = [
        # 注释截断 + 堆叠语句
        "SELECT product_id FROM ads.ads_order_detail WHERE 1=1 /* ; DROP TABLE x */",
        # UNION 越权表
        "SELECT product_id FROM ads.ads_order_detail "
        "UNION SELECT user_id FROM mysql.user",
        # 危险函数
        "SELECT sleep(10) FROM ads.ads_order_detail",
        "SELECT benchmark(1000000, md5('x')) FROM ads.ads_order_detail",
        # 文件导出
        "SELECT * FROM ads.ads_order_detail INTO OUTFILE '/tmp/x'",
        # 会话命令
        "SET query_timeout = 1",
        "SHOW TABLES",
        # 锁子句
        "SELECT product_id FROM ads.ads_order_detail FOR UPDATE",
    ]
    for sql in payloads:
        with pytest.raises(SQLSecurityError):
            _guard().validate(sql)


def test_comment_payload_neutralized():
    # 合法查询夹带注释：AST 重新生成后注释被剥离
    result = _guard().validate(
        "SELECT product_id /* 恶意注释 ; DROP TABLE x */ FROM ads.ads_order_detail")
    assert "DROP" not in result.sql.upper() and "恶意注释" not in result.sql


def test_unauthorized_table_rejected():
    with pytest.raises(SQLSecurityError, match="越权表"):
        _guard().validate("SELECT * FROM ads.secret_table")
    with pytest.raises(SQLSecurityError):
        _guard().validate("SELECT column_name FROM information_schema.columns")


def test_unauthorized_column_rejected():
    guard = _guard(allowed_columns=ALLOWED_COLUMNS)
    with pytest.raises(SQLSecurityError, match="越权字段"):
        guard.validate("SELECT user_id FROM ads.ads_order_detail")
    # 限定表名的越权字段
    with pytest.raises(SQLSecurityError, match="越权字段"):
        guard.validate("SELECT ads_order_detail.user_id FROM ads.ads_order_detail")


def test_star_rejected_under_column_policy_but_count_ok():
    guard = _guard(allowed_columns=ALLOWED_COLUMNS)
    with pytest.raises(SQLSecurityError, match="通配"):
        guard.validate("SELECT * FROM ads.ads_order_detail")
    result = guard.validate("SELECT COUNT(*) FROM ads.ads_order_detail")
    assert result.limit == 50


def test_allowed_columns_pass():
    guard = _guard(allowed_columns=ALLOWED_COLUMNS)
    result = guard.validate(
        "SELECT product_id, SUM(amount) FROM ads.ads_order_detail "
        "WHERE stat_date >= '2026-11-01' GROUP BY product_id LIMIT 10")
    assert result.limit == 10


def test_cte_and_subquery_allowed():
    sql = ("WITH t AS (SELECT product_id, amount FROM ads.ads_order_detail) "
           "SELECT product_id FROM t WHERE amount > 100 LIMIT 5")
    result = _guard().validate(sql)
    assert result.limit == 5
    result2 = _guard().validate(
        "SELECT product_id FROM (SELECT product_id FROM ads.ads_order_detail) x LIMIT 5")
    assert result2.limit == 5


def test_union_within_whitelist_allowed():
    result = _guard().validate(
        "SELECT product_id FROM ads.ads_order_detail "
        "UNION SELECT product_id FROM ads.ads_product_sales LIMIT 20")
    assert result.limit == 20


def test_system_db_rejected_without_whitelist():
    guard = SQLGuard()  # 未配置白名单也禁止系统库
    with pytest.raises(SQLSecurityError):
        guard.validate("SELECT * FROM information_schema.tables")


def test_empty_and_garbage():
    with pytest.raises(SQLSecurityError):
        _guard().validate("")
    with pytest.raises(SQLSecurityError):
        _guard().validate("这不是SQL")


def test_extract_sql_fences():
    assert extract_sql("```sql\nSELECT 1\n```") == "SELECT 1"
    assert extract_sql("  SELECT 1  ") == "SELECT 1"
