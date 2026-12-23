import asyncio
from shutil import which
from contextlib import asynccontextmanager
from uuid import UUID, uuid4

import httpx
import uvicorn
from fastapi import FastAPI, WebSocket, WebSocketDisconnect, Request, HTTPException
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from config import settings
from core.agent import Agent
from core.events import envelope
from core.memory import Memory
from database.connection import Database
from database.repository import Repository
from core.llm import Ollama
from services.intelligence import Intelligence
from services.monitor import monitor
from services.records import RequestData, records
from services.station import Action, manage as station_action, scheduler, notify
from services.analysis import MAX_BYTES, analyze

db = Database()


@asynccontextmanager
async def lifespan(app):
    await db.initialize()
    await Repository(db).recover()
    app.state.news = Intelligence(Repository(db), Ollama())
    runner = asyncio.create_task(app.state.news.run())
    timer = asyncio.create_task(scheduler(db, app.state.news))
    app.state.analysis_lock = asyncio.Lock()
    try:
        yield
    finally:
        runner.cancel()
        timer.cancel()
        await asyncio.gather(runner, timer, return_exceptions=True)


app = FastAPI(lifespan=lifespan)
app.mount("/ui", StaticFiles(directory=settings.frontend), name="ui")


@app.get("/")
async def home():
    return FileResponse(settings.frontend / "index.html")


@app.post("/records")
async def manage(request: Request, data: RequestData):
    if request.headers.get("origin") not in settings.allowed_origins:
        raise HTTPException(403)
    return await records(db, data)


@app.post("/station")
async def station(request: Request, data: Action):
    if request.headers.get("origin") not in settings.allowed_origins:
        raise HTTPException(403)
    return await station_action(db, data)


@app.post("/analyze/{ext}")
async def file_analysis(request: Request, ext: str):
    if request.headers.get("origin") not in settings.allowed_origins:
        raise HTTPException(403)
    if app.state.analysis_lock.locked():
        raise HTTPException(409, "Başka bir dosya inceleniyor.")
    async with app.state.analysis_lock:
        body = bytearray()
        async for chunk in request.stream():
            if len(body) + len(chunk) > MAX_BYTES + 4096:
                raise HTTPException(413, "Dosya sınırı 8 MB.")
            body.extend(chunk)
        header, sep, raw = body.partition(b"\n")
        if not sep or len(header) > 4095 or len(raw) > MAX_BYTES:
            raise HTTPException(422, "Dosya veya soru geçersiz.")
        question = header.decode("utf8", errors="replace").strip() or "Kısaca özetle."
        result = await analyze(db, raw, ext.lower(), question)
        await notify(db, "Analiz tamamlandı", "Sonuç açık sekmedeki terminalde. Dosya saklanmadı.")
        return result


@app.websocket("/ws")
async def socket(ws: WebSocket):
    if ws.headers.get("origin") not in settings.allowed_origins:
        await ws.close()
        return
    session = ws.query_params.get("session")
    try:
        session = UUID(session) if session else uuid4()
    except ValueError:
        await ws.close(code=1008)
        return
    await ws.accept()
    agent = Agent(Memory(db, str(session)))
    news = app.state.news
    updates = asyncio.Queue(maxsize=1)
    news.listeners.add(updates)
    updates.put_nowait(news.current)
    lock = asyncio.Lock()
    commands = asyncio.Queue(maxsize=8)
    active = None

    async def receive():
        try:
            while True:
                command = (await ws.receive_text()).strip()
                if command.startswith("/iptal "):
                    if active and command == f"/iptal {active}":
                        await agent.cancel(active)
                elif not commands.full():
                    commands.put_nowait(command)
        except WebSocketDisconnect:
            if active:
                await agent.cancel(active)
            await commands.put(None)

    async def send(event):
        async with lock:
            await ws.send_json(envelope(event))

    async def broadcast():
        while True:
            await send(dict(type="news", data=await updates.get()))

    async def latest(query):
        return news.current["articles"]

    agent.tools.register("news", "Son dünya haberlerini getir.", latest)
    agent.tools.register("search", "Güncel bir konu için genel haber araması. "
                         "Sorguya kişisel bilgi veya sohbet geçmişi ekleme.", news.query)
    workers = [asyncio.create_task(monitor(send, agent)), asyncio.create_task(broadcast()),
               asyncio.create_task(receive())]
    try:
        while True:
            async with httpx.AsyncClient(timeout=2, trust_env=False) as client:
                try:
                    r = await client.get("http://127.0.0.1:11434/api/tags")
                    models = [m["name"] for m in r.json()["models"]]
                    online = settings.model in models
                    model_status = "hazır" if online else "model eksik"
                except (httpx.HTTPError, ValueError, KeyError, TypeError):
                    online = False
                    model_status = ("Ollama servisine erişilemiyor" if which("ollama")
                                    else "Ollama erişilemiyor · PATH’te bulunamadı")
            await send(dict(type="snapshot", data=dict(
                online=online, model=settings.model, model_status=model_status,
                memories=await agent.memory.search(), tasks=(await agent.repo.history())[:6])))
            text = await commands.get()
            if text is None:
                break
            if not 0 < len(text) <= settings.max_command_chars:
                continue
            if text == "/durum":
                continue
            if text == "/haber" or text.startswith("/haber "):
                query = text[6:].strip()
                if not query:
                    await send(dict(type="news", data=news.current))
                    continue
                await send(dict(type="log", data=dict(message="Haberler aranıyor…")))
                rows = await news.query(query)
                labels = {"google_news": "Google Haberler", "rss": "Yerel RSS"}
                source = labels.get(rows[0]["retrieved_via"], "DuckDuckGo") if rows else "Eşleşme bulunamadı"
                await send(dict(type="results", data=dict(articles=rows, message=source)))
                continue
            if text.startswith("/ara"):
                rows = await agent.memory.search(text[4:])
                await send(dict(type="chat", data=dict(
                    content="\n".join(row["content"] for row in rows) or "Kayıt bulunamadı.")))
                continue
            key = await agent.submit(text)
            active = key
            while True:
                event = await agent.events.get()
                await send(event)
                if event["type"] == "agent_status" and event["data"]["state"] in (
                        "completed", "error", "cancelled"):
                    if event["data"]["state"] == "error":
                        await notify(db, "Ajan hatası", "Son görev tamamlanamadı. Görev geçmişini incele.")
                    active = None
                    break
    except WebSocketDisconnect:
        return
    finally:
        news.listeners.discard(updates)
        for worker in workers:
            worker.cancel()
        await asyncio.gather(*workers, return_exceptions=True)
        for key in list(agent.jobs):
            await agent.cancel(key)


if __name__ == "__main__":
    uvicorn.run(app, host=settings.host, port=settings.port, ws_max_size=16384)
