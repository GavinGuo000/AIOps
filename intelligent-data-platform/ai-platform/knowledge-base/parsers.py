"""文档解析器：PDF(pypdf) / DOCX(python-docx) / TXT / Markdown。

解析与切片、向量化相互独立（契约 6.4：独立服务逻辑）。
"""
from __future__ import annotations

import abc
import re
from dataclasses import dataclass, field
from pathlib import Path
from typing import Dict, List, Optional


class ParseError(Exception):
    """文档解析失败。"""


@dataclass
class ParsedDocument:
    """解析结果：纯文本 + 元数据（页数/段落数等）。"""

    text: str
    metadata: dict = field(default_factory=dict)


class BaseParser(abc.ABC):
    """解析器统一接口。"""

    file_types: tuple = ()

    @abc.abstractmethod
    def parse(self, file_path: str) -> ParsedDocument:
        """解析文件为纯文本。失败抛 ParseError。"""


class PdfParser(BaseParser):
    """PDF 解析（pypdf 4.1.0，逐页提取）。"""

    file_types = ("pdf",)

    def parse(self, file_path: str) -> ParsedDocument:
        try:
            from pypdf import PdfReader
        except ImportError as exc:
            raise ParseError("PDF 解析需要安装 pypdf==4.1.0") from exc
        try:
            reader = PdfReader(file_path)
            if reader.is_encrypted:
                # 尝试空密码解密（部分 PDF 仅设置权限密码）
                try:
                    reader.decrypt("")
                except Exception as exc:
                    raise ParseError("PDF 已加密，无法解析") from exc
            pages: List[str] = []
            for page in reader.pages:
                pages.append(page.extract_text() or "")
        except ParseError:
            raise
        except Exception as exc:
            raise ParseError(f"PDF 解析失败: {exc}") from exc
        text = "\n\n".join(p.strip() for p in pages if p.strip())
        if not text.strip():
            raise ParseError("PDF 无可提取文本（可能为扫描件，需 OCR）")
        return ParsedDocument(text=text, metadata={"pages": len(pages)})


class DocxParser(BaseParser):
    """DOCX 解析（python-docx 1.1.0，段落 + 表格）。"""

    file_types = ("docx",)

    def parse(self, file_path: str) -> ParsedDocument:
        try:
            import docx
        except ImportError as exc:
            raise ParseError("DOCX 解析需要安装 python-docx==1.1.0") from exc
        try:
            document = docx.Document(file_path)
            parts: List[str] = []
            for para in document.paragraphs:
                if para.text.strip():
                    parts.append(para.text.strip())
            for table in document.tables:
                for row in table.rows:
                    cells = [c.text.strip() for c in row.cells]
                    if any(cells):
                        parts.append(" | ".join(cells))
        except Exception as exc:
            raise ParseError(f"DOCX 解析失败: {exc}") from exc
        text = "\n".join(parts)
        if not text.strip():
            raise ParseError("DOCX 内容为空")
        return ParsedDocument(
            text=text,
            metadata={"paragraphs": len(document.paragraphs),
                      "tables": len(document.tables)},
        )


class TxtParser(BaseParser):
    """TXT 解析（utf-8 优先，gb18030 回退）。"""

    file_types = ("txt",)

    def parse(self, file_path: str) -> ParsedDocument:
        raw = Path(file_path).read_bytes()
        text: Optional[str] = None
        for encoding in ("utf-8-sig", "utf-8", "gb18030"):
            try:
                text = raw.decode(encoding)
                break
            except UnicodeDecodeError:
                continue
        if text is None:
            text = raw.decode("utf-8", errors="replace")
        if not text.strip():
            raise ParseError("TXT 内容为空")
        return ParsedDocument(text=text, metadata={"lines": text.count("\n") + 1})


class MarkdownParser(BaseParser):
    """Markdown 解析：保留标题结构，去除链接/图片/HTML 标签等噪声。"""

    file_types = ("md", "markdown")

    _IMG_RE = re.compile(r"!\[[^\]]*\]\([^)]*\)")
    _LINK_RE = re.compile(r"\[([^\]]+)\]\([^)]*\)")
    _HTML_RE = re.compile(r"<[^>]+>")

    def parse(self, file_path: str) -> ParsedDocument:
        raw = Path(file_path).read_bytes()
        try:
            text = raw.decode("utf-8-sig")
        except UnicodeDecodeError:
            text = raw.decode("gb18030", errors="replace")
        text = self._IMG_RE.sub("", text)
        text = self._LINK_RE.sub(r"\1", text)
        text = self._HTML_RE.sub("", text)
        if not text.strip():
            raise ParseError("Markdown 内容为空")
        headings = len(re.findall(r"^#{1,6}\s", text, flags=re.MULTILINE))
        return ParsedDocument(text=text, metadata={"headings": headings})


class ParserRegistry:
    """解析器注册表：按扩展名分发。"""

    def __init__(self, parsers: Optional[List[BaseParser]] = None):
        self._parsers: Dict[str, BaseParser] = {}
        for parser in parsers or [PdfParser(), DocxParser(), TxtParser(), MarkdownParser()]:
            self.register(parser)

    def register(self, parser: BaseParser) -> None:
        for ext in parser.file_types:
            self._parsers[ext.lower()] = parser

    def supported_types(self) -> List[str]:
        return sorted(self._parsers.keys())

    def get_parser(self, file_type: str) -> BaseParser:
        ext = file_type.lower().lstrip(".")
        if ext not in self._parsers:
            raise ParseError(f"不支持的文件类型: {file_type}，支持: {self.supported_types()}")
        return self._parsers[ext]

    def parse_file(self, file_path: str, file_type: Optional[str] = None) -> ParsedDocument:
        """解析文件；file_type 缺省从扩展名推断。"""
        ext = (file_type or Path(file_path).suffix.lstrip(".")).lower()
        return self.get_parser(ext).parse(file_path)
