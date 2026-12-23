import asyncio
import io
import tempfile
import time
import zipfile
from pathlib import Path
from unittest import IsolatedAsyncioTestCase
from unittest.mock import patch

import httpx
import main
from config import settings
from fastapi import HTTPException
from PIL import Image
from pypdf import PdfWriter
from pypdf.generic import DictionaryObject, NameObject, DecodedStreamObject

from database.connection import Database
from services.analysis import extract
from services.station import Action, manage, persona, robot, tick


class StationTests(IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.db = Database(Path(tmp.name) / "test.db")
        await self.db.initialize()

    async def request(self, action, **params):
        return await manage(self.db, Action(action=action, **params))

    async def test_pdf(self):
        pdf = PdfWriter()
        page = pdf.add_blank_page(width=200, height=200)
        n = NameObject
        font = DictionaryObject({n("/Type"): n("/Font"), n("/Subtype"): n("/Type1"),
                                 n("/BaseFont"): n("/Helvetica")})
        page[n("/Resources")] = DictionaryObject({n("/Font"): DictionaryObject({n("/F1"): font})})
        stream = DecodedStreamObject()
        stream.set_data(b"BT /F1 10 Tf 10 100 Td (Mark Eight) Tj ET")
        page[n("/Contents")] = stream
        buf = io.BytesIO()
        pdf.write(buf)
        self.assertIn("Mark Eight", extract(buf.getvalue(), "pdf")[0])

    async def test_docx(self):
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w") as doc:
            doc.writestr("word/document.xml", '<w:document xmlns:w="urn:w"><w:t>Selam</w:t></w:document>')
        self.assertEqual(extract(buf.getvalue(), "docx")[0], "Selam")
        self.assertTrue(extract(b"x"*7000, "txt")[2])

    async def test_image(self):
        buf = io.BytesIO()
        Image.new("RGB", (32, 32), "red").save(buf, "PNG")
        self.assertTrue(extract(buf.getvalue(), "png")[1])
        with self.assertRaises(ValueError):
            extract(b"bad", "exe")

    async def test_persona(self):
        await self.request("save", name="Atlas", tone="Teknik")
        self.assertIn("Atlas", await persona(self.db))

    async def test_analysis_route(self):
        async def stream(self, messages):
            yield "Test sonucu"

        with (
            patch.object(main, "db", self.db),
            patch.object(main.app.state, "analysis_lock", asyncio.Lock(), create=True),
            patch("services.analysis.Ollama.stream", stream),
        ):
            async with httpx.AsyncClient(transport=httpx.ASGITransport(app=main.app),
                                         base_url=settings.allowed_origins[0]) as client:
                response = await client.post("/analyze/txt", content=b"test\nsecret",
                                            headers={"origin": settings.allowed_origins[0]})
                self.assertEqual(response.json()["answer"], "Test sonucu")
                self.assertNotIn("secret", str(await self.request("list")))
                self.assertEqual((await client.post("/station", json={"action":"list"})).status_code, 403)

    async def test_claim_once(self):
        await self.request("add", due=int(time.time())+60, prompt="selam")
        await self.db.query("UPDATE schedules SET due=0")
        results = await asyncio.gather(tick(self.db, None), tick(self.db, None))
        self.assertEqual(sum(results), 1)
        received = await self.request("list")
        self.assertEqual(received["jobs"], [])
        self.assertEqual(received["alerts"][0]["body"], "selam")
        seen = await self.request("seen", key=received["alerts"][0]["id"])
        self.assertEqual(seen["alerts"][0]["seen"], 1)

    async def test_recurring(self):
        await self.request("add", due=int(time.time())+60, period=900, kind="report")
        await self.db.query("UPDATE schedules SET due=1")
        await tick(self.db, None)
        data = await self.request("list")
        self.assertIn("CPU", data["alerts"][0]["body"])
        self.assertGreater(data["jobs"][0]["due"], time.time())
        self.assertFalse((await self.request("remove", key=data["jobs"][0]["id"]))["jobs"])

    async def test_robot(self):
        def respond(req):
            self.assertEqual(req.content, b"cmd=status")
            self.assertEqual(req.url.path, "/control")
            return httpx.Response(200, json={"active": True, "pulse": 1234})

        with patch.dict("os.environ", NEXUS_PIT_HOST="192.168.4.1", NEXUS_PIT_TOKEN="test"):
            self.assertEqual((await robot(httpx.MockTransport(respond)))["pulse"], 1234)
        with patch.dict("os.environ", NEXUS_PIT_HOST="8.8.8.8"):
            with self.assertRaises(HTTPException):
                await robot()
