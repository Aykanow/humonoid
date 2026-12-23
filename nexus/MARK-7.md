## main.py
~~~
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

db = Database()


@asynccontextmanager
async def lifespan(app):
    await db.initialize()
    await Repository(db).recover()
    app.state.news = Intelligence(Repository(db), Ollama())
    runner = asyncio.create_task(app.state.news.run())
    try:
        yield
    finally:
        runner.cancel()
        await asyncio.gather(runner, return_exceptions=True)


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

~~~

## core/llm.py
~~~
import json

import httpx

from config import settings


class ModelError(RuntimeError):
    def __init__(self, code, message):
        self.code = code
        super().__init__(message)


class Ollama:
    def __init__(self, transport=None):
        self.transport = transport
        self.model = settings.model

    async def stream(self, messages, structured=False):
        body = dict(model=self.model, messages=messages, stream=True, keep_alive="90s",
                    options={"num_predict": 512 if structured else 2048})
        if structured:
            body["format"] = "json"
        try:
            async with httpx.AsyncClient(transport=self.transport, trust_env=False,
                                         timeout=settings.model_timeout_s) as client:
                async with client.stream("POST", settings.ollama_url, json=body) as response:
                    response.raise_for_status()
                    async for line in response.aiter_lines():
                        if not line.strip():
                            continue
                        item = json.loads(line)
                        if not isinstance(item, dict) or "error" in item:
                            raise ValueError
                        message = item.get("message", {})
                        if not isinstance(message, dict):
                            raise ValueError
                        chunk = message.get("content", "")
                        if not isinstance(chunk, str):
                            raise ValueError
                        if chunk:
                            yield chunk
                        if item.get("done") is True:
                            return
                    raise ValueError
        except httpx.TimeoutException as exc:
            raise ModelError("MODEL_TIMEOUT", "Model zaman aşımına uğradı.") from exc
        except httpx.HTTPStatusError as exc:
            if exc.response.status_code == 404:
                raise ModelError("MODEL_MISSING", "Ollama modelini kontrol edin.") from exc
            raise ModelError("MODEL_HTTP", "Model sunucusu isteği reddetti.") from exc
        except httpx.HTTPError as exc:
            raise ModelError("MODEL_UNAVAILABLE", "Ollama bağlantısı kurulamadı.") from exc
        except ValueError as exc:
            raise ModelError("MODEL_PROTOCOL", "Model yanıtı eksik veya bozuk.") from exc

~~~

## core/memory.py
~~~
from config import settings
from database.connection import Database
from database.repository import clean, limit_rows


class Memory:
    def __init__(self, db: Database, session: str, owner: str = "local"):
        self.db = db
        self.session = clean(session)
        self.owner = clean(owner)

    async def append(self, role: str, content: str):
        rows = await self.db.query("""
            INSERT INTO messages(owner,session,role,content) VALUES(?,?,?,?) RETURNING *
        """, (self.owner, self.session, role, clean(content)))
        return rows[0]

    async def recent(self, limit=settings.recent_messages):
        rows = await self.db.query("""
            SELECT * FROM messages WHERE owner=? AND session=? ORDER BY id DESC LIMIT ?
        """, (self.owner, self.session, limit_rows(limit)))
        return rows[::-1]

    async def remember(self, content: str, category="general", importance=0.5):
        if not 0 <= importance <= 1:
            raise ValueError("Önem değeri 0 ile 1 arasında olmalı.")
        rows = await self.db.query("""
            INSERT INTO memories(owner,category,content,importance) VALUES(?,?,?,?)
            ON CONFLICT(owner,category,content)
            DO UPDATE SET importance=excluded.importance RETURNING *
        """, (self.owner, clean(category), clean(content), importance))
        return rows[0]

    async def search(self, text="", limit=20, offset=0):
        return await self.db.query("""
            SELECT * FROM memories WHERE owner=? AND
                (instr(fold(content),fold(?)) OR instr(fold(category),fold(?)))
            ORDER BY importance DESC,id DESC LIMIT ? OFFSET ?
        """, (self.owner, text.strip(), text.strip(), limit_rows(limit), offset))

    async def edit(self, key, content, category, importance):
        return await self.db.query("""
            UPDATE memories SET content=?,category=?,importance=?
            WHERE id=? AND owner=? RETURNING *
        """, (clean(content), clean(category), importance, key, self.owner))

    async def forget(self, memory_id: int) -> bool:
        return bool(await self.db.query(
            "DELETE FROM memories WHERE owner=? AND id=? RETURNING id",
            (self.owner, memory_id),
        ))

~~~

## database/schema.sql
~~~
PRAGMA journal_mode = WAL;
BEGIN IMMEDIATE;
CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY,
    session TEXT NOT NULL,
    owner TEXT NOT NULL,
    role TEXT NOT NULL CHECK(role IN ('user','assistant','system')),
    content TEXT NOT NULL,
    created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS history ON messages(owner,session,id);

CREATE TABLE IF NOT EXISTS memories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner TEXT NOT NULL,
    category TEXT NOT NULL,
    content TEXT NOT NULL,
    importance REAL NOT NULL CHECK(importance BETWEEN 0 AND 1),
    created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    UNIQUE(owner,category,content)
);

