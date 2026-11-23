from __future__ import annotations

import asyncio
import csv
import io
import re
import sys
from datetime import datetime

from .. import db
from ..config import settings
from .registry import ToolContext, tool

# 클린 화이트 팔레트 (프론트엔드 테마와 동일 계열)
PAPER = (0xFF, 0xFF, 0xFF)
INK = (0x1F, 0x1F, 0x1F)
SEPIA = (0x5F, 0x63, 0x68)
ACCENT = (0x0B, 0x57, 0xD0)
BRASS = (0xD3, 0xE3, 0xFD)
BAND = (0xF8, 0xFA, 0xFD)
LINE = (0xE3, 0xE8, 0xEF)
FONT_NAME = "맑은 고딕" if sys.platform == "win32" else "Apple SD Gothic Neo"

MIME = {
    "pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "pdf": "application/pdf",
}


def _safe_name(title: str) -> str:
    name = re.sub(r'[\\/:*?"<>|\n\r\t]+', " ", title).strip()
    name = re.sub(r"\.(docx?|pptx?|xlsx?|pdf|hwp)$", "", name, flags=re.I).strip()[:60] or "document"
    return f"{name}_{datetime.now():%Y%m%d_%H%M}"


def _strip_md(text: str, keep_space: bool = False) -> str:
    text = re.sub(r"\*\*(.+?)\*\*", r"\1", text)
    text = re.sub(r"(?<!\*)\*(?!\*)(.+?)(?<!\*)\*(?!\*)", r"\1", text)
    text = re.sub(r"`(.+?)`", r"\1", text)
    text = re.sub(r"\[(.+?)\]\((.+?)\)", r"\1 (\2)", text)
    return text if keep_space else text.strip()


def _runs(text: str):
    parts = re.split(r"(\*\*.+?\*\*)", text.strip())
    for p in parts:
        if not p:
            continue
        if p.startswith("**") and p.endswith("**"):
            yield _strip_md(p[2:-2], keep_space=True), True
        else:
            yield _strip_md(p, keep_space=True), False


def _parse_table(lines: list[str]) -> list[list[str]]:
    rows = []
    for ln in lines:
        ln = ln.strip()
        if re.match(r"^\|?\s*:?-{2,}", ln):
            continue
        cells = [c.strip() for c in ln.strip("|").split("|")]
        rows.append([_strip_md(c) for c in cells])
    return rows


async def _save_and_attach(data: bytes, base_name: str, ext: str, ctx: ToolContext | None) -> str:
    import os

    filename = f"{base_name}.{ext}"
    stored_name = f"{db.new_id()}_{filename}"
    dest = settings.files_dir / stored_name
    tmp = settings.files_dir / f".tmp_{stored_name}"
    with open(tmp, "wb") as f:
        f.write(data)
        f.flush()
        os.fsync(f.fileno())
    os.replace(tmp, dest)

    rec = db.save_file_record(
        filename=filename,
        stored_path=str(dest),
        mime_type=MIME[ext],
        size=len(data),
        kind="file",
        chat_id=ctx.chat_id if ctx else None,
        message_id=ctx.message_id if ctx else None,
    )
    attachment = {
        "id": rec["id"],
        "filename": filename,
        "mime_type": MIME[ext],
        "size": len(data),
        "kind": "file",
        "url": f"/api/files/{rec['id']}/content",
    }
    if ctx:
        await ctx.add_attachment(attachment)
        await ctx.emit_progress(f"{filename} 생성 완료", 1.0)
    return (
        f"문서 파일 생성 완료: {filename} ({len(data):,} bytes). "
        f"다운로드 카드는 응답 완료 후 자동으로 표시되므로 답변 본문에 다운로드 링크나 URL을 따로 적지 말고, "
        f"어떤 내용을 담아 만들었는지만 간단히 요약해 안내하세요."
    )


