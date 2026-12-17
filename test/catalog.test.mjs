import { test } from "node:test";
import assert from "node:assert/strict";
import { checked, fakeRadio, plugin, rejection } from "./harness.mjs";

const U = (n) => "0000000" + n + "-aaaa-bbbb-cccc-000000000000";
const raw = (n, o = {}) => ({ stationuuid: U(n), name: "Radio " + n, url: "http://a/" + n, url_resolved: "http://a/" + n + ".mp3", homepage: "https://x.fm", favicon: "https://x.fm/l.png", tags: "salsa,pop", countrycode: "CO", state: "Bogotá", codec: "MP3", bitrate: 64, hls: 0, lastcheckok: 1, clickcount: 9, votes: 3, ...o });
const many = (n) => Array.from({ length: n }, (_, i) => raw(i + 1));

test("resolve counts the click and gives the mime from the codec or hls", async () => {
  const cases = [[{}, "audio/mpeg"], [{ codec: "AAC+" }, "audio/aac"], [{ codec: "AAC" }, "audio/aac"], [{ codec: "OGG" }, "audio/ogg"], [{ codec: "FLAC" }, "audio/flac"], [{ hls: 1, codec: "AAC" }, "application/x-mpegURL"]];
  for (const [o, mime] of cases) {
    const f = fakeRadio({ stations: [raw(1, o)] });
    const p = await plugin({ fetchImpl: f.fetchImpl });
    for (const prefix of ["st:", "live:"]) {
      const s = await p.resolve(prefix + U(1));
      assert.equal(s.mime, mime);
      assert.equal(s.url, "http://a/1.mp3");
    }
    assert.ok(f.asked.some((u) => u.includes("/json/url/" + U(1))));
  }
});

test("resolve: unknown codec omits the mime; a missing click url falls back to url_resolved", async () => {
  const f = fakeRadio({ stations: [raw(1, { codec: "" })], clickUrl: false });
  const s = await (await plugin({ fetchImpl: f.fetchImpl })).resolve("st:" + U(1));
  assert.equal(s.url, "http://a/1.mp3");
  assert.ok(!("mime" in s));
});

test("an invalid uuid is not_found", async () => {
  const p = await plugin({ fetchImpl: fakeRadio({ stations: [raw(1)] }).fetchImpl });
  for (const ref of ["st:zzz", "st:", "live:" + U(9), "x:" + U(1)]) assert.equal((await rejection(p.resolve(ref))).code, "not_found");
});

test("episodes is one track; checked by the kit", async () => {
  const f = fakeRadio({ stations: [raw(1)] });
  const out = await checked("episodes", ["st:" + U(1)], { fetchImpl: f.fetchImpl });
  assert.equal(out.episodes.length, 1);
  assert.equal(out.episodes[0].ref, "st:" + U(1));
  assert.equal(out.series.title, "Radio 1");
});

test("itemOf: ids, artist line, kinds", async () => {
  const p = await plugin({ fetchImpl: fakeRadio().fetchImpl });
  const s = p.stationOf(raw(1));
  assert.deepEqual(p.itemOf(s), { id: U(1), ref: "st:" + U(1), kind: "music", title: "Radio 1", artist: "Salsa · Bogotá", poster: "https://x.fm/l.png" });
  assert.equal(p.itemOf(s, "live").ref, "live:" + U(1));
  const bare = p.itemOf(p.stationOf(raw(2, { favicon: "", tags: "", state: "" })));
  assert.equal(bare.artist, "CO");
  assert.ok(!("poster" in bare));
});

test("home without favorites has one row; checked", async () => {
  const f = fakeRadio({ stations: many(5) });
  const rows = await checked("home", [], { fetchImpl: f.fetchImpl, config: { country: "CO" } });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].ref, "top:CO");
  assert.match(rows[0].title, /Colombia/);
});

test("browse pages by 50 and stops on a short page; refs top/tag/q", async () => {
  const f = fakeRadio({ stations: many(50) });
  const p = await plugin({ fetchImpl: f.fetchImpl });
  const a = await p.browse("top:CO");
  assert.equal(a.items.length, 50);
  assert.equal(a.next, "2");
  assert.ok(f.asked.some((u) => u.includes("offset=0") && u.includes("limit=50")));
  await p.browse("top:CO", "2");
  assert.ok(f.asked.some((u) => u.includes("offset=50")));
  await p.browse("tag:CO:salsa");
  assert.ok(f.asked.some((u) => u.includes("tag=salsa")));
  await p.browse("q:rock");
  assert.ok(f.asked.some((u) => u.includes("name=rock")));
  const short = await (await plugin({ fetchImpl: fakeRadio({ stations: many(3) }).fetchImpl })).browse("top:CO");
  assert.equal(short.next, undefined);
  assert.equal((await rejection(p.browse("zzz"))).code, "not_found");
  assert.equal((await checked("browse", ["top:CO"], { fetchImpl: f.fetchImpl })).items.length, 50);
});

test("search: items of the play kind, type only a hint; checked", async () => {
  const f = fakeRadio({ stations: many(3) });
  const out = await checked("search", ["radio"], { fetchImpl: f.fetchImpl });
  assert.equal(out.items.length, 3);
  assert.ok(out.items.every((i) => i.kind === "music"));
});

test("genre: the first known genre tag, never a frequency or a place", async () => {
  const p = await plugin({ fetchImpl: fakeRadio().fetchImpl });
  const art = (tags, o = {}) => p.itemOf(p.stationOf(raw(1, { tags, ...o }))).artist;
  assert.equal(art("100.9 fm,news"), "Noticias · Bogotá");
  assert.equal(art("88.1,acir"), "Bogotá");
  assert.equal(art("armenian,bogotá,salsa"), "Salsa · Bogotá");
});

test("Kino's own search falls back to worldwide when the country has none", async () => {
  const stations = many(3);
  const f = fakeRadio({ stations });
  const inner = f.fetchImpl;
  const p = await plugin({ fetchImpl: async (u, i) => (String(u).includes("countrycode=") && String(u).includes("name=") ? new Response("[]", { headers: { "content-type": "application/json" } }) : inner(u, i)) });
  const out = await p.search("radio");
  assert.equal(out.items.length, 3);
  assert.ok(f.asked.some((u) => u.includes("name=radio") && !u.includes("countrycode=")));
});

test("genre names read in the app's language", async () => {
  const f = fakeRadio();
  for (const [lang, news] of [["es-CO", "Noticias"], ["en-US", "News"]]) {
    const p = await plugin({ fetchImpl: f.fetchImpl, lang });
    assert.equal(p.genreLabel("news"), news);
    assert.equal(p.itemOf(p.stationOf(raw(1, { tags: "88.1,news" }))).artist, news + " · Bogotá");
    for (const g of p.GENRE_LABELS ? Object.keys(p.GENRE_LABELS) : []) assert.ok(p.GENRE_LABELS[g].es && p.GENRE_LABELS[g].en, g);
  }
});
