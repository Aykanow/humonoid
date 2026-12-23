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
