// The screen (screen / screenEvent), built with the kit's own checker over a fake Radio Browser.
// Every tree and answer goes through the kit the way Kino reads it: `dropped` must stay empty.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createKino } from "../sdk/kino-shim.mjs";
import { loadPlugin } from "../sdk/sandbox.mjs";
import { checkScreenTree, checkScreenAnswer, fakeScreenContext, fakeScreenEvent } from "../sdk/screen.mjs";
import { kitScreenCall } from "../sdk/kit-call.mjs";
import { fakeRadio, root } from "./harness.mjs";

const manifest = JSON.parse(readFileSync(join(root, "kino-plugin.json"), "utf8"));
const U = (n) => "0000000" + n + "-aaaa-bbbb-cccc-000000000000";
const raw = (n, o = {}) => ({ stationuuid: U(n), name: "Radio " + n, url: "http://a/" + n, url_resolved: "http://a/" + n + ".mp3", homepage: "https://x.fm", favicon: "https://x.fm/l.png", tags: "salsa,pop", countrycode: "CO", state: "Bogotá", codec: "MP3", bitrate: 64, hls: 0, lastcheckok: 1, clickcount: 9, votes: 3, ...o });
const many = (n) => Array.from({ length: n }, (_, i) => raw(i + 1));

async function setup({ stations = many(30), config = {}, lang = "es-CO" } = {}) {
  const radio = fakeRadio({ stations });
  const { kino } = createKino(manifest, { config, lang, fetchImpl: radio.fetchImpl });
  globalThis.kino = kino;
  const { plugin } = await loadPlugin(join(root, "plugin.js"), kino);
  const opts = { allowSeries: true, settings: manifest.settings, apiVersion: manifest.apiVersion };
  const draw = async (over = {}) => checkScreenTree(await plugin.screen(fakeScreenContext(over)), over.lang || "es", undefined, opts);
  const send = async (name, over = {}) => {
    const answer = await kitScreenCall.run({ press: true, tick: false }, () => plugin.screenEvent(fakeScreenEvent(name, over)));
    return { answer, ...(answer === null ? { dropped: [] } : checkScreenAnswer(answer, "es", opts)) };
  };
  return { send, draw, radio, kino, plugin };
}

const find = (n, pred, out = []) => {
  if (!n || typeof n !== "object") return out;
  if (pred(n)) out.push(n);
  for (const v of Object.values(n)) if (v && typeof v === "object") find(v, pred, out);
  return out;
};
const has = (tree, re) => re.test(JSON.stringify(tree));
const state = (patch = {}) => ({ inputs: {}, ui: { hidden: {}, enabled: {}, open: {} }, ...patch });
const IMMERSIVE = { caps: ["immersive"], insets: { top: 37, bottom: 24, left: 0, right: 0 } };

test("before data arrives: skeletons; immersive when Kino can, one merged bar when it cannot", async () => {
  const t = await setup();
  const plain = await t.draw();
  assert.deepEqual(plain.dropped, []);
  assert.ok(find(plain.tree, (n) => n.type === "skeleton").length > 2);
  assert.equal(plain.tree.appBar.mergeWithKinoBar, true);
  assert.ok(!plain.tree.immersive);
  const im = await t.draw(IMMERSIVE);
  assert.deepEqual(im.dropped, []);
  assert.equal(im.tree.immersive, true);
  assert.equal(im.tree.appBar, null);
});

