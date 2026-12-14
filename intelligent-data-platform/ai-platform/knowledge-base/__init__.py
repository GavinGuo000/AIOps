"""知识库处理包：解析器 / 切片器 / 索引器。

目录名含连字符，通过 compat.load_hyphen_package("knowledge-base", "knowledge_base") 导入。
"""
from .chunker import Chunk, ChunkError, SlidingWindowChunker
from .indexer import (
    STATUS_CHUNKING, STATUS_EMBEDDING, STATUS_FAILED, STATUS_INDEXED,
    STATUS_PARSING, STATUS_UPLOADED, ChunkRecord, DocumentIndexer, IndexHooks,
    IndexResult,
)
from .parsers import (
    DocxParser, MarkdownParser, ParsedDocument, ParseError, ParserRegistry,
    PdfParser, TxtParser,
)

__all__ = [
    "Chunk", "ChunkError", "SlidingWindowChunker",
    "ChunkRecord", "DocumentIndexer", "IndexHooks", "IndexResult",
    "STATUS_UPLOADED", "STATUS_PARSING", "STATUS_CHUNKING", "STATUS_EMBEDDING",
    "STATUS_INDEXED", "STATUS_FAILED",
    "ParsedDocument", "ParseError", "ParserRegistry",
    "PdfParser", "DocxParser", "TxtParser", "MarkdownParser",
]
