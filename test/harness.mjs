// How these tests reach the plugin: a fake Radio Browser (fetchImpl), the kit's `kino` (createKino), and either a direct
// call of the exports or one call checked with the app's rules (validate).
import assert from "node:assert/strict";
import { copyFileSync, existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
export const root = join(dirname(fileURLToPath(import.meta.url)), "..");

export const SDK = existsSync(join(root, "sdk", "run.mjs")) ? join(root, "sdk") : join(root, "..", "sdk");
const kit = (file) => import(pathToFileURL(join(SDK, file)).href);
const { validateManifest } = await kit("contract.mjs");
const { createKino, shownSentence } = await kit("kino-shim.mjs");
const { validate } = await kit("validate.mjs");
const { resolvePalette } = await kit("palette.mjs");
export { shownSentence, validate, resolvePalette };

const json = (body) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });

/**
 * A fake Radio Browser. `servers` are the hosts /json/servers lists (as {name}); `fail` maps a host to a status (or
 * "network" to throw) so a test can take one server down. Records every asked URL and its request headers.
 */
export function fakeRadio({ stations = [], tags = [], countries = [], servers = ["de1.api.radio-browser.info", "fi1.api.radio-browser.info"], fail = {}, clickUrl = true } = {}) {
  const asked = [];
  const headers = [];
  const fetchImpl = async (url, init = {}) => {
    asked.push(String(url));
    headers.push({ ...(init.headers || {}) });
    const u = new URL(url);
    const f = fail[u.hostname];
    if (f === "network") throw new TypeError("fetch failed");
    if (f) return new Response("down", { status: f });
    if (!/(^|\.)api\.radio-browser\.info$/.test(u.hostname)) return new Response("not found", { status: 404 });
    if (u.pathname === "/json/servers") return json(servers.map((name) => ({ name, ip: "127.0.0.1" })));
    if (u.pathname === "/json/stations/search") return json(stations);
    if (u.pathname === "/json/tags") return json(tags);
    if (u.pathname === "/json/countries") return json(countries);
    const byId = (id) => stations.find((x) => x.stationuuid === id);
    if (u.pathname.startsWith("/json/stations/byuuid/")) return json(stations.filter((x) => x.stationuuid === u.pathname.split("/").pop()));
    if (u.pathname.startsWith("/json/url/")) {
      const st = byId(u.pathname.split("/").pop());
      return json(st ? { ok: true, ...(clickUrl ? { url: st.url_resolved } : {}) } : { ok: false });
    }
    return new Response("not found", { status: 404 });
  };
  return { fetchImpl, asked, headers };
}

// Loaded from a temp .mjs copy, as the kit's runner does. `kino` is a global read at call time, so each plugin() swaps it.
let loaded = null;
async function exportsOf() {
  if (!loaded) {
    const copy = join(mkdtempSync(join(tmpdir(), "kino-radio-")), "plugin.mjs");
    copyFileSync(join(root, "plugin.js"), copy);
    loaded = await import(pathToFileURL(copy).href);
  }
  return loaded;
}

/** The plugin's exports with a fresh `kino` (its own empty storage), to call directly and in sequence. */
export async function plugin({ config = {}, lang = "es-CO", fetchImpl, protocol, queueRevoked } = {}) {
  const manifest = validateManifest(readFileSync(join(root, "kino-plugin.json"), "utf8"));
  assert.ok(manifest.ok, manifest.message);
  const { kino, resetBudget, queue } = createKino(manifest.manifest, { config, lang, fetchImpl, ...(protocol ? { protocol } : {}), ...(queueRevoked ? { queueRevoked } : {}) });
  globalThis.kino = kino;
  const calls = {};
  for (const [name, fn] of Object.entries(await exportsOf())) {
    calls[name] = typeof fn === "function" ? (...args) => (resetBudget(), fn(...args)) : fn;
  }
  return { ...calls, kino, queue };
}

/** One call the way Kino makes it, checked with the app's rules: nothing refused, nothing dropped. */
export async function checked(fn, args, { config = {}, fetchImpl } = {}) {
  const r = await validate(root, { run: fn, args, config, fetchImpl });
  assert.deepEqual(r.problems, []);
  assert.deepEqual(r.drops, []);
  return r.output;
}

/** The error a call rejects with (the test fails if it resolves). */
export async function rejection(promise) {
  try {
    await promise;
  } catch (e) {
    return e;
  }
  assert.fail("expected the call to fail");
}
