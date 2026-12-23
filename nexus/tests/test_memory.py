from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import IsolatedAsyncioTestCase

from core.memory import Memory
from database.connection import Database


class MemoryTests(IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.db = Database(Path(tmp.name) / "memory.db")
        await self.db.initialize()
        self.mem = Memory(self.db, "a")

    async def test_history(self):
        for i in range(22):
            await self.mem.append("user", str(i))
        rows = await self.mem.recent()
        self.assertEqual([r["content"] for r in rows], [str(i) for i in range(2, 22)])
        self.assertEqual(await Memory(self.db, "b").recent(), [])
        self.assertEqual(await Memory(self.db, "a", "other").recent(), [])

    async def test_recall(self):
        first = await self.mem.remember("İZMİR", importance=0.2)
        await self.mem.remember("İZMİR", importance=0.9)
        await self.mem.remember("İzmir haberleri")
        reopened = Memory(Database(self.db.path), "b")
        rows = await reopened.search("izmir")
        self.assertEqual(len(rows), 2)
        self.assertEqual(rows[0]["id"], first["id"])
        self.assertEqual(rows[0]["importance"], 0.9)
        self.assertEqual(await reopened.search("%"), [])

    async def test_forget(self):
        key = (await self.mem.remember("IŞIK"))["id"]
        other = Memory(self.db, "a", "other")
        self.assertEqual(await other.search(), [])
        self.assertFalse(await other.forget(key))
        self.assertTrue(await self.mem.search("ışık"))
        self.assertTrue(await self.mem.forget(key))
        self.assertEqual(await self.mem.search(), [])
