import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeRadio, plugin, rejection } from "./harness.mjs";

const raw = (o = {}) => ({ stationuuid: "u1", name: " Radio Uno ", url: "http://a/s", url_resolved: "http://a/s", homepage: "https://uno.fm", favicon: "https://uno.fm/l.png", tags: " salsa, ,Rock ,pop", countrycode: "CO", state: "Bogotá", codec: "AAC+", bitrate: 64, hls: 0, lastcheckok: 1, clickcount: 9, votes: 3, ...o });

test("duplicated servers are removed and the chosen one is stored", async () => {
  const f = fakeRadio({ servers: ["de1.api.radio-browser.info", "de1.api.radio-browser.info", "fi1.api.radio-browser.info"], stations: [raw()] });
  const p = await plugin({ fetchImpl: f.fetchImpl });
  assert.equal((await p.topStations({ countrycode: "CO", limit: 5, offset: 0 })).length, 1);
  assert.ok(JSON.parse(p.kino.storage.get("srv1")).host.endsWith(".api.radio-browser.info"));
});

test("a failed stored server moves on to the next one", async () => {
  const f = fakeRadio({ stations: [raw()], fail: { "de1.api.radio-browser.info": 503 } });
  const p = await plugin({ fetchImpl: f.fetchImpl });
  p.kino.storage.set("srv1", JSON.stringify({ host: "de1.api.radio-browser.info", at: 1 }));
  const r = await p.topStations({ countrycode: "CO", limit: 5, offset: 0 });
  assert.equal(r.length, 1);
  assert.notEqual(JSON.parse(p.kino.storage.get("srv1")).host, "de1.api.radio-browser.info");
});

test("when every server fails: unavailable, no domain in the sentence", async () => {
  const bad = { "all.api.radio-browser.info": "network", "de1.api.radio-browser.info": "network", "fi1.api.radio-browser.info": 500, "nl1.api.radio-browser.info": "network" };
  const p = await plugin({ fetchImpl: fakeRadio({ fail: bad }).fetchImpl });
  const e = await rejection(p.topStations({ countrycode: "CO", limit: 5, offset: 0 }));
  assert.equal(e.code, "unavailable");
  assert.doesNotMatch(e.userMessage || e.message, /radio-browser|\.info/i);
});

test("broken and SomaFM stations are filtered; tags split and cleaned", async () => {
  const f = fakeRadio({ stations: [raw(), raw({ stationuuid: "u2", lastcheckok: 0 }), raw({ stationuuid: "u3", homepage: "https://somafm.com/x" }), raw({ stationuuid: "", name: "x" }), raw({ stationuuid: "u5", name: "  " })] });
  const p = await plugin({ fetchImpl: f.fetchImpl });
  const r = await p.topStations({ countrycode: "CO", tag: "salsa", limit: 5, offset: 0 });
  assert.equal(r.length, 1);
  assert.deepEqual(r[0].tags, ["salsa", "rock", "pop"]);
  assert.equal(r[0].name, "Radio Uno");
  assert.equal(r[0].hls, false);
  assert.equal(r[0].clicks, 9);
  assert.equal(p.stationOf(raw({ stationuuid: "z", url: "https://x.somafm.com/a" })), null);
  assert.match(f.asked.find((u) => u.includes("/stations/search")), /hidebroken=true/);
});

test("the User-Agent is sent", async () => {
  const f = fakeRadio({ stations: [] });
  const p = await plugin({ fetchImpl: f.fetchImpl });
  await p.searchStations("salsa", {});
  assert.ok(f.headers.length > 0);
  assert.ok(f.headers.every((h) => /^KinoRadio\/\d/.test(h["User-Agent"])));
});

test("countryTags falls back to the default list and caches", async () => {
  const p = await plugin({ fetchImpl: fakeRadio({ stations: [] }).fetchImpl });
  assert.deepEqual(await p.countryTags("CO"), ["salsa", "vallenato", "rock", "pop", "news", "classical", "jazz", "reggaeton"]);
  const f = fakeRadio({ stations: [raw({ tags: "salsa,rock" }), raw({ tags: "rock" })] });
  const q = await plugin({ fetchImpl: f.fetchImpl });
  assert.deepEqual((await q.countryTags("CO"))[0], "rock");
  const n = f.asked.length;
  await q.countryTags("CO");
  assert.equal(f.asked.length, n);
});

