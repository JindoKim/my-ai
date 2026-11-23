from __future__ import annotations

import asyncio
import html
import re
import xml.etree.ElementTree as ET
from urllib.parse import urlparse

import httpx
from bs4 import BeautifulSoup

from .. import db
from .registry import ToolContext, tool

UA = {
    "User-Agent": (
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
        "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
    ),
    "Accept-Language": "ko-KR,ko;q=0.9,en-US;q=0.8,en;q=0.7",
}


def _has_korean(text: str) -> bool:
    return any("\uac00" <= ch <= "\ud7a3" for ch in text)


def _extract_keywords(query: str) -> list[str]:
    stop = {"의", "에", "을", "를", "이", "가", "은", "는", "과", "와", "대해", "대한", "관련", "알려줘", "검색", "the", "a", "an", "of", "in", "on", "to", "for", "about"}
    tokens = re.findall(r"[가-힣A-Za-z0-9]{2,}", query.lower())
    out = []
    for t in tokens:
        # Strip common Korean particles from end of words (e.g. 타조의 -> 타조)
        base = re.sub(r"(에서|으로|부터|까지|처럼|보다|의|은|는|이|가|을|를|에|도|과|와)$", "", t)
        cand = base if len(base) >= 2 else t
        if cand not in stop and cand not in out:
            out.append(cand)
    return out


def _relevance_score(item: dict[str, str], keywords: list[str]) -> int:
    if not keywords:
        return 1
    hay = f"{item.get('title', '')} {item.get('body', '')}".lower()
    score = 0
    for kw in keywords:
        if kw in hay:
            score += 2 if kw in item.get("title", "").lower() else 1
    return score


def _ddgs_search_sync(query: str, region: str, backend: str, max_results: int) -> list[dict[str, str]]:
    from ddgs import DDGS

    out: list[dict[str, str]] = []
    try:
        with DDGS(timeout=7) as ddgs:
            raw = list(ddgs.text(query, region=region, backend=backend, safesearch="moderate", max_results=max_results))
        for item in raw:
            href = str(item.get("href", "")).strip()
            title = str(item.get("title", "")).strip()
            body = str(item.get("body", "")).strip()
            if href and title:
                out.append({"title": title, "href": href, "body": body, "source": backend})
    except Exception:
        pass
    return out


async def _search_google_news_rss(query: str, max_results: int) -> list[dict[str, str]]:
    is_ko = _has_korean(query)
    params = (
        {"q": query, "hl": "ko", "gl": "KR", "ceid": "KR:ko"}
        if is_ko
        else {"q": query, "hl": "en-US", "gl": "US", "ceid": "US:en"}
    )
    out: list[dict[str, str]] = []
    try:
        async with httpx.AsyncClient(timeout=8.0, follow_redirects=True, headers=UA) as client:
            r = await client.get("https://news.google.com/rss/search", params=params)
            if r.status_code != 200:
                return []
            root = ET.fromstring(r.text)
            for it in root.findall(".//item")[: max_results + 2]:
                title = html.unescape((it.findtext("title") or "").strip())
                link = (it.findtext("link") or "").strip()
                pub = (it.findtext("pubDate") or "").strip()
                raw_desc = it.findtext("description") or ""
                desc = BeautifulSoup(raw_desc, "html.parser").get_text(" ", strip=True)
                desc = html.unescape(desc)[:260]
                if pub:
                    desc = f"({pub[:16]}) {desc}".strip()
                if title and link:
                    out.append({"title": title, "href": link, "body": desc, "source": "news"})
    except Exception:
        pass
    return out


async def _search_wikipedia_supplement(query: str, keywords: list[str]) -> list[dict[str, str]]:
    lang = "ko" if _has_korean(query) else "en"
    search_q = " ".join(keywords[:3]) if keywords else query
    out: list[dict[str, str]] = []
    try:
        async with httpx.AsyncClient(timeout=6.0, headers=UA) as client:
            r = await client.get(
                f"https://{lang}.wikipedia.org/w/api.php",
                params={
                    "action": "query",
                    "list": "search",
                    "srsearch": search_q,
                    "format": "json",
                    "srlimit": 3,
                },
            )
            hits = r.json().get("query", {}).get("search", [])
            for h in hits:
                title = h.get("title", "").strip()
                snippet = BeautifulSoup(h.get("snippet", ""), "html.parser").get_text(" ", strip=True)
                cand = {
                    "title": f"{title} - 위키백과" if lang == "ko" else f"{title} - Wikipedia",
                    "href": f"https://{lang}.wikipedia.org/wiki/{title.replace(' ', '_')}",
                    "body": snippet,
                    "source": "wikipedia",
                }
                # Only keep Wikipedia hit if at least one keyword actually matches
                if _relevance_score(cand, keywords) > 0:
                    out.append(cand)
    except Exception:
        pass
    return out


