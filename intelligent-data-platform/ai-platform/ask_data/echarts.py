"""ECharts option 生成：根据结果集形状确定性构建图表配置。

规则：
- 首个文本列为类目轴，数值列为系列（最多 5 个）；
- 类目形如日期 → 折线图；单系列且类目 ≤ 8 → 饼图；其余 → 柱状图；
- 无数值列或空结果 → 返回带空系列的占位 option（不造假数据）。
"""
from __future__ import annotations

import re
from typing import List, Optional

_DATE_RE = re.compile(r"^\d{4}[-/]\d{1,2}([-/]\d{1,2})?")
_MAX_SERIES = 5


def _is_number(value) -> bool:
    if isinstance(value, bool):
        return False
    if isinstance(value, (int, float)):
        return True
    if isinstance(value, str):
        try:
            float(value)
            return True
        except ValueError:
            return False
    return False


def _to_number(value):
    return float(value) if isinstance(value, str) else value


def build_echarts_option(columns: List[str], rows: List[list],
                         title: str = "查询结果") -> dict:
    """构建 ECharts option（可直接交给前端 echarts-for-react 渲染）。"""
    base = {"title": {"text": title, "left": "center"},
            "tooltip": {"trigger": "axis"}, "legend": {"top": 30}}
    if not columns or not rows:
        base.update({"xAxis": {"type": "category", "data": []},
                     "yAxis": {"type": "value"}, "series": []})
        return base

    # 列分类：数值列 vs 类目列
    numeric_idx = []
    category_idx = []
    for i, col in enumerate(columns):
        values = [r[i] for r in rows if i < len(r) and r[i] is not None]
        if values and all(_is_number(v) for v in values):
            numeric_idx.append(i)
        else:
            category_idx.append(i)

    if not numeric_idx:
        base.update({"xAxis": {"type": "category", "data": []},
                     "yAxis": {"type": "value"}, "series": []})
        return base

    cat_i = category_idx[0] if category_idx else None
    categories = ([str(r[cat_i]) for r in rows] if cat_i is not None
                  else [str(i + 1) for i in range(len(rows))])
    series_cols = numeric_idx[:_MAX_SERIES]

    # 类目为日期 → 折线图（优先于饼图判断）
    is_date_axis = cat_i is not None and bool(categories) and all(
        _DATE_RE.match(c) for c in categories if c)
    # 单系列 + 少量类目 + 非日期 → 饼图
    if len(series_cols) == 1 and len(rows) <= 8 and not is_date_axis:
        si = series_cols[0]
        base["tooltip"] = {"trigger": "item"}
        base["series"] = [{
            "name": columns[si], "type": "pie", "radius": "60%",
            "data": [
                {"name": categories[i], "value": _to_number(r[si]) if si < len(r) else 0}
                for i, r in enumerate(rows)
            ],
        }]
        base.pop("xAxis", None)
        base.pop("yAxis", None)
        return base

    chart_type = "line" if is_date_axis else "bar"
    base.update({
        "grid": {"top": 70, "left": 50, "right": 30, "bottom": 40},
        "xAxis": {"type": "category", "data": categories},
        "yAxis": {"type": "value"},
        "series": [
            {"name": columns[si], "type": chart_type,
             "data": [_to_number(r[si]) if si < len(r) and _is_number(r[si]) else 0
                      for r in rows]}
            for si in series_cols
        ],
    })
    return base
