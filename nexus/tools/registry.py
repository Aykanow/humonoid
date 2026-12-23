from datetime import datetime, timezone
from inspect import iscoroutinefunction


class Registry:
    def __init__(self, memory):
        self.entries = {}
        self.register("recall", "Kayıtlı bilgileri kısa anahtar sözcükle ara.", memory.search)
        self.register("clock", "Şimdiki UTC tarih ve saatini getir.", self.clock)

    @staticmethod
    async def clock(query):
        return datetime.now(timezone.utc).isoformat()

    def register(self, name, description, handler):
        if not name.isidentifier() or name in self.entries or not iscoroutinefunction(handler):
            raise ValueError("Geçersiz araç kaydı")
        self.entries[name] = (description, handler)

    def catalog(self):
        return {name: entry[0] for name, entry in self.entries.items()}

    async def call(self, name, query):
        if name not in self.entries:
            raise ValueError("Kayıtsız araç")
        return await self.entries[name][1](query)
