import asyncio
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import IsolatedAsyncioTestCase
from unittest.mock import AsyncMock, patch

import httpx

import main
from config import settings
from database.connection import Database
from database.repository import Repository
from services.intelligence import Intelligence


class PanelTests(IsolatedAsyncioTestCase):
    async def test_cancel_current_only(self):
        queue = asyncio.Queue()
        events = asyncio.Queue()
        ws = AsyncMock()
        ws.query_params = {}
        ws.headers = {"origin": settings.allowed_origins[0]}
        ws.receive_text.side_effect = queue.get
        ws.send_json.side_effect = events.put

        async def slow(*args):
            await asyncio.sleep(30)
            return []

        async def until(kind):
            async with asyncio.timeout(5):
                while True:
                    event = await events.get()
                    if event["type"] == kind:
                        return event

        with TemporaryDirectory() as tmp:
            db = Database(Path(tmp) / "panel.db")
            await db.initialize()
            news = Intelligence(Repository(db), None)
            with (
                patch.object(main, "db", db),
                patch.object(main.app.state, "news", news, create=True),
                patch("core.agent.plan", slow),
                patch("httpx.AsyncClient.get",
                      AsyncMock(return_value=httpx.Response(200, json={"models": []}))),
            ):
                task = asyncio.create_task(main.socket(ws))
                try:
                    self.assertFalse((await until("snapshot"))["data"]["online"])
                    await queue.put("test")
                    key = (await until("task"))["task_id"]
                    await queue.put("/iptal başka")
                    self.assertEqual((await until("agent_status"))["data"]["state"], "planning")
                    await queue.put("/iptal " + key)
                    snapshot = await until("snapshot")
                    self.assertEqual(snapshot["data"]["tasks"][0]["status"], "cancelled")
                finally:
                    task.cancel()
                    await asyncio.gather(task, return_exceptions=True)
