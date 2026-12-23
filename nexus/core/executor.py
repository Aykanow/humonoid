import asyncio
import json

from config import settings


async def execute(registry, steps, status):
    results = []
    for index, (name, query) in enumerate(steps, 1):
        await status("executing", f"{name} çalışıyor", name, index, len(steps) + 1)
        async with asyncio.timeout(settings.http_timeout_s):
            value = await registry.call(name, query)
        if name in ("news", "search"):
            results.append({"tool": name, "data": value[:6]})
        else:
            results.append({"tool": name, "data": json.dumps(value, ensure_ascii=False)[:6000]})
    return results
