"""SQL 安全校验 API 侧测试（需 sqlglot，CI/Docker 运行；本地缺依赖自动跳过）。

直接调用 ai-platform SQLGuard：合法 SELECT 补 LIMIT + SET_VAR 超时提示；
DROP / 多语句 / 越权表拒绝。
"""
from __future__ import annotations

import unittest

try:
    import sqlglot  # noqa: F401

    _SQLGLOT_OK = True
except ImportError:
    _SQLGLOT_OK = False


@unittest.skipUnless(_SQLGLOT_OK, "缺少 sqlglot，SQL 校验测试跳过")
class SQLGuardApiTest(unittest.TestCase):
    """问数 SQL 安全边界。"""

    @classmethod
    def setUpClass(cls):
        from ask_data.sql_guard import SQLGuard, SQLSecurityError

        cls.SQLGuard = SQLGuard
        cls.SQLSecurityError = SQLSecurityError

    def test_select_adds_limit_and_timeout(self):
        guard = self.SQLGuard(allowed_tables={"ads.ads_order"},
                              max_rows=100, timeout_seconds=30)
        result = guard.validate("SELECT amount FROM ads.ads_order")
        upper = result.sql.upper()
        self.assertIn("LIMIT", upper)
        self.assertIn("SET_VAR", upper)
        self.assertIn("QUERY_TIMEOUT", upper)
        self.assertLessEqual(result.limit, 100)

    def test_drop_rejected(self):
        guard = self.SQLGuard()
        with self.assertRaises(self.SQLSecurityError):
            guard.validate("DROP TABLE ads.ads_order")

    def test_multi_statement_rejected(self):
        guard = self.SQLGuard()
        with self.assertRaises(self.SQLSecurityError):
            guard.validate("SELECT 1; SELECT 2")

    def test_table_not_in_whitelist(self):
        guard = self.SQLGuard(allowed_tables={"ads.ads_order"})
        with self.assertRaises(self.SQLSecurityError):
            guard.validate("SELECT * FROM ads.secret_table")

    def test_write_statement_rejected(self):
        guard = self.SQLGuard()
        with self.assertRaises(self.SQLSecurityError):
            guard.validate("INSERT INTO ads.ads_order VALUES (1)")


if __name__ == "__main__":
    unittest.main()