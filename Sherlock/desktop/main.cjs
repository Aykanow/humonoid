"use strict";

// media.ts
var import_electron = require("electron");
var sources = {
  sahil: "turkey/marmara/istanbul/gumusyaka",
  meydan: "turkey/marmara/istanbul/gumusyaka-meydan",
  istanbul: "turkey/marmara/istanbul/golden-horn",
  paris: "france/ile-de-france/paris/paris-tour-eiffel",
  roma: "italia/lazio/roma/fontana-di-trevi",
  newyork: "united-states/new-york/new-york/times-square",
  londra: "united-kingdom/england/london/london-abbey-road"
};
var newsHosts = ["news.google.com", "trthaber.com", "bbc.com", "cnnturk.com", "aa.com.tr", "ntv.com.tr", "haberturk.com", "dha.com.tr", "hurriyet.com.tr", "sozcu.com.tr", "cumhuriyet.com.tr", "euronews.com", "dw.com", "milliyet.com.tr", "haberglobal.com.tr", "t24.com.tr"];
function isArticle(u) {
  return u.protocol === "https:" && !u.username && !u.password && !u.port && newsHosts.some((h) => u.hostname === h || u.hostname.endsWith("." + h));
}
function destination(mode, city) {
  if (mode === "news" && isArticle(new URL(city))) return city;
  if (mode === "eminonu") return "https://www.youtube.com/watch?v=yXptztXLHp4";
  if (mode === "bogaz") return "https://www.youtube.com/watch?v=r8fVJJSUGv0";
  if (mode === "tokyo") return "https://www.youtube.com/watch?v=DYufbu9KfMI";
  if (Object.hasOwn(sources, mode)) return "https://www.skylinewebcams.com/en/webcam/" + sources[mode] + ".html";
  if (!["live", "videos"].includes(mode) || !city.trim() || city.length > 90) throw Error("Ge\xE7ersiz arama");
  const url = new URL("https://www.youtube.com/results");
  url.searchParams.set("search_query", city.trim() + (mode === "live" ? " live webcam" : " city walk 4K"));
  url.searchParams.set("sp", mode === "live" ? "EgJAAQ%3D%3D" : "EgIQAQ%3D%3D");
  url.searchParams.set("hl", "tr");
  return url.href;
}
function viewer(win) {
  const partition = "sherlock-city-media";
  const isolated = import_electron.session.fromPartition(partition);
  isolated.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
  isolated.setPermissionCheckHandler(() => false);
  isolated.on("will-download", (event) => event.preventDefault());
  let view;
  let key = "";
  function close() {
    const old = view;
    view = void 0;
    if (!old) return;
    if (!win.isDestroyed()) win.contentView.removeChildView(old);
    if (!old.webContents.isDestroyed()) old.webContents.close();
  }
  win.on("close", close);
  win.webContents.on("did-start-navigation", (_event, _url, _same, main) => {
    if (main) close();
  });
  win.webContents.on("render-process-gone", close);
  function resize(bounds) {
    if (!view || !Array.isArray(bounds) || bounds.length !== 4 || !bounds.every(Number.isFinite)) return;
    const [x, y, width, height] = bounds.map(Math.round);
    if (width < 20 || height < 20) {
      view.setVisible(false);
      return;
    }
    view.setBounds({ x, y, width, height });
    view.setVisible(true);
  }
  return async (data) => {
    if (data.action === "open") {
      let allowed2 = function(raw) {
        const u = new URL(raw);
        if (data.mode === "news") return isArticle(u);
        return u.protocol === "https:" && ["www.youtube.com", "youtube.com", "consent.youtube.com", "www.skylinewebcams.com", "skylinewebcams.com"].includes(u.hostname);
      };
      var allowed = allowed2;
      const url = destination(data.mode, data.city);
      close();
      key = data.key;
      const child = new import_electron.WebContentsView({ webPreferences: { partition, contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true } });
      view = child;
      const wc = child.webContents;
      if (process.argv.includes("--media-test")) {
        wc.setAudioMuted(true);
        wc.on("did-fail-load", (_, code, reason, url2, main) => {
          if (main) console.log("Media fail", code, reason, url2);
        });
        wc.on("page-title-updated", (_, t) => console.log("Title", t));
        wc.on("media-started-playing", () => console.log("Playing", wc.getTitle()));
        wc.on("did-navigate", (_, url2, code) => console.log("Navigation", code, url2));
      }
      wc.setWindowOpenHandler(() => ({ action: "deny" }));
      wc.on("will-navigate", (event, url2) => {
        if (!allowed2(url2)) event.preventDefault();
      });
      wc.on("will-redirect", (event, url2, _same, main) => {
        if (main && !allowed2(url2)) event.preventDefault();
      });
      wc.on("before-input-event", (event, k) => {
        if (k.type === "keyDown" && k.key === "Escape") {
          event.preventDefault();
          win.webContents.focus();
          win.webContents.send("exit-media");
        }
      });
      win.contentView.addChildView(child);
      resize(data.bounds);
      wc.setZoomFactor(0.85);
      try {
        await wc.loadURL(url);
        if (view === child && process.argv.includes("--media-test")) {
          console.log("Media", wc.getURL(), wc.getTitle());
        }
      } catch {
        if (view === child) {
          close();
          throw Error("Kaynak y\xFCklenemedi. Ba\u015Fka bir yay\u0131n dene.");
        }
      }
      return true;
    }
    if (data.key !== key) return false;
    if (data.action === "close") close();
    if (data.action === "resize") resize(data.bounds);
    if (data.action === "back" && view?.webContents.navigationHistory.canGoBack()) view.webContents.navigationHistory.goBack();
    if (data.action === "reload") view?.webContents.reload();
    return true;
  };
}

