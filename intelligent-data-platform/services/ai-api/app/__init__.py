"""IDAP ai-api 应用包。

导入本包时把 ai-platform 库根目录加入 sys.path，
使 llm/embedding/rag/agents/tools/ask_data/prompts/vectorstore/observability/compat
可作为顶层包导入（目录名 ai-platform 含连字符，不能直接作为包名）。

路径优先级：环境变量 AI_PLATFORM_ROOT > 仓库内相对路径（monorepo 开发）。
Docker 镜像中 ai-platform 被 COPY 到 /app/ai-platform，由 AI_PLATFORM_ROOT 指定。
"""
from __future__ import annotations

import os
import sys
from pathlib import Path

# app/__init__.py → parents[3] = intelligent-data-platform 仓库根
_DEFAULT_AI_PLATFORM_ROOT = Path(__file__).resolve().parents[3] / "ai-platform"
AI_PLATFORM_ROOT = Path(
    os.environ.get("AI_PLATFORM_ROOT") or str(_DEFAULT_AI_PLATFORM_ROOT)
).resolve()

if str(AI_PLATFORM_ROOT) not in sys.path:
    sys.path.insert(0, str(AI_PLATFORM_ROOT))

__version__ = "1.0.0"