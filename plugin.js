// @ts-check
/// <reference path="./kino.d.ts" />
// Kino plugin: Kino Radio -- live radio stations from the open Radio Browser directory (apiVersion 35).
// Read it top to bottom:
//   0. storage (safeSet)   1. Radio Browser client (servers, failover)   2. texts   3. stations (filters, mapping)
//   4. catalog (search, home, browse, episodes, resolve)   5. channels   6. memory   7. queue (upNext)   8. screen
// Declared hosts: api.radio-browser.info and *.api.radio-browser.info (a wildcard does not cover its own bare domain).
// Skeleton: every export answers empty until its task fills it in.

const VERSION = "1.0.0"; // the manifest's version, sent in the User-Agent
const DISCOVERY = "https://all.api.radio-browser.info/json/servers";
const FALLBACK_SERVERS = ["de1.api.radio-browser.info", "fi1.api.radio-browser.info", "nl1.api.radio-browser.info"];
const HOST_OK = /^[a-z0-9-]+\.api\.radio-browser\.info$/;
const ATTEMPTS = 3;
const TIMEOUT_MS = 5000; // kino.fetch waits 15 s by default: three attempts must fit in one call (20 s)
const HOUR = 3600 * 1000;

// ---- 0. storage (safeSet) -------------------------------------------------------------------------------------

// The caches give way first when storage is full; favorites, history and the session never do.
const CACHE_KEYS = ["ctry1", "tags1", "srv1"];

// A write that never throws: a full or refused storage must not break a call that already has its answer.
function safeSet(key, value, ttlMs) {
  for (let i = 0; i <= CACHE_KEYS.length; i++) {
    try {
      if (ttlMs) kino.storage.set(key, value, ttlMs);
      else kino.storage.set(key, value);
      return true;
    } catch (e) {
      const victim = e && e.code === "too_large" ? CACHE_KEYS.filter((k) => k !== key)[i] : null;
      if (!victim) return false;
      try {
        kino.storage.remove(victim);
      } catch {
        return false;
      }
    }
  }
  return false;
}

function readJson(key) {
  try {
    const v = kino.storage.get(key);
    return v ? JSON.parse(v) : null;
  } catch {
    return null;
  }
}

// ---- 1. Radio Browser client ----------------------------------------------------------------------------------

// The servers of the directory, one name per host (the API lists one entry per IP, IPv4 and IPv6), or the fixed list.
async function serverList() {
  try {
    const r = await kino.fetch(DISCOVERY, { headers: { "User-Agent": "KinoRadio/" + VERSION }, timeoutMs: TIMEOUT_MS });
    if (r.ok) {
      const names = (await r.json()).map((s) => String((s && s.name) || "").toLowerCase()).filter((n) => HOST_OK.test(n));
      const unique = [...new Set(names)];
      if (unique.length) return unique;
    }
  } catch {
    /* the fixed list below */
  }
  return FALLBACK_SERVERS;
}

async function pickServer(tried) {
  const left = (await serverList()).filter((h) => !tried.includes(h));
  const pool = left.length ? left : FALLBACK_SERVERS.filter((h) => !tried.includes(h));
  return pool.length ? pool[Math.floor(Math.random() * pool.length)] : null;
}

// GET /json/<path>?<params> on the stored server; on a network error, a 5xx or a body that is not JSON it tries another
// one (up to ATTEMPTS), then gives up with a kind sentence.
async function api(path, params = {}) {
  const query = Object.entries(params)
    .filter(([, v]) => v !== undefined && v !== null && v !== "")
    .map(([k, v]) => encodeURIComponent(k) + "=" + encodeURIComponent(String(v)))
    .join("&");
  const tried = [];
  const saved = readJson("srv1");
  let host = saved && HOST_OK.test(String(saved.host)) ? saved.host : null;
  for (let i = 0; i < ATTEMPTS; i++) {
    if (!host) host = await pickServer(tried);
    if (!host) break;
    try {
      const r = await kino.fetch("https://" + host + "/json/" + path + (query ? "?" + query : ""), { headers: { "User-Agent": "KinoRadio/" + VERSION }, timeoutMs: TIMEOUT_MS });
      if (r.ok) {
        const body = await r.json();
        if (!saved || saved.host !== host) safeSet("srv1", JSON.stringify({ host, at: Date.now() }));
        return body;
      }
    } catch {
      /* next server */
    }
    tried.push(host);
    host = null;
  }
  throw kino.error("unavailable", "no Radio Browser server answered", { userMessage: t("unavailable") });
}