// main.ts
var import_electron2 = require("electron");
var import_node_child_process = require("node:child_process");
var import_node_path = require("node:path");
var import_node_readline = require("node:readline");
var import_node_fs = require("node:fs");
var sources2 = {
  fire: "https://eonet.gsfc.nasa.gov/api/v3/events?category=wildfires&status=open&limit=100",
  air: "https://opensky-network.org/api/states/all",
  orbit: "https://celestrak.org/NORAD/elements/gp.php?GROUP=stations&FORMAT=JSON"
};
var cache = /* @__PURE__ */ new Map();
async function fetchFeed(kind) {
  const res = await fetch(sources2[kind], { signal: AbortSignal.timeout(2e4) });
  if (!res.ok) throw Error(String(res.status));
  const raw = await res.json(), time = Date.now();
  if (kind === "orbit") return { time, rows: raw.filter((row) => [25544, 48274].includes(row.NORAD_CAT_ID)) };
  if (kind === "fire") {
    return { time, rows: raw.events.flatMap((e) => {
      const g = e.geometry.filter((a) => a.type === "Point").at(-1);
      return g ? [{ id: e.id, name: e.title, point: g.coordinates, time: Date.parse(g.date), detail: "NASA EONET \xB7 A\xE7\u0131k kay\u0131t" }] : [];
    }) };
  }
  const bins = /* @__PURE__ */ new Map();
  for (const a of raw.states || []) {
    const x = a[5], y = a[6];
    if (a[8] || !Number.isFinite(x) || !Number.isFinite(y) || !a[3] || raw.time - a[3] > 120) continue;
    const lon = Math.floor(x / 2) * 2 + 1, lat = Math.floor(y / 2) * 2 + 1, key = lat + "," + lon;
    if (!bins.has(key)) bins.set(key, { id: "air" + key, point: [lon, lat], time: raw.time * 1e3, count: 0 });
    bins.get(key).count++;
  }
  return { time: raw.time * 1e3, rows: Array.from(bins.values()).sort((a, b) => b.count - a.count) };
}
function feed(kind) {
  const prev = cache.get(kind);
  if (prev && prev.until > Date.now()) return prev.task;
  const task = fetchFeed(kind);
  const record = { task, until: Date.now() + (kind === "orbit" ? 72e5 : kind === "air" ? 12e4 : 3e5) };
  cache.set(kind, record);
  task.catch(() => {
    record.until = Date.now() + 6e4;
  });
  return task;
}
async function station(id) {
  const parks = { grca: "webcams-grca/camera.jpg", mora: "webcams-mora/east.jpg" };
  if (Object.hasOwn(parks, id)) return "https://www.nps.gov/" + parks[id] + "?v=" + Math.floor(Date.now() / 3e5);
  if (!["casey", "davis", "mawson"].includes(id)) throw Error("source");
  const r = await fetch("https://www.antarctica.gov.au/antarctic-operations/webcams/" + id + "/", { signal: AbortSignal.timeout(1e4) });
  const src = (await r.text()).match(/https:\/\/images\.antarctica\.gov\.au\/webcams\/[a-z]+\/[0-9/]+[A-Z]\d+s\.jpg/)?.[0];
  if (!src || !src.includes("/" + id + "/")) throw Error("camera");
  return src;
}
import_electron2.app.whenReady().then(async () => {
  const worker = (0, import_node_child_process.spawn)(process.env.SHERLOCK_PYTHON || "python", ["-B", "-X", "utf8", "bridge.py"], { cwd: (0, import_node_path.join)(__dirname, ".."), windowsHide: true });
  let seq = 0, dead = false;
  const waiting = /* @__PURE__ */ new Map();
  const fail = () => {
    dead = true;
    for (const cb of waiting.values()) cb({ error: "Python hizmeti kapand\u0131." });
    waiting.clear();
  };
  worker.on("error", fail).on("exit", fail);
  worker.stderr.pipe(process.stderr);
  (0, import_node_readline.createInterface)({ input: worker.stdout }).on("line", (line) => {
    try {
      const res = JSON.parse(line);
      waiting.get(res.id)?.(res);
      waiting.delete(res.id);
    } catch {
      console.error(line);
    }
  });
  import_electron2.ipcMain.handle("call", (event, data) => new Promise((resolve) => {
    if (event.senderFrame !== win.webContents.mainFrame) return resolve({ error: "Ge\xE7ersiz pencere" });
    if (data.op === "media") {
      media(data).then((value) => resolve({ value })).catch(() => resolve({ error: "Yay\u0131n a\xE7\u0131lamad\u0131." }));
      return;
    }
    if (data.op === "station") {
      station(data.id).then((value) => resolve({ value })).catch(() => resolve({ error: "Kamera yan\u0131t vermedi." }));
      return;
    }
    if (data.op === "feed" && Object.hasOwn(sources2, data.kind)) {
      feed(data.kind).then((value) => resolve({ value })).catch(() => resolve({ error: "Kayna\u011Fa eri\u015Filemedi." }));
      return;
    }
    if (data.op === "quakes") {
      fetch("https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/2.5_day.geojson", { signal: AbortSignal.timeout(12e3) }).then((r) => r.json()).then((doc) => resolve({ value: {
        generated: doc.metadata.generated,
        events: doc.features.filter((f) => f.properties.type === "earthquake" && Number.isFinite(f.properties.mag)).map((f) => ({
          id: f.id,
          point: f.geometry.coordinates.slice(0, 2),
          depth: f.geometry.coordinates[2],
          mag: f.properties.mag,
          name: f.properties.place || f.id,
          time: f.properties.time
        }))
      } })).catch(() => resolve({ error: "USGS ba\u011Flant\u0131s\u0131 kurulamad\u0131." }));
      return;
    }
    if (dead) return resolve({ error: "Python ba\u015Flat\u0131lamad\u0131." });
    const id = ++seq;
    waiting.set(id, resolve);
    worker.stdin.write(JSON.stringify({ ...data, id }) + "\n");
  }));
  const win = new import_electron2.BrowserWindow({ width: 1320, height: 840, minWidth: 970, minHeight: 660, autoHideMenuBar: true, backgroundColor: "#050e18", webPreferences: { backgroundThrottling: false, offscreen: process.argv.includes("--preview"), preload: (0, import_node_path.join)(__dirname, "preload.cjs"), sandbox: true, contextIsolation: true, nodeIntegration: false } });
  const media = viewer(win);
  const ses = win.webContents.session;
  ses.setPermissionRequestHandler((wc, perm, cb, info) => {
    cb(perm === "media" && wc === win.webContents && info.isMainFrame && info.requestingUrl === wc.getURL() && "mediaTypes" in info && info.mediaTypes?.length === 1 && info.mediaTypes[0] === "video");
  });
  ses.setPermissionCheckHandler((wc, perm, origin, info) => perm === "media" && wc === win.webContents && origin.startsWith("file:") && info.mediaType === "video");
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-navigate", (e) => e.preventDefault());
  win.on("closed", () => {
    worker.stdin.end();
    import_electron2.app.quit();
  });
  win.webContents.on("before-input-event", (_, key) => {
    if (key.type === "keyDown" && key.key === "F11") win.setFullScreen(!win.isFullScreen());
  });
  await win.loadFile((0, import_node_path.join)(__dirname, "index.html"));
  if (process.argv.includes("--preview")) {
    const test = async (s) => win.webContents.executeJavaScript(s);
    if (process.argv.includes("--news-test")) {
      await test("document.querySelector('.model button').click()");
      await test("document.querySelector('.news-switch').click()");
      await test("(()=>{const i=document.querySelector('main input');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,'Bug\xFCn \u0130stanbul\u2019da neler oldu?');i.dispatchEvent(new Event('input',{bubbles:true}))})()");
      await test("document.querySelector('main form').requestSubmit()");
      for (let i = 0; i < 160; i++) {
        await new Promise((r) => setTimeout(r, 1e3));
        if (await test("document.querySelector('.log').children.length>=3&&!document.querySelector('main form button:last-child').disabled")) break;
      }
      console.log(await test("document.querySelector('.log').innerText.slice(-950)"));
      await test("document.querySelector('.citations button')?.click()");
      await new Promise((r) => setTimeout(r, 4e3));
      console.log("Reader", win.contentView.children.length);
      win.close();
      return;
    }
    if (process.argv.includes("--media-test")) {
      await test("document.querySelectorAll('.modes button')[4].click()");
      await test("document.querySelector('.shortcuts button').click()");
      await new Promise((r) => setTimeout(r, 9e3));
      console.log("View count", win.contentView.children.length);
      await test("document.querySelectorAll('.shortcuts button')[3].click()");
      await new Promise((r) => setTimeout(r, 9e3));
      await test("document.querySelector('.city form button').click()");
      await new Promise((r) => setTimeout(r, 9e3));
      await test("document.querySelector('.modes button').click()");
      await new Promise((r) => setTimeout(r, 300));
      console.log("Closed count", win.contentView.children.length);
      win.close();
      return;
    }
    if (process.argv.includes("--eye")) {
      win.webContents.on("console-message", (_, level, message) => console.log(message));
      await test("document.querySelectorAll('.modes button')[4].click()");
      for (const n of [0, 1, 2, 3, 4]) {
        await test("document.querySelectorAll('.eye .log button')[" + n + "].click()");
        for (let j = 0; j < 24; j++) {
          await new Promise((r) => setTimeout(r, 500));
          if (await test("document.querySelector('.eye img')?.naturalWidth>0")) break;
        }
        console.log("station", n, await test("document.querySelector('.eye img')?.naturalWidth"));
      }
      await test("document.querySelector('.eye aside button').click()");
      await test("navigator.mediaDevices.getUserMedia=async()=>{const canvas=document.createElement('canvas');canvas.width=640;canvas.height=360;const g=canvas.getContext('2d');window.mock=setInterval(()=>{g.fillStyle='navy';g.fillRect(0,0,640,360)},150);window.sample=canvas.captureStream(5);return window.sample};document.querySelector('.eye section button').click()");
      await new Promise((r) => setTimeout(r, 9e3));
      console.log("analysis", await test("document.querySelector('.eye section').innerText"));
      await test("document.querySelectorAll('.modes button')[0].click()");
      await new Promise((r) => setTimeout(r, 200));
      console.log("release", await test("window.sample?.getTracks()[0].readyState"));
      win.close();
      return;
    }
    if (process.argv.includes("--intel")) {
      await test("document.querySelectorAll('.modes button')[3].click()");
      await new Promise((r) => setTimeout(r, 6500));
      console.log(await test("document.querySelector('.intel').innerText.slice(0,600)"));
      (0, import_node_fs.writeFileSync)((0, import_node_path.join)(__dirname, "intel.png"), (await win.webContents.capturePage()).toPNG());
      await test("document.querySelectorAll('.layers button')[3].click()");
      await new Promise((r) => setTimeout(r, 180));
      await test("document.querySelector('.intel .quake')?.click()");
      await new Promise((r) => setTimeout(r, 350));
      console.log("Orbit", await test("document.querySelector('.intel .selected')?.innerText"));
      await test("document.querySelectorAll('.layers button')[3].click();document.querySelector('.intel>.tools button').click()");
      await new Promise((r) => setTimeout(r, 250));
      console.log("Region", await test("document.querySelector('.intel .stage small').innerText"));
      win.close();
      return;
    }
    if (process.argv.includes("--atlas") || process.argv.includes("--room")) {
      const room = process.argv.includes("--room");
      await test("document.querySelectorAll('.modes button')[" + (room ? 2 : 1) + "].click()");
      if (room) {
        await test("document.querySelector('.room .tools button').click()");
        await test("document.querySelector('.room form').requestSubmit()");
      }
      if (room) {
        for (let i = 0; i < 110; i++) {
          await new Promise((r) => setTimeout(r, 1e3));
          if (await test('!document.querySelector(".room form button").disabled')) break;
        }
      } else {
        const sample = () => test("JSON.stringify([document.querySelector('.atlas canvas').dataset.longitude,getComputedStyle(document.querySelector('.atmosphere')).opacity])");
        const start = await sample();
        await new Promise((r) => setTimeout(r, 2700));
        const end = await sample();
        await test("document.querySelector('.atlas .tools button').click()");
        await new Promise((r) => setTimeout(r, 120));
        const paused = await sample();
        await new Promise((r) => setTimeout(r, 1100));
        console.log("Orbit test", start, end, paused, await sample());
      }
      console.log(await test("document.querySelector('.room,.atlas').innerText.slice(0,1000)"));
      (0, import_node_fs.writeFileSync)((0, import_node_path.join)(__dirname, room ? "room.png" : "atlas.png"), (await win.webContents.capturePage()).toPNG());
      win.close();
      return;
    }
    await test("document.querySelector('.model button').click()");
    const sat = process.argv.includes("--sat");
    const traffic = process.argv.includes("--traffic");
    const geo = traffic || sat || process.argv.includes("--geo");
    for (const phrase of traffic ? ["\u0130stanbul k\xF6pr\xFCs\xFCne git"] : geo ? ["M\u0131s\u0131r piramitlerine git"] : ["Sol kol 60 derece dursun", "Biraz daha yukar\u0131"]) {
      await test(`(()=>{const i=document.querySelector('main input');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,'${phrase}');i.dispatchEvent(new Event('input',{bubbles:true}))})()`);
      await test("document.querySelector('main form').requestSubmit()");
      await new Promise((r) => setTimeout(r, 1400));
    }
    if (traffic) {
      await test("document.querySelectorAll('.selected .tools button')[1].click()");
      await new Promise((r) => setTimeout(r, 5e3));
    }
    if (sat) {
      await test("document.querySelector('.selected .tools button').click()");
      await new Promise((r) => setTimeout(r, 9e3));
      console.log("tiles", await test("document.querySelectorAll('.leaflet-tile-loaded').length"));
    }
    setTimeout(async () => {
      console.log(await win.webContents.executeJavaScript("document.body.innerText.slice(0,800)"));
      (0, import_node_fs.writeFileSync)((0, import_node_path.join)(__dirname, traffic ? "trafik.png" : sat ? "uydu.png" : geo ? "gezi.png" : "preview.png"), (await win.webContents.capturePage()).toPNG());
      win.close();
    }, 1e3);
  }
});
