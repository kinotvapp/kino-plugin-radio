import { test } from "node:test";
import assert from "node:assert/strict";
import { checked, fakeRadio, plugin, rejection } from "./harness.mjs";

const U = (n) => "0000000" + n + "-aaaa-bbbb-cccc-000000000000";
const raw = (n, o = {}) => ({ stationuuid: U(n), name: "Radio " + n, url: "http://a/" + n, url_resolved: "http://a/" + n + ".mp3", homepage: "https://x.fm", favicon: "https://x.fm/l.png", tags: "salsa,pop", countrycode: "CO", state: "Bogotá", codec: "MP3", bitrate: 64, hls: 0, lastcheckok: 1, clickcount: 9, votes: 3, ...o });
const many = (n) => Array.from({ length: n }, (_, i) => raw(i + 1));

test("liveCategories: top first, then the country's genres; checked by the kit", async () => {
  const f = fakeRadio({ stations: [raw(1), raw(2, { tags: "salsa,rock n roll" })] });
  const cats = (await checked("liveCategories", [], { fetchImpl: f.fetchImpl })).categories;
  assert.equal(cats[0].id, "top");
  assert.ok(cats.some((c) => c.id === "tag-salsa" && c.title === "Salsa"));
  assert.ok(cats.length > 2 && cats.length <= 9);
});

test("liveChannels: live:<uuid> refs for the top and for a genre, with a next page when full", async () => {
  const f = fakeRadio({ stations: many(30) });
  const top = await checked("liveChannels", ["top"], { fetchImpl: f.fetchImpl });
  assert.equal(top.items.length, 30);
  assert.equal(top.items[0].ref, "live:" + U(1));
  assert.ok(top.next);
  const tag = await checked("liveChannels", ["tag-salsa"], { fetchImpl: f.fetchImpl });
  assert.ok(tag.items.length);
  assert.ok(f.asked.some((u) => u.includes("tag=salsa") && u.includes("tagExact=true")));
  const p = await plugin({ fetchImpl: f.fetchImpl });
  assert.equal((await rejection(p.liveChannels({ categoryId: "zzz" }))).code, "not_found");
});

test("liveChannels refs resolve to the stream", async () => {
  const f = fakeRadio({ stations: many(2) });
  const p = await plugin({ fetchImpl: f.fetchImpl });
  const { items } = await p.liveChannels({ categoryId: "top" });
  assert.equal((await p.resolve(items[0].ref)).url, "http://a/1.mp3");
});

test("liveSearch finds stations in the country", async () => {
  const f = fakeRadio({ stations: many(3) });
  const out = await checked("liveSearch", ["radio"], { fetchImpl: f.fetchImpl });
  assert.equal(out.items.length, 3);
  assert.ok(f.asked.some((u) => u.includes("name=radio") && u.includes("countrycode=CO")));
  const p = await plugin({ fetchImpl: f.fetchImpl });
  assert.deepEqual((await p.liveSearch({ query: " " })).items, []);
});
