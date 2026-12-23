import asyncio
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
        opening = asyncio.ensure_future(aiosqlite.connect(self.path, timeout=10))
        try:
            db = await asyncio.shield(opening)
        except asyncio.CancelledError:
            db = await opening
            await db.close()
            raise
        try:
            db.row_factory = aiosqlite.Row
            await db.create_function("fold", 1, fold, deterministic=True)
            await db.execute("PRAGMA foreign_keys=ON")
            try:
                yield db
                await db.commit()
            except BaseException:
                await db.rollback()
                raise
        finally:
            closing = asyncio.create_task(db.close())
            try:
                await asyncio.shield(closing)
            except asyncio.CancelledError:
                await closing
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