// ---- 2. texts -------------------------------------------------------------------------------------------------

// Every text the person reads, in Spanish and English. An error's sentence names no domain. kino.lang is the person's
// language ("es-CO"); anything that is not Spanish reads English.
const TEXTS = {
  es: {
    unavailable: "No pudimos cargar las emisoras ahora. Intenta de nuevo en un momento.",
  },
  en: {
    unavailable: "We couldn't load the stations right now. Try again in a moment.",
  },
};

function t(key, vars) {
  const lang = String(kino.lang || "").toLowerCase().startsWith("es") ? "es" : "en";
  const template = TEXTS[lang][key] || TEXTS.es[key] || key;
  return vars ? template.replace(/\{(\w+)\}/g, (_, k) => String(vars[k])) : template;
}

// ---- 3. stations (filters, mapping) ---------------------------------------------------------------------------

const FALLBACK_TAGS = ["salsa", "vallenato", "rock", "pop", "news", "classical", "jazz", "reggaeton"];

const isSoma = (r) => [r.url, r.url_resolved, r.homepage].some((u) => String(u || "").toLowerCase().includes("somafm.com"));

// A raw Radio Browser station as a Station, or null when it is broken, SomaFM's, or lacks its uuid or name.
function stationOf(raw) {
  if (!raw || typeof raw !== "object") return null;
  const uuid = String(raw.stationuuid || "").trim();
  const name = String(raw.name || "").trim();
  if (!uuid || !name || Number(raw.lastcheckok) === 0 || isSoma(raw)) return null;
  const s = {
    uuid,
    name,
    tags: String(raw.tags || "").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean),
    countrycode: String(raw.countrycode || "").toUpperCase(),
    hls: Number(raw.hls) === 1,
    votes: Number(raw.votes) || 0,
    clicks: Number(raw.clickcount) || 0,
  };
  const logo = String(raw.favicon || "").trim();
  if (logo) s.logo = logo;
  if (raw.state && String(raw.state).trim()) s.state = String(raw.state).trim();
  if (raw.codec && String(raw.codec).trim()) s.codec = String(raw.codec).trim();
  if (Number(raw.bitrate) > 0) s.bitrate = Number(raw.bitrate);
  return s;
}

async function stationsQuery(params) {
  const body = await api("stations/search", { order: "clickcount", reverse: "true", hidebroken: "true", ...params });
  return (Array.isArray(body) ? body : []).map(stationOf).filter(Boolean);
}

async function topStations({ countrycode, tag, limit = 30, offset = 0 }) {
  return stationsQuery({ countrycode, tag, tagExact: tag ? "true" : undefined, limit, offset });
}

async function searchStations(text, { countrycode } = {}) {
  return stationsQuery({ name: text, countrycode, limit: 40 });
}

// The genres of a country: its stations' own tags, most used first, topped up with the fixed list. Cached 24 h.
async function countryTags(countrycode) {
  const cached = readJson("tags1");
  if (cached && cached.cc === countrycode && Array.isArray(cached.tags) && cached.tags.length) return cached.tags;
  const count = new Map();
  for (const s of await topStations({ countrycode, limit: 60 })) {
    for (const g of new Set(s.tags)) if (g.length <= 20 && !/\d/.test(g)) count.set(g, (count.get(g) || 0) + 1);
  }
  const own = [...count.entries()].sort((a, b) => b[1] - a[1]).map(([g]) => g);
  const tags = [...new Set([...own, ...FALLBACK_TAGS])].slice(0, 8);
  safeSet("tags1", JSON.stringify({ cc: countrycode, tags }), 24 * HOUR);
  return tags;
}

// The country to show: the setting, or the region of the app's language ("es-CO" -> "CO"), or US.
function countryOf(config, lang) {
  const set = String(config && config.get ? config.get("country") || "auto" : "auto");
  if (set !== "auto") return set.toUpperCase();
  const m = /^[a-z]{2,3}[-_]([a-z]{2})\b/i.exec(String(lang || ""));
  return m ? m[1].toUpperCase() : "US";
}

export { api, stationOf, topStations, searchStations, countryTags, countryOf, safeSet, readJson, TEXTS, t };

// ---- 4. catalog (search, home, browse, episodes, resolve) -----------------------------------------------------

