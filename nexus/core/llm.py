import json

import httpx

from config import settings


class ModelError(RuntimeError):
    def __init__(self, code, message):
        self.code = code
        super().__init__(message)


class Ollama:
    def __init__(self, transport=None, model=None):
        self.transport = transport
        self.model = model or settings.model

    async def stream(self, messages, structured=False):
        body = dict(model=self.model, messages=messages, stream=True, keep_alive="90s",
                    options={"num_predict": 512 if structured else 2048})
        if structured:
            body["format"] = "json"
        try:
            async with httpx.AsyncClient(transport=self.transport, trust_env=False,
                                         timeout=settings.model_timeout_s) as client:
                async with client.stream("POST", settings.ollama_url, json=body) as response:
                    response.raise_for_status()
                    async for line in response.aiter_lines():
                        if not line.strip():
                            continue
                        item = json.loads(line)
                        if not isinstance(item, dict) or "error" in item:
                            raise ValueError
                        message = item.get("message", {})
                        if not isinstance(message, dict):
                            raise ValueError
                        chunk = message.get("content", "")
                        if not isinstance(chunk, str):
                            raise ValueError
                        if chunk:
                            yield chunk
                        if item.get("done") is True:
                            return
                    raise ValueError
        except httpx.TimeoutException as exc:
            raise ModelError("MODEL_TIMEOUT", "Model zaman aşımına uğradı.") from exc
        except httpx.HTTPStatusError as exc:
            if exc.response.status_code == 404:
                raise ModelError("MODEL_MISSING", "Ollama modelini kontrol edin.") from exc
            raise ModelError("MODEL_HTTP", "Model sunucusu isteği reddetti.") from exc
        except httpx.HTTPError as exc:
            raise ModelError("MODEL_UNAVAILABLE", "Ollama bağlantısı kurulamadı.") from exc
        except ValueError as exc:
            raise ModelError("MODEL_PROTOCOL", "Model yanıtı eksik veya bozuk.") from exc
