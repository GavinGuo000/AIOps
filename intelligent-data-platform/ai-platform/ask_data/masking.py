"""查询结果脱敏：按列名规则 + 显式敏感列配置。

用户身份（X-User-Id / JWT sub）用于审计；admin 角色可豁免脱敏（服务层决定）。
"""
from __future__ import annotations

import re
from typing import Dict, List, Optional, Tuple

# 默认敏感列识别规则（列名正则 → 脱敏类型）
DEFAULT_SENSITIVE_PATTERNS = {
    "phone": r"phone|mobile|tel",
    "email": r"email|e_mail|mail",
    "id_card": r"id_card|idcard|identity",
    "bank_card": r"bank_card|card_no|bankcard",
    "password": r"password|passwd|pwd|secret",
    "address": r"address|addr",
}


def mask_value(kind: str, value) -> str:
    """按类型脱敏单个值。"""
    if value is None:
        return ""
    text = str(value)
    if not text:
        return ""
    if kind == "password":
        return "******"
    if kind == "phone":
        if len(text) >= 7:
            return text[:3] + "****" + text[-4:]
        return "***"
    if kind == "email":
        if "@" in text:
            name, domain = text.split("@", 1)
            return (name[:1] if name else "*") + "***@" + domain
        return text[:1] + "***"
    if kind == "id_card":
        if len(text) >= 8:
            return text[:3] + "***********" + text[-4:]
        return "***"
    if kind == "bank_card":
        if len(text) >= 10:
            return text[:6] + "******" + text[-4:]
        return "***"
    if kind == "address":
        if len(text) > 6:
            return text[:6] + "***"
        return "***"
    # 默认：保留首字符
    return text[:1] + "***"


class DataMasker:
    """结果脱敏器。"""

    def __init__(self, sensitive_columns: Optional[Dict[str, str]] = None,
                 extra_patterns: Optional[Dict[str, str]] = None,
                 enabled: bool = True):
        self.enabled = enabled
        self.sensitive_columns = {k.lower(): v for k, v in (sensitive_columns or {}).items()}
        patterns = dict(DEFAULT_SENSITIVE_PATTERNS)
        patterns.update(extra_patterns or {})
        self._patterns = [(kind, re.compile(pat, re.IGNORECASE))
                          for kind, pat in patterns.items()]

    def column_kind(self, column: str) -> Optional[str]:
        """识别列的敏感类型。"""
        lower = column.lower()
        if lower in self.sensitive_columns:
            return self.sensitive_columns[lower]
        for kind, pattern in self._patterns:
            if pattern.search(lower):
                return kind
        return None

    def mask_rows(self, columns: List[str], rows: List[list]) -> Tuple[List[list], List[str]]:
        """脱敏结果集，返回 (脱敏后行, 被脱敏列名列表)。"""
        if not self.enabled:
            return rows, []
        kinds = {i: self.column_kind(c) for i, c in enumerate(columns)}
        masked_columns = [columns[i] for i, k in kinds.items() if k]
        if not masked_columns:
            return rows, []
        masked_rows = []
        for row in rows:
            new_row = list(row)
            for i, kind in kinds.items():
                if kind and i < len(new_row):
                    new_row[i] = mask_value(kind, new_row[i])
            masked_rows.append(new_row)
        return masked_rows, masked_columns