const PLAY_KIND = "music"; // "live" makes the screen play stations as live channels (see the spec)
const PAGE_SIZE = 50;
const UUID_OK = /^[0-9a-f-]{8,64}$/i;
const COUNTRY_NAMES = {
  es: { AR: "Argentina", BO: "Bolivia", BR: "Brasil", CL: "Chile", CO: "Colombia", CR: "Costa Rica", CU: "Cuba", DE: "Alemania", DO: "República Dominicana", EC: "Ecuador", ES: "España", FR: "Francia", GB: "Reino Unido", GT: "Guatemala", HN: "Honduras", IT: "Italia", MX: "México", NI: "Nicaragua", PA: "Panamá", PE: "Perú", PR: "Puerto Rico", PY: "Paraguay", SV: "El Salvador", US: "Estados Unidos", UY: "Uruguay", VE: "Venezuela" },
  en: { AR: "Argentina", BO: "Bolivia", BR: "Brazil", CL: "Chile", CO: "Colombia", CR: "Costa Rica", CU: "Cuba", DE: "Germany", DO: "Dominican Republic", EC: "Ecuador", ES: "Spain", FR: "France", GB: "United Kingdom", GT: "Guatemala", HN: "Honduras", IT: "Italy", MX: "Mexico", NI: "Nicaragua", PA: "Panama", PE: "Peru", PR: "Puerto Rico", PY: "Paraguay", SV: "El Salvador", US: "United States", UY: "Uruguay", VE: "Venezuela" },
};
TEXTS.es.rowTop = "Las más escuchadas en {country}";
TEXTS.en.rowTop = "Most listened in {country}";
TEXTS.es.rowFavs = "Tus favoritas";
TEXTS.en.rowFavs = "Your favorites";
TEXTS.es.gone = "Esta emisora ya no está disponible.";
TEXTS.en.gone = "This station is no longer available.";

const MIMES = { mp3: "audio/mpeg", aac: "audio/aac", "aac+": "audio/aac", ogg: "audio/ogg", flac: "audio/flac" };

function countryName(cc) {
  const lang = String(kino.lang || "").toLowerCase().startsWith("es") ? "es" : "en";
  return COUNTRY_NAMES[lang][cc] || cc;
}

// A Station as a Kino item: "genre · city or country". The same station is st:<uuid> here and live:<uuid> in channels.
function itemOf(station, kind = PLAY_KIND) {
  const genre = station.tags[0] ? station.tags[0][0].toUpperCase() + station.tags[0].slice(1) : "";
  const place = station.state || station.countrycode;
  const item = { id: station.uuid, ref: (kind === "live" ? "live:" : "st:") + station.uuid, kind, title: station.name };
  const artist = [genre, place].filter(Boolean).join(" · ");
  if (artist) item.artist = artist;
  if (station.logo) item.poster = station.logo;
  return item;
}

// The person's favorite stations, newest first. From memory (section 6).
async function favoriteStations() {
  return favList();
}

export async function search(query) {
  const text = String((query && typeof query === "object" ? query.q : query) || "").trim();
  if (!text) return { items: [] };
  const found = await searchStations(text, { countrycode: countryOf(kino.config, kino.lang) });
  return { items: found.map((s) => itemOf(s)) };
}

export async function home() {
  const cc = countryOf(kino.config, kino.lang);
  const rows = [];
  const favs = await favoriteStations();
  if (favs.length) rows.push({ id: "favs", title: t("rowFavs"), items: favs.map((s) => itemOf(s)) });
  const top = await topStations({ countrycode: cc, limit: 30 });
  if (top.length) rows.push({ id: "top", title: t("rowTop", { country: countryName(cc) }), ref: "top:" + cc, items: top.map((s) => itemOf(s)) });
  return rows;
}

export async function browse(ref, cursor) {
  const page = Math.max(1, parseInt(cursor || "1", 10) || 1);
  const [kind, a, b] = String(ref).split(":");
  const offset = (page - 1) * PAGE_SIZE;
  let list;
  if (kind === "top" && a) list = await topStations({ countrycode: a, limit: PAGE_SIZE, offset });
  else if (kind === "tag" && a && b) list = await topStations({ countrycode: a, tag: b, limit: PAGE_SIZE, offset });
  else if (kind === "q" && String(ref).length > 2) list = await stationsQuery({ name: String(ref).slice(2), limit: PAGE_SIZE, offset });
  else throw kino.error("not_found", "not a browse ref: " + String(ref).slice(0, 80));
  const items = list.map((s) => itemOf(s));
  return list.length === PAGE_SIZE ? { items, next: String(page + 1) } : { items };
}

