from __future__ import annotations

from urllib.parse import quote

import httpx

from .registry import ToolContext, tool

UA = {"User-Agent": "Mozilla/5.0 (compatible; MyLocalAI/1.0)"}

WMO = {
    0: "맑음", 1: "대체로 맑음", 2: "부분적으로 흐림", 3: "흐림",
    45: "안개", 48: "서리 안개",
    51: "약한 이슬비", 53: "이슬비", 55: "강한 이슬비",
    61: "약한 비", 63: "비", 65: "강한 비",
    66: "어는 비", 67: "강한 어는 비",
    71: "약한 눈", 73: "눈", 75: "강한 눈", 77: "싸락눈",
    80: "소나기", 81: "강한 소나기", 82: "매우 강한 소나기",
    85: "눈 소나기", 86: "강한 눈 소나기",
    95: "뇌우", 96: "우박 동반 뇌우", 99: "강한 우박 뇌우",
}


@tool(label="날씨 조회", category="info", icon="cloud-sun")
async def get_weather(city: str, ctx: ToolContext | None = None) -> str:
    """
    Get current weather and a 3-day forecast for a city using Open-Meteo (no API key).
    :param city: City name in Korean or English, e.g. "서울", "부산", "Tokyo".
    """
    if ctx:
        await ctx.emit_progress(f"'{city}' 날씨 조회 중…")
    try:
        async with httpx.AsyncClient(timeout=12.0, headers=UA) as client:
            geo = (
                await client.get(
                    "https://geocoding-api.open-meteo.com/v1/search",
                    params={"name": city, "count": 10, "language": "ko"},
                )
            ).json()
            cands = [g for g in geo.get("results", []) if g.get("population")]
            if cands:
                p = max(cands, key=lambda g: g["population"])
            else:
                osm = (
                    await client.get(
                        "https://nominatim.openstreetmap.org/search",
                        params={"q": city, "format": "json", "limit": 1, "accept-language": "ko", "addressdetails": 1},
                    )
                ).json()
                if not osm:
                    return f"'{city}' 위치를 찾지 못했습니다."
                o = osm[0]
                p = {
                    "name": o.get("name") or city,
                    "latitude": float(o["lat"]),
                    "longitude": float(o["lon"]),
                    "country": (o.get("address") or {}).get("country", ""),
                }

            w = (
                await client.get(
                    "https://api.open-meteo.com/v1/forecast",
                    params={
                        "latitude": p["latitude"],
                        "longitude": p["longitude"],
                        "timezone": "auto",
                        "current": "temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m",
                        "daily": "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max",
                        "forecast_days": 3,
                    },
                )
            ).json()

        c = w["current"]
        lines = [
            f"{p.get('name')}, {p.get('country', '')} (현지 {c['time']})",
            f"현재: {WMO.get(c['weather_code'], c['weather_code'])}, {c['temperature_2m']}°C "
            f"(체감 {c['apparent_temperature']}°C), 습도 {c['relative_humidity_2m']}%, 풍속 {c['wind_speed_10m']} km/h",
        ]
        d = w["daily"]
        for i, day in enumerate(d["time"]):
            lines.append(
                f"{day}: {WMO.get(d['weather_code'][i], d['weather_code'][i])}, "
                f"{d['temperature_2m_min'][i]}~{d['temperature_2m_max'][i]}°C, "
                f"강수확률 {d['precipitation_probability_max'][i]}%"
            )
        return "\n".join(lines) + "\n(출처: Open-Meteo)"
    except Exception as e:
        return f"날씨 조회 실패: {e}"


@tool(label="위키백과", category="info", icon="book-open")
async def wikipedia_search(query: str, lang: str = "ko", ctx: ToolContext | None = None) -> str:
    """
    Search Wikipedia and return the summary of the top matching article.
    :param query: Search keywords.
    :param lang: Wikipedia language code, e.g. "ko" or "en".
    """
    if ctx:
        await ctx.emit_progress(f"위키백과 검색 중: {query}")
    try:
        async with httpx.AsyncClient(timeout=12.0, headers=UA) as client:
            s = (
                await client.get(
                    f"https://{lang}.wikipedia.org/w/api.php",
                    params={"action": "query", "list": "search", "srsearch": query, "format": "json", "srlimit": 3},
                )
            ).json()
            hits = s.get("query", {}).get("search", [])
            if not hits:
                return f"'{query}'에 대한 위키백과 문서를 찾지 못했습니다."
            title = hits[0]["title"]
            r = (
                await client.get(
                    f"https://{lang}.wikipedia.org/api/rest_v1/page/summary/{quote(title)}"
                )
            ).json()
        others = ", ".join(h["title"] for h in hits[1:])
        return (
            f"# {r.get('title', title)}\n{r.get('extract', '')}\n\n"
            f"URL: {r.get('content_urls', {}).get('desktop', {}).get('page', '')}"
            + (f"\n관련 문서: {others}" if others else "")
        )
    except Exception as e:
        return f"위키백과 조회 실패: {e}"


@tool(label="환율 조회", category="info", icon="coins")
async def get_exchange_rate(
    base: str = "USD",
    target: str = "KRW",
    amount: float = 1.0,
    ctx: ToolContext | None = None,
) -> str:
    """
    Convert currency using the latest ECB reference exchange rates.
    :param base: Source currency code, e.g. "USD", "EUR", "JPY".
    :param target: Target currency code, e.g. "KRW".
    :param amount: Amount of source currency.
    """
    if ctx:
        await ctx.emit_progress(f"환율 조회 중: {base} → {target}")
    try:
        async with httpx.AsyncClient(timeout=12.0, headers=UA) as client:
            r = (
                await client.get(
                    "https://api.frankfurter.dev/v1/latest",
                    params={"base": base.upper(), "symbols": target.upper(), "amount": amount},
                )
            ).json()
        val = r["rates"][target.upper()]
        return f"{amount:,} {base.upper()} = {val:,.2f} {target.upper()} (기준일 {r['date']}, 출처: ECB/Frankfurter)"
    except Exception as e:
        return f"환율 조회 실패: {e}"