async def _run_multi_search(query: str, count: int) -> list[dict[str, str]]:
    region = "kr-kr" if _has_korean(query) else "us-en"
    keywords = _extract_keywords(query)

    # Query multiple reliable backends in parallel for fast, high-recall results
    tasks = [
        asyncio.to_thread(_ddgs_search_sync, query, region, "yahoo", count + 2),
        asyncio.to_thread(_ddgs_search_sync, query, region, "bing", count + 2),
        asyncio.to_thread(_ddgs_search_sync, query, region, "startpage", count),
        _search_google_news_rss(query, count),
    ]
    batches = await asyncio.gather(*tasks, return_exceptions=True)

    candidates: list[dict[str, str]] = []
    for batch in batches:
        if isinstance(batch, list):
            candidates.extend(batch)

    # If still sparse, try DDGS auto + Wikipedia supplement
    if len(candidates) < count:
        extra = await asyncio.gather(
            asyncio.to_thread(_ddgs_search_sync, query, region, "auto", count),
            _search_wikipedia_supplement(query, keywords),
            return_exceptions=True,
        )
        for batch in extra:
            if isinstance(batch, list):
                candidates.extend(batch)

    # Deduplicate & rank by keyword relevance (filter completely off-topic noise)
    seen_keys: set[str] = set()
    scored: list[tuple[int, int, dict[str, str]]] = []
    for idx, item in enumerate(candidates):
        href = item.get("href", "").strip()
        title = item.get("title", "").strip()
        if not href or not title:
            continue
        norm_url = href.split("#")[0].rstrip("/").lower()
        norm_title = re.sub(r"\s+", " ", title.lower())[:60]
        if norm_url in seen_keys or norm_title in seen_keys:
            continue
        seen_keys.add(norm_url)
        seen_keys.add(norm_title)

        rel = _relevance_score(item, keywords)
        # Prefer general web over pure news/wiki on tie
        source_bonus = 1 if item.get("source") in ("yahoo", "bing", "startpage", "auto") else 0
        scored.append((rel * 10 + source_bonus, -idx, item))

    # Keep relevant results first; only drop zero-relevance items if we already have relevant ones
    relevant = [x for x in scored if x[0] >= 10]
    chosen = relevant if relevant else scored
    chosen.sort(key=lambda x: (x[0], x[1]), reverse=True)
    return [x[2] for x in chosen[:count]]


@tool(label="웹 검색", category="web", icon="search")
async def search_web(query: str, max_results: int = 5, ctx: ToolContext | None = None) -> str:
    """
    Search the web for up-to-date information, news, facts, guides, or URLs.
    Use concise keywords (2-5 words) for best results.
    :param query: Search keywords.
    :param max_results: Number of results to return (1-8, default 5).
    """
    clean_q = query.strip()
    if not clean_q:
        return "검색어를 입력해 주세요."

    if ctx:
        await ctx.emit_progress(f"웹 검색 중: {clean_q}")

    count = max(1, min(int(max_results or 5), 8))
    results = await _run_multi_search(clean_q, count)

    # Automatic relaxed keyword retry if overly specific Korean phrase returned nothing
    if not results:
        kws = _extract_keywords(clean_q)
        if kws and " ".join(kws) != clean_q:
            relaxed = " ".join(kws[:3])
            if ctx:
                await ctx.emit_progress(f"키워드 확장 재검색 중: {relaxed}")
            results = await _run_multi_search(relaxed, count)

    if not results:
        return f"'{clean_q}'에 대한 검색 결과를 찾지 못했습니다. 더 간단한 핵심 키워드로 다시 시도해 보세요."

    lines = [f"검색어: {clean_q} (총 {len(results)}건)\n"]
    for i, item in enumerate(results, start=1):
        domain = urlparse(item["href"]).netloc.replace("www.", "")
        body = item["body"] or "(요약 없음)"
        lines.append(f"{i}. {item['title']} [{domain}]\n   URL: {item['href']}\n   요약: {body}")
    return "\n\n".join(lines)


@tool(label="웹페이지 읽기", category="web", icon="globe")
async def fetch_url(url: str, ctx: ToolContext | None = None) -> str:
    """
    Fetch and read the main text content of a web page URL.
    :param url: Full http or https URL to read.
    """
    if not re.match(r"^https?://", url.strip(), re.I):
        return "유효한 http:// 또는 https:// 주소를 입력하세요."
    if ctx:
        await ctx.emit_progress(f"웹페이지 읽는 중: {url[:60]}")

    max_chars = int(db.get_all_settings().get("web_fetch_max_chars") or 5000)
    try:
        async with httpx.AsyncClient(timeout=15.0, follow_redirects=True, headers=UA) as client:
            r = await client.get(url.strip())
            r.raise_for_status()
            ctype = r.headers.get("content-type", "")
            if "text/html" not in ctype and "application/xhtml" not in ctype:
                text = r.text.strip()
            else:
                soup = BeautifulSoup(r.text, "html.parser")
                for tag in soup(["script", "style", "noscript", "svg", "nav", "footer", "header", "aside"]):
                    tag.decompose()
                title = soup.title.get_text(" ", strip=True) if soup.title else ""
                main = soup.find("article") or soup.find("main") or soup.body or soup
                body_text = main.get_text("\n", strip=True)
                body_text = re.sub(r"\n{3,}", "\n\n", body_text)
                text = f"# {title}\n\n{body_text}" if title else body_text

        if len(text) > max_chars:
            text = text[:max_chars] + f"\n\n... (컨텍스트 보호를 위해 {max_chars:,}자까지만 읽음)"
        return f"URL: {url}\n\n{text}"
    except Exception as e:
        return f"웹페이지 읽기 실패 ({url}): {e}"
