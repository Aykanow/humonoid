import asyncio
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import IsolatedAsyncioTestCase
from unittest.mock import AsyncMock, patch

from database.connection import Database
from database.repository import Repository
from services.intelligence import Intelligence
from tools.news import article, parse, unique
from tools.system_info import measure


class NewsTests(IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        db = Database(Path(tmp.name) / "news.db")
        await db.initialize()
        self.service = Intelligence(Repository(db), None)
        self.row = article("Robotik", "https://example.org/a", "Bilim")

    async def test_parse(self):
        rows = parse(b"""<rss version="2.0"><channel><item><title>Robotik</title>
            <link>https://example.org/a#top</link><description>Bilim</description>
            </item></channel></rss>""")
        self.assertEqual(unique(rows + [self.row]), [self.row])
        self.assertIsNone(article("Link", "javascript:alert(1)", ""))

    async def test_cache(self):
        with patch("services.intelligence.search", AsyncMock(return_value=[self.row])) as call:
            await self.service.query("Robotik")
            self.assertEqual(await self.service.query("robotik"), [self.row])
            call.assert_awaited_once()

    async def test_rss_fallback(self):
        self.service.publish(articles=[self.row])
        with patch("services.intelligence.search", AsyncMock(side_effect=TimeoutError)):
            self.assertEqual(await self.service.query("bilim"), [self.row])

    async def test_refresh(self):
        updates = asyncio.Queue(1)
        self.service.listeners.add(updates)
        with patch("services.intelligence.headlines", AsyncMock(return_value=[self.row])),              patch("services.intelligence.summarize", AsyncMock(return_value="Bülten [1]")):
            await self.service.refresh()
        self.assertEqual(updates.get_nowait()["summary"], "Bülten [1]")
        with patch("services.intelligence.headlines", AsyncMock(return_value=[])):
            await self.service.refresh()
        self.assertEqual(self.service.current["articles"], [self.row])

    async def test_metrics(self):
        for metric in measure().values():
            self.assertTrue(0 <= metric["percent"] <= 100)
