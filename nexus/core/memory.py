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
