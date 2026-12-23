import os
from dataclasses import dataclass
from pathlib import Path

ROOT = Path(__file__).resolve().parent


def read_port() -> int:
    port = int(os.getenv("NEXUS_PORT", "8000"))
    if not 1 <= port <= 65535:
        raise ValueError("NEXUS_PORT 1 ile 65535 arasında olmalı.")
    return port


@dataclass(frozen=True, slots=True)
class Settings:
    host: str = "127.0.0.1"
    port: int = read_port()
    frontend: Path = ROOT / "frontend"
    database: Path = ROOT / "data" / "nexus.sqlite3"
    ws_path: str = "/ws"
    ws_version: int = 1
    max_command_chars: int = 4000
    max_active_tasks: int = 3
    recent_messages: int = 20
    metrics_interval_s: int = 2
    news_interval_s: int = 300
    news_limit: int = 10
    http_timeout_s: float = 12.0
    rss_feeds: tuple[str, ...] = (
        "https://feeds.bbci.co.uk/news/world/rss.xml",
        "https://feeds.bbci.co.uk/turkce/rss.xml",
    )
    ollama_url: str = "http://127.0.0.1:11434/api/chat"
    model: str = os.getenv("NEXUS_MODEL", "").strip() or "qwen2.5:7b"
    model_timeout_s: float = 120.0
    vision_model: str = os.getenv("NEXUS_VISION_MODEL", "moondream:latest")

    @property
    def allowed_origins(self) -> tuple[str, ...]:
        return (f"http://{self.host}:{self.port}", f"http://localhost:{self.port}")


settings = Settings()