test("open loads the country's top and its genres in few requests, and the dial draws in es and en", async () => {
  const t = await setup();
  const opened = await t.send("open");
  assert.deepEqual(opened.dropped, []);
  assert.equal(opened.answer.state.dial.length, 25);
  assert.ok(opened.answer.state.tags.length >= 1);
  const searches = t.radio.asked.filter((u) => u.includes("/stations/search"));
  assert.ok(searches.length <= 2, "the top and the genres, nothing else");
  assert.ok(!t.radio.asked.some((u) => u.includes("/byuuid/") || u.includes("/json/url/")), "nothing is resolved on open");
  assert.ok(JSON.stringify(opened.answer.state).length < 64 * 1024);
  for (const over of [{}, IMMERSIVE]) {
    for (const lang of ["es", "en"]) {
      const r = await t.draw({ ...over, lang, state: state(opened.answer.state) });
      assert.deepEqual(r.dropped, [], `${JSON.stringify(over)} ${lang}`);
    }
  }
  const es = await t.draw({ state: state(opened.answer.state) });
  const en = await t.draw({ lang: "en", state: state(opened.answer.state) });
  for (const w of [/EN VIVO/, /Escuchar/, /Las más escuchadas/, /Desliza el dial/]) assert.ok(has(es.tree, w), String(w));
  for (const w of [/LIVE/, /Listen/, /Most listened/, /Slide the dial/]) assert.ok(has(en.tree, w), String(w));
  assert.equal(find(es.tree, (n) => n.type === "slider" || n.type === "Slider").length, 1);
});

test("the home-screen card shows on a phone, once; the TV never gets it", async () => {
  const t = await setup();
  const opened = (await t.send("open")).answer.state;
  const first = await t.draw({ state: state(opened) });
  assert.ok(has(first.tree, /Agrega Kino Radio a tu pantalla de inicio/));
  assert.ok(has((await t.draw({ lang: "en", state: state(opened) })).tree, /Add Kino Radio to your home screen/));
  const js = JSON.stringify(first.tree);
  assert.ok(js.indexOf('"key":"pin"') >= 0 && js.indexOf('"key":"pin"') < js.indexOf('"key":"live"'), "pin card comes before the live card");
  assert.ok(!has((await t.draw({ device: "tv", state: state(opened) })).tree, /pantalla de inicio/));
  const no = await t.send("pinNo", { state: state(opened) });
  assert.deepEqual(no.dropped, []);
  assert.ok(no.answer.state.pinRev);
  assert.ok(!has((await t.draw({ state: state(opened) })).tree, /pantalla de inicio/), "asked once");
});

test("pinYes answers go.addShortcut and counts as asked", async () => {
  const t = await setup();
  const r = await t.send("pinYes");
  assert.deepEqual(r.dropped, []);
  assert.equal(r.answer.go.addShortcut, true);
  assert.ok(r.answer.state.pinRev);
  assert.equal(t.kino.storage.get("pin1"), "1");
});

test("an open that fails shows an error with Reintentar", async () => {
  const t = await setup({ stations: [] });
  const down = fakeRadio({ fail: { "de1.api.radio-browser.info": 500, "fi1.api.radio-browser.info": 500, "nl1.api.radio-browser.info": 500 } });
  const { kino } = createKino(manifest, { config: {}, lang: "es-CO", fetchImpl: down.fetchImpl });
  globalThis.kino = kino;
  const { plugin } = await loadPlugin(join(root, "plugin.js"), kino);
  const answer = await kitScreenCall.run({ press: true, tick: false }, () => plugin.screenEvent(fakeScreenEvent("open")));
  assert.equal(answer.state.error, true);
  assert.deepEqual(checkScreenAnswer(answer, "es", { allowSeries: true, settings: manifest.settings, apiVersion: manifest.apiVersion }).dropped, []);
  for (const lang of ["es", "en"]) {
    const err = await t.draw({ lang, state: state(answer.state) });
    assert.deepEqual(err.dropped, []);
    assert.ok(has(err.tree, lang === "es" ? /Reintentar/ : /Try again/));
  }
});

