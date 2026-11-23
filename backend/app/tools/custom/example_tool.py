from __future__ import annotations

from app.tools.registry import tool


@tool(label="텍스트 통계 분석", category="custom", icon="sparkles")
def text_stats(text: str) -> str:
    """
    Count characters (with and without spaces), words, and lines in a text snippet.
    :param text: The text to analyze.
    """
    chars_total = len(text)
    chars_no_space = len("".join(text.split()))
    words = len(text.split())
    lines = len(text.splitlines()) or (1 if text else 0)
    return (
        f"총 글자 수: {chars_total:,}자 (공백 제외 {chars_no_space:,}자)\n"
        f"단어 수: {words:,}개 / 줄 수: {lines:,}줄"
    )
