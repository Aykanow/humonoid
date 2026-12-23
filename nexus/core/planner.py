import json

from .llm import ModelError
from .prompts import PLAN


async def plan(llm, registry, messages):
    catalog = registry.catalog()
    request = [{"role": "system", "content": PLAN + json.dumps(catalog, ensure_ascii=False)}]
    raw = "".join([part async for part in llm.stream(request + messages, structured=True)])
    try:
        steps = json.loads(raw)["steps"]
        if not isinstance(steps, list) or len(steps) > 4:
            raise ValueError
        for step in steps:
            name, query = step["tool"], step["query"]
            if name not in catalog or not isinstance(query, str) or not 1 <= len(query.strip()) <= 500:
                raise ValueError
        return [(step["tool"], step["query"].strip()) for step in steps]
    except (ValueError, KeyError, TypeError) as exc:
        raise ModelError("INVALID_PLAN", "Araç planı doğrulanamadı.") from exc
