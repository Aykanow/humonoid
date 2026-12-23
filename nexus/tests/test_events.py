import json
import unittest
from uuid import UUID

from pydantic import ValidationError

from core.events import envelope


class EventTests(unittest.TestCase):
    def test_roundtrip(self):
        event = envelope(dict(type="snapshot", data={"online": False}))
        self.assertEqual(set(event), {"type", "version", "timestamp", "id", "task_id", "data"})
        self.assertEqual(UUID(event["id"]).version, 4)
        self.assertEqual(envelope(json.loads(json.dumps(event))), event)
        self.assertTrue(event["timestamp"].endswith("Z"))

    def test_invalid(self):
        for event in [dict(type="unknown", data={}), dict(type="chat", data="x"),
                      dict(type="metrics", data={}, task_id="bad")]:
            with self.assertRaises(ValidationError):
                envelope(event)