def _build_pptx(title: str, slides_markdown: str, subtitle: str) -> bytes:
    from pptx import Presentation
    from pptx.dml.color import RGBColor
    from pptx.enum.shapes import MSO_SHAPE
    from pptx.enum.text import PP_ALIGN
    from pptx.util import Emu, Pt

    prs = Presentation()
    prs.slide_width, prs.slide_height = Emu(12192000), Emu(6858000)  # 16:9
    W, H = prs.slide_width, prs.slide_height
    blank = prs.slide_layouts[6]

    def rect(slide, x, y, w, h, rgb):
        r = slide.shapes.add_shape(MSO_SHAPE.RECTANGLE, x, y, w, h)
        r.fill.solid()
        r.fill.fore_color.rgb = RGBColor(*rgb)
        r.line.fill.background()
        r.shadow.inherit = False
        return r

    def base(slide):
        bg = slide.background.fill
        bg.solid()
        bg.fore_color.rgb = RGBColor(*PAPER)
        rect(slide, Emu(791440), H - Emu(620000), W - Emu(1582880), Emu(9525), LINE)

    def textbox(slide, x, y, w, h, text, size, bold=False, color=INK, align=None):
        tb = slide.shapes.add_textbox(x, y, w, h)
        tf = tb.text_frame
        tf.word_wrap = True
        p = tf.paragraphs[0]
        if align is not None:
            p.alignment = align
        r = p.add_run()
        r.text = text
        r.font.size, r.font.bold, r.font.name = Pt(size), bold, FONT_NAME
        r.font.color.rgb = RGBColor(*color)
        return tb

    # Cover
    s = prs.slides.add_slide(blank)
    bgf = s.background.fill
    bgf.solid()
    bgf.fore_color.rgb = RGBColor(*PAPER)
    rect(s, 0, 0, Emu(180000), H, ACCENT)
    textbox(s, Emu(1100000), Emu(2300000), W - Emu(2200000), Emu(1300000), _strip_md(title), 40, True, INK, PP_ALIGN.LEFT)
    rect(s, Emu(1191440), Emu(3600000), Emu(900000), Emu(45000), ACCENT)
    sub = subtitle or datetime.now().strftime("%Y. %m. %d.")
    textbox(s, Emu(1100000), Emu(3800000), W - Emu(2200000), Emu(700000), _strip_md(sub), 18, False, SEPIA, PP_ALIGN.LEFT)

    chunks = re.split(r"(?m)^#{1,3}\s+", slides_markdown.strip())
    slides = []
    for ch in chunks:
        if not ch.strip():
            continue
        head, *body = ch.strip().split("\n")
        slides.append((_strip_md(head), body))
    if not slides:
        slides = [("내용", slides_markdown.split("\n"))]

    for i, (head, body) in enumerate(slides, start=1):
        s = prs.slides.add_slide(blank)
        base(s)
        textbox(s, Emu(700000), Emu(480000), W - Emu(1400000), Emu(800000), head, 28, True, INK)
        rect(s, Emu(791440), Emu(1250000), Emu(600000), Emu(38000), ACCENT)
        textbox(s, Emu(700000), H - Emu(580000), Emu(6000000), Emu(400000), _strip_md(title), 10, False, SEPIA, PP_ALIGN.LEFT)
        textbox(s, W - Emu(1600000), H - Emu(580000), Emu(900000), Emu(400000), f"{i}", 10, False, SEPIA, PP_ALIGN.RIGHT)

        table_lines = [l for l in body if l.strip().startswith("|")]
        text_lines = [l for l in body if l.strip() and not l.strip().startswith("|")]
        top = Emu(1500000)

        if text_lines:
            box_h = Emu(4300000) if not table_lines else Emu(1900000)
            tb = s.shapes.add_textbox(Emu(800000), top, W - Emu(1600000), box_h)
            tf = tb.text_frame
            tf.word_wrap = True
            first = True
            for raw in text_lines:
                level = 1 if re.match(r"^(\s{2,}|\t)[-*+]\s", raw) else 0
                txt = re.sub(r"^\s*([-*+]|\d+[.)])\s+", "", raw)
                p = tf.paragraphs[0] if first else tf.add_paragraph()
                first = False
                p.space_after = Pt(8)
                bullet = "• " if level == 0 else "– "
                r0 = p.add_run()
                r0.text = ("      " * level) + bullet
                r0.font.color.rgb = RGBColor(*ACCENT)
                r0.font.size = Pt(20 - 3 * level)
                r0.font.name = FONT_NAME
                for t, b in _runs(txt):
                    r = p.add_run()
                    r.text = t
                    r.font.size, r.font.bold, r.font.name = Pt(20 - 3 * level), b, FONT_NAME
                    r.font.color.rgb = RGBColor(*INK)
            top = top + box_h + Emu(100000)

        if table_lines:
            rows = _parse_table(table_lines)
            if rows:
                ncol = max(len(r) for r in rows)
                tbl_h = min(Emu(4300000), Emu(420000) * len(rows))
                gt = s.shapes.add_table(len(rows), ncol, Emu(800000), top, W - Emu(1600000), tbl_h).table
                for ri, row in enumerate(rows):
                    for ci in range(ncol):
                        cell = gt.cell(ri, ci)
                        cell.text = row[ci] if ci < len(row) else ""
                        cell.fill.solid()
                        cell.fill.fore_color.rgb = RGBColor(*(BRASS if ri == 0 else (BAND if ri % 2 == 0 else PAPER)))
                        for p in cell.text_frame.paragraphs:
                            for r in p.runs:
                                r.font.size, r.font.name, r.font.bold = Pt(14), FONT_NAME, ri == 0
                                r.font.color.rgb = RGBColor(*INK)

    buf = io.BytesIO()
    prs.save(buf)
    return buf.getvalue()


