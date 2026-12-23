from contextlib import asynccontextmanager
from uuid import uuid4

import httpx
import uvicorn
from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse

from config import settings
from core.agent import Agent
from core.memory import Memory
from database.connection import Database

db = Database()


@asynccontextmanager
async def lifespan(app):
    await db.initialize()
    yield


app = FastAPI(lifespan=lifespan)


@app.get("/")
async def home():
    return FileResponse(settings.frontend / "index.html")


@app.websocket("/ws")
async def socket(ws: WebSocket):
    if ws.headers.get("origin") not in settings.allowed_origins:
        await ws.close()
        return
    await ws.accept()
    agent = Agent(Memory(db, str(uuid4())))
    try:
        while True:
            async with httpx.AsyncClient(timeout=2, trust_env=False) as client:
                try:
                    r = await client.get("http://127.0.0.1:11434/api/tags")
                    online = any(m["name"] == settings.model for m in r.json()["models"])
                except (httpx.HTTPError, ValueError, KeyError, TypeError):
                    online = False
            await ws.send_json(dict(type="snapshot", online=online, model=settings.model,
                                    memories=await agent.memory.search(),
                                    tasks=await agent.repo.tasks(6)))
            text = (await ws.receive_text()).strip()
            if not 0 < len(text) <= settings.max_command_chars:
                continue
            if text == "/durum":
                continue
            if text.startswith("/ara"):
                rows = await agent.memory.search(text[4:])
                await ws.send_json(dict(type="chat", data=dict(
                    content="\n".join(row["content"] for row in rows) or "Kayıt bulunamadı.")))
                continue
            key = await agent.submit(text)
            while True:
                event = await agent.events.get()
                await ws.send_json(event)
                if event["type"] == "agent_status" and event["data"]["state"] in (
                        "completed", "error", "cancelled"):
                    break
    except WebSocketDisconnect:
        return
    finally:
        for key in list(agent.jobs):
            await agent.cancel(key)


if __name__ == "__main__":
    uvicorn.run(app, host=settings.host, port=settings.port, ws_max_size=16384)
