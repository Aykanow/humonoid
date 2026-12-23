## main.py
~~~
import asyncio
from shutil import which
from contextlib import asynccontextmanager
from uuid import uuid4

import httpx
import uvicorn
from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from config import settings
from core.agent import Agent
from core.memory import Memory
from database.connection import Database
from database.repository import Repository
from core.llm import Ollama
from services.intelligence import Intelligence
from services.monitor import monitor

db = Database()


@asynccontextmanager
async def lifespan(app):
    await db.initialize()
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


@app.websocket("/ws")
async def socket(ws: WebSocket):
    if ws.headers.get("origin") not in settings.allowed_origins:
        await ws.close()
        return
    await ws.accept()
    agent = Agent(Memory(db, str(uuid4())))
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
            await ws.send_json(event)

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
            await send(dict(type="snapshot", online=online, model=settings.model,
                                    model_status=model_status,
                                    memories=await agent.memory.search(),
                                    tasks=await agent.repo.tasks(6)))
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

## frontend/index.html
~~~
<!doctype html>
<html lang="tr"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>NEXUS / Yerel terminal</title>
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
<main><header><div><h1><b>◈</b> NEXUS</h1><small>MARK 5 / YEREL AJAN</small></div><div id="state">Bağlanıyor…</div></header>
<div id="metrics"></div>
<article><section><h2>01 / KOMUT TERMİNALİ <button id="stop" disabled>İptal</button><button id="clear">Temizle</button></h2>
<progress id="progress" max="100" value="0"></progress>
<div id="feed" role="log"><p class="dim">Bir bilgiyi saklamak için “Hatırla: ” ile başla. Kayıtları görmek için /ara yaz. Sohbet için Ollama gerekir.</p></div>
<nav><button>Hatırla: Robotumun adı Pıt</button><button>/ara robot</button><button>/haber robotik</button><button>/durum</button></nav>
<form><input aria-label="Komut" required maxlength="4000" autocomplete="off" autofocus><button disabled>Gönder ↗</button></form></section>
<aside><section><h2>02 / KALICI HAFIZA</h2><div id="mem"></div></section>
<section><h2>03 / SON GÖREVLER</h2><div id="tasks"></div></section></aside></article>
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
const ws=new WebSocket('ws://'+location.host+'/ws')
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
ws.onclose=()=>{send.disabled=true;$('#state').textContent='Bağlantı kesildi. Sayfayı yenile.'}
ws.onmessage=e=>{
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
  $('#state').textContent='● Terminal bağlı / '+m.model+' · '+m.model_status
  $('#state').className=m.online?'ok':'warn'
  for(const [id,rows] of [['#mem',m.memories],['#tasks',m.tasks]]){
   $(id).replaceChildren()
   if(!rows.length)line($(id),'Henüz kayıt yok.','dim')
   for(const r of rows)line($(id),r.content??(r.status+' · '+r.title))
  }
  send.disabled=false;input.focus()
 }
 if(m.type==='task'||m.type==='agent_status'){
  const running=!['completed','cancelled','error'].includes(d.status||d.state)
  $('#stop').disabled=!running
  $('#stop').onclick=()=>{ws.send('/iptal '+m.task_id);$('#stop').disabled=true}
  $('#progress').value=d.progress
  if(d.state==='cancelled')line(feed,'Görev iptal edildi.','warn')
 }
 if(m.type==='log')line(feed,'› '+d.message,'dim')
 if(m.type==='chat_delta'){reply??=line(feed,'','ok');reply.textContent+=d.delta}
 if(m.type==='chat'){reply??=line(feed,'','ok');reply.textContent=d.content}
 if(m.type==='error')line(feed,d.message,'warn')
 feed.scrollTop=feed.scrollHeight
}
$('form').onsubmit=e=>{
 e.preventDefault()
 if(send.disabled||!input.value.trim())return
 historyLines.push(input.value);cursor=historyLines.length
 reply=null;send.disabled=true;line(feed,'SEN › '+input.value);ws.send(input.value);input.value=''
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
</script></html>

~~~

## frontend/hud.js
~~~
const traces={cpu:[],memory:[],disk:[]}
function charts(d){
 const box=$('#metrics')
 box.replaceChildren()
 for(const [name,key] of [['CPU','cpu'],['RAM','memory'],['DİSK','disk']]){
  const el=document.createElement('span'),trace=traces[key]
  trace.push(d[key].percent)
  if(trace.length>60)trace.shift()
  el.textContent=name+' · %'+d[key].percent
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg')
  svg.setAttribute('viewBox','0 0 60 104')
  svg.setAttribute('preserveAspectRatio','none')
  const path=document.createElementNS(svg.namespaceURI,'polyline')
  path.setAttribute('points',trace.map((y,i)=>(60-trace.length+i)+','+(102-y)).join(' '))
  svg.append(path);el.append(svg);box.append(el)
 }
 const el=document.createElement('span'),count=document.createElement('strong')
 el.textContent='AKTİF GÖREV';count.textContent=d.agent.active_tasks
 el.append(count);box.append(el)
}

const locations=[
 ['Türkiye',39,35,'turkey|türkiye|ankara|istanbul'],['ABD',38,-97,'abd|usa|us|united states|washington'],
 ['Kanada',56,-106,'canada|kanada'],['Brezilya',-10,-52,'brazil|brezilya'],
 ['Arjantin',-35,-64,'argentina|arjantin'],['Meksika',23,-102,'mexico|meksika'],
 ['Britanya',54,-2,'uk|britain|england|ingiltere|london|londra'],
 ['Fransa',46,2,'france|fransa|paris'],['Almanya',51,10,'germany|almanya|berlin'],
 ['İspanya',40,-4,'spain|ispanya'],['İtalya',42,12,'italy|italya'],
 ['Ukrayna',49,31,'ukraine|ukrayna|kyiv|kiev'],['Rusya',60,95,'russia|rusya|moscow|moskova'],
 ['Çin',35,104,'china|çin|beijing|pekin'],['Japonya',36,138,'japan|japonya|tokyo'],
 ['Hindistan',22,79,'india|hindistan'],['Pakistan',30,69,'pakistan'],
 ['İran',32,53,'iran|tehran|tahran'],['İsrail',31,35,'israel|israil'],
 ['Gazze',31.5,34.45,'gaza|gazze'],['Suriye',35,38,'syria|suriye'],
 ['Mısır',27,30,'egypt|mısır'],['Sudan',15,30,'sudan'],['Nijerya',9,8,'nigeria|nijerya'],
 ['Avustralya',-25,134,'australia|avustralya'],['Güney Afrika',-30,25,'south africa|güney afrika']
]
function atlas(rows){
 const pins=$('#pins'),places=$('#places'),articles=$('#articles')
 pins.replaceChildren();places.replaceChildren()
 function filter(label,list){
  const button=document.createElement('button')
  button.textContent=label+' · '+list.length
  button.setAttribute('aria-pressed',String(list===rows))
  button.onclick=()=>{
   for(const other of places.children)other.setAttribute('aria-pressed',String(other===button))
   articles.replaceChildren();links(articles,list)
  }
  places.append(button)
 }
 filter('Tümü',rows)
 for(const [name,lat,lon,pattern] of locations){
  const regex=new RegExp('(?:^|[^\\p{L}])(?:'+pattern+')(?:$|[^\\p{L}])','u')
  const hits=rows.filter(r=>regex.test(r.title.replace(/İ/g,'i').toLowerCase()))
  if(!hits.length)continue
  const pin=document.createElementNS('http://www.w3.org/2000/svg','circle')
  pin.setAttribute('cx',360+lon*2);pin.setAttribute('cy',180-lat*2);pin.setAttribute('r',5)
  const title=document.createElementNS(pin.namespaceURI,'title')
  title.textContent=name;pin.append(title);pins.append(pin);filter(name,hits)
 }
 if(!pins.childElementCount)line(places,'Tanımlı yer adlarıyla eşleşme yok.','dim')
}

~~~

## frontend/hud.css
~~~
main{margin:3vh auto}
section{box-shadow:0 12px 36px #0005}
#metrics span{background:#0a1623;border:1px solid #1d3949;border-radius:8px;padding:12px;overflow:hidden}
#metrics svg{display:block;width:100%;height:36px;margin-top:8px}
#metrics polyline{stroke:currentColor;fill:none;stroke-width:2;vector-effect:non-scaling-stroke}
#metrics span:nth-child(2){color:#56dbff}
#metrics span:nth-child(3){color:#c2a2ff}
#metrics strong{display:block;font-size:25px}
#feed{height:36vh;min-height:210px;background:repeating-linear-gradient(0deg,#09111d00 0 3px,#31445618 4px)}
#progress{display:block;accent-color:#38efb6;height:4px;width:100%;border:0}
#stop,#clear{float:right;padding:2px 8px;margin:-3px 0 0 6px;font-size:12px}
#stop{color:#ff978d;border-color:#914849}
.atlas{display:grid;grid-template-columns:2fr 1fr;align-items:center;padding:16px;gap:16px}
#map{width:100%;display:block;background:linear-gradient(#193243 1px,transparent 1px),linear-gradient(90deg,#193243 1px,transparent 1px),#060f19;background-size:5% 10%;border-radius:8px}
#map path{stroke:#338790;fill:#104253}
#pins circle{fill:#74ffe3;stroke:#defff7;filter:drop-shadow(0 0 5px #00ffaf)}
#places{display:flex;flex-wrap:wrap;gap:8px;max-height:280px;overflow:auto}
#places button[aria-pressed=true]{color:#041224;background:#74ffe3}
@media(prefers-reduced-motion:no-preference){
 #pins circle{animation:pulse 2s ease-in-out infinite alternate}
 @keyframes pulse{to{stroke-width:5;stroke-opacity:.3}}
}
@media(max-width:760px){.atlas{grid-template-columns:1fr}#metrics{gap:6px}#metrics span{flex-basis:44%}h2{letter-spacing:0}}

~~~

## tests/test_panel.py
~~~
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
                    self.assertFalse((await until("snapshot"))["online"])
                    await queue.put("test")
                    key = (await until("task"))["task_id"]
                    await queue.put("/iptal başka")
                    self.assertEqual((await until("agent_status"))["data"]["state"], "planning")
                    await queue.put("/iptal " + key)
                    snapshot = await until("snapshot")
                    self.assertEqual(snapshot["tasks"][0]["status"], "cancelled")
                finally:
                    task.cancel()
                    await asyncio.gather(task, return_exceptions=True)

~~~

## README.md
~~~
# NEXUS • Mark 5

Yeni bilgisayara geçiş için [AGENTS.md](AGENTS.md) dosyasını okuyun.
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
Önceki makinede Ollama çevrimdışıydı. Sahte HTTP yanıtlı testleri gerçek model
denemesi olarak raporlama.

## Kaldığımız yer

- Mark 1–3 yapılandırma, SQLite, görev planlama, araçlar, akışlı sohbet ve yerel panel.
- Mark 4 (`7a07a67`) BBC RSS, DuckDuckGo, Google Haberler yedeği, psutil ve özetler.
  19 test geçti. DuckDuckGo bazen 403 döndürdü. Yedek aramada 10 sonuç alındı.
- Mark 5 tamamlandı. 20 test geçti. Canlı CPU/RAM/disk grafikleri, başlıklardaki
  sınırlı yer adı listesine göre şematik harita, terminal geçmişi, sekmeye özel
  ajan iptali ve Ollama durum kontrolü eklendi. Harita kesin olay konumu vermez.
  /haber aramaları ayrı çalışır, iptal düğmesi yalnızca ajan görevini durdurur.
  Model çevrimdışıydı. Gerçek model ve görsel tarayıcı testi hâlâ gerekli.
- Sıradaki öneri Mark 6 için gerçek Ollama ile uçtan uca test, kopan bağlantıyı
  yeniden kurma ve merkezi olay şeması. Kullanıcıdan sürüm onayı bekle.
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