def _build_docx(title: str, content_markdown: str) -> bytes:
    from docx import Document
    from docx.enum.text import WD_ALIGN_PARAGRAPH
    from docx.oxml.ns import qn
    from docx.shared import Pt, RGBColor

    doc = Document()
    st = doc.styles["Normal"]
    st.font.name, st.font.size = FONT_NAME, Pt(11)
    st.element.rPr.rFonts.set(qn("w:eastAsia"), FONT_NAME)
    for lvl in (1, 2, 3):
        hs = doc.styles[f"Heading {lvl}"]
        hs.font.name = FONT_NAME
        hs.font.color.rgb = RGBColor(*(INK if lvl > 1 else ACCENT))
        hs.font.bold = True
        hs.element.rPr.rFonts.set(qn("w:eastAsia"), FONT_NAME)

    t = doc.add_heading(_strip_md(title), level=0)
    t.alignment = WD_ALIGN_PARAGRAPH.CENTER
    for r in t.runs:
        r.font.name, r.font.color.rgb = FONT_NAME, RGBColor(*INK)
    d = doc.add_paragraph(datetime.now().strftime("%Y년 %m월 %d일"))
    d.alignment = WD_ALIGN_PARAGRAPH.RIGHT

    def add_runs(p, text):
        for txt, bold in _runs(text):
            r = p.add_run(txt)
            r.bold = bold

    lines = content_markdown.replace("\r\n", "\n").split("\n")
    i = 0
    while i < len(lines):
        ln = lines[i]
        s = ln.strip()
        if not s:
            i += 1
            continue
        if s.startswith("|"):
            block = []
            while i < len(lines) and lines[i].strip().startswith("|"):
                block.append(lines[i])
                i += 1
            rows = _parse_table(block)
            if rows:
                ncol = max(len(r) for r in rows)
                tbl = doc.add_table(rows=len(rows), cols=ncol)
                style_names = [x.name for x in doc.styles]
                tbl.style = "Light List Accent 1" if "Light List Accent 1" in style_names else "Table Grid"
                for ri, row in enumerate(rows):
                    for ci in range(ncol):
                        tbl.cell(ri, ci).text = row[ci] if ci < len(row) else ""
                        if ri == 0:
                            for r in tbl.cell(ri, ci).paragraphs[0].runs:
                                r.bold = True
                doc.add_paragraph()
            continue
        m = re.match(r"^(#{1,6})\s+(.*)", s)
        if m:
            doc.add_heading(_strip_md(m.group(2)), level=min(len(m.group(1)), 3))
        elif re.match(r"^[-*+]\s+", s):
            level = 2 if re.match(r"^(\s{2,}|\t)", ln) else 1
            p = doc.add_paragraph(style="List Bullet" if level == 1 else "List Bullet 2")
            add_runs(p, re.sub(r"^[-*+]\s+", "", s))
        elif re.match(r"^\d+[.)]\s+", s):
            p = doc.add_paragraph(style="List Number")
            add_runs(p, re.sub(r"^\d+[.)]\s+", "", s))
        elif s.startswith(">"):
            style_names = [x.name for x in doc.styles]
            p = doc.add_paragraph(style="Intense Quote" if "Intense Quote" in style_names else None)
            add_runs(p, s.lstrip("> "))
        elif re.match(r"^(-{3,}|\*{3,})$", s):
            doc.add_paragraph("─" * 30).alignment = WD_ALIGN_PARAGRAPH.CENTER
        else:
            add_runs(doc.add_paragraph(), s)
        i += 1

    buf = io.BytesIO()
    doc.save(buf)
    return buf.getvalue()


