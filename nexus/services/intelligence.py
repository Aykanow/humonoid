import asyncio
import logging
from datetime import datetime, timezone

from config import settings
from database.connection import fold
from tools.news import headlines
from tools.search import search
from tools.summarizer import summarize


class Intelligence:
    def __init__(self, repo, llm):
        self.repo = repo
        self.llm = llm
        self.listeners = set()
        self.current = dict(articles=[], message="Kaynaklar taranıyor…")

    async def query(self, text):
        query = text.strip()[:200]
        key = "search:" + fold(query)
        cached = await self.repo.news(key)
        if cached:
            return cached
        try:
            rows = await search(query)
        except Exception as exc:
            logging.warning("Arama başarısız: %s", type(exc).__name__)
            rows = []
        if rows:
            await self.repo.cache_news(key, rows)
            return rows
        return [r for r in self.current["articles"]
                if fold(query) in fold(r["title"] + " " + r["summary"])]

    def publish(self, **changes):
        self.current = {**self.current, **changes}
        for queue in self.listeners:
            if queue.full():
                queue.get_nowait()
            queue.put_nowait(self.current)

    async def refresh(self):
        rows = await headlines()
        if not rows:
            self.publish(message="RSS erişilemedi · varsa önceki sonuçlar gösteriliyor")
            return
        await self.repo.cache_news("rss", rows)
        if self.current.get("summary") and self.current["articles"] == rows:
            self.publish(message="RSS", updated=datetime.now(timezone.utc).isoformat())
            return
        self.publish(articles=rows, message="RSS", summary="",
                     updated=datetime.now(timezone.utc).isoformat())
        try:
            async with asyncio.timeout(60):
                summary = await summarize(self.llm, rows)
            self.publish(summary=summary)
        except (RuntimeError, TimeoutError):
            self.publish(message="RSS · AI özeti kullanılamıyor")

    async def run(self):
        self.publish(articles=await self.repo.news("rss"))
        while True:
            try:
                await self.refresh()
            except Exception:
                logging.exception("RSS yenileme hatası")
                self.publish(message="Yenileme başarısız")
            await asyncio.sleep(settings.news_interval_s)
