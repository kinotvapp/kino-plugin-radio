import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeRadio, plugin } from "./harness.mjs";

const U = (n) => "0000" + String(n).padStart(4, "0") + "-aaaa-bbbb-cccc-000000000000";
const raw = (n) => ({ stationuuid: U(n), name: "Radio " + n, url: "http://a/" + n, url_resolved: "http://a/" + n + ".mp3", homepage: "https://x.fm", tags: "salsa,pop", countrycode: "CO", state: "Bogotá", codec: "MP3", lastcheckok: 1, clickcount: 9, votes: 3 });
const st = (n) => ({ uuid: U(n), name: "Radio " + n, tags: ["salsa"], countrycode: "CO", hls: false, votes: 0, clicks: 0 });
const R = (n, k = "st:") => k + U(n);

async function setup(count = 100, opts = {}) {
  const f = fakeRadio({ stations: Array.from({ length: count }, (_, i) => raw(i + 1)) });
  const p = await plugin({ fetchImpl: f.fetchImpl, ...opts });
  return { p, f };
}
const ask = async (p, current) => {
  p.queue.seed({ current });
  return p.queue.askUpNext(p);
};

test("a list delivers its rest, then similar stations", async () => {
  const { p } = await setup();
  p.startSession({ kind: "list", uuids: [U(1)], pending: [st(2), st(3)], at: 1 });
  let r = await ask(p, R(1));
  assert.deepEqual(r.tracks.map((x) => x.ref), [R(2), R(3)]);
  r = await ask(p, R(3));
  assert.equal(r.answer, "tracks");
  assert.ok(r.tracks.length > 0 && r.tracks.every((x) => ![U(1), U(2), U(3)].some((u) => x.ref.endsWith(u))));
  assert.equal(p.readSession().kind, "radio");
});

test("similar skips the history", async () => {
  const { p } = await setup(10);
  p.recordPlayed(st(5));
  const r = await ask(p, R(1));
  assert.ok(r.tracks.length > 0 && r.tracks.every((x) => x.ref !== R(5) && x.ref !== R(1)));
});

test("with autoplay off it stops", async () => {
  const { p } = await setup(10, { config: { autoplay: false } });
  assert.equal((await ask(p, R(1))).answer, "empty");
  p.startSession({ kind: "list", uuids: [U(1)], pending: [], at: 1 });
  assert.equal((await ask(p, R(1))).answer, "empty");
});

test("a foreign ref never brings the old list back", async () => {
  const { p } = await setup();
  p.startSession({ kind: "list", uuids: [U(90)], pending: [st(91)], at: 1 });
  const r = await ask(p, R(1));
  assert.ok(r.tracks.every((x) => x.ref !== R(91)));
  assert.equal(p.readSession().kind, "radio");
  assert.deepEqual(p.readSession().uuids.slice(0, 1), [U(1)]);
});

test("queue permission revoked: nothing asked, no errors", async () => {
  const { p } = await setup(10, { queueRevoked: true });
  p.queue.seed({ current: R(1) });
  assert.equal((await p.queue.askUpNext(p)).answer, "notAsked");
});

test("an answer never passes 50", async () => {
  const { p } = await setup(100);
  p.startSession({ kind: "list", uuids: [U(1)], pending: Array.from({ length: 80 }, (_, i) => st(i + 2)), at: 1 });
  const out = await p.upNext({ current: { ref: R(1) } });
  assert.equal(out.tracks.length, 50);
  assert.equal(p.readSession().pending.length, 30);
  const sim = await p.upNext({ current: { ref: R(99) } });
  assert.ok(sim.tracks.length <= 50);
});

test("upNext never throws", async () => {
  const f = fakeRadio({ stations: [], fail: { "de1.api.radio-browser.info": "network", "fi1.api.radio-browser.info": "network", "nl1.api.radio-browser.info": "network" } });
  const p = await plugin({ fetchImpl: f.fetchImpl });
  assert.deepEqual(await p.upNext({ current: { ref: R(1) } }), { tracks: [] });
  assert.deepEqual(await p.upNext({ current: null }), { tracks: [] });
});

test("playerEvent: st: and live: save the same uuid; others are ignored", async () => {
  const { p } = await setup(5);
  const ev = (ref) => ({ type: "trackChanged", track: { queueId: "q", ref, title: "T" }, index: 0 });
  assert.equal(await p.playerEvent(ev(R(1))), null);
  assert.equal(await p.playerEvent(ev(R(1, "live:"))), null);
  assert.equal(await p.playerEvent(ev("track:other/x.mp3")), null);
  assert.equal(await p.playerEvent({ type: "queueChanged" }), null);
  assert.equal(await p.playerEvent(null), null);
  assert.deepEqual(p.historyList().map((h) => h.uuid), [U(1)]);
  assert.equal(p.historyList()[0].name, "Radio 1");
});

test("similar with only junk tags still returns the country's top", async () => {
  const stations = Array.from({ length: 10 }, (_, i) => ({ ...raw(i + 1), tags: "100.9 fm,armenian" }));
  const f = fakeRadio({ stations });
  const p = await plugin({ fetchImpl: f.fetchImpl });
  const r = await ask(p, R(1));
  assert.ok(r.tracks.length > 0 && r.tracks.every((x) => x.ref !== R(1)));
  assert.ok(!f.asked.some((u) => u.includes("tag=100.9")), "a junk tag is never asked");
});

test("similar falls back to the country's top when the genre has nothing new", async () => {
  const stations = [raw(1), ...Array.from({ length: 5 }, (_, i) => ({ ...raw(i + 2), tags: "other" }))];
  const f = fakeRadio({ stations });
  const inner = f.fetchImpl;
  const p = await plugin({ fetchImpl: async (u, i) => (String(u).includes("tag=salsa") ? new Response(JSON.stringify([stations[0]]), { headers: { "content-type": "application/json" } }) : inner(u, i)) });
  const r = await ask(p, R(1));
  assert.ok(r.tracks.length > 0);
});
