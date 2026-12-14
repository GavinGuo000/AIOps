"""智能问数包：Doris 客户端 / SQL 安全校验 / 脱敏 / ECharts / 流水线（惰性导出）。"""
from compat import make_lazy_getter

_LAZY = {
    "DorisClient": ".doris_client", "DorisError": ".doris_client",
    "DorisConnectionError": ".doris_client", "DorisQueryError": ".doris_client",
    "QueryResult": ".doris_client",
    "build_echarts_option": ".echarts",
    "DataMasker": ".masking", "mask_value": ".masking",
    "AskDataPipeline": ".pipeline", "AskDataRequest": ".pipeline",
    "AskDataResult": ".pipeline",
    "SQLGuard": ".sql_guard", "SQLSecurityError": ".sql_guard",
    "ValidationResult": ".sql_guard", "extract_sql": ".sql_guard",
}

__getattr__ = make_lazy_getter(__name__, _LAZY)

__all__ = list(_LAZY.keys())
