## database/__init__.py
~~~python
"""NEXUS kalıcı veri katmanı."""

~~~

## database/schema.sql
~~~sql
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

## database/connection.py
~~~python
from contextlib import asynccontextmanager
from pathlib import Path

import aiosqlite

from config import settings


def fold(text: str) -> str:
    return text.translate(str.maketrans("İI", "iı")).casefold()


class Database:
    def __init__(self, path: Path = settings.database):
        self.path = Path(path)

    @asynccontextmanager
    async def connect(self):
        async with aiosqlite.connect(self.path, timeout=10) as db:
            db.row_factory = aiosqlite.Row
            await db.create_function("fold", 1, fold, deterministic=True)
            await db.execute("PRAGMA foreign_keys=ON")
            try:
                yield db
                await db.commit()
            except BaseException:
                await db.rollback()
                raise

    async def initialize(self):
        self.path.parent.mkdir(parents=True, exist_ok=True)
        schema = Path(__file__).with_name("schema.sql").read_text(encoding="utf-8")
        async with self.connect() as db:
            await db.executescript(schema)

    async def query(self, sql: str, params=()) -> list[dict]:
        async with self.connect() as db:
            async with db.execute(sql, params) as cursor:
                return [dict(row) for row in await cursor.fetchall()]

~~~

## database/repository.py
~~~python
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

## core/__init__.py
~~~python
"""NEXUS ajan bileşenleri."""

~~~

## core/memory.py
~~~python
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

    async def search(self, text="", limit=20):
        return await self.db.query("""
            SELECT * FROM memories WHERE owner=? AND
                (instr(fold(content),fold(?)) OR instr(fold(category),fold(?)))
            ORDER BY importance DESC,id DESC LIMIT ?
        """, (self.owner, text.strip(), text.strip(), limit_rows(limit)))

    async def forget(self, memory_id: int) -> bool:
        return bool(await self.db.query(
            "DELETE FROM memories WHERE owner=? AND id=? RETURNING id",
            (self.owner, memory_id),
        ))

~~~

## tests/test_database.py
~~~python
import asyncio
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import IsolatedAsyncioTestCase

from database.connection import Database
from database.repository import Repository


class DatabaseTests(IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.db = Database(Path(tmp.name) / "test.db")
        await self.db.initialize()
        self.repo = Repository(self.db)

    async def test_tasks(self):
        key = (await self.repo.create_task("Haber tara"))["id"]
        await self.repo.update_task(key, "running", 50)
        with self.assertRaises(ValueError):
            await self.repo.update_task(key, "running", 20)
        await self.repo.update_task(key, "completed", 90, "Bitti")
        await self.db.initialize()
        task = (await self.repo.tasks())[0]
        self.assertEqual(task["progress"], 100)
        self.assertTrue(task["finished_at"])
        with self.assertRaises(ValueError):
            await self.repo.update_task(key, "running", 100)

    async def test_concurrent_writes(self):
        await asyncio.gather(*(self.repo.create_task(str(i)) for i in range(12)))
        self.assertEqual(len(await self.repo.tasks()), 12)

    async def test_cache(self):
        article = {"url": "https://example.org/", "title": "Dünya"}
        await self.repo.cache_news("tr", [article, article])
        with self.assertRaises(KeyError):
            await self.repo.cache_news("tr", [{}])
        self.assertEqual(await self.repo.news("tr"), [article])
        await self.db.query("UPDATE news SET expires=unixepoch()-1")
        self.assertEqual(await self.repo.news("tr"), [])

~~~

## tests/test_memory.py
~~~python
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import IsolatedAsyncioTestCase

from core.memory import Memory
from database.connection import Database


class MemoryTests(IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.db = Database(Path(tmp.name) / "memory.db")
        await self.db.initialize()
        self.mem = Memory(self.db, "a")

    async def test_history(self):
        for i in range(22):
            await self.mem.append("user", str(i))
        rows = await self.mem.recent()
        self.assertEqual([r["content"] for r in rows], [str(i) for i in range(2, 22)])
        self.assertEqual(await Memory(self.db, "b").recent(), [])
        self.assertEqual(await Memory(self.db, "a", "other").recent(), [])

    async def test_recall(self):
        first = await self.mem.remember("İZMİR", importance=0.2)
        await self.mem.remember("İZMİR", importance=0.9)
        await self.mem.remember("İzmir haberleri")
        reopened = Memory(Database(self.db.path), "b")
        rows = await reopened.search("izmir")
        self.assertEqual(len(rows), 2)
        self.assertEqual(rows[0]["id"], first["id"])
        self.assertEqual(rows[0]["importance"], 0.9)
        self.assertEqual(await reopened.search("%"), [])

    async def test_forget(self):
        key = (await self.mem.remember("IŞIK"))["id"]
        other = Memory(self.db, "a", "other")
        self.assertEqual(await other.search(), [])
        self.assertFalse(await other.forget(key))
        self.assertTrue(await self.mem.search("ışık"))
        self.assertTrue(await self.mem.forget(key))
        self.assertEqual(await self.mem.search(), [])

~~~

## .gitignore
~~~text
.venv/
__pycache__/
*.pyc
data/*.sqlite3*
logs/*.log*
.env
~~~
