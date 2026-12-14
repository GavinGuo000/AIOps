"""兼容工具：目录名带连字符的包加载与 sys.path 处理。

仓库目录 ai-platform / knowledge-base 含连字符，不是合法 Python 包名：
- ai-platform 根目录通过 ensure_root_on_path() 加入 sys.path，
  其下 llm/embedding/rag/agents 等子目录作为顶层包导入；
- knowledge-base 通过 load_hyphen_package() 以别名 knowledge_base 加载，
  内部相对导入正常工作。
"""
from __future__ import annotations

import importlib.util
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent


def ensure_root_on_path() -> None:
    """把 ai-platform 根目录加入 sys.path（幂等）。"""
    root_str = str(ROOT)
    if root_str not in sys.path:
        sys.path.insert(0, root_str)


def make_lazy_getter(package_name: str, mapping: dict):
    """生成模块级 __getattr__（PEP 562 惰性导出）。

    避免包 __init__ 连带导入重依赖（httpx/pymilvus 等），
    纯逻辑子模块（base/模板/算法）可独立导入与测试。
    """
    import importlib

    def __getattr__(name: str):
        if name in mapping:
            module = importlib.import_module(mapping[name], package_name)
            return getattr(module, name)
        raise AttributeError(f"module {package_name!r} has no attribute {name!r}")

    return __getattr__


def load_hyphen_package(dirname: str, alias: str):
    """加载连字符目录为可导入包（如 knowledge-base → knowledge_base）。"""
    ensure_root_on_path()
    if alias in sys.modules:
        return sys.modules[alias]
    pkg_dir = ROOT / dirname
    init_file = pkg_dir / "__init__.py"
    if not init_file.exists():
        raise ImportError(f"目录 {pkg_dir} 缺少 __init__.py，无法作为包加载")
    spec = importlib.util.spec_from_file_location(
        alias, init_file, submodule_search_locations=[str(pkg_dir)])
    module = importlib.util.module_from_spec(spec)
    sys.modules[alias] = module
    spec.loader.exec_module(module)
    return module