def _build_xlsx(title: str, table_data: str) -> bytes:
    from openpyxl import Workbook
    from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
    from openpyxl.utils import get_column_letter

    sections = re.split(r"(?m)^#{1,3}\s+(.+)$", table_data.strip())
    sheets = []
    if len(sections) > 1:
        if sections[0].strip():
            sheets.append(("Sheet1", sections[0]))
        for k in range(1, len(sections), 2):
            sheets.append((sections[k].strip(), sections[k + 1] if k + 1 < len(sections) else ""))
    else:
        sheets.append((_strip_md(title)[:31] or "Sheet1", table_data))

    def to_value(v: str):
        v = v.strip()
        if v.startswith("="):
            return v
        num = v.replace(",", "")
        try:
            if re.fullmatch(r"-?\d+", num):
                return int(num)
            if re.fullmatch(r"-?\d*\.\d+", num):
                return float(num)
            if re.fullmatch(r"-?\d+(\.\d+)?%", num):
                return float(num[:-1]) / 100
        except ValueError:
            pass
        return v

    wb = Workbook()
    wb.remove(wb.active)
    thin = Side(style="thin", color="E3E8EF")
    head_fill = PatternFill("solid", fgColor="D3E3FD")
    band_fill = PatternFill("solid", fgColor="F8FAFD")

    for name, body in sheets:
        lines = [l for l in body.strip().split("\n") if l.strip()]
        if lines and lines[0].strip().startswith("|"):
            rows = _parse_table([l for l in lines if l.strip().startswith("|")])
        else:
            rows = [r for r in csv.reader(io.StringIO("\n".join(lines)))]
        ws = wb.create_sheet(re.sub(r"[\[\]:*?/\\]", "", name)[:31] or "Sheet")
        for r in rows:
            ws.append([to_value(c) for c in r])
        max_col = max((len(r) for r in rows), default=0)
        for ci in range(1, max_col + 1):
            width = max((len(str(ws.cell(ri, ci).value or "")) for ri in range(1, ws.max_row + 1)), default=8)
            ws.column_dimensions[get_column_letter(ci)].width = min(max(10, width * 1.6 + 2), 60)
            for ri in range(1, ws.max_row + 1):
                c = ws.cell(ri, ci)
                c.border = Border(top=thin, bottom=thin, left=thin, right=thin)
                c.font = Font(name=FONT_NAME, bold=ri == 1, color="1F1F1F")
                if ri == 1:
                    c.fill = head_fill
                    c.alignment = Alignment(horizontal="center", vertical="center")
                elif ri % 2 == 0:
                    c.fill = band_fill
                if isinstance(c.value, float) and ri > 1:
                    c.number_format = "#,##0.00"
                elif isinstance(c.value, int) and ri > 1:
                    c.number_format = "#,##0"
        ws.freeze_panes = "A2"
        if ws.max_row > 1:
            ws.auto_filter.ref = ws.dimensions

    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


_PDF_FONTS_READY = False
_PDF_FONT_REG = "Helvetica"
_PDF_FONT_BOLD = "Helvetica-Bold"