CREATE TABLE IF NOT EXISTS tasks (
    id TEXT PRIMARY KEY NOT NULL,
    title TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'queued'
        CHECK(status IN ('queued','running','completed','error','cancelled')),
    progress INTEGER NOT NULL DEFAULT 0 CHECK(progress BETWEEN 0 AND 100),
    result TEXT,
    created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    started_at TEXT,
    finished_at TEXT
);

CREATE TABLE IF NOT EXISTS interruptions (
    task_id TEXT PRIMARY KEY REFERENCES tasks(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS task_status ON tasks(status);

CREATE TABLE IF NOT EXISTS news (
    topic TEXT NOT NULL,
    url TEXT NOT NULL,
    article TEXT NOT NULL CHECK(json_valid(article)),
    expires INTEGER NOT NULL,
    PRIMARY KEY(topic,url)
);
CREATE INDEX IF NOT EXISTS expiry ON news(expires);
COMMIT;

~~~

## database/repository.py
~~~
import json
from uuid import uuid4

from config import settings
from .connection import Database


def clean(value: str) -> str:
    if not value.strip():
        raise ValueError("Boş metin kaydedilemez.")
    return value.strip()


def limit_rows(n: int) -> int:
    if not 1 <= n <= 1000:
        raise ValueError("Kayıt sınırı 1 ile 1000 arasında olmalı.")
    return n


class Repository:
    def __init__(self, db: Database):
        self.db = db

    async def create_task(self, title: str) -> dict:
        rows = await self.db.query(
            "INSERT INTO tasks(id,title) VALUES(?,?) RETURNING *",
            (str(uuid4()), clean(title)),
        )
        return rows[0]

    async def update_task(self, task_id: str, status: str, progress: int, result=None):
        if status == "completed":
            progress = 100
        rows = await self.db.query("""
            UPDATE tasks SET status=:state, progress=:progress, result=:result,
                started_at=CASE WHEN :state='running' THEN
                    coalesce(started_at,strftime('%Y-%m-%dT%H:%M:%fZ','now'))
                    ELSE started_at END,
                finished_at=CASE WHEN :state IN ('completed','error','cancelled')
                    THEN strftime('%Y-%m-%dT%H:%M:%fZ','now') END
            WHERE id=:id AND progress<=:progress AND
                ((status='queued' AND :state IN ('running','cancelled','error'))
                OR (status='running' AND :state!='queued'))
            RETURNING *
        """, dict(state=status, progress=progress, result=result, id=task_id))
        if not rows:
            raise ValueError("Görev bulunamadı veya durum geçişi geçersiz.")
        return rows[0]

    async def tasks(self, limit=50):
        return await self.db.query(
            "SELECT * FROM tasks ORDER BY rowid DESC LIMIT ?", (limit_rows(limit),)
        )

    async def recover(self):
        async with self.db.connect() as db:
            await db.execute("""INSERT OR IGNORE INTO interruptions(task_id)
                              SELECT id FROM tasks WHERE status IN ('queued','running')""")
            await db.execute("""UPDATE tasks SET status='error',
                              result='Sunucu kapanınca görev yarım kaldı.',
                              finished_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')
                              WHERE status IN ('queued','running')""")

    async def history(self, state="", query="", offset=0):
        return await self.db.query("""
            SELECT t.id,t.title,t.progress,t.created_at,t.finished_at,t.status,
                   CASE WHEN i.task_id IS NULL THEN t.status ELSE 'interrupted' END AS state
            FROM tasks t LEFT JOIN interruptions i ON i.task_id=t.id
            WHERE (?='' OR state=?) AND instr(fold(t.title),fold(?))
            ORDER BY t.rowid DESC LIMIT 21 OFFSET ?
        """, (state, state, query.strip(), offset))

    async def cache_news(self, topic, articles, ttl=settings.news_interval_s):
        if ttl <= 0:
            raise ValueError("Önbellek süresi pozitif olmalı.")
        topic = clean(topic)
        async with self.db.connect() as db:
            await db.execute("DELETE FROM news WHERE expires<=unixepoch() OR topic=?", (topic,))
            await db.executemany("""
                INSERT OR REPLACE INTO news(topic,url,article,expires)
                VALUES(?,?,?,unixepoch()+?)
            """, [(topic, clean(a["url"]), json.dumps(a, ensure_ascii=False), ttl)
                  for a in articles])

    async def news(self, topic, limit=settings.news_limit):
        rows = await self.db.query("""
            SELECT article FROM news WHERE topic=? AND expires>unixepoch()
            ORDER BY rowid LIMIT ?
        """, (clean(topic), limit_rows(limit)))
        return [json.loads(row["article"]) for row in rows]

~~~

## frontend/index.html
~~~
<!doctype html>
<html lang="tr"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>NEXUS / Mark 7</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#05080f;background-image:linear-gradient(#14283452 1px,transparent 1px),linear-gradient(90deg,#14283452 1px,transparent 1px);background-size:38px 38px;color:#daebf5;font:14px/1.6 Consolas,monospace}main{width:min(1160px,94%);margin:6vh auto}header,form,nav{display:flex;align-items:center;gap:10px;flex-wrap:wrap}header{justify-content:space-between;margin-bottom:24px}h1{font:800 32px Arial;letter-spacing:6px;margin:0}b,h2{color:#52e7fc}h2,small{font-size:12px;letter-spacing:2px}h2{margin:0;padding:16px;border-bottom:1px solid #223747}article{display:grid;grid-template-columns:2fr 1fr;gap:18px}section{background:#09111df5;border:1px solid #244154;border-radius:9px;overflow:hidden}aside{display:grid;gap:16px;grid-template-rows:1fr 1fr}#feed{height:47vh;overflow:auto;padding:20px}aside div{max-height:21vh;overflow:auto;padding:12px}p{white-space:pre-wrap;overflow-wrap:anywhere;margin:0 0 12px}nav,form{padding:12px}button,input{background:#0e2332;color:#a6eafa;border:1px solid #27516b;padding:11px;border-radius:5px;font:inherit}button{cursor:pointer}button:hover{border-color:cyan}input{flex:1;min-width:120px;color:white}form button{background:#53e5ee;color:#051322;font-weight:bold}button:disabled{opacity:.45}small,.dim{color:#91aabd}.ok{color:#55edaf}.warn{color:#ff9c83}@media(max-width:760px){article{display:block}section{margin-bottom:14px}main{margin:16px auto}}
</style>
<style>
#metrics{display:flex;flex-wrap:wrap;gap:16px;margin-bottom:18px;color:#76f4ce}
#metrics span{flex:1;min-width:122px}meter{display:block;width:100%;accent-color:#40d5dd}
#world{margin-top:18px}#articles{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(310px,100%),1fr));gap:16px;padding:16px}
a{display:block;text-decoration:none;color:#c4f1ff;border-left:2px solid #247788;padding-left:12px;margin:8px 0}
a:hover{color:#55edaf}a small{display:block;letter-spacing:0;color:#91aabd}
#brief{padding:0 16px}#newsState{letter-spacing:0}
</style>
<link rel="stylesheet" href="/ui/hud.css">
<link rel="stylesheet" href="/ui/mark7.css">
<main><header><div class="brand"><div id="orb" aria-hidden="true"><i></i></div>
<div><h1>NEXUS</h1><small>MARK 7 / YEREL AJAN</small></div></div>
<div class="signal"><b id="mode" role="status">BAĞLANIYOR</b><div id="state">Bağlanıyor…</div></div></header>
<div id="metrics"></div>
<article><section><h2>01 / KOMUT TERMİNALİ <button id="stop" disabled>İptal</button><button id="clear">Temizle</button></h2>
<progress id="progress" max="100" value="0"></progress>
<div id="feed" role="log"><p class="dim">Bir bilgiyi saklamak için “Hatırla: ” ile başla. Kayıtları görmek için /ara yaz. Sohbet için Ollama gerekir.</p></div>
<nav><button>Hatırla: Robotumun adı Pıt</button><button>/ara robot</button><button>/haber robotik</button><button>/durum</button></nav>
<form><input aria-label="Komut" required maxlength="4000" autocomplete="off" autofocus><button disabled>Gönder ↗</button></form>
<div class="voice"><button id="mic">◉ Konuş</button><button id="speak" aria-pressed="false">Sesli yanıt kapalı</button><button id="silent">Sesi kes</button>
<span id="voiceStatus" role="status"></span></div></section>
<aside><section><h2>02 / KALICI HAFIZA <button id="manageMem">Yönet</button></h2><div id="mem"></div></section>
<section><h2>03 / SON GÖREVLER <button id="manageTasks">Filtrele</button></h2><div id="tasks"></div></section></aside></article>
<dialog id="records" aria-labelledby="heading">
<header><h2 id="heading"></h2><button id="closeList">Kapat ×</button></header>
<div class="filters"><input id="find" maxlength="200" aria-label="Kayıtlarda ara" placeholder="Kayıtlarda ara">
<select id="filter" aria-label="Görev durumu"></select><button id="newMem">Yeni kayıt</button><button id="refresh">Yenile</button></div>
<div id="rows"></div><footer><button id="prev">← Önceki</button><output id="page"></output><button id="next">Sonraki →</button></footer>
<p id="message" class="warn" role="alert"></p></dialog>
<dialog id="editor" aria-label="Hafıza kaydı">
<form id="entry"><label>Bilgi<textarea id="content" required maxlength="4000" rows="5"></textarea></label>
<label>Kategori<input id="category" required maxlength="64"></label>
<label>Önem · 0 ile 1 arası<input id="importance" type="number" min="0" max="1" step="any" required></label>
<p id="issue" role="alert" class="warn"></p>
<footer><button type="button" id="discard">Vazgeç</button><button>Kaydet</button></footer></form></dialog>
<section id="world"><h2>04 / DÜNYA HABERLERİ · <span id="newsState"></span></h2>
<p id="brief"></p>
<div class="atlas"><div><svg id="map" viewBox="0 0 720 360" role="img" aria-label="Başlıklarda adı geçen yerler">
<path d="M22 53L85 35 138 42 175 27 235 54 218 76 247 90 210 113 195 136 169 130 164 147 192 163 174 161 142 135 115 112 103 80 64 69 28 83ZM249 21L323 17 294 60 260 72 239 42ZM202 160L245 168 268 188 295 201 273 238 245 264 229 294 215 274 213 232 191 206 198 181ZM340 109L351 88 372 83 369 62 397 39 431 52 489 39 542 28 618 41 689 46 716 60 668 76 654 105 621 108 600 137 574 141 570 171 541 144 516 168 490 131 464 153 444 149 425 116 400 109 382 101 365 108ZM345 111L399 111 429 130 447 160 464 160 440 190 433 224 411 249 389 244 374 196 345 188 324 162 327 134ZM587 221L618 203 647 202 670 228 662 253 634 261 618 245 588 250ZM549 181L583 183 605 195 563 191ZM635 95L644 107 631 123 626 118ZM346 61L357 77 343 81ZM694 254L704 267 691 284 681 278Z"/>
<g id="pins"></g></svg><small>Şematik harita · Başlık eşleşmeleri</small></div>
<div id="places"></div></div>
<div id="articles"></div></section>
<p class="dim">Haber sorguları DuckDuckGo’ya ve gerektiğinde Google Haberler’e gönderilir. Özel bilgi yazma.</p></main>
<script src="/ui/hud.js"></script>
<script>
const $=s=>document.querySelector(s),input=$('input'),feed=$('#feed'),send=$('form button')
function line(box,text,cls=''){
 const p=document.createElement('p');p.textContent=text;p.className=cls;box.append(p);return p
}
let ws,retries=0
const session=crypto.randomUUID()
function connect(){
 ws=new WebSocket((location.protocol==='https:'?'wss://':'ws://')+location.host+'/ws?session='+session)
 ws.onmessage=receive
 ws.onclose=()=>{
  mode('offline')
  if(!send.disabled||retries===0)line(feed,'Bağlantı kesildi. Komutlar tekrar gönderilmeyecek.','warn')
  send.disabled=true;$('#stop').disabled=true;reply=null
  const wait=Math.min(30,2**retries++)
  $('#state').className='warn'
  $('#state').textContent='Bağlantı kesildi · '+wait+' sn sonra yeniden denenecek'
  setTimeout(connect,wait*1000)
 }
}
let reply
function links(box,rows){
 rows.forEach((r,i)=>{
  const url=new URL(r.url)
  if(!['https:','http:'].includes(url.protocol))return
  const a=document.createElement('a')
  a.href=url.href;a.target='_blank';a.rel='noopener noreferrer'
  a.textContent='['+(i+1)+'] '+r.title
  const meta=document.createElement('small')
  meta.textContent=url.hostname+(r.published_at?' · '+new Date(r.published_at).toLocaleString('tr-TR'):'')
  a.append(meta);box.append(a)
 })
}
function receive(e){
 const m=JSON.parse(e.data),d=m.data
 if(m.type==='metrics'){
  charts(d);return
 }
 if(m.type==='news'){
  $('#newsState').textContent=d.message+(d.updated?' · '+new Date(d.updated).toLocaleTimeString('tr-TR'):'')
  $('#brief').textContent=d.summary?'AI özeti · '+d.summary:''
  $('#articles').replaceChildren();links($('#articles'),d.articles);atlas(d.articles);return
 }
 if(m.type==='results'){
  line(feed,d.message+' · '+d.articles.length+' sonuç','ok');links(feed,d.articles)
 }
 if(m.type==='chat'&&d.sources?.length)links(feed,d.sources)
 if(m.type==='snapshot'){
  mode(d.online?'idle':'local')
  if(retries)line(feed,'Bağlantı yeniden kuruldu.','ok')
  retries=0
  $('#state').textContent='● Terminal bağlı / '+d.model+' · '+d.model_status
  $('#state').className=d.online?'ok':'warn'
  for(const [id,rows] of [['#mem',d.memories],['#tasks',d.tasks]]){
   $(id).replaceChildren()
   if(!rows.length)line($(id),'Henüz kayıt yok.','dim')
   for(const r of rows)line($(id),r.content??(labels[r.state||r.status]+' · '+r.title))
  }
  send.disabled=false;input.focus()
 }
 if(m.type==='task'||m.type==='agent_status'){
  mode(d.state||d.status)
  const running=!['completed','cancelled','error'].includes(d.status||d.state)
  $('#stop').disabled=!running
  $('#stop').onclick=()=>{ws.send('/iptal '+m.task_id);$('#stop').disabled=true}
  $('#progress').value=d.progress
  if(d.state==='cancelled')line(feed,'Görev iptal edildi.','warn')
 }
 if(m.type==='log')line(feed,'› '+d.message,'dim')
 if(m.type==='chat_delta'){reply??=line(feed,'','ok');reply.textContent+=d.delta}
 if(m.type==='chat'){reply??=line(feed,'','ok');reply.textContent=d.content;readAnswer(d.content)}
 if(m.type==='error')line(feed,d.message,'warn')
 feed.scrollTop=feed.scrollHeight
}
$('form').onsubmit=e=>{
 e.preventDefault()
 if(send.disabled||ws.readyState!==WebSocket.OPEN||!input.value.trim())return
 historyLines.push(input.value);cursor=historyLines.length
 mode('running');reply=null;send.disabled=true;line(feed,'SEN › '+input.value);ws.send(input.value);input.value=''
}
const historyLines=[]
let cursor=0
$('#clear').onclick=()=>{feed.replaceChildren();reply=null}
input.onkeydown=e=>{
 if(!['ArrowUp','ArrowDown'].includes(e.key))return
 e.preventDefault()
 cursor=Math.min(historyLines.length,Math.max(0,cursor+(e.key==='ArrowUp'?-1:1)))
 input.value=historyLines[cursor]||''
}
document.querySelectorAll('nav button').forEach(b=>b.onclick=()=>{input.value=b.textContent;input.focus()})
</script>
<script src="/ui/mark7.js"></script></html>

~~~

## frontend/mark7.css
~~~
.brand,.voice,.filters,footer{display:flex;gap:12px;align-items:center;flex-wrap:wrap}
.signal{text-align:right}
#mode{letter-spacing:2px;font-size:12px}
#orb{position:relative;width:78px;aspect-ratio:1;display:grid;place-items:center;color:#57e7ff;
 background:radial-gradient(circle,#e4ffff 2%,currentColor 7%,#128bb355 24%,transparent 67%)}
#orb:before,#orb:after,#orb i{content:"";position:absolute;inset:5%;border:2px dashed;border-radius:100%;animation:orbit 18s linear infinite}
#orb:after{inset:15%;border:3px solid;border-color:currentColor transparent;animation:orbit 7s linear infinite reverse}
#orb i{inset:24%;border:2px dotted;box-shadow:0 0 13px currentColor;animation-duration:8s}
#orb[data-state=generating],#orb[data-state=executing]{color:#67ffc1}
#orb[data-state=planning],#orb[data-state=running]{color:#c2a2ff}
#orb[data-state=offline],#orb[data-state=error]{color:#ff8b77}
#orb:not([data-state=idle]):not([data-state=local]):after{animation-duration:1.7s}
@keyframes orbit{to{transform:rotate(360deg)}}
@media(prefers-reduced-motion:reduce){#orb:before,#orb:after,#orb i{animation:none}}
.voice{padding:0 12px 14px;color:#9eb7ca;font-size:12px}
.voice button,h2 button,dialog button,nav button{padding:6px 10px}
#speak[aria-pressed=true]{color:#58efba}
aside h2{display:flex;justify-content:space-between;align-items:center}
dialog{background:#081320;color:#daebf5;border:1px solid #32708d;border-radius:12px;width:min(94vw,660px);padding:20px}
dialog::backdrop{background:#020810cd;backdrop-filter:blur(4px)}
dialog h2{padding:0;border:0}
#rows{max-height:50vh;overflow:auto;margin:12px 0}
#rows>div{padding:14px 0;border-bottom:1px solid #244154}
#rows button{margin-right:8px}
select,textarea{background:#0e2332;color:#dcfaff;border:1px solid #27516b;padding:10px;border-radius:6px;font:inherit}
footer{justify-content:space-between}
#entry,#entry label{display:grid;gap:8px}
#entry input,textarea{width:100%}
#entry button[type=button]{background:transparent;color:#cbdce8}
@media(max-width:760px){.signal{text-align:left}#orb{width:60px}dialog{padding:12px}}

~~~

## frontend/mark7.js
~~~
const labels={queued:'Sırada',running:'Çalışıyor',completed:'Tamamlandı',interrupted:'Yarım kaldı',
 cancelled:'İptal edildi',error:'Hata',idle:'Hazır',local:'Yerel mod',offline:'Bağlantı yok',
 planning:'Planlıyor',executing:'Araç çalışıyor',generating:'Yanıtlıyor'}
function mode(state){
 $('#mode').textContent=(labels[state]||state).toLocaleUpperCase('tr')
 $('#orb').dataset.state=state
}

const recognition=window.SpeechRecognition||window.webkitSpeechRecognition
const speaker=window.speechSynthesis
const mic=$('#mic'),say=$('#speak'),notice=$('#voiceStatus')
let listening=false,spoken=false
if(recognition){
 const speech=new recognition()
 speech.lang='tr-TR'
 speech.onstart=()=>{listening=true;mic.textContent='■ Durdur';notice.textContent='Dinleniyor…'}
 speech.onresult=e=>{
  input.value=e.results[0][0].transcript.slice(0,4000)
  input.focus();notice.textContent='Metni kontrol edip Gönder’e bas.'
 }
 speech.onerror=e=>{notice.textContent='Ses alınamadı · '+e.error}
 speech.onend=()=>{
  listening=false;mic.textContent='◉ Konuş'
  if(notice.textContent==='Dinleniyor…')notice.textContent='Dinleme durdu.'
 }
 mic.onclick=()=>{
  if(listening){speech.stop();return}
  if(!confirm('Tarayıcı sesini çevrimiçi tanıma hizmetine iletebilir. Mikrofon açılsın mı?'))return
  speaker?.cancel()
  try{speech.start()}catch{notice.textContent='Mikrofon başlatılamadı.'}
 }
}else{
 mic.disabled=true;notice.textContent='Bu tarayıcıda konuşma tanıma yok.'
}
say.disabled=$('#silent').disabled=!speaker
say.onclick=()=>{
 spoken=!spoken;say.setAttribute('aria-pressed',String(spoken))
 say.textContent=spoken?'Sesli yanıt açık':'Sesli yanıt kapalı'
 if(!spoken)speaker.cancel()
}
$('#silent').onclick=()=>speaker.cancel()
function readAnswer(text){
 if(!spoken||listening)return
 speaker.cancel()
 const speech=new SpeechSynthesisUtterance(text)
 speech.lang='tr-TR'
 speech.onerror=e=>{if(!['canceled','interrupted'].includes(e.error))notice.textContent='Seslendirilemedi · '+e.error}
 speaker.speak(speech)
}

const panel=$('#records'),editor=$('#editor'),filter=$('#filter'),find=$('#find')
let view,offset=0,editing=null,serial=0,timer
filter.add(new Option('Tüm durumlar',''))
for(const key of ['running','queued','completed','interrupted','cancelled','error'])
 filter.add(new Option(labels[key],key))

async function request(data){
 const response=await fetch('/records',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})
 const result=await response.json()
 if(!response.ok)throw new Error(typeof result.detail==='string'?result.detail:'Kayıt işlemi başarısız.')
 return result
}
function edit(row){
 editing=row?.id??null
 $('#issue').textContent=''
 $('#content').value=row?.content??''
 $('#category').value=row?.category??'general'
 $('#importance').value=row?.importance??0.5
 editor.showModal()
}
function action(box,title,handler){
 const b=document.createElement('button');b.textContent=title;b.onclick=handler;box.append(b)
}
async function changed(){
 if(ws.readyState===WebSocket.OPEN&&!send.disabled)ws.send('/durum')
 await loadRows()
}
async function loadRows(){
 const generation=++serial
 $('#message').textContent=''
 try{
  const result=await request({action:view,query:find.value,state:filter.value,offset})
  if(generation!==serial)return
  if(!result.rows.length&&offset){offset-=20;return loadRows()}
  const box=$('#rows');box.replaceChildren()
  if(!result.rows.length)line(box,'Eşleşen kayıt yok.','dim')
  for(const row of result.rows){
   const card=document.createElement('div');box.append(card)
   const date=new Date(row.created_at).toLocaleString('tr-TR')
   if(view==='tasks'){
    line(card,labels[row.state]+' · %'+row.progress+' · '+date,row.state==='interrupted'?'warn':'dim')
    line(card,row.title)
   }else{
    line(card,row.category+' · '+row.importance+' · '+date,'dim')
    line(card,row.content)
    action(card,'Düzenle',()=>edit(row))
    action(card,'Sil',async()=>{
     if(!confirm('Kalıcı hafızadaki bu kayıt silinsin mi? Sohbet geçmişi korunur.\n'+row.content.slice(0,90)))return
     try{await request({action:'delete',key:row.id});await changed()}
     catch(err){$('#message').textContent=err.message}
    })
   }
  }
  $('#page').textContent='Sayfa '+(offset/20+1)
  $('#prev').disabled=offset===0;$('#next').disabled=!result.more
 }catch(err){if(generation===serial)$('#message').textContent=err.message}
}
function showList(name){
 view=name;offset=0;find.value='';filter.value=''
 $('#heading').textContent=name==='tasks'?'Görev geçmişi':'Kalıcı hafıza'
 filter.hidden=name!=='tasks';$('#newMem').hidden=name==='tasks'
 $('#rows').replaceChildren();panel.showModal();loadRows()
}
$('#manageTasks').onclick=()=>showList('tasks')
$('#manageMem').onclick=()=>showList('memories')
$('#prev').onclick=()=>{offset=Math.max(0,offset-20);loadRows()}
$('#next').onclick=()=>{offset+=20;loadRows()}
$('#refresh').onclick=loadRows
filter.onchange=()=>{offset=0;loadRows()}
find.oninput=()=>{clearTimeout(timer);timer=setTimeout(()=>{offset=0;loadRows()},200)}
$('#newMem').onclick=()=>edit(null)
$('#discard').onclick=()=>editor.close()
$('#closeList').onclick=()=>panel.close()
$('#entry').onsubmit=async e=>{
 e.preventDefault()
 try{
  await request({action:'save',key:editing,content:$('#content').value,
                 category:$('#category').value,importance:Number($('#importance').value)})
  editor.close();offset=0;find.value='';await changed()
 }catch(err){$('#issue').textContent=err.message}
}
connect()

~~~

## services/intelligence.py
~~~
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

~~~

## services/records.py
~~~
from sqlite3 import IntegrityError
from typing import Literal

from fastapi import HTTPException
from pydantic import BaseModel, Field

from core.memory import Memory
from database.repository import Repository


class RequestData(BaseModel):
    action: Literal["tasks", "memories", "save", "delete"]
    query: str = Field("", max_length=200)
    state: Literal["", "completed", "error", "interrupted", "running", "queued", "cancelled"] = ""
    offset: int = Field(0, ge=0, le=10000000)
    key: int | None = Field(None, ge=1, le=2**63-1)
    content: str = Field("", max_length=4000)
    category: str = Field("general", max_length=64)
    importance: float = Field(0.5, ge=0, le=1)


async def records(db, data):
    memory = Memory(db, "panel")
    if data.action == "tasks":
        rows = await Repository(db).history(data.state, data.query, data.offset)
    elif data.action == "memories":
        rows = await memory.search(data.query, 21, data.offset)
    else:
        try:
            if data.action == "delete":
                changed = await memory.forget(data.key)
            elif data.key is None:
                changed = await memory.remember(data.content, data.category, data.importance)
            else:
                changed = await memory.edit(data.key, data.content, data.category, data.importance)
        except (ValueError, IntegrityError) as exc:
            raise HTTPException(409, "Boş veya yinelenen kayıt.") from exc
        if not changed:
            raise HTTPException(404, "Kayıt bulunamadı.")
        return {"ok": True}
    return {"rows": rows[:20], "more": len(rows) > 20}

~~~

## tests/test_mark7.py
~~~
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

~~~

## README.md
~~~
# NEXUS • Mark 7

## Mark 7 kullanımı

- **Konuş** düğmesi Türkçe metni komut alanına yazar. Metni kontrol edip
  Gönder'e basın. Tarayıcıya bağlı olarak ses çevrimiçi işlenebilir.
  Sesli yanıt varsayılan olarak kapalıdır. Tarayıcının ses ve mikrofon
  desteğine, işletim sisteminin yüklü seslerine ve mikrofon iznine bağlıdır.
- **Yönet** ile kalıcı hafızada arayın, kayıt ekleyin ve içerik, kategori
  veya önem değerini düzenleyin. Silme onay gerektirir. Sohbet ve görev
  geçmişindeki kopyalar korunur.
- **Filtrele** ile görevleri başlık ve durum üzerinden bulun. Sayfa başına
  20 kayıt gösterilir. Sunucu yeniden açıldığında bitmemiş görevler
  “Yarım kaldı” olarak gösterilir. Aynı veritabanı için tek sunucu kullanın.
- Başarılı haber özeti, içerik aynı kaldıkça çalışan sunucuda yeniden
  kullanılır. Ollama'ya son istekten sonra 90 saniye bellekte kalması
  bildirilir. Sonraki ilk yanıt model yüklenirken gecikebilir.

Yeni bilgisayara geçiş için [AGENTS.md](AGENTS.md) dosyasını okuyun.
Bağlantı koptuğunda panel 1, 2, 4, 8, 16 ve ardından 30 saniyelik aralıklarla
yeniden dener. Açık sayfanın oturumu korunur. Gönderilen komut tekrarlanmaz.
Sunucudan gelen tüm WebSocket iletileri `core/events.py` şemasını kullanır.
İçerik, başlangıç durumu dahil, `data` alanındadır.
Terminalde yukarı ve aşağı okları önceki komutları getirir. İptal düğmesi
bu sekmenin etkin ajan görevini durdurur. Şematik harita, haber başlıklarında
geçen tanımlı yer adlarına göre filtreleme sağlar.

Python 3.11+ ile Windows'ta start.bat çalıştırın. Diğer sistemlerde sanal ortamda
`python -m pip install -r requirements.txt` ve `python main.py` çalıştırın.
http://127.0.0.1:8000 adresini açın. Sunucuyu Ctrl+C ile durdurabilirsiniz.

- Hatırla: Robotumun adı Pıt
- /ara robot
- /durum

Sohbet için yerel Ollama servisinde qwen2.5:7b gerekir. Başka bir model için
NEXUS_MODEL değişkenini ayarlayın. NEXUS_PORT ile portu değiştirebilirsiniz.
Önizleme tek kullanıcı içindir. Sekmeler kalıcı hafızayı ve görev geçmişini paylaşır.
Komutlar data/nexus.sqlite3 içinde düz metin olarak saklanır. Gizli bilgi girmeyin.
Panel her iki saniyede sistem ölçümlerini gösterir. BBC Dünya ve Türkçe RSS
akışları beş dakika arayla yenilenir. Ollama açıksa bülten özeti üretilir.
`/haber robotik` komutu model gerektirmez. DuckDuckGo sonuçları beş dakika
saklanır. Arama çalışmazsa Google Haberler RSS, ardından son yerel başlıklar kullanılır.
AI da güncel bilgi için arama aracını seçebilir. Arama sorguları DuckDuckGo
ve gerektiğinde Google Haberler servisine gönderildiğinden gizli bilgi paylaşmayın.

Testler: `python -m unittest discover -s tests -v`.
Gerçek Ollama denemesi için `python check_model.py` çalıştırın.
Bu komut geçici bir SQLite dosyasında planlama, akış ve yanıt kaydını sınar.

~~~

## AGENTS.md
~~~
# NEXUS AI üzerinde çalışmaya devam et

Bu dosya yalnızca `nexus/` projesini kapsar. Kullanıcıyla Türkçe iletişim kur.
Depo `https://github.com/Aykanow/humonoid.git`, çalışma dalı `nexus-preview`.
Varsayılan dal farklı olabilir. Düzenlemeden önce `git status -sb` ve
`git log -1 --oneline` çalıştır. Diğer robot projelerindeki değişiklikleri koru.
Temiz bir kopyada yalnızca nexus dosyalarını hazırla. Başka bir bilgisayardaki
yerel dizinlere, sanal ortama veya önceki sohbet geçmişine bağımlı olma.

## Yeni bilgisayarda kurulum

Python 3.11 veya 3.12 ve Git kullan. Aşağıdaki komutlar Windows PowerShell içindir.

```powershell
git clone --branch nexus-preview --single-branch https://github.com/Aykanow/humonoid.git humonoid-nexus
cd humonoid-nexus/nexus
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -m unittest discover -s tests -v
.\.venv\Scripts\python.exe main.py
```

macOS/Linux için `python3 -m venv .venv` kullan ve Python yolunu
`.venv/bin/python` olarak değiştir. Windows'ta sonraki açılışlarda
`start.bat` çalıştırılabilir. Panel http://127.0.0.1:8000 adresindedir.
Port doluysa başlatmadan önce PowerShell'de `$env:NEXUS_PORT="8010"` ayarla.
Sunucuyu Ctrl+C ile kapat. Codex'te klonun içindeki `nexus` klasörünü aç.

Ollama isteğe bağlıdır. Kuruluysa servisi başlat, `ollama list` ile bak.
Varsayılan model eksikse `ollama pull qwen2.5:7b` büyük bir indirme yapar.
Alternatif olarak `NEXUS_MODEL` değişkenini kurulu modelin tam adına ayarla.
Model adresi 127.0.0.1:11434. Sohbet ve Türkçe AI bülteni gerçek model gerektirir.
Mark 6 bilgisayarında Ollama 0.40.25 ve qwen2.5:7b ile gerçek ajan testi geçti. Sahte HTTP yanıtlı testleri gerçek model
denemesi olarak raporlama.

## Kaldığımız yer

- Mark 1–3 yapılandırma, SQLite, görev planlama, araçlar, akışlı sohbet ve yerel panel.
- Mark 4 (`7a07a67`) BBC RSS, DuckDuckGo, Google Haberler yedeği, psutil ve özetler.
  19 test geçti. DuckDuckGo bazen 403 döndürdü. Yedek aramada 10 sonuç alındı.
- Mark 5 tamamlandı. 20 test geçti. Canlı CPU/RAM/disk grafikleri, başlıklardaki
  sınırlı yer adı listesine göre şematik harita, terminal geçmişi, sekmeye özel
  ajan iptali ve Ollama durum kontrolü eklendi. Harita kesin olay konumu vermez.
  /haber aramaları ayrı çalışır, iptal düğmesi yalnızca ajan görevini durdurur.
  Mark 5 sırasında model çevrimdışıydı.
- Mark 6 ile sürüm adlandırması Mark 1, Mark 2 şeklinde devam ediyor.
  22 test geçti. Tarayıcıda sunucu yeniden başlatılınca bağlantının geri
  geldiği doğrulandı. Aynı sayfada yeniden bağlanırken oturum UUID'si korunur.
  Sayfayı yenilemek yeni bir oturum açar. Kesilen komutu otomatik tekrarlama.
  Gerçek modeli test etmek için `python check_model.py` çalıştır.
- Mark 7 tamamlandı. 27 test ve gerçek Qwen kontrolü geçti. Tarayıcıda kayıt
  yönetimi ve görev filtreleri doğrulandı. Ses donanımı canlı denenmedi.
  Arayüz ekleri `frontend/mark7.js` ve `frontend/mark7.css` içinde.
  `services/records.py` ile aynı kaynaktan POST /records istekleri işlenir.
  Tek sunucu çalıştır. Açılışta önceki sırada ve çalışıyor durumundaki görevler
  interruptions tablosuna kaydedilir ve hata durumuna alınır. Otomatik tekrar yok.
  Aynı RSS bülteninin başarılı özeti süreç boyunca yeniden kullanılır.
  Qwen için keep_alive 90 saniye. Yeni sürüme başlamadan önce kullanıcıdan onay al.
  Her sürümü tam kodla bitir, test et, sonraki sürüm için kullanıcıdan onay bekle.
  Yeni işlevleri kodda ve bu durum bölümünde güncelle. MARK-*.md tarihsel kopyalardır.

## Kod ve kontrol noktaları

- `main.py` FastAPI ömrünü ve /ws bağlantısını yönetir. `frontend/index.html`
  ile `frontend/hud.js` ve `frontend/hud.css` arayüzü oluşturur. İstemci düz
  metin gönderir, sunucu JSON olayları döndürür.
- `core/` ajan, Ollama, planlayıcı, yürütücü ve hafıza. `database/` asenkron SQLite.
  `tools/` kayıtlı araçlar. `services/` haber ve ölçüm döngüleri. Ayarlar `config.py`.
- Model kapalıyken `Hatırla: Robotum Pıt`, `/ara robot`, `/haber robotik` ve
  `/durum` dene. Metrikler 2 saniyede, RSS yaklaşık 5 dakikada bir yenilenir.
  Ağ sonuçlarının sayısı değişebilir. Kalıcı bilgiler profil, kısa geçmiş sekme bazlıdır.
- Yerel tek kullanıcılı paneli internete açma. Komutlar ve hafıza şifresiz SQLite'a
  yazılır. Haber sorguları dış servislere gider. Haber metnini güvenilmeyen veri say.
  Modelin özel muhakemesini gösterme. Yalnızca durum, araç ve işlem olaylarını yayınla.
- Git kodu taşır. `.venv`, `.env`, `data/nexus.sqlite3*`, günlükler ve model
  dosyalarını yükleme. Eski hafıza istenirse sunucuyu durdurup data klasörünü
  özel bir kanalla yedekle. Yeni bilgisayardaki mevcut veritabanının üzerine yazma.

~~~