function uuidOf(ref) {
  const m = /^(?:st|live):(.+)$/.exec(String(ref));
  return m && UUID_OK.test(m[1]) ? m[1] : null;
}

// The raw record of a station by uuid, or throws not_found.
async function rawByUuid(uuid) {
  const body = await api("stations/byuuid/" + uuid);
  const raw = Array.isArray(body) ? body[0] : null;
  const station = stationOf(raw);
  if (!station) throw kino.error("not_found", "no such station: " + uuid, { userMessage: t("gone") });
  return { raw, station };
}

export async function episodes(ref) {
  const uuid = uuidOf(ref);
  if (!uuid) throw kino.error("not_found", "not a station ref: " + String(ref).slice(0, 80), { userMessage: t("gone") });
  const { station } = await rawByUuid(uuid);
  const series = { title: station.name };
  const episode = { season: 1, number: 1, ref: "st:" + uuid, title: station.name };
  if (station.logo) series.poster = episode.still = station.logo;
  return { series, episodes: [episode] };
}

export async function resolve(ref) {
  const uuid = uuidOf(ref);
  if (!uuid) throw kino.error("not_found", "not a station ref: " + String(ref).slice(0, 80), { userMessage: t("gone") });
  const { raw, station } = await rawByUuid(uuid);
  let url = "";
  try {
    const c = await api("url/" + uuid); // counts the click and answers the stream's current url
    if (c && c.ok && typeof c.url === "string") url = c.url;
  } catch {
    /* the stored url below */
  }
  url = url || String(raw.url_resolved || raw.url || "");
  if (!url) throw kino.error("not_found", "station without a stream: " + uuid, { userMessage: t("gone") });
  const mime = station.hls ? "application/x-mpegURL" : MIMES[String(station.codec || "").toLowerCase()];
  return mime ? { url, mime } : { url };
}

export { PLAY_KIND, itemOf, favoriteStations };

// ---- 5. channels (the En vivo tab) ----------------------------------------------------------------------------

TEXTS.es.catTop = "Más escuchadas";
TEXTS.en.catTop = "Most listened";

const CAT_ID_OK = /^[A-Za-z0-9._~-]{1,128}$/;
// A genre as a category id: "tag-" + the tag with "%" as "~" (both allowed in ids); null when it does not fit.
const tagId = (tag) => (tag.includes("~") ? null : "tag-" + encodeURIComponent(tag).replace(/%/g, "~"));
const tagOfId = (id) => {
  try {
    return decodeURIComponent(id.slice(4).replace(/~/g, "%"));
  } catch {
    return null;
  }
};

function channelOf(station) {
  const it = itemOf(station, "live");
  const ch = { id: it.id, ref: it.ref, title: it.title };
  if (it.poster) ch.logo = it.poster;
  return ch;
}

export async function liveCategories() {
  const cats = [{ id: "top", title: t("catTop"), genre: "musica" }];
  for (const tag of await countryTags(countryOf(kino.config, kino.lang))) {
    const id = tagId(tag);
    if (id && CAT_ID_OK.test(id)) cats.push({ id, title: tag[0].toUpperCase() + tag.slice(1) });
  }
  return cats;
}

export async function liveChannels({ categoryId, cursor } = {}) {
  const id = String(categoryId || "");
  const tag = id.startsWith("tag-") ? tagOfId(id) : null;
  if (id !== "top" && !tag) throw kino.error("not_found", "unknown category " + id.slice(0, 40));
  const page = Math.max(1, parseInt(cursor || "1", 10) || 1);
  const list = await topStations({ countrycode: countryOf(kino.config, kino.lang), tag: tag || undefined, limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE });
  const items = list.map(channelOf);
  return items.length >= 30 ? { items, next: String(page + 1) } : { items }; // a full page after the broken ones are dropped
}

export async function liveSearch({ query } = {}) {
  const q = String(query || "").trim();
  if (!q) return { items: [] };
  return { items: (await searchStations(q, { countrycode: countryOf(kino.config, kino.lang) })).map(channelOf) };
}
// ---- 6. memory ------------------------------------------------------------------------------------------------

const FAV_MAX = 200;
const HIST_MAX = 20;
const PENDING_MAX = 200;
const isStation = (x) => x && typeof x === "object" && typeof x.uuid === "string" && x.uuid && typeof x.name === "string";

