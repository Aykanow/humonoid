"""Run an isolated end-to-end test against the configured local Ollama model."""
import asyncio
from pathlib import Path
from tempfile import TemporaryDirectory

from config import settings
from core.agent import Agent
from core.memory import Memory
from database.connection import Database


async def check():
    with TemporaryDirectory() as folder:
        db = Database(Path(folder) / "check.db")
        await db.initialize()
        agent = Agent(Memory(db, "check"))
        key = await agent.submit("17 ile 25 toplamı kaç? Sadece sayıyı yaz.")
        await agent.wait(key)
        events = []
        while not agent.events.empty():
            events.append(agent.events.get_nowait())
        for event in events:
            if event["type"] == "error":
                raise RuntimeError(event["data"]["code"])
        reply = "".join(e["data"]["delta"] for e in events if e["type"] == "chat_delta")
        task = (await agent.repo.tasks())[0]
        history = await agent.memory.recent()
        if (task["status"] != "completed" or "42" not in reply or
                task["result"] != reply or history[-1]["content"] != reply):
            raise RuntimeError("Model yanıtı veya veritabanı kaydı doğrulanamadı.")
        print(settings.model, "OK", reply.strip())


if __name__ == "__main__":
    asyncio.run(check())
