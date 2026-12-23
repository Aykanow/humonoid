import asyncio
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import IsolatedAsyncioTestCase
from unittest.mock import patch

import httpx

from core.agent import Agent
from core.llm import Ollama
from core.memory import Memory
from database.connection import Database


class AgentTests(IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        db = Database(Path(tmp.name) / "agent.db")
        await db.initialize()
        self.requests = []
        self.steps = [{"tool": "recall", "query": "şehir"},
                      {"tool": "clock", "query": "UTC"}]
        self.agent = Agent(Memory(db, "test"), Ollama(httpx.MockTransport(self.reply)))

    def reply(self, request):
        body = json.loads(request.content)
        self.requests.append(body)
        chunks = ([json.dumps({"steps": self.steps})] if body.get("format")
                  else ["Mer", "haba"])
        return httpx.Response(200, text="\n".join(
            json.dumps({"message": {"content": text}, "done": i == len(chunks)-1})
            for i, text in enumerate(chunks)))

    async def run_command(self, text):
        key = await self.agent.submit(text)
        await self.agent.wait(key)
        events = []
        while not self.agent.events.empty():
            event = self.agent.events.get_nowait()
            self.assertEqual(event["task_id"], key)
            events.append(event)
        return events

    async def test_tools_and_stream(self):
        await self.agent.memory.remember("şehir Ankara")
        events = await self.run_command("Şehrim ve saat?")
        self.assertIn("Ankara", self.requests[-1]["messages"][-1]["content"])
        self.assertEqual([e["data"]["tool"] for e in events
                          if e["type"] == "agent_status" and e["data"]["tool"]],
                         ["recall", "clock"])
        self.assertEqual([e["data"]["delta"] for e in events
                          if e["type"] == "chat_delta"], ["Mer", "haba"])
        self.assertEqual(events[-1]["data"]["state"], "completed")
        self.assertEqual((await self.agent.memory.recent())[-1]["content"], "Merhaba")

    async def test_save_offline(self):
        await self.run_command("Hatırla: Türkçe konuş")
        self.assertFalse(self.requests)
        self.assertTrue(await self.agent.memory.search("türkçe"))

    async def test_unknown_tool(self):
        self.steps.append({"tool": "unknown", "query": "x"})
        events = await self.run_command("test")
        self.assertIn("INVALID_PLAN", [e["data"].get("code") for e in events])
        self.assertEqual(len(self.requests), 1)

    async def test_cancel_queued(self):
        key = await self.agent.submit("test")
        self.assertTrue(await self.agent.cancel(key))
        self.assertEqual((await self.agent.repo.tasks())[0]["status"], "cancelled")

    async def test_cancel_running(self):
        started = asyncio.Event()

        async def slow(request):
            started.set()
            await asyncio.sleep(30)
            return self.reply(request)

        self.agent.llm = Ollama(httpx.MockTransport(slow))
        key = await self.agent.submit("test")
        await asyncio.wait_for(started.wait(), 3)
        await self.agent.cancel(key)
        self.assertEqual((await self.agent.repo.tasks())[0]["status"], "cancelled")

    async def test_timeout(self):
        with patch("core.agent.settings") as config:
            config.model_timeout_s = 0
            config.max_command_chars = 4000
            config.ws_version = 1
            events = await self.run_command("test")
        self.assertIn("TIMEOUT", [e["data"].get("code") for e in events])

    async def test_disconnect(self):
        def offline(request):
            raise httpx.ConnectError("offline")

        self.agent.llm = Ollama(httpx.MockTransport(offline))
        events = await self.run_command("test")
        self.assertIn("MODEL_UNAVAILABLE", [e["data"].get("code") for e in events])
        self.assertEqual((await self.agent.repo.tasks())[0]["status"], "error")

    async def test_incomplete(self):
        self.agent.llm = Ollama(httpx.MockTransport(lambda req: httpx.Response(
            200, text='{"message":{"content":"x"},"done":false}')))
        events = await self.run_command("test")
        self.assertIn("MODEL_PROTOCOL", [e["data"].get("code") for e in events])