def _ensure_pdf_fonts() -> tuple[str, str]:
    global _PDF_FONTS_READY, _PDF_FONT_REG, _PDF_FONT_BOLD
    if _PDF_FONTS_READY:
        return _PDF_FONT_REG, _PDF_FONT_BOLD

    import os
    from reportlab.pdfbase import pdfmetrics
    from reportlab.pdfbase.ttfonts import TTFont

    # Prefer paired Regular + Bold Korean TTF if installed; otherwise macOS AppleGothic / Windows Malgun / CID fallback
    pairs = [
        ("/Library/Fonts/NanumGothic.ttf", "/Library/Fonts/NanumGothicBold.ttf", "MyAI_KR"),
        ("/Library/Fonts/Pretendard-Regular.ttf", "/Library/Fonts/Pretendard-Bold.ttf", "MyAI_KR"),
        ("C:/Windows/Fonts/malgun.ttf", "C:/Windows/Fonts/malgunbd.ttf", "MyAI_KR"),
        ("/usr/share/fonts/truetype/nanum/NanumGothic.ttf", "/usr/share/fonts/truetype/nanum/NanumGothicBold.ttf", "MyAI_KR"),
        ("/System/Library/Fonts/Supplemental/AppleGothic.ttf", "/System/Library/Fonts/Supplemental/AppleGothic.ttf", "MyAI_KR"),
        ("/System/Library/Fonts/Supplemental/AppleMyungjo.ttf", "/System/Library/Fonts/Supplemental/AppleMyungjo.ttf", "MyAI_KR"),
        ("/System/Library/Fonts/Supplemental/Arial Unicode.ttf", "/System/Library/Fonts/Supplemental/Arial Unicode.ttf", "MyAI_KR"),
    ]
    for reg_path, bold_path, base in pairs:
        if os.path.exists(reg_path):
            try:
                reg_name = f"{base}_Regular"
                bold_name = f"{base}_Bold"
                pdfmetrics.registerFont(TTFont(reg_name, reg_path))
                if os.path.exists(bold_path) and bold_path != reg_path:
                    pdfmetrics.registerFont(TTFont(bold_name, bold_path))
                else:
                    bold_name = reg_name
                pdfmetrics.registerFontFamily(
                    base,
                    normal=reg_name,
                    bold=bold_name,
                    italic=reg_name,
                    boldItalic=bold_name,
                )
                _PDF_FONT_REG, _PDF_FONT_BOLD = reg_name, bold_name
                _PDF_FONTS_READY = True
                return _PDF_FONT_REG, _PDF_FONT_BOLD
            except Exception:
                continue

    # Guaranteed built-in CJK CID fallback (zero external font files required)
    try:
        from reportlab.pdfbase.cidfonts import UnicodeCIDFont

        pdfmetrics.registerFont(UnicodeCIDFont("HYSMyeongJo-Medium"))
        _PDF_FONT_REG = _PDF_FONT_BOLD = "HYSMyeongJo-Medium"
    except Exception:
        pass
    _PDF_FONTS_READY = True
    return _PDF_FONT_REG, _PDF_FONT_BOLD


def _md_inline_to_rl(text: str, font_bold: str) -> str:
    """Convert markdown inline bold/code/links into safe ReportLab Paragraph XML."""
    from xml.sax.saxutils import escape

    # Extract inline code spans first so asterisks inside code stay literal
    parts = re.split(r"(`[^`\n]+`)", text)
    rendered: list[str] = []
    for idx, part in enumerate(parts):
        if idx % 2 == 1:
            code_txt = escape(part[1:-1])
            rendered.append(f'<font face="{font_bold}" color="#0B57D0" backColor="#F0F4F9"> {code_txt} </font>')
            continue
        seg = escape(part)
        # Markdown links [label](url) -> blue label
        seg = re.sub(r"\[([^\]]+)\]\((https?://[^)]+)\)", r'<font color="#0B57D0">\1</font>', seg)
        # Bold **...** (handles Korean particles cleanly)
        seg = re.sub(
            r"\*\*(?!\s)((?:[^*]|\*(?!\*))+?(?<!\s))\*\*",
            rf'<font face="{font_bold}" color="#111111"><b>\1</b></font>',
            seg,
        )
        # Italic *...*
        seg = re.sub(r"(?<!\*)\*(?!\s)([^*\n]+?(?<!\s))\*(?!\*)", r"<i>\1</i>", seg)
        rendered.append(seg)
    return "".join(rendered)


