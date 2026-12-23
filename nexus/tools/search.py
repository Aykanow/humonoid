import asyncio
import httpx

from duckduckgo_search import DDGS

from .news import article, unique, parse


def lookup(query):
    with DDGS(timeout=7) as engine:
        results = engine.news(query, region="wt-wt", max_results=10)
        if results:
            return unique(article(r["title"], r["url"], r.get("body"), r.get("date") or "",
                                  "duckduckgo") for r in results)
        results = engine.text(query, max_results=8)
        return unique(article(r["title"], r["href"], r.get("body"), via="web")
                      for r in results)


async def search(query):
    try:
        rows = await asyncio.to_thread(lookup, query)
        if rows:
            return rows
    except Exception:
        rows = []
    async with httpx.AsyncClient(timeout=6, follow_redirects=True) as client:
        response = await client.get("https://news.google.com/rss/search",
                                    params=dict(q=query, hl="tr", gl="TR", ceid="TR:tr"))
        response.raise_for_status()
        rows = unique(await asyncio.to_thread(parse, response.content))
        for row in rows:
            row["retrieved_via"] = "google_news"
        return rows
