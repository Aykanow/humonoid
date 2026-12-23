import asyncio
from datetime import datetime, timezone
from html.parser import HTMLParser
from urllib.parse import urlsplit, urldefrag

import feedparser
import httpx

from config import settings


class Plain(HTMLParser):
    def __init__(self):
        super().__init__()
        self.words = []

    def handle_data(self, data):
        self.words.append(data)


def plain(value):
    parser = Plain()
    parser.feed(value or "")
    return " ".join(" ".join(parser.words).split())[:600]


def article(title, link, body, date="", via="rss"):
    url = urldefrag(link.strip())[0]
    parsed = urlsplit(url)
    if parsed.scheme not in ("https", "http") or not parsed.hostname or not title:
        return None
    return dict(title=plain(title), url=url, summary=plain(body), published_at=date,
                source=parsed.hostname, retrieved_via=via)


def unique(items):
    output, seen = [], set()
    for item in items:
        if item and item["url"] not in seen:
            output.append(item)
            seen.add(item["url"])
    return output[:settings.news_limit]


def parse(xml):
    rows = []
    for entry in feedparser.parse(xml).entries[:30]:
        stamp = entry.get("published_parsed")
        date = datetime(*stamp[:6], tzinfo=timezone.utc).isoformat() if stamp else ""
        rows.append(article(entry.get("title"), entry.get("link", ""),
                            entry.get("summary"), date))
    return rows


async def headlines():
    async with httpx.AsyncClient(timeout=8, follow_redirects=True) as client:
        async def fetch(url):
            response = await client.get(url)
            response.raise_for_status()
            return await asyncio.to_thread(parse, response.content)

        batches = await asyncio.gather(*(fetch(url) for url in settings.rss_feeds),
                                       return_exceptions=True)
    rows = [row for batch in batches if isinstance(batch, list) for row in batch if row]
    return unique(sorted(rows, key=lambda r: r["published_at"], reverse=True))
