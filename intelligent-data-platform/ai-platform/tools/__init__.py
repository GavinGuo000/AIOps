"""工具包：白名单注册表 + Doris/知识库/报告/ECharts 工具（惰性导出）。"""
from compat import make_lazy_getter

_LAZY = {
    "ToolRegistry": ".registry", "ToolSpec": ".registry",
    "ToolCallResult": ".registry", "ToolWhitelistError": ".registry",
    "ToolNotFoundError": ".registry", "ToolExecutionError": ".registry",
    "make_doris_metadata_tool": ".doris_tools", "make_doris_query_tool": ".doris_tools",
    "make_knowledge_search_tool": ".knowledge_tools",
    "make_report_generate_tool": ".report_tools", "make_echarts_tool": ".echarts_tools",
}

__getattr__ = make_lazy_getter(__name__, _LAZY)

__all__ = list(_LAZY.keys())
