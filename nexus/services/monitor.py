import asyncio

from config import settings
from tools.system_info import measure


async def monitor(send, agent):
    while True:
        data = measure()
        data["agent"] = {"active_tasks": len(agent.jobs)}
        await send(dict(type="metrics", data=data))
        await asyncio.sleep(settings.metrics_interval_s)