test("an empty country shows a kind empty state with Cambiar país (Review Focus 4)", async () => {
  const t = await setup({ stations: [] });
  const opened = await t.send("open");
  assert.deepEqual(opened.dropped, []);
  assert.deepEqual(opened.answer.state.dial, []);
  for (const lang of ["es", "en"]) {
    const r = await t.draw({ lang, state: state(opened.answer.state) });
    assert.deepEqual(r.dropped, []);
    assert.ok(find(r.tree, (n) => n.type === "emptyState").length >= 1);
    assert.ok(has(r.tree, lang === "es" ? /Cambiar país/ : /Change country/));
  }
  const g = await t.draw({ state: state({ ...opened.answer.state, genre: "jazz", tags: ["jazz"] }) });
  assert.deepEqual(g.dropped, []);
  assert.ok(has(g.tree, /Todos los géneros/));
});

test("stations without a logo, with an http logo or with a weird name drop no node (Review Focus 2)", async () => {
  const stations = [raw(1, { favicon: "" }), raw(2, { favicon: "http://x.fm/l.png" }), raw(3, { favicon: "https://x.fm/l.png" }), raw(4, { name: "!!!" }), raw(5, { favicon: "javascript:1" })];
  const t = await setup({ stations });
  const opened = await t.send("open");
  assert.deepEqual(opened.dropped, []);
  for (const tab of ["dial", "explore"]) {
    for (const over of [{}, IMMERSIVE]) {
      const r = await t.draw({ ...over, state: state({ ...opened.answer.state, tab, sel: 1 }) });
      assert.deepEqual(r.dropped, [], tab);
    }
  }
  const tree = (await t.draw({ state: state(opened.answer.state) })).tree;
  const imgs = find(tree, (n) => n.type === "avatar" || n.type === "CircleAvatar").map((n) => n.image).filter(Boolean);
  assert.ok(imgs.length >= 1 && imgs.every((u) => u.startsWith("https://")), "only https logos are drawn");
});

test("dial changes the highlighted station without a request", async () => {
  const t = await setup();
  const s = state((await t.send("open")).answer.state);
  const before = t.radio.asked.length;
  const r = await t.send("dial", { value: 3, state: s });
  assert.deepEqual(r.dropped, []);
  assert.equal(r.answer.state.sel, 3);
  assert.equal(t.radio.asked.length, before);
  const drawn = await t.draw({ state: state({ ...s, sel: 3 }) });
  assert.ok(has(drawn.tree, /Radio 4/));
  assert.equal((await t.send("dial", { value: 99, state: s })).answer.state.sel, 24, "clamped");
});

for (const kind of ["music", "live"]) {
  test(`listen saves the session from the highlighted station and plays it as ${kind}`, async () => {
    const t = await setup();
    t.plugin.setPlayKind(kind);
    try {
      const s = state((await t.send("open")).answer.state);
      const r = await t.send("listen", { state: state({ ...s, sel: 2 }) });
      assert.deepEqual(r.dropped, []);
      assert.equal(r.answer.go.play.kind, kind);
      assert.equal(r.answer.go.play.ref, (kind === "live" ? "live:" : "st:") + U(3));
      assert.equal(r.answer.go.play.id, U(3));
      const sess = JSON.parse(t.kino.storage.get("sess1"));
      assert.equal(sess.kind, "list");
      assert.deepEqual(sess.uuids, [U(3)]);
      assert.equal(sess.pending[0].uuid, U(4));
      const p = await t.send("play", { arg: "dial:0", state: s });
      assert.equal(p.answer.go.play.kind, kind);
      assert.equal(JSON.parse(t.kino.storage.get("sess1")).uuids[0], U(1));
    } finally {
      t.plugin.setPlayKind("music");
    }
  });
}

