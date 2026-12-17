import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeRadio, plugin } from "./harness.mjs";

const U = (n) => "0000000" + n + "-aaaa-bbbb-cccc-000000000000";
const st = (n) => ({ uuid: U(n), name: "Radio " + n, tags: ["salsa"], countrycode: "CO", hls: false, votes: 0, clicks: 0 });

test("history: newest first, deduped, capped at 20; favorites capped at 200", async () => {
  const p = await plugin();
  for (let i = 1; i <= 30; i++) p.recordPlayed(st(i));
  p.recordPlayed(st(30));
  const h = p.historyList();
  assert.equal(h.length, 20);
  assert.equal(h[0].uuid, U(30));
  for (let i = 1; i <= 210; i++) p.favAdd(st(i));
  assert.equal(p.favList().length, 200);
  assert.ok(p.isFav(U(210)) && !p.isFav(U(1)));
  p.favRemove(U(210));
  assert.ok(!p.isFav(U(210)));
});

test("corrupt data never throws and bad entries are filtered", async () => {
  const p = await plugin();
  p.kino.storage.set("fav1", '[null,5,{"uuid":"x","name":"ok"}]');
  p.kino.storage.set("hist1", "{broken");
  p.kino.storage.set("sess1", "{broken");
  assert.deepEqual(p.favList().map((s) => s.uuid), ["x"]);
  assert.deepEqual(p.historyList(), []);
  assert.equal(p.readSession(), null);
  p.favAdd(st(1));
  assert.equal(p.favList().length, 2);
  p.kino.storage.set("fav1", '{"a":1}');
  assert.deepEqual(p.favList(), []);
});

test("session round trip and the pin flag", async () => {
  const p = await plugin();
  assert.equal(p.readSession(), null);
  p.startSession({ kind: "list", uuids: [U(1)], pending: [st(2)], seed: U(1), at: 5 });
  const s = p.readSession();
  assert.equal(s.kind, "list");
  assert.equal(s.pending[0].uuid, U(2));
  assert.equal(p.pinAsked(), false);
  p.setPinAsked();
  assert.equal(p.pinAsked(), true);
});

test("full storage: the caches give way, favorites do not", async () => {
  const p = await plugin();
  p.kino.storage.set("tags1", JSON.stringify({ cc: "CO", tags: ["a"], pad: "x".repeat(20000) }));
  p.kino.storage.set("ctry1", "y".repeat(20000));
  const used = () => JSON.stringify(Object.fromEntries(p.kino.storage.keys().map((k) => [k, p.kino.storage.get(k)]))).length;
  let n = 256 * 1024 - used() - 60;
  for (;;) { try { p.kino.storage.set("pad", "z".repeat(n)); break; } catch { n -= 10; } }
  assert.throws(() => p.kino.storage.set("fav1", JSON.stringify([st(1)])), { code: "too_large" });
  p.favAdd(st(1));
  assert.ok(p.isFav(U(1)));
  assert.ok(["tags1", "ctry1"].some((k) => !p.kino.storage.keys().includes(k)));
  assert.ok(p.kino.storage.keys().includes("pad"));
});

test("home shows the favorites row", async () => {
  const f = fakeRadio({ stations: [] });
  const p = await plugin({ fetchImpl: f.fetchImpl });
  p.favAdd(st(1));
  const rows = await p.home();
  assert.equal(rows[0].id, "favs");
  assert.equal(rows[0].items[0].ref, "st:" + U(1));
});
