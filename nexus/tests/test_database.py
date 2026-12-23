import asyncio
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import IsolatedAsyncioTestCase

from database.connection import Database
from database.repository import Repository


class DatabaseTests(IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.db = Database(Path(tmp.name) / "test.db")
        await self.db.initialize()
        self.repo = Repository(self.db)

    async def test_tasks(self):
        key = (await self.repo.create_task("Haber tara"))["id"]
        await self.repo.update_task(key, "running", 50)
        with self.assertRaises(ValueError):
            await self.repo.update_task(key, "running", 20)
        await self.repo.update_task(key, "completed", 90, "Bitti")
        await self.db.initialize()
        task = (await self.repo.tasks())[0]
        self.assertEqual(task["progress"], 100)
        self.assertTrue(task["finished_at"])
        with self.assertRaises(ValueError):
            await self.repo.update_task(key, "running", 100)

    async def test_concurrent_writes(self):
        await asyncio.gather(*(self.repo.create_task(str(i)) for i in range(12)))
        self.assertEqual(len(await self.repo.tasks()), 12)

    async def test_cache(self):
        article = {"url": "https://example.org/", "title": "Dünya"}
        await self.repo.cache_news("tr", [article, article])
        with self.assertRaises(KeyError):
            await self.repo.cache_news("tr", [{}])
        self.assertEqual(await self.repo.news("tr"), [article])
        await self.db.query("UPDATE news SET expires=unixepoch()-1")
        self.assertEqual(await self.repo.news("tr"), [])