test("genre reloads the dial; country opens a menu, then saves the setting with config and reloads", async () => {
  const t = await setup();
  const s = state((await t.send("open")).answer.state);
  const g = await t.send("genre", { arg: "salsa", state: s });
  assert.deepEqual(g.dropped, []);
  assert.equal(g.answer.state.genre, "salsa");
  assert.ok(t.radio.asked.some((u) => u.includes("tag=salsa")));
  const menu = await t.send("country", { state: s });
  assert.deepEqual(menu.dropped, []);
  assert.equal(menu.answer.menu.items.length, 8);
  const more = await t.send("country", { arg: "more", state: s });
  assert.deepEqual(more.dropped, []);
  assert.ok(more.answer.menu.items.length >= 3);
  for (let a = "more", i = 0; a && i < 6; i++) { // every page of the menu keeps 8 items or fewer, and the last one has no "more"
    const pg = await t.send("country", { arg: a, state: s });
    assert.deepEqual(pg.dropped, []);
    assert.ok(pg.answer.menu.items.length <= 8);
    const last = pg.answer.menu.items.at(-1).onTap.event.arg;
    a = /^more/.test(last) ? last : "";
    if (!a) assert.ok(i >= 1);
  }
  const gt = await t.send("country", { arg: "GT", state: s });
  assert.deepEqual(gt.answer.config, { country: "GT" });
  const mx = await t.send("country", { arg: "MX", state: s });
  assert.deepEqual(mx.dropped, []);
  assert.deepEqual(mx.answer.config, { country: "MX" });
  assert.equal(mx.answer.state.cc, "MX");
  assert.ok(t.radio.asked.some((u) => u.includes("countrycode=MX")));
  const auto = await t.send("country", { arg: "auto", state: s });
  assert.deepEqual(auto.dropped, []);
  assert.equal((await t.send("country", { arg: "ZZ", state: s })).answer.ui !== undefined, true);
});

test("fav and unfav save and carry a state patch; favorites and search tabs draw", async () => {
  const t = await setup();
  const s = state((await t.send("open")).answer.state);
  const f = await t.send("fav", { arg: U(2), state: s });
  assert.deepEqual(f.dropped, []);
  assert.ok(f.answer.state.favRev);
  const favs = await t.draw({ state: state({ ...s, tab: "favs" }) });
  assert.deepEqual(favs.dropped, []);
  assert.ok(has(favs.tree, /Radio 2/));
  const u = await t.send("unfav", { arg: U(2), state: s });
  assert.deepEqual(u.dropped, []);
  assert.ok(u.answer.state.favRev);
  assert.ok(has((await t.draw({ lang: "en", state: state({ ...s, tab: "favs" }) })).tree, /No favorites yet/));
  const q = await t.send("search", { arg: "radio", state: s });
  assert.deepEqual(q.dropped, []);
  for (const lang of ["es", "en"]) assert.deepEqual((await t.draw({ lang, state: state(q.answer.state) })).dropped, []);
  assert.equal((await t.send("tab", { arg: "explore", state: s })).answer.state.tab, "explore");
});

// ---- Task 7: Explorar, Favoritas, Buscar y TV ----
const TV = { device: "tv" };
const TVF = { device: "tv", caps: ["focusDetails"] };

test("every tab draws on a phone, immersive, a tablet and a TV, in es and en, with nothing dropped", async () => {
  const t = await setup();
  const opened = (await t.send("open")).answer.state;
  await t.send("fav", { arg: U(2), state: state(opened) });
  const ex = (await t.send("tab", { arg: "explore", state: state(opened) })).answer.state;
  const q = (await t.send("search", { arg: "radio", state: state(opened) })).answer.state;
  for (const over of [{}, IMMERSIVE, { device: "tablet" }, TV, TVF]) {
    for (const lang of ["es", "en"]) {
      for (const tab of ["dial", "explore", "favs", "search"]) {
        const r = await t.draw({ ...over, lang, state: state({ ...opened, ...ex, ...q, tab }) });
        assert.deepEqual(r.dropped, [], `${tab} ${lang} ${JSON.stringify(over)}`);
      }
    }
  }
});

