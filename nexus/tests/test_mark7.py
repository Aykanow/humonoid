from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import IsolatedAsyncioTestCase
from unittest.mock import AsyncMock, patch

import httpx

import main
from config import settings
from core.memory import Memory
from database.connection import Database
from database.repository import Repository
from services.intelligence import Intelligence
from tools.news import article


class Mark7Tests(IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.db = Database(Path(tmp.name) / "test.db")
        await self.db.initialize()
        self.repo = Repository(self.db)
        self.client = httpx.AsyncClient(transport=httpx.ASGITransport(app=main.app),
                                        base_url=settings.allowed_origins[0])
        self.addAsyncCleanup(self.client.aclose)

    async def call(self, action, **kwargs):
        with patch.object(main, "db", self.db):
            response = await self.client.post("/records", json=dict(action=action, **kwargs),
                                              headers={"origin": settings.allowed_origins[0]})
        response.raise_for_status()
        return response.json()

    async def test_memory_actions(self):
        await self.call("save", content="İzmir")
        key = (await self.call("memories", query="izmir"))["rows"][0]["id"]
        await self.call("save", key=key, content="Ankara", importance=0.8)
        row = (await self.call("memories"))["rows"][0]
        self.assertEqual((row["content"], row["importance"]), ("Ankara", 0.8))
        await self.call("delete", key=key)
        self.assertFalse((await self.call("memories"))["rows"])

    async def test_access(self):
        r = await self.client.post("/records", json={"action": "memories"})
        self.assertEqual(r.status_code, 403)
        key = (await Memory(self.db, "x", "other").remember("private"))["id"]
        with self.assertRaises(httpx.HTTPStatusError) as ctx:
            await self.call("save", key=key, content="new")
        self.assertEqual(ctx.exception.response.status_code, 404)

    async def test_recovery(self):
        key = (await self.repo.create_task("İstanbul"))["id"]
        await self.repo.update_task(key, "running", 54)
        await self.repo.create_task("Bekleyen")
        failed = (await self.repo.create_task("Başarısız"))["id"]
        await self.repo.update_task(failed, "error", 0)
        await self.repo.recover()
        await self.repo.recover()
        self.assertEqual(len((await self.call("tasks", state="interrupted"))["rows"]), 2)
        self.assertEqual(len((await self.call("tasks", state="error"))["rows"]), 1)
        self.assertEqual((await self.call("tasks", query="istanbul"))["rows"][0]["progress"], 54)

    async def test_pages(self):
        for i in range(21):
            await self.repo.create_task(str(i))
        first = await self.call("tasks")
        self.assertTrue(first["more"])
        self.assertEqual(len(first["rows"]), 20)
        self.assertEqual((await self.call("tasks", offset=20))["rows"][0]["title"], "0")

    async def test_summary_reuse(self):
        service = Intelligence(self.repo, None)
        rows = [article("Bilim", "https://example.org/a", "Test")]
        with (
            patch("services.intelligence.headlines", AsyncMock(return_value=rows)),
            patch("services.intelligence.summarize", AsyncMock(return_value="Özet")) as ai,
        ):
            for _ in range(3):
                await service.refresh()
            ai.assert_awaited_once()
            self.assertEqual(service.current["summary"], "Özet")
