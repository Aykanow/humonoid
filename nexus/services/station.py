import asyncio
import logging
import os
import time
from ipaddress import IPv4Address, IPv4Network
from typing import Literal

import httpx
from fastapi import HTTPException
from pydantic import BaseModel, Field

from core.llm import Ollama
from tools.system_info import measure


class Action(BaseModel):
    action: Literal["list", "save", "add", "remove", "seen", "robot"]
    name: str = Field("NEXUS", min_length=1, max_length=32)
    tone: Literal["Dengeli", "Kısa", "Öğretici", "Teknik"] = "Dengeli"
    instructions: str = Field("", max_length=400)
    kind: Literal["reminder", "report", "ai", "news"] = "reminder"
    prompt: str = Field("", max_length=600)
    due: int = Field(0, ge=0, le=4102444800)
    period: Literal[0, 900, 3600, 86400] = 0
    key: int = Field(0, ge=0, le=2**63-1)


async def profile(db):
    rows = await db.query("SELECT name,tone,instructions FROM profile")
    return rows[0] if rows else dict(name="NEXUS", tone="Dengeli", instructions="")


async def persona(db):
    p = await profile(db)
    return f"\nAdın {p['name']}. Üslup: {p['tone']}. Anlatım tercihi: {p['instructions']}"


async def robot(transport=None):
    host = os.getenv("NEXUS_PIT_HOST", "")
    token = os.getenv("NEXUS_PIT_TOKEN", "")
    try:
        address = IPv4Address(host)
        if not token or not any(address in IPv4Network(net) for net in
                                ("10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16")):
            raise ValueError
    except ValueError:
        raise HTTPException(409, "Pıt bağlantısı ayarlanmamış. Yerel IP ve X-Pit anahtarı gerekli.")
    try:
        async with httpx.AsyncClient(transport=transport, trust_env=False, timeout=3) as client:
            r = await client.post(f"http://{address}/control", headers={"X-Pit": token},
                                  data={"cmd": "status"})
            r.raise_for_status()
            data = r.json()
            if type(data["active"]) is not bool or type(data["pulse"]) is not int:
                raise ValueError
            return dict(active=data["active"], pulse=data["pulse"])
    except (httpx.HTTPError, ValueError, TypeError, KeyError):
        raise HTTPException(502, "Pıt yanıt vermedi. Ağ ve cihaz yetkisini kontrol et.")


async def notify(db, title, body):
    await db.query("INSERT INTO alerts(title,body) VALUES(?,?)", (title, body[:6000]))


async def manage(db, a):
    if a.action == "robot":
        return await robot()
    if a.action == "save":
        if not a.name.strip():
            raise HTTPException(422, "Bir ad gir.")
        await db.query("INSERT OR REPLACE INTO profile VALUES(1,?,?,?)",
                       (a.name.strip(), a.tone, a.instructions.strip()))
    elif a.action == "add":
        if a.due <= time.time() or (a.kind in ("ai", "reminder") and not a.prompt.strip()):
            raise HTTPException(422, "Gelecek bir zaman ve geçerli bir görev seç.")
        await db.query("INSERT INTO schedules(kind,prompt,due,period) VALUES(?,?,?,?)",
                       (a.kind, a.prompt.strip(), a.due, a.period))
    elif a.action == "remove":
        if not await db.query("DELETE FROM schedules WHERE id=? AND running=0 RETURNING id", (a.key,)):
            raise HTTPException(409, "Görev başlamış veya tamamlanmış.")
    elif a.action == "seen":
        await db.query("UPDATE alerts SET seen=1 WHERE id<=?", (a.key,))
    return dict(profile=await profile(db), jobs=await db.query("SELECT * FROM schedules ORDER BY due"),
                alerts=await db.query("SELECT * FROM alerts ORDER BY id DESC LIMIT 50"))


async def execute(db, job, news):
    if job["kind"] == "reminder":
        return job["prompt"]
    if job["kind"] == "report":
        data = measure()
        return " · ".join(f"{label} %{data[key]['percent']}" for label, key in
                          (("CPU", "cpu"), ("RAM", "memory"), ("Disk", "disk")))
    if job["kind"] == "news":
        rows = news.current["articles"]
        if not rows:
            return "Henüz haber alınamadı."
        return news.current.get("summary") or "\n".join(r["title"] for r in rows[:5])
    messages = [{"role": "system", "content": "Türkçe cevap ver. Araç erişimin yok." + await persona(db)},
                {"role": "user", "content": job["prompt"]}]
    result = "".join([chunk async for chunk in Ollama().stream(messages)])
    if not result.strip():
        raise ValueError("empty")
    return result


async def finish(db, job, title, body):
    async with db.connect() as conn:
        await conn.execute("INSERT INTO alerts(title,body) VALUES(?,?)", (title, body[:6000]))
        if job["period"]:
            period = job["period"]
            due = job["due"] + max(1, (int(time.time()) - job["due"]) // period + 1) * period
            await conn.execute("UPDATE schedules SET running=0,due=? WHERE id=?", (due, job["id"]))
        else:
            await conn.execute("DELETE FROM schedules WHERE id=?", (job["id"],))


async def tick(db, news):
    rows = await db.query("""UPDATE schedules SET running=1 WHERE id=(
        SELECT id FROM schedules WHERE running=0 AND due<=unixepoch() ORDER BY due,id LIMIT 1)
        RETURNING *""")
    if not rows:
        return False
    job = rows[0]
    title = {"ai": "AI görevi", "report": "Sistem raporu", "reminder": "Hatırlatma",
             "news": "Haber bülteni"}[job["kind"]]
    try:
        async with asyncio.timeout(120):
            body = await execute(db, job, news)
    except Exception:
        logging.exception("Zamanlanmış görev başarısız")
        title, body = "Görev hatası", title + " tamamlanamadı. Sunucu kayıtlarını kontrol et."
    await finish(db, job, title, body)
    return True


async def scheduler(db, news):
    for job in await db.query("SELECT * FROM schedules WHERE running=1"):
        await finish(db, job, "Kesinti", "Görev yarım kaldı ve tekrar çalıştırılmadı.")
    while True:
        try:
            if await tick(db, news):
                continue
        except Exception:
            logging.exception("Zamanlayıcı hatası")
        await asyncio.sleep(3)