test("explore loads 50, and Cargar más pages with offset, deduped and capped", async () => {
  const t = await setup({ stations: many(60) });
  const opened = (await t.send("open")).answer.state;
  const ex = await t.send("tab", { arg: "explore", state: state(opened) });
  assert.deepEqual(ex.dropped, []);
  assert.equal(ex.answer.state.tab, "explore");
  assert.ok(ex.answer.state.explore.list.length >= 1);
  assert.ok(t.radio.asked.some((u) => u.includes("limit=50") && u.includes("offset=0")));
  const more = await t.send("more", { state: state({ ...opened, ...ex.answer.state }) });
  assert.deepEqual(more.dropped, []);
  assert.ok(t.radio.asked.some((u) => u.includes("offset=50")));
  assert.ok(more.answer.state.explore.list.length <= 200);
  assert.equal(new Set(more.answer.state.explore.list.map((s) => s.uuid)).size, more.answer.state.explore.list.length);
  assert.ok(has((await t.draw({ state: state({ ...opened, ...ex.answer.state }) })).tree, /Cargar más/));
  const g = await t.send("genre", { arg: "salsa", state: state({ ...opened, ...ex.answer.state }) });
  assert.equal(g.answer.state.explore.genre, "salsa");
  assert.equal(g.answer.state.genre, undefined, "the dial's genre is untouched");
});

test("search with nothing in the country looks worldwide; nothing anywhere is friendly", async () => {
  const stations = many(3);
  const radio = fakeRadio({ stations });
  const inner = radio.fetchImpl;
  const t = await setup({ stations });
  const { kino } = createKino(manifest, { config: {}, lang: "es-CO", fetchImpl: async (u, i) => (String(u).includes("countrycode=") && String(u).includes("name=") ? new Response("[]", { headers: { "content-type": "application/json" } }) : inner(u, i)) });
  globalThis.kino = kino;
  const { plugin } = await loadPlugin(join(root, "plugin.js"), kino);
  const r = await kitScreenCall.run({ press: true, tick: false }, () => plugin.screenEvent(fakeScreenEvent("search", { arg: "radio" })));
  assert.equal(r.state.results.list.length, 3);
  assert.equal(r.state.results.world, true);
  assert.ok(radio.asked.some((u) => u.includes("name=radio") && !u.includes("countrycode=")));
  const none = await setup({ stations: [] });
  const n = await none.send("search", { arg: "zzz" });
  assert.deepEqual(n.dropped, []);
  assert.deepEqual(n.answer.state.results.list, []);
  assert.ok(has((await none.draw({ lang: "en", state: state(n.answer.state) })).tree, /No results/));
});

test("the TV has tabs on top, no bottom bar, no close corner, no pin card; cards carry focusData only with focusDetails", async () => {
  const t = await setup();
  const opened = (await t.send("open")).answer.state;
  const plain = await t.draw({ ...TV, state: state(opened) });
  assert.ok(!plain.tree.bottomNavigationBar && !plain.tree.appBar);
  assert.ok(!has(plain.tree, /"close"/) && !has(plain.tree, /pantalla de inicio/));
  assert.equal(find(plain.tree, (n) => n.type === "tabs" || n.type === "TabBar").length, 1);
  assert.ok(find(plain.tree, (n) => n.type === "title-card" || n.type === "titleCard").length >= 1);
  assert.ok(!has(plain.tree, /focusData|focusSlot/));
  assert.ok(has((await t.draw({ ...TVF, state: state(opened) })).tree, /focusData|focusSlot|focus/i));
  assert.equal(find((await t.draw({ ...TV, state: state(opened) })).tree, (n) => n.type === "slider" || n.type === "Slider").length, 1);
});

test("Explorar keeps the whole state under Kino's limit even with 300-char logos and 80-char names", async () => {
  const fat = Array.from({ length: 80 }, (_, i) => raw(i + 1, { name: "N".repeat(80), favicon: "https://x.fm/" + "l".repeat(280) + i, stationuuid: U(i + 1) }));
  const t = await setup({ stations: fat });
  let st = state({ ...(await t.send("open")).answer.state });
  let a = await t.send("tab", { arg: "explore", state: st });
  const q = (await t.send("search", { arg: "radio", state: st })).answer.state;
  for (let i = 0; i < 20; i++) {
    st = state({ ...st, ...q, ...a.answer.state });
    assert.ok(JSON.stringify(st).length < 60000, `round ${i}: ${JSON.stringify(st).length}`);
    if (!st.explore.more) break;
    a = await t.send("more", { state: st });
  }
  assert.equal(st.explore.more, false);
});