function listOf(key) {
  const v = readJson(key);
  return Array.isArray(v) ? v.filter(isStation) : [];
}

const favList = () => listOf("fav1");
const isFav = (uuid) => favList().some((s) => s.uuid === uuid);

function favAdd(station) {
  if (!isStation(station)) return;
  safeSet("fav1", JSON.stringify([station, ...favList().filter((s) => s.uuid !== station.uuid)].slice(0, FAV_MAX)));
}

function favRemove(uuid) {
  safeSet("fav1", JSON.stringify(favList().filter((s) => s.uuid !== uuid)));
}

const historyList = () => listOf("hist1");

function recordPlayed(station) {
  if (!isStation(station)) return;
  safeSet("hist1", JSON.stringify([station, ...historyList().filter((s) => s.uuid !== station.uuid)].slice(0, HIST_MAX)));
}

function startSession(s) {
  if (!s) return;
  const out = {
    kind: s.kind === "radio" ? "radio" : "list",
    uuids: (Array.isArray(s.uuids) ? s.uuids : []).slice(-PENDING_MAX),
    pending: (Array.isArray(s.pending) ? s.pending : []).filter(isStation).slice(0, PENDING_MAX),
    at: s.at,
  };
  if (s.seed) out.seed = s.seed;
  safeSet("sess1", JSON.stringify(out));
}

function readSession() {
  const s = readJson("sess1");
  return s && typeof s === "object" && Array.isArray(s.uuids) && Array.isArray(s.pending) ? s : null;
}

const pinAsked = () => readJson("pin1") === 1;
const setPinAsked = () => safeSet("pin1", "1");

export { favAdd, favRemove, favList, isFav, recordPlayed, historyList, startSession, readSession, pinAsked, setPinAsked };

// ---- 7. queue (upNext, playerEvent) ---------------------------------------------------------------------------

const UPNEXT_MAX = 50;

const entryOf = (station) => {
  const it = itemOf(station);
  const e = { ref: it.ref, title: it.title };
  if (it.artist) e.artist = it.artist;
  if (it.poster) e.still = it.poster;
  return e;
};

// What plays when the queue runs out. The saved session counts only when `current` is one of its stations, so an old
// list never comes back on its own.
export async function upNext({ current } = {}) {
  try {
    const uuid = uuidOf(current && current.ref);
    if (!uuid) return { tracks: [] };
    const s = readSession();
    const mine = !!s && s.uuids.includes(uuid);
    const deliver = (stations, session) => {
      startSession({ ...session, uuids: [...session.uuids, ...stations.map((x) => x.uuid)] });
      return { tracks: stations.map(entryOf) };
    };
    if (mine && s.pending.length) return deliver(s.pending.slice(0, UPNEXT_MAX), { ...s, pending: s.pending.slice(UPNEXT_MAX) });
    if (kino.config.get("autoplay") === false) return { tracks: [] };
    const { station } = await rawByUuid(uuid);
    const skip = new Set([uuid, ...(mine ? s.uuids : []), ...historyList().map((h) => h.uuid)]);
    const similar = (await topStations({ countrycode: station.countrycode || undefined, tag: station.tags[0], limit: 60 })).filter((x) => !skip.has(x.uuid));
    if (!similar.length) return { tracks: [] };
    return deliver(similar.slice(0, UPNEXT_MAX), { kind: "radio", uuids: mine ? s.uuids : [uuid], pending: [], seed: uuid, at: Date.now() });
  } catch (e) {
    kino.log("upNext failed: " + (e && e.message));
    return { tracks: [] };
  }
}

// Only a changed track matters; st: and live: are the same station. Never throws.
export async function playerEvent(event) {
  try {
    const track = event && event.type === "trackChanged" ? event.track : null;
    const uuid = track && uuidOf(track.ref);
    if (!uuid) return null;
    let station;
    try {
      station = (await rawByUuid(uuid)).station;
    } catch {
      station = { uuid, name: String(track.title || uuid), tags: [], countrycode: "", hls: false, votes: 0, clicks: 0 };
    }
    recordPlayed(station);
  } catch (e) {
    kino.log("playerEvent failed: " + (e && e.message));
  }
  return null;
}
export async function screenEvent() {
  return null;
}
export async function screen() {
  return { type: "Text", text: "Kino Radio" };
}