def _build_pdf(title: str, content_markdown: str, subtitle: str = "") -> bytes:
    from reportlab.lib import colors
    from reportlab.lib.enums import TA_LEFT
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.styles import ParagraphStyle
    from reportlab.lib.units import mm
    from reportlab.platypus import (
        HRFlowable,
        Paragraph,
        Preformatted,
        SimpleDocTemplate,
        Spacer,
        Table,
        TableStyle,
    )

    font_reg, font_bold = _ensure_pdf_fonts()

    c_ink = colors.HexColor("#1F1F1F")
    c_muted = colors.HexColor("#5F6368")
    c_accent = colors.HexColor("#0B57D0")
    c_accent_soft = colors.HexColor("#D3E3FD")
    c_band = colors.HexColor("#F8FAFD")
    c_code_bg = colors.HexColor("#F5F8FC")
    c_line = colors.HexColor("#E3E8EF")

    buf = io.BytesIO()
    page_w, page_h = A4
    margin_x = 20 * mm
    usable_w = page_w - 2 * margin_x
    clean_title = _strip_md(title)

    def draw_page_chrome(canvas, doc):
        canvas.saveState()
        # Subtle footer divider + title + page number
        canvas.setStrokeColor(c_line)
        canvas.setLineWidth(0.6)
        canvas.line(margin_x, 15 * mm, page_w - margin_x, 15 * mm)
        canvas.setFont(font_reg, 8.5)
        canvas.setFillColor(c_muted)
        canvas.drawString(margin_x, 10.5 * mm, clean_title[:55])
        canvas.drawRightString(page_w - margin_x, 10.5 * mm, f"{doc.page}")
        canvas.restoreState()

    doc = SimpleDocTemplate(
        buf,
        pagesize=A4,
        leftMargin=margin_x,
        rightMargin=margin_x,
        topMargin=20 * mm,
        bottomMargin=21 * mm,
        title=clean_title,
        author="My AI",
    )

    st_title = ParagraphStyle(
        "Title", fontName=font_bold, fontSize=20, leading=27, textColor=c_ink,
        alignment=TA_LEFT, wordWrap="CJK", spaceAfter=4,
    )
    st_sub = ParagraphStyle(
        "Sub", fontName=font_reg, fontSize=10, leading=14, textColor=c_muted,
        wordWrap="CJK", spaceAfter=10,
    )
    st_h1 = ParagraphStyle(
        "H1", fontName=font_bold, fontSize=14.5, leading=20, textColor=c_accent,
        wordWrap="CJK", spaceBefore=14, spaceAfter=6, keepWithNext=True,
    )
    st_h2 = ParagraphStyle(
        "H2", fontName=font_bold, fontSize=12.5, leading=18, textColor=c_ink,
        wordWrap="CJK", spaceBefore=11, spaceAfter=5, keepWithNext=True,
    )
    st_h3 = ParagraphStyle(
        "H3", fontName=font_bold, fontSize=11, leading=16, textColor=c_ink,
        wordWrap="CJK", spaceBefore=8, spaceAfter=4, keepWithNext=True,
    )
    st_body = ParagraphStyle(
        "Body", fontName=font_reg, fontSize=10, leading=16.5, textColor=c_ink,
        wordWrap="CJK", spaceAfter=6,
    )
    st_bullet = ParagraphStyle(
        "Bullet", parent=st_body, leftIndent=14, firstLineIndent=-10, spaceAfter=4,
    )
    st_bullet2 = ParagraphStyle(
        "Bullet2", parent=st_body, leftIndent=26, firstLineIndent=-10, spaceAfter=3.5,
    )
    st_quote = ParagraphStyle(
        "Quote", parent=st_body, textColor=c_muted, spaceAfter=0,
    )
    st_code = ParagraphStyle(
        "Code", fontName=font_reg, fontSize=8.5, leading=13, textColor=c_ink,
    )
    st_cell = ParagraphStyle(
        "Cell", fontName=font_reg, fontSize=9, leading=13.5, textColor=c_ink, wordWrap="CJK",
    )
    st_cell_head = ParagraphStyle(
        "CellHead", fontName=font_bold, fontSize=9.2, leading=13.5, textColor=c_ink, wordWrap="CJK",
    )

    story = []

    # Cover header block with blue left accent bar
    date_str = datetime.now().strftime("%Y년 %m월 %d일")
    sub_text = f"{_strip_md(subtitle)}  ·  {date_str}" if subtitle.strip() else date_str
    header_cell = [
        Paragraph(_md_inline_to_rl(clean_title, font_bold), st_title),
        Paragraph(_md_inline_to_rl(sub_text, font_bold), st_sub),
    ]
    header_tbl = Table([[header_cell]], colWidths=[usable_w])
    header_tbl.setStyle(
        TableStyle(
            [
                ("LINEBEFORE", (0, 0), (0, 0), 3.5, c_accent),
                ("LEFTPADDING", (0, 0), (0, 0), 11),
                ("RIGHTPADDING", (0, 0), (0, 0), 0),
                ("TOPPADDING", (0, 0), (0, 0), 2),
                ("BOTTOMPADDING", (0, 0), (0, 0), 2),
            ]
        )
    )
    story.append(header_tbl)
    story.append(Spacer(1, 6))
    story.append(HRFlowable(width="100%", thickness=0.8, color=c_line, spaceAfter=10))

    lines = content_markdown.replace("\r\n", "\n").split("\n")
    i = 0
    while i < len(lines):
        raw = lines[i]
        s = raw.strip()
        if not s:
            i += 1
            continue

        # Fenced code block
        if s.startswith("```"):
            i += 1
            code_lines = []
            while i < len(lines) and not lines[i].strip().startswith("```"):
                code_lines.append(lines[i])
                i += 1
            i += 1
            code_box = Table([[Preformatted("\n".join(code_lines), st_code)]], colWidths=[usable_w])
            code_box.setStyle(
                TableStyle(
                    [
                        ("BACKGROUND", (0, 0), (-1, -1), c_code_bg),
                        ("BOX", (0, 0), (-1, -1), 0.6, c_line),
                        ("LEFTPADDING", (0, 0), (-1, -1), 10),
                        ("RIGHTPADDING", (0, 0), (-1, -1), 10),
                        ("TOPPADDING", (0, 0), (-1, -1), 7),
                        ("BOTTOMPADDING", (0, 0), (-1, -1), 7),
                    ]
                )
            )
            story.append(code_box)
            story.append(Spacer(1, 7))
            continue

        # Markdown table
        if s.startswith("|"):
            block = []
            while i < len(lines) and lines[i].strip().startswith("|"):
                block.append(lines[i])
                i += 1
            rows = _parse_table(block)
            if rows:
                ncol = max(len(r) for r in rows)
                col_w = usable_w / max(1, ncol)
                tbl_data = []
                for ri, row in enumerate(rows):
                    st = st_cell_head if ri == 0 else st_cell
                    tbl_data.append(
                        [
                            Paragraph(_md_inline_to_rl(row[ci] if ci < len(row) else "", font_bold), st)
                            for ci in range(ncol)
                        ]
                    )
                tbl = Table(tbl_data, colWidths=[col_w] * ncol, repeatRows=1)
                ts = [
                    ("BACKGROUND", (0, 0), (-1, 0), c_accent_soft),
                    ("GRID", (0, 0), (-1, -1), 0.5, c_line),
                    ("VALIGN", (0, 0), (-1, -1), "TOP"),
                    ("LEFTPADDING", (0, 0), (-1, -1), 7),
                    ("RIGHTPADDING", (0, 0), (-1, -1), 7),
                    ("TOPPADDING", (0, 0), (-1, -1), 5.5),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 5.5),
                ]
                for ri in range(2, len(tbl_data), 2):
                    ts.append(("BACKGROUND", (0, ri), (-1, ri), c_band))
                tbl.setStyle(TableStyle(ts))
                story.append(Spacer(1, 3))
                story.append(tbl)
                story.append(Spacer(1, 8))
            continue

        # Blockquote
        if s.startswith(">"):
            q_lines = []
            while i < len(lines) and lines[i].strip().startswith(">"):
                q_lines.append(lines[i].strip().lstrip(">").strip())
                i += 1
            q_para = Paragraph(_md_inline_to_rl("<br/>".join(q_lines), font_bold), st_quote)
            q_tbl = Table([[q_para]], colWidths=[usable_w])
            q_tbl.setStyle(
                TableStyle(
                    [
                        ("BACKGROUND", (0, 0), (-1, -1), c_band),
                        ("LINEBEFORE", (0, 0), (0, -1), 2.5, c_accent),
                        ("LEFTPADDING", (0, 0), (-1, -1), 10),
                        ("RIGHTPADDING", (0, 0), (-1, -1), 10),
                        ("TOPPADDING", (0, 0), (-1, -1), 6),
                        ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
                    ]
                )
            )
            story.append(q_tbl)
            story.append(Spacer(1, 7))
            continue

        # Headings
        hm = re.match(r"^(#{1,6})\s+(.*)", s)
        if hm:
            lvl = len(hm.group(1))
            st = st_h1 if lvl == 1 else (st_h2 if lvl == 2 else st_h3)
            story.append(Paragraph(_md_inline_to_rl(hm.group(2), font_bold), st))
            if lvl == 1:
                story.append(HRFlowable(width="100%", thickness=0.5, color=c_line, spaceAfter=5))
        elif re.match(r"^(-{3,}|\*{3,})$", s):
            story.append(HRFlowable(width="100%", thickness=0.6, color=c_line, spaceBefore=4, spaceAfter=8))
        elif re.match(r"^[-*+]\s+", s):
            is_sub = bool(re.match(r"^(\s{2,}|\t)", raw))
            body_txt = re.sub(r"^[-*+]\s+", "", s)
            marker = '<font color="#0B57D0">–</font> ' if is_sub else '<font color="#0B57D0">•</font> '
            story.append(Paragraph(marker + _md_inline_to_rl(body_txt, font_bold), st_bullet2 if is_sub else st_bullet))
        elif re.match(r"^(\d+)[.)]\s+", s):
            nm = re.match(r"^(\d+)[.)]\s+(.*)", s)
            assert nm is not None
            story.append(
                Paragraph(
                    f'<font color="#0B57D0">{nm.group(1)}.</font> ' + _md_inline_to_rl(nm.group(2), font_bold),
                    st_bullet,
                )
            )
        else:
            story.append(Paragraph(_md_inline_to_rl(s, font_bold), st_body))
        i += 1

    doc.build(story, onFirstPage=draw_page_chrome, onLaterPages=draw_page_chrome)
    return buf.getvalue()


