import asyncio
import json
import re
from datetime import datetime, timezone
from uuid import uuid4

from config import settings
from database.repository import Repository, clean
from tools.registry import Registry
from .executor import execute
from .llm import ModelError, Ollama
from .planner import plan
from .prompts import ANSWER


class Agent:
    """Her oturum için tek örnek. Olayları events kuyruğundan tüketin."""

    def __init__(self, memory, llm=None, slots=None):
        self.memory = memory
        self.repo = Repository(memory.db)
        self.llm = llm or Ollama()
        self.tools = Registry(memory)
        self.events = asyncio.Queue()
        self.jobs = {}
        self.lock = asyncio.Lock()
        self.slots = slots or asyncio.Semaphore(settings.max_active_tasks)

    def emit(self, key, kind, **data):
        stamp = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
        self.events.put_nowait(dict(version=settings.ws_version, id=str(uuid4()),
                                   type=kind, timestamp=stamp, task_id=key, data=data))

    async def submit(self, command):
        command = clean(command)
        if len(command) > settings.max_command_chars:
            raise ValueError("Komut çok uzun.")
        task = await self.repo.create_task(command[:80])
        key = task["id"]
        self.emit(key, "task", **task)
        self.jobs[key] = asyncio.create_task(self._run(key, command))
        return key

    async def wait(self, key):
        job = self.jobs.get(key)
        if job is not None:
            await asyncio.shield(job)

    async def cancel(self, key):
        job = self.jobs.get(key)
        if job is None or job.done() or job.cancelling():
            return False
        job.cancel()
        try:
            await job
        except asyncio.CancelledError:
            await self._finish(key, "cancelled", "Görev iptal edildi.")
        finally:
            self.jobs.pop(key, None)
        return True

    async def _finish(self, key, state, text):
        rows = await self.repo.db.query("SELECT * FROM tasks WHERE id=?", (key,))
        row = rows[0]
        if row["status"] in ("running", "queued"):
            row = await self.repo.update_task(key, state, row["progress"], text)
        self.emit(key, "task", **row)
        self.emit(key, "agent_status", state=row["status"], message=row["status"],
                  tool=None, step=1, total_steps=1, progress=row["progress"])

    async def _run(self, key, command):
        try:
            async with self.lock, self.slots:
                async with asyncio.timeout(settings.model_timeout_s):
                    answer = await self._respond(key, command)
                await self._finish(key, "completed", answer)
        except Exception as exc:
            code, message = "AGENT_ERROR", "Görev çalıştırılamadı."
            if isinstance(exc, ModelError):
                code, message = exc.code, str(exc)
            elif isinstance(exc, TimeoutError):
                code, message = "TIMEOUT", "Görev veya araç zaman aşımına uğradı."
            self.emit(key, "error", code=code, module="AGENT", message=message,
                      recoverable=True, retry_after_seconds=10)
            await self._finish(key, "error", message)
        finally:
            self.jobs.pop(key, None)

    async def _respond(self, key, command):
        start = asyncio.get_running_loop().time()

        async def status(state, message, tool=None, step=0, total=1):
            progress = 5 + int(85 * step / total)
            await self.repo.update_task(key, "running", progress)
            self.emit(key, "agent_status", state=state, message=message, tool=tool,
                      step=step, total_steps=total, progress=progress)
            self.emit(key, "log", level="info", module="AGENT", message=message,
                      duration_ms=int((asyncio.get_running_loop().time() - start) * 1000))

        await status("planning", "İstek değerlendiriliyor")
        await self.memory.append("user", command)
        save = re.fullmatch(r"hatırla\s*:\s*(.+)", command, re.I | re.S)
        sources = []
        model = self.llm.model
        if save:
            await status("executing", "Bilgi kaydediliyor", "remember", 1, 1)
            row = await self.memory.remember(save[1])
            self.emit(key, "memory", action="upsert", memory_type="long_term",
                      memory_id=row["id"], category=row["category"], content=row["content"],
                      importance=row["importance"], created_at=row["created_at"])
            answer, model = "Bilgiyi kalıcı hafızaya kaydettim.", "local-memory"
        else:
            history = [{"role": r["role"], "content": r["content"]}
                       for r in await self.memory.recent() if r["role"] != "system"]
            steps = await plan(self.llm, self.tools, history)
            results = await execute(self.tools, steps, status)
            for result in results:
                if result["tool"] in ("news", "search"):
                    sources.extend({"title": row["title"], "url": row["url"]}
                                   for row in result["data"])
            await status("generating", "Yanıt hazırlanıyor", None, len(steps)+1, len(steps)+1)
            messages = [{"role": "system", "content": ANSWER}] + history
            if results:
                messages[-1]["content"] = json.dumps(
                    {"request": command, "tool_results": results}, ensure_ascii=False)
            parts = []
            async for chunk in self.llm.stream(messages):
                parts.append(chunk)
                self.emit(key, "chat_delta", role="assistant", delta=chunk,
                          sequence=len(parts), finished=False)
            answer = "".join(parts)
            if not answer.strip():
                raise ModelError("EMPTY_RESPONSE", "Model boş yanıt verdi.")
        await self.memory.append("assistant", answer)
        self.emit(key, "chat", role="assistant", content=answer, model=model,
                  streaming=False, finished=True, sources=sources,
                  duration_ms=int((asyncio.get_running_loop().time() - start) * 1000))
        return answer
