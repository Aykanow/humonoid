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
