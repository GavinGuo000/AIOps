"""解析器与切片器测试（PDF/DOCX/TXT/Markdown + 重叠窗口）。"""
from __future__ import annotations

import pytest

from compat import load_hyphen_package

kb = load_hyphen_package("knowledge-base", "knowledge_base")


def test_txt_parser(tmp_path):
    f = tmp_path / "a.txt"
    f.write_text("订单业务说明\n第二行", encoding="utf-8")
    parsed = kb.TxtParser().parse(str(f))
    assert "订单业务说明" in parsed.text


def test_txt_gb18030_fallback(tmp_path):
    f = tmp_path / "b.txt"
    f.write_bytes("中文内容".encode("gb18030"))
    assert "中文内容" in kb.TxtParser().parse(str(f)).text


def test_markdown_parser(tmp_path):
    f = tmp_path / "c.md"
    f.write_text("# 标题\n[链接](http://x) 正文\n![图](http://y)\n<div>html</div>",
                 encoding="utf-8")
    parsed = kb.MarkdownParser().parse(str(f))
    assert "链接" in parsed.text and "http" not in parsed.text
    assert "<div>" not in parsed.text
    assert parsed.metadata["headings"] == 1


def test_docx_parser(tmp_path):
    docx = pytest.importorskip("docx")
    f = tmp_path / "d.docx"
    doc = docx.Document()
    doc.add_paragraph("第一段内容")
    table = doc.add_table(rows=1, cols=2)
    table.cell(0, 0).text = "列一"
    table.cell(0, 1).text = "列二"
    doc.save(str(f))
    parsed = kb.DocxParser().parse(str(f))
    assert "第一段内容" in parsed.text and "列一 | 列二" in parsed.text


def test_pdf_parser(tmp_path):
    pytest.importorskip("pypdf")
    # 最小合法 PDF（Helvetica 文本对象）
    pdf_bytes = (
        b"%PDF-1.4\n"
        b"1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n"
        b"2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n"
        b"3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]"
        b"/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>endobj\n"
        b"4 0 obj<</Length 44>>stream\n"
        b"BT /F1 24 Tf 72 720 Td (Hello PDF) Tj ET\n"
        b"endstream endobj\n"
        b"5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj\n"
        b"trailer<</Root 1 0 R/Size 6>>\n%%EOF"
    )
    f = tmp_path / "e.pdf"
    f.write_bytes(pdf_bytes)
    parsed = kb.PdfParser().parse(str(f))
    assert "Hello PDF" in parsed.text
    assert parsed.metadata["pages"] == 1


def test_registry_dispatch_and_unsupported(tmp_path):
    reg = kb.ParserRegistry()
    assert set(reg.supported_types()) >= {"pdf", "docx", "txt", "md"}
    f = tmp_path / "x.txt"
    f.write_text("内容", encoding="utf-8")
    assert reg.parse_file(str(f)).text == "内容"
    with pytest.raises(kb.ParseError):
        reg.parse_file(str(f), "exe")


def test_chunker_overlap_and_boundary():
    chunker = kb.SlidingWindowChunker(chunk_size=20, overlap=5)
    text = "第一句话的内容。第二句话的内容！第三句话的内容？第四句结束。"
    chunks = chunker.split(text)
    assert len(chunks) >= 2
    # 重叠窗口：后一片起始位置 = 前一片结束 - overlap
    assert chunks[1].metadata["char_start"] == chunks[0].metadata["char_end"] - 5
    assert all(c.token_count > 0 for c in chunks)
    # 句子边界：首片以句号/叹号结尾
    assert chunks[0].content[-1] in "。！"


def test_chunker_invalid_params():
    with pytest.raises(kb.ChunkError):
        kb.SlidingWindowChunker(chunk_size=0)
    with pytest.raises(kb.ChunkError):
        kb.SlidingWindowChunker(chunk_size=10, overlap=10)
    assert kb.SlidingWindowChunker().split("   ") == []


def test_chunker_long_text_no_deadloop():
    chunker = kb.SlidingWindowChunker(chunk_size=10, overlap=9)
    chunks = chunker.split("无边界长文本" * 100)
    assert len(chunks) > 10
    assert chunks[-1].metadata["char_end"] <= len("无边界长文本" * 100)