test("countryOf: es-CO, en without region, and a fixed country", async () => {
  const p = await plugin({ fetchImpl: fakeRadio().fetchImpl });
  const cfg = (v) => ({ get: () => v });
  assert.equal(p.countryOf(cfg("auto"), "es-CO"), "CO");
  assert.equal(p.countryOf(cfg("auto"), "en"), "US");
  assert.equal(p.countryOf(cfg("MX"), "es-CO"), "MX");
});

test("a server that stalls times out fast and the call fails over; every request carries a short timeoutMs", async () => {
  const f = fakeRadio({ stations: [raw()] });
  const hang = (url, init = {}) => new URL(url).hostname === "de1.api.radio-browser.info"
    ? new Promise((_, rej) => init.signal?.addEventListener("abort", () => rej(new TypeError("aborted"))))
    : f.fetchImpl(url, init);
  const p = await plugin({ fetchImpl: hang });
  p.kino.storage.set("srv1", JSON.stringify({ host: "de1.api.radio-browser.info", at: 1 }));
  const seen = [];
  globalThis.kino = { ...p.kino, fetch: (u, o) => (seen.push(o && o.timeoutMs), p.kino.fetch(u, o)) };
  const t0 = Date.now();
  const r = await p.topStations({ countrycode: "CO", limit: 5, offset: 0 });
  assert.equal(r.length, 1);
  assert.ok(Date.now() - t0 < 9000);
  assert.ok(seen.length >= 2 && seen.every((x) => x > 0 && x <= 6000), String(seen));
});

test("the tags cache is stored with { ttlMs }", async () => {
  const f = fakeRadio({ stations: [{ stationuuid: "00000001-aaaa-bbbb-cccc-000000000000", name: "R", tags: "salsa", countrycode: "CO", lastcheckok: 1 }] });
  const p = await plugin({ fetchImpl: f.fetchImpl });
  await p.countryTags("CO");
  assert.ok(p.kino.storage.get("tags1"));
  const real = Date.now;
  Date.now = () => real() + 25 * 3600 * 1000;
  try {
    assert.equal(p.kino.storage.get("tags1"), null, "expires after 24 h");
  } finally {
    Date.now = real;
  }
});

test("a call that fails downloads the server list once", async () => {
  const f = fakeRadio({ fail: { "de1.api.radio-browser.info": 500, "fi1.api.radio-browser.info": 500, "nl1.api.radio-browser.info": 500 }, servers: ["de1.api.radio-browser.info", "fi1.api.radio-browser.info"] });
  const p = await plugin({ fetchImpl: f.fetchImpl });
  await assert.rejects(p.api("stations/search"));
  assert.equal(f.asked.filter((u) => u.endsWith("/json/servers")).length, 1);
});

test("genres come only from the known list", async () => {
  const mk = (i, tags) => ({ stationuuid: "0000000" + i + "-aaaa-bbbb-cccc-000000000000", name: "R" + i, tags, countrycode: "MX", lastcheckok: 1 });
  const tags = "estación,radio,moi merino,música,entretenimiento,méxico,español,salsa,pop";
  const f = fakeRadio({ stations: [mk(1, tags), mk(2, tags)] });
  const p = await plugin({ fetchImpl: f.fetchImpl });
  const got = await p.countryTags("MX");
  assert.deepEqual(got.slice(0, 2).sort(), ["pop", "salsa"]);
  for (const g of got) assert.ok(["salsa", "pop", "vallenato", "rock", "news", "classical", "jazz", "reggaeton"].includes(g), g);
  assert.equal(got.length, 8);
  const it = p.itemOf(p.stationOf({ ...mk(3, "radio,estación,pop"), state: "X" }));
  assert.equal(it.artist, "Pop · X");
});
