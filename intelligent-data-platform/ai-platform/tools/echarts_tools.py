"""ECharts 工具：根据查询结果生成图表配置。"""
from __future__ import annotations

from typing import List

from ask_data.echarts import build_echarts_option

from .registry import ToolSpec


def make_echarts_tool() -> ToolSpec:
    """ECharts option 生成工具（确定性算法，无外部依赖）。"""

    def echarts_option(columns: List[str], rows: List[list],
                       title: str = "查询结果") -> dict:
        return build_echarts_option(columns, rows, title=title)

    return ToolSpec(
        name="echarts_option",
        description="根据查询结果（列名+行数据）生成 ECharts 图表配置",
        func=echarts_option,
        permission_code="ai:askdata:query",
        risk_level="low",
    )