@tool(label="PPT 만들기", category="document", icon="presentation")
async def create_presentation(
    title: str,
    slides_markdown: str,
    subtitle: str = "",
    ctx: ToolContext | None = None,
) -> str:
    """
    Create a PowerPoint (.pptx) presentation and attach it to the chat for download.
    Start each slide with "## Slide Title", followed by "- bullet" lines or markdown tables. Aim for 4-10 concise slides.
    :param title: Cover slide title.
    :param slides_markdown: Slide content in markdown.
    :param subtitle: Optional cover subtitle.
    """
    if ctx:
        await ctx.emit_progress("PPT 파일 생성 중…", 0.4)
    data = await asyncio.to_thread(_build_pptx, title, slides_markdown, subtitle)
    return await _save_and_attach(data, _safe_name(title), "pptx", ctx)


@tool(label="Word 문서 만들기", category="document", icon="file-text")
async def create_word_document(
    title: str,
    content_markdown: str,
    ctx: ToolContext | None = None,
) -> str:
    """
    Create a formatted Word (.docx) document (report, proposal, minutes, etc.) and attach it for download.
    :param title: Document title.
    :param content_markdown: Document body in markdown (# headings, bullets, numbered lists, quotes, tables).
    """
    if ctx:
        await ctx.emit_progress("Word 문서 생성 중…", 0.4)
    data = await asyncio.to_thread(_build_docx, title, content_markdown)
    return await _save_and_attach(data, _safe_name(title), "docx", ctx)