// ---- final review fixes ----

test("Explorar and Favoritas at their cap keep the NavigationBar and Cargar más (600-node limit)", async () => {
  const t = await setup({ stations: many(200) });
  const opened = (await t.send("open")).answer.state;
  let ex = (await t.send("tab", { arg: "explore", state: state(opened) })).answer.state;
  for (let i = 0; i < 4 && ex.explore.more; i++) ex = (await t.send("more", { state: state({ ...opened, ...ex }) })).answer.state;
  assert.equal(ex.explore.list.length, 120);
  const e = await t.draw({ state: state({ ...opened, ...ex }) });
  assert.deepEqual(e.dropped, []);
  assert.ok(e.tree.bottomBar);
  const favs = Array.from({ length: 150 }, (_, i) => ({ uuid: U(i + 1), name: "Radio " + (i + 1), tags: ["salsa"], state: "Bogotá" }));
  t.kino.storage.set("fav1", JSON.stringify(favs));
  const f = await t.draw({ state: state({ ...opened, tab: "favs" }) });
  assert.deepEqual(f.dropped, []);
  assert.ok(f.tree.bottomBar);
  assert.ok(has(f.tree, /y 30 más/));
});

test("Reintentar after a failed search retries the search", async () => {
  const t = await setup();
  const opened = (await t.send("open")).answer.state;
  const failed = state({ ...opened, tab: "search", results: { q: "radio", list: [], failed: true } });
  const card = await t.draw({ state: failed });
  assert.ok(has(card.tree, /No pudimos buscar/));
  const r = await t.send("retry", { state: failed });
  assert.deepEqual(r.dropped, []);
  assert.equal(r.answer.state.tab, "search");
  assert.equal(r.answer.state.results.q, "radio");
  assert.ok(r.answer.state.results.list.length > 0);
});

test("Ver todas sits by Las más escuchadas and opens Explorar", async () => {
  const t = await setup();
  const opened = (await t.send("open")).answer.state;
  const d = await t.draw({ state: state(opened) });
  const b = find(d.tree, (n) => n.key === "topAll");
  assert.equal(b.length, 1);
  assert.ok(has(d.tree, /Ver todas/));
  assert.ok(has((await t.draw({ lang: "en", state: state(opened) })).tree, /See all/));
  assert.equal((await t.send("tab", { arg: "explore", state: state(opened) })).answer.state.tab, "explore");
});

test("EN VIVO shows the place of a history station even when the state is empty", async () => {
  const t = await setup();
  t.kino.storage.set("hist1", JSON.stringify([{ uuid: U(1), name: "Hist", tags: ["news"], countrycode: "CO", hls: false, votes: 0, clicks: 0 }]));
  const d = await t.draw({ state: state({ tab: "dial", dial: [{ uuid: U(2), name: "Radio 2", tags: [] }], cc: "CO" }) });
  assert.ok(has(d.tree, /Noticias · CO/));
});

test("genre chips and rows read Noticias in es and News in en", async () => {
  const t = await setup({ stations: many(5).map((r) => ({ ...r, tags: "88.1,news" })) });
  const opened = (await t.send("open")).answer.state;
  assert.ok(opened.tags.includes("news"));
  const es = await t.draw({ state: state(opened) });
  const en = await t.draw({ lang: "en", state: state(opened) });
  assert.ok(has(es.tree, /Noticias/) && !has(es.tree, /"News/));
  assert.ok(has(en.tree, /News/));
  const chips = (tree) => find(tree, (n) => n.type === "chips" || n.type === "Chips")[0];
  assert.ok(has(chips(es.tree), /Noticias/) && has(chips(en.tree), /News/) && !has(chips(en.tree), /Noticias/));
});
