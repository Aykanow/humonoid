from datetime import datetime, timezone
from typing import Literal
from uuid import UUID, uuid4

from pydantic import BaseModel, ConfigDict, Field

from config import settings


class Event(BaseModel):
    model_config = ConfigDict(extra="forbid")
    version: int = settings.ws_version
    id: UUID = Field(default_factory=uuid4)
    timestamp: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    type: Literal["snapshot", "news", "results", "metrics", "chat", "chat_delta",
                  "agent_status", "log", "task", "error", "memory"]
    task_id: UUID | None = None
    data: dict


def envelope(event):
    return Event.model_validate(event).model_dump(mode="json")