@tool(label="Excel 만들기", category="document", icon="table")
async def create_spreadsheet(
    title: str,
    table_data: str,
    ctx: ToolContext | None = None,
) -> str:
    """
    Create an Excel (.xlsx) spreadsheet and attach it for download.
    Provide markdown tables or CSV (use "## Sheet Name" before each table for multiple sheets; cells starting with "=" become formulas).
    :param title: Workbook title.
    :param table_data: Markdown table(s) or CSV content.
    """
    if ctx:
        await ctx.emit_progress("Excel 파일 생성 중…", 0.4)
    data = await asyncio.to_thread(_build_xlsx, title, table_data)
    return await _save_and_attach(data, _safe_name(title), "xlsx", ctx)


@tool(label="PDF 만들기", category="document", icon="file-pdf")
async def create_pdf_document(
    title: str,
    content_markdown: str,
    subtitle: str = "",
    ctx: ToolContext | None = None,
) -> str:
    """
    Create a cleanly formatted PDF (.pdf) document (report, summary, manual, proposal, etc.) with Korean font support and attach it for download.
    :param title: Document title displayed at the top of the first page.
    :param content_markdown: Document body in markdown (# headings, paragraphs, **bold**, bullets, numbered lists, > quotes, ```code```, and | markdown | tables |).
    :param subtitle: Optional short subtitle shown under the title.
    """
    if ctx:
        await ctx.emit_progress("PDF 문서 생성 중…", 0.4)
    data = await asyncio.to_thread(_build_pdf, title, content_markdown, subtitle)
    return await _save_and_attach(data, _safe_name(title), "pdf", ctx)
