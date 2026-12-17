// @ts-check
/// <reference path="./kino.d.ts" />
// Kino plugin: Kino Radio -- live radio stations from the open Radio Browser directory (apiVersion 35).
// Read it top to bottom:
//   0. storage (safeSet)   1. Radio Browser client (servers, failover)   2. texts   3. stations (filters, mapping)
//   4. catalog (search, home, browse, episodes, resolve)   5. channels   6. memory   7. queue (upNext)   8. screen
// Declared hosts: api.radio-browser.info and *.api.radio-browser.info (a wildcard does not cover its own bare domain).
// Skeleton: every export answers empty until its task fills it in.

const VERSION = "1.0.2"; // the manifest's version, sent in the User-Agent
const DISCOVERY = "https://all.api.radio-browser.info/json/servers";
const FALLBACK_SERVERS = ["de1.api.radio-browser.info", "fi1.api.radio-browser.info", "nl1.api.radio-browser.info"];
const HOST_OK = /^[a-z0-9-]+\.api\.radio-browser\.info$/;
const ATTEMPTS = 3;
const TIMEOUT_MS = 5000; // kino.fetch waits 15 s by default: three attempts must fit in one call (20 s)
const HOUR = 3600 * 1000;

// ---- 0. storage (safeSet) -------------------------------------------------------------------------------------

// The caches give way first when storage is full; favorites, history and the session never do.
const CACHE_KEYS = ["tags1", "srv1"];

// A write that never throws: a full or refused storage must not break a call that already has its answer.
function safeSet(key, value, ttlMs) {
  for (let i = 0; i <= CACHE_KEYS.length; i++) {
    try {
      if (ttlMs) kino.storage.set(key, value, { ttlMs });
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

function pickServer(tried, servers) {
  const left = servers.filter((h) => !tried.includes(h));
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
  let servers = null; // the list is downloaded at most once per call
  for (let i = 0; i < ATTEMPTS; i++) {
    if (!host) {
      servers = servers || (await serverList());
      host = pickServer(tried, servers);
    }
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

// The genres a station's tag can name. Radio Browser sorts tags alphabetically, so tags[0] is often a frequency, city or network.
const GENRE_LABELS = Object.fromEntries([
  ["news","Noticias","News"],["talk","Charla","Talk"],["sports","Deportes","Sports"],["salsa","Salsa","Salsa"],["vallenato","Vallenato","Vallenato"],["rock","Rock","Rock"],["pop","Pop","Pop"],["jazz","Jazz","Jazz"],["classical","Clásica","Classical"],["reggaeton","Reggaetón","Reggaeton"],["cumbia","Cumbia","Cumbia"],["merengue","Merengue","Merengue"],["bachata","Bachata","Bachata"],["tropical","Tropical","Tropical"],["latin","Latina","Latin"],["electronic","Electrónica","Electronic"],["hiphop","Hip hop","Hip hop"],["hip hop","Hip hop","Hip hop"],["oldies","Clásicos","Oldies"],["christian","Cristiana","Christian"],["folk","Folk","Folk"],["country","Country","Country"],["blues","Blues","Blues"],["reggae","Reggae","Reggae"],["rumba","Rumba","Rumba"],["ranchera","Ranchera","Ranchera"],["regional mexican","Regional mexicano","Regional Mexican"],["dance","Dance","Dance"],["house","House","House"],["techno","Techno","Techno"],["metal","Metal","Metal"],["punk","Punk","Punk"],["indie","Indie","Indie"],["alternative","Alternativa","Alternative"],["r&b","R&B","R&B"],["soul","Soul","Soul"],["funk","Funk","Funk"],["gospel","Góspel","Gospel"],["religion","Religiosa","Religion"],["culture","Cultura","Culture"],["world","Música del mundo","World"],["tango","Tango","Tango"],["bolero","Bolero","Bolero"],["mariachi","Mariachi","Mariachi"],["norte\u00f1a","Norteña","Norteña"],["banda","Banda","Banda"],["urbano","Urbano","Urban"],["latin pop","Pop latino","Latin pop"],["adult contemporary","Adulto contemporáneo","Adult contemporary"],["hits","Éxitos","Hits"],["top 40","Top 40","Top 40"],["variety","Variada","Variety"],["classic rock","Rock clásico","Classic rock"],["lounge","Lounge","Lounge"],["chillout","Chillout","Chillout"],["ambient","Ambiental","Ambient"],["kids","Infantil","Kids"],["education","Educativa","Education"],["public radio","Radio pública","Public radio"],
].map(([k, es, en]) => [k, { es, en }]));
const GENRES = new Set(Object.keys(GENRE_LABELS));
const isEs = () => String(kino.lang || "").toLowerCase().startsWith("es");

// A genre as the person reads it, in the language of the app; the query keeps the raw tag.
function genreLabel(tag) {
  const l = GENRE_LABELS[tag];
  return l ? l[isEs() ? "es" : "en"] : tag ? tag[0].toUpperCase() + tag.slice(1) : "";
}

// The first tag that is a known genre, or "". The known list is the only source of genres.
const pickGenre = (tags) => (tags || []).find((g) => GENRES.has(g)) || "";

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
    for (const g of new Set(s.tags)) if (GENRES.has(g)) count.set(g, (count.get(g) || 0) + 1);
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

let PLAY_KIND = "music"; // "live" makes the screen play stations as live channels (see the spec)
const setPlayKind = (k) => { PLAY_KIND = k === "live" ? "live" : "music"; }; // for the tests; production keeps "music"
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
  const g = pickGenre(station.tags);
  const genre = genreLabel(g);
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
  let found = await searchStations(text, { countrycode: countryOf(kino.config, kino.lang) });
  if (!found.length) found = await searchStations(text);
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

export { PLAY_KIND, setPlayKind, itemOf, favoriteStations, genreLabel, GENRE_LABELS, FALLBACK_TAGS };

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
    if (id && CAT_ID_OK.test(id)) cats.push({ id, title: genreLabel(tag) });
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
    const cc = station.countrycode || undefined;
    const tag = pickGenre(station.tags) || undefined;
    let similar = (await topStations({ countrycode: cc, tag, limit: 60 })).filter((x) => !skip.has(x.uuid));
    if (!similar.length && tag) similar = (await topStations({ countrycode: cc, limit: 60 })).filter((x) => !skip.has(x.uuid));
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

// ---- 8. screen (R1, the dial) ---------------------------------------------------------------------------------
// `screen()` only draws the state; everything that loads runs in `screenEvent`.
// State: { tab: "dial"|"explore"|"favs"|"search", cc, genre?, tags?, dial?, sel?, results?, error?, favRev?, pinRev? }.
// A station in the state is small: { uuid, name, logo?, tags: [genre]?, state?: place } (itemOf and upNext read the same shape).
const tw = (es, en, k = "text") => ({ [k]: es, [k + "En"]: en });
const SIZES = [16, 24, 32, 40, 48, 64, 80, 96, 120, 160, 200, 240, 320, 400, 480, 560, 640];
const snap = (n) => SIZES.find((x) => x >= n) || SIZES[SIZES.length - 1];
const dp = (v) => Math.min(400, Math.max(0, Math.round(Number(v)) || 0));
const SCREEN_TABS = ["dial", "explore", "favs", "search"];
const COUNTRY_CODES = ["CO", "MX", "AR", "ES", "CL", "PE", "VE", "EC", "US", "BR", "GT", "SV", "HN", "NI", "CR", "PA", "DO", "UY", "BO"]; // the manifest's `country` options
const DIAL_SIZE = 25;
const TOP_SIZE = 8;
const ID_OK = /^[A-Za-z0-9._~-]+$/;

function look(c) {
  const insets = c.insets && typeof c.insets === "object" ? c.insets : {};
  const caps = Array.isArray(c.caps) ? c.caps : [];
  const tv = c.device === "tv";
  return { tv, focus: tv && caps.includes("focusDetails"), immersive: caps.includes("immersive") && !tv, top: dp(insets.top) };
}

const slim = (s) => {
  const g = pickGenre(s.tags);
  const out = { uuid: s.uuid, name: String(s.name).slice(0, 80), tags: g ? [g.slice(0, 20)] : [] };
  const place = s.state || s.countrycode;
  if (place) out.state = String(place).slice(0, 40);
  if (typeof s.logo === "string" && s.logo.length <= 300) out.logo = s.logo;
  return out;
};
const genreOf = (s) => genreLabel(s.tags && s.tags[0]);
const subOf = (s) => [genreOf(s), s.state].filter(Boolean).join(" · ");
const initials = (name) => (String(name).match(/[\p{L}\p{N}]+/gu) || []).slice(0, 2).map((w) => w[0].toUpperCase()).join("");

// A logo draws only over https (an http one would drop the node); anything else leaves the initials.
function avatar(key, s, radius = 20) {
  const n = { type: "CircleAvatar", key, radius, labelText: s.name };
  if (typeof s.logo === "string" && /^https:\/\//i.test(s.logo)) n.image = s.logo;
  const ini = initials(s.name);
  if (ini) n.text = ini;
  else n.icon = "music";
  return n;
}

const BUSY = [{ show: "busy" }, { hide: "body" }];
const LOADED = [{ hide: "busy" }, { show: "body" }];
const press = (event, arg) => ({ ui: BUSY, event, ...(arg !== undefined ? { arg } : {}) });
const busyNode = () => ({ type: "Column", key: "busy", hidden: true, gap: 12, children: [
  { type: "Skeleton", key: "skBusy1", shape: "block", height: 120 },
  { type: "Skeleton", key: "skBusy2", shape: "line", lines: 2 },
  { type: "Skeleton", key: "skBusy3", shape: "line", lines: 2 },
] });
const skeletons = () => ({ type: "Column", key: "skeleton", gap: 12, children: [
  { type: "Skeleton", key: "skLive", shape: "block", height: 96 },
  { type: "Skeleton", key: "skDial", shape: "block", height: 160 },
  { type: "Skeleton", key: "skLine1", shape: "line", lines: 2 },
  { type: "Skeleton", key: "skLine2", shape: "line", lines: 2 },
] });

// ---- events ----
const SCREEN_CC_AUTO = () => countryOf({ get: () => "auto" }, kino.lang);
const ccOf = (state) => (state && typeof state.cc === "string" && state.cc ? state.cc : countryOf(kino.config, kino.lang));

async function loadDial(cc, genre, tags) {
  const list = (await topStations({ countrycode: cc, tag: genre || undefined, limit: DIAL_SIZE })).slice(0, DIAL_SIZE).map(slim);
  let genres = tags;
  if (!genres) {
    try {
      genres = await countryTags(cc);
    } catch {
      genres = FALLBACK_TAGS;
    }
  }
  return { cc, genre: genre || "", tags: genres, dial: list, sel: 0, results: null, explore: null, error: false };
}

async function openDial(state, cc, genre) {
  try {
    return { state: { tab: state.tab || "dial", ...(await loadDial(cc, genre, genre ? state.tags : undefined)) } };
  } catch (e) {
    kino.log("dial failed: " + (e && e.message));
    return { state: { tab: state.tab || "dial", cc, dial: null, error: true } };
  }
}

// Explorar: pages of 50 (offset in the state), deduped, at most EXPLORE_MAX held so the state stays small.
const EXPLORE_PAGE = 50;
const EXPLORE_MAX = 120; // rows drawn stay under Kino's 600-node screen limit
const EXPLORE_BYTES = 24000;
async function loadExplore(cc, genre, prev) {
  const offset = prev ? prev.offset : 0;
  const page = (await topStations({ countrycode: cc, tag: genre || undefined, limit: EXPLORE_PAGE, offset })).map(slim);
  const seen = new Set(prev ? prev.list.map((s) => s.uuid) : []);
  const list = [...(prev ? prev.list : []), ...page.filter((s) => !seen.has(s.uuid) && seen.add(s.uuid))].slice(0, EXPLORE_MAX);
  // The whole state must stay under Kino's 64 KB: the held list stops growing at EXPLORE_BYTES (worst case 300-char logos).
  let full = false;
  while (list.length > 1 && JSON.stringify(list).length > EXPLORE_BYTES) {
    list.pop();
    full = true;
  }
  return { genre: genre || "", list, offset: offset + EXPLORE_PAGE, more: !full && page.length > 0 && offset + EXPLORE_PAGE < EXPLORE_MAX };
}
async function openExplore(state, genre, prev) {
  try {
    return { state: { tab: "explore", explore: await loadExplore(ccOf(state), genre, prev) } };
  } catch (e) {
    kino.log("explore failed: " + (e && e.message));
    return { state: { tab: "explore", explore: { genre: genre || "", list: prev ? prev.list : [], offset: prev ? prev.offset : 0, more: false, error: true } } };
  }
}

const typedText = (e) => String(e.value || e.arg || (e.state && e.state.inputs && e.state.inputs.q) || "").replace(/\s+/g, " ").trim().slice(0, 200);

function listOfName(state, name) {
  if (name === "dial" || name === "top") return Array.isArray(state.dial) ? state.dial : [];
  if (name === "explore") return state.explore && Array.isArray(state.explore.list) ? state.explore.list : [];
  if (name === "results") return state.results && Array.isArray(state.results.list) ? state.results.list : [];
  if (name === "favs") return favList();
  if (name === "live") {
    const s = historyList()[0] || (Array.isArray(state.dial) ? state.dial[0] : null);
    return s ? [s] : [];
  }
  return [];
}

const stationIn = (state, uuid) => [...(state.dial || []), ...((state.explore && state.explore.list) || []), ...((state.results && state.results.list) || []), ...favList()].find((s) => s && s.uuid === uuid) || null;

// A list from station i on: the saved session `upNext` reads when the queue runs out, and the station itself.
function playFrom(list, i) {
  const s = list[i];
  if (!s) return null;
  startSession({ kind: "list", uuids: [s.uuid], pending: list.slice(i + 1, i + 1 + PENDING_MAX), at: Date.now() });
  const it = itemOf(s, PLAY_KIND);
  return { go: { play: { ref: it.ref, kind: PLAY_KIND, ...(ID_OK.test(s.uuid) ? { id: s.uuid } : {}), title: s.name } } };
}

const BUSY_EVENTS = ["open", "retry", "tab", "genre", "country", "search", "more"];

// The events that do network work: whatever they answer (even nothing) hides the skeleton their press showed.
export async function screenEvent(ev) {
  const name = ev && ev.name;
  if (!BUSY_EVENTS.includes(name)) return handleEvent(ev);
  let r = null;
  try {
    r = await handleEvent(ev);
  } catch (err) {
    kino.log(`${name} failed: ${err && err.message}`);
  }
  return { ...(r || {}), ui: LOADED };
}

async function runSearch(state, text) {
  try {
    let list = (await searchStations(text, { countrycode: ccOf(state) })).slice(0, DIAL_SIZE).map(slim);
    const world = !list.length;
    if (world) list = (await searchStations(text)).slice(0, DIAL_SIZE).map(slim);
    return { state: { tab: "search", results: { q: text, list, ...(world && list.length ? { world: true } : {}) } } };
  } catch (err) {
    kino.log("search failed: " + (err && err.message));
    return { state: { tab: "search", results: { q: text, list: [], failed: true } } };
  }
}

async function handleEvent(ev) {
  const e = ev && typeof ev === "object" ? ev : {};
  const state = e.state && typeof e.state === "object" ? e.state : {};
  switch (e.name) {
    case "open":
    case "retry":
      if (state.tab === "search" && state.results && state.results.q) return runSearch(state, state.results.q);
      if (state.tab === "explore" && state.explore && state.explore.error) return openExplore(state, state.explore.genre, state.explore.list.length ? state.explore : null);
      return openDial(state, ccOf(state), state.error ? "" : state.genre);
    case "tab": {
      const id = e.arg || e.value;
      if (!SCREEN_TABS.includes(id)) return null;
      return id === "explore" && !state.explore ? openExplore(state, "") : { state: { tab: id } };
    }
    case "more": {
      const ex = state.explore;
      return ex && ex.more ? openExplore(state, ex.genre, ex) : null;
    }
    case "dial": {
      const n = Array.isArray(state.dial) ? state.dial.length : 0;
      const v = Math.round(Number(e.value !== undefined ? e.value : e.arg));
      return n && Number.isFinite(v) ? { state: { sel: Math.min(n - 1, Math.max(0, v)) } } : null;
    }
    case "listen": {
      const list = listOfName(state, "dial");
      return playFrom(list, Math.min(list.length - 1, Math.max(0, Number(state.sel) || 0)));
    }
    case "play": {
      const [name, i] = String(e.arg || "").split(":");
      return playFrom(listOfName(state, name), parseInt(i, 10) || 0);
    }
    case "genre": {
      const g = String(e.arg || e.value || "");
      if (state.tab === "explore") return openExplore(state, g === "all" ? "" : g);
      return openDial(state, ccOf(state), g === "all" ? "" : g);
    }
    case "country": {
      const cc = String(e.arg || "");
      if (!cc || /^more\d*$/.test(cc)) {
        // A menu keeps 8 items: page 0 is Automático + 6 + "more"; each next page is 7 + "more" (arg more1, more2...).
        const one = (c) => ({ label: COUNTRY_NAMES.es[c], labelEn: COUNTRY_NAMES.en[c], icon: "language", onTap: { event: "country", arg: c } });
        const more = (n) => ({ ...tw("Más países…", "More countries…", "label"), icon: "expand_more", onTap: { event: "country", arg: "more" + n } });
        const n = cc ? Number(cc.slice(4)) || 0 : -1; // -1: the first page
        const rest = COUNTRY_CODES.slice(6);
        const items = n < 0
          ? [{ ...tw("Automático", "Automatic", "label"), icon: "language", onTap: { event: "country", arg: "auto" } }, ...COUNTRY_CODES.slice(0, 6).map(one), more(0)]
          : [...rest.slice(n * 7, n * 7 + 7).map(one), ...(rest.length > n * 7 + 7 ? [more(n + 1)] : [])];
        if (!items.length) return null;
        return { menu: { title: "País", titleEn: "Country", items } };
      }
      if (cc !== "auto" && !COUNTRY_CODES.includes(cc)) return null;
      const real = cc === "auto" ? SCREEN_CC_AUTO() : cc;
      const r = await openDial({ ...state, tab: state.tab }, real, "");
      if (state.tab === "explore") r.state = { ...r.state, ...(await openExplore({ cc: real }, "")).state };
      return { ...r, config: { country: cc } };
    }
    case "search": {
      const text = typedText(e);
      return text ? runSearch(state, text) : null;
    }
    case "fav":
    case "unfav": {
      const s = stationIn(state, String(e.arg || ""));
      if (e.name === "fav" && s) favAdd(s);
      else if (e.name === "unfav") favRemove(String(e.arg || ""));
      else return null;
      return { state: { favRev: (Number(state.favRev) || 0) + 1 }, toast: e.name === "fav" ? tw("Guardada en favoritas", "Saved to favorites") : tw("Quitada de favoritas", "Removed from favorites") };
    }
    case "pinYes":
    case "pinNo":
      setPinAsked();
      return e.name === "pinYes" ? { state: { pinRev: 1 }, go: { addShortcut: true } } : { state: { pinRev: 1 } };
    default:
      return null;
  }
}

// ---- drawing ----
const heading = (key, es, en) => ({ type: "Text", key, style: "h5", bold: true, ...tw(es, en) });

// flat on purpose (a Column, no Card): Kino's node depth is limited
const pinInvite = () => ({ type: "Column", key: "pin", background: "surfaceVariant", radius: "large", padding: 16, gap: 12, children: [
  { type: "Row", key: "pin-r", crossAxisAlignment: "center", gap: 12, children: [
    { type: "CircleAvatar", key: "pin-av", icon: "music", radius: 20, labelText: "Kino Radio" },
    { type: "Text", key: "pin-h", style: "p", bold: true, flex: 1, ...tw("Agrega Kino Radio a tu pantalla de inicio", "Add Kino Radio to your home screen") },
  ] },
  { type: "Text", key: "pin-s", style: "caption", color: "muted", ...tw("Ábrela de un toque, sin buscarla en Kino.", "Open it with one tap, without looking for it in Kino.") },
  { type: "Row", key: "pin-b", fill: true, justify: "end", gap: 8, children: [
    { type: "TextButton", key: "pin-no", ...tw("Ahora no", "Not now", "labelText"), onPressed: { event: "pinNo" } },
    { type: "ElevatedButton", key: "pin-yes", icon: "add", ...tw("Agregar", "Add", "labelText"), onPressed: { event: "pinYes" } },
  ] },
] });

const retryCard = (searching) => ({ type: "Column", key: "failed", gap: 12, crossAxisAlignment: "center", padding: 16, children: [
  { type: "errorState", key: "failedState", icon: "warning", ...(searching ? tw("No pudimos buscar", "We couldn't search", "title") : tw("No pudimos cargar las emisoras", "We couldn't load the stations", "title")), ...tw("Revisa tu conexión e inténtalo otra vez.", "Check your connection and try again.") },
  { type: "ElevatedButton", key: "failedRetry", icon: "refresh", ...tw("Reintentar", "Try again", "labelText"), onPressed: press("retry") },
] });

// A friendly empty state that offers another country (and, inside a genre, all genres).
const emptyCard = (genre) => ({ type: "Column", key: "empty", gap: 12, crossAxisAlignment: "center", padding: 16, children: [
  { type: "emptyState", key: "emptyState", icon: "search", ...tw("No hay emisoras por aquí", "No stations here", "title"), ...tw("Prueba con otro país o con otro género.", "Try another country or another genre.") },
  { type: "Row", key: "emptyBtns", gap: 8, justify: "center", children: [
    { type: "ElevatedButton", key: "emptyCountry", icon: "language", ...tw("Cambiar país", "Change country", "labelText"), onPressed: press("country") },
    ...(genre ? [{ type: "Button", key: "emptyAll", variant: "secondary", ...tw("Todos los géneros", "All genres", "labelText"), onPressed: press("genre", "all") }] : []),
  ] },
] });

const favButton = (key, s) => (isFav(s.uuid)
  ? { type: "IconButton", key, icon: "check", ...tw("Quitar de favoritas", "Remove from favorites", "labelText"), onPressed: { event: "unfav", arg: s.uuid } }
  : { type: "IconButton", key, icon: "heart", ...tw("Guardar en favoritas", "Save to favorites", "labelText"), onPressed: { event: "fav", arg: s.uuid } });

// On a TV the stations are Kino title cards in rows of 6 (the D-pad walks them); a long press saves or removes one.
function stationCards(prefix, list, listName, L) {
  const rows = [];
  for (let r = 0; r < list.length; r += 6) {
    rows.push({ type: "SingleChildScrollView", key: `${prefix}-rail-${r / 6}`, direction: "horizontal", gap: 16, children: list.slice(r, r + 6).map((s, j) => {
      const i = r + j;
      const item = { ...itemOf(s, PLAY_KIND), id: ID_OK.test(s.uuid) ? s.uuid : `st${i}` };
      if (!/^https:\/\//i.test(String(item.poster || ""))) delete item.poster;
      return { type: "titleCard", key: `${prefix}-card-${i}`, size: "medium", item, onTap: { event: "play", arg: `${listName}:${i}` }, onLongPress: { event: isFav(s.uuid) ? "unfav" : "fav", arg: s.uuid },
        ...(L.focus ? { focusData: { ...tw(s.name, s.name, "title"), ...tw(subOf(s), subOf(s), "subtitle") } } : {}) };
    }) });
  }
  return rows;
}

function stationRows(prefix, list, listName, L = {}) {
  if (L.tv) return stationCards(prefix, list, listName, L);
  return list.map((s, i) => ({ type: "Row", key: `${prefix}-${i}`, crossAxisAlignment: "center", children: [
    { type: "ListTile", key: `${prefix}-tile-${i}`, flex: 1, title: s.name, subtitle: subOf(s) || undefined, leading: avatar(`${prefix}-av-${i}`, s), onTap: { event: "play", arg: `${listName}:${i}` } },
    favButton(`${prefix}-fav-${i}`, s),
  ] }));
}

const genreChips = (state, genre = state.genre) => ({ type: "Chips", key: "genre", value: genre || "all", onChanged: press("genre"), options: [
  { value: "all", label: "Todas", labelEn: "All" },
  ...(state.tags || []).map((g) => ({ value: g, label: GENRE_LABELS[g] ? GENRE_LABELS[g].es : genreLabel(g), labelEn: GENRE_LABELS[g] ? GENRE_LABELS[g].en : genreLabel(g) })),
] });

function liveCard(state) {
  const h = historyList()[0];
  const s = h ? slim(h) : state.dial && state.dial[0];
  if (!s) return null;
  return { type: "Row", key: "live", gap: 12, crossAxisAlignment: "center", padding: 16, radius: "large", background: "primaryContainer", children: [
    avatar("live-av", s, 28),
    { type: "Column", key: "live-text", flex: 1, gap: 4, children: [
      { type: "Text", key: "live-tag", style: "label", bold: true, ...tw("EN VIVO", "LIVE") },
      { type: "Text", key: "live-name", style: "h5", bold: true, maxLines: 1, text: s.name },
      ...(subOf(s) ? [{ type: "Text", key: "live-sub", style: "caption", maxLines: 1, text: subOf(s) }] : []),
    ] },
    { type: "IconButton", key: "live-play", icon: "play", ...tw("Escuchar", "Listen", "labelText"), onPressed: { event: "play", arg: "live:0" } },
  ] };
}

// The dial: a Slider over the index of the highlighted station, with that station and its neighbours above.
function dialCard(state) {
  const list = state.dial;
  const sel = Math.min(list.length - 1, Math.max(0, Number(state.sel) || 0));
  const cur = list[sel];
  return { type: "Column", key: "dial", gap: 8, padding: 16, radius: "large", background: "surfaceVariant", crossAxisAlignment: "stretch", children: [
    ...(sel > 0 ? [{ type: "Text", key: "dial-prev", style: "caption", color: "muted", maxLines: 1, text: "‹ " + list[sel - 1].name }] : []),
    { type: "Row", key: "dial-cur", gap: 12, crossAxisAlignment: "center", children: [
      avatar("dial-av", cur, 28),
      { type: "Column", key: "dial-cur-t", flex: 1, gap: 4, children: [
        { type: "Text", key: "dial-name", style: "h4", bold: true, maxLines: 1, text: cur.name },
        ...(subOf(cur) ? [{ type: "Text", key: "dial-sub", style: "caption", color: "muted", maxLines: 1, text: subOf(cur) }] : []),
      ] },
      favButton("dial-fav", cur),
    ] },
    ...(sel < list.length - 1 ? [{ type: "Text", key: "dial-next", style: "caption", color: "muted", maxLines: 1, text: list[sel + 1].name + " ›" }] : []),
    ...(list.length > 1 ? [{ type: "Slider", key: "dialSlider", min: 0, max: list.length - 1, step: 1, value: sel, onChanged: "dial" }] : []),
    { type: "Text", key: "dial-hint", style: "caption", color: "muted", ...tw("Desliza el dial para cambiar de emisora", "Slide the dial to change station") },
    { type: "ElevatedButton", key: "dial-listen", icon: "play", ...tw("Escuchar", "Listen", "labelText"), onPressed: "listen" },
  ] };
}

function dialBody(state, L) {
  if (state.error) return [retryCard()];
  if (!Array.isArray(state.dial)) return [skeletons()];
  if (!state.dial.length) return [genreChipsIf(state), emptyCard(state.genre)].filter(Boolean);
  return [
    ...(!L.tv && !pinAsked() ? [pinInvite()] : []),
    liveCard(state),
    dialCard(state),
    genreChips(state),
    { type: "Row", key: "topHead", crossAxisAlignment: "center", children: [
      { ...heading("topTitle", "Las más escuchadas", "Most listened"), flex: 1 },
      { type: "TextButton", key: "topAll", ...tw("Ver todas", "See all", "labelText"), onPressed: press("tab", "explore") },
    ] },
    ...stationRows("top", state.dial.slice(0, TOP_SIZE), "dial", L),
  ].filter(Boolean);
}
const genreChipsIf = (state) => (state.genre ? genreChips(state) : null);

function exploreBody(state, L) {
  const ex = state.explore;
  const title = heading("exploreTitle", "Explorar", "Explore");
  if (!ex) return [title, skeletons()];
  const chips = genreChips(state, ex.genre);
  if (ex.error && !ex.list.length) return [title, chips, retryCard()];
  return [
    title, chips,
    ...(ex.list.length ? stationRows("ex", ex.list, "explore", L) : [emptyCard(ex.genre)]),
    ...(ex.error ? [retryCard()] : []),
    ...(ex.more ? [{ type: "Button", key: "exMore", variant: "secondary", icon: "expand_more", ...tw("Cargar más", "Load more", "labelText"), onPressed: press("more") }] : []),
  ];
}

function favsBody(L) {
  const list = favList();
  const title = heading("favsTitle", "Favoritas", "Favorites");
  if (!list.length) return [title, { type: "emptyState", key: "favsEmpty", icon: "heart", ...tw("Aún no tienes favoritas", "No favorites yet", "title"), ...tw("Toca el corazón de una emisora para guardarla.", "Tap a station's heart to save it.") }];
  const shown = list.slice(0, EXPLORE_MAX);
  return [title, ...stationRows("fav", shown, "favs", L),
    ...(list.length > shown.length ? [{ type: "Text", key: "favsMore", style: "caption", color: "muted", ...tw(`y ${list.length - shown.length} más`, `and ${list.length - shown.length} more`) }] : [])];
}

function searchBody(state, L) {
  const r = state.results;
  const out = [
    heading("searchTitle", "Buscar", "Search"),
    { type: "TextField", key: "q", kind: "search", maxLength: 200, ...tw("Nombre de la emisora", "Station name", "hintText"), onSubmitted: press("search") },
  ];
  if (!r) return out;
  if (r.failed) return [...out, retryCard(true)];
  if (!r.list.length) return [...out, { type: "emptyState", key: "noResults", icon: "search", ...tw("Sin resultados", "No results", "title"), ...tw("Prueba con otro nombre.", "Try another name.") }];
  return [...out,
    ...(r.world ? [{ type: "Text", key: "worldNote", style: "caption", color: "muted", ...tw("No hay en tu país; estas son de todo el mundo.", "None in your country; these are from around the world.") }] : []),
    ...stationRows("res", r.list, "results", L)];
}

const NAV = [
  { key: "dial", icon: "tune", ...tw("Dial", "Dial", "label") },
  { key: "explore", icon: "list", ...tw("Explorar", "Explore", "label") },
  { key: "favs", icon: "heart", ...tw("Favoritas", "Favorites", "label") },
  { key: "search", icon: "search", ...tw("Buscar", "Search", "label") },
];

export async function screen(c) {
  const ctx = c && typeof c === "object" ? c : {};
  const state = ctx.state && typeof ctx.state === "object" ? ctx.state : {};
  const L = look(ctx);
  const tab = SCREEN_TABS.includes(state.tab) ? state.tab : "dial";
  const cc = ccOf(state);
  const header = [
    { type: "Text", key: "title", style: "h3", bold: true, text: "Kino Radio" },
    { type: "Row", key: "countryRow", children: [
      { type: "TextButton", key: "country", icon: "language", labelText: countryName(cc), labelTextEn: countryName(cc), onPressed: press("country") },
    ] },
  ];
  const body = tab === "dial" ? dialBody(state, L) : tab === "explore" ? exploreBody(state, L) : tab === "favs" ? favsBody(L) : searchBody(state, L);
  const pad = L.tv ? 48 : 16;
  // Hidden until a press that loads shows it at once (BUSY); every answer of those events hides it again (LOADED).
  const bodyBox = [busyNode(), { type: "Column", key: "body", gap: 12, crossAxisAlignment: "stretch", children: body }];
  const page = { type: "SingleChildScrollView", key: "page", ...(L.tv ? { flex: 1 } : {}), children: [
    { type: "Column", key: "pageBody", gap: 12, crossAxisAlignment: "stretch", padding: { top: L.immersive ? 0 : 8, bottom: 16, start: pad, end: pad }, children: [
      ...(L.immersive ? [{ type: "Spacer", key: "topGap", h: snap(L.top + 8) }] : []),
      ...(tab === "dial" || tab === "explore" ? (tab === "dial" ? header : header.slice(1)) : []),
      ...bodyBox,
    ] },
  ] };
  // The TV: the sections are tabs on top (the D-pad walks them); nothing in the close corner, no bottom bar.
  if (L.tv) return {
    type: "Scaffold",
    body: { type: "Column", key: "tvPage", crossAxisAlignment: "stretch", children: [
      { type: "Row", key: "tvNav", gap: 8, crossAxisAlignment: "center", padding: { top: 8, bottom: 0, start: 48, end: 48 }, children: [
        { type: "Text", key: "tvName", style: "h4", maxLines: 1, text: "Kino Radio" },
        { type: "TabBar", key: "tvTabs", flex: 1, divider: false, value: tab, onChanged: press("tab"), tabs: NAV.map((n) => ({ value: n.key, label: n.label, labelEn: n.labelEn })) },
      ] },
      ...(L.focus ? [{ type: "Column", key: "tvFocus", padding: { top: 0, bottom: 0, start: 48, end: 48 }, children: [
        { type: "Text", key: "focusTitle", style: "h3", bold: true, maxLines: 1, focusSlot: "title", text: "Kino Radio" },
        { type: "Text", key: "focusSub", color: "muted", maxLines: 1, focusSlot: "subtitle", ...tw("Radios del mundo, en vivo", "Live radio from around the world") },
      ] }] : []),
      page,
    ] },
  };
  return {
    type: "Scaffold",
    ...(L.immersive ? { immersive: true } : { appBar: {
      type: "AppBar", mergeWithKinoBar: true, dense: true, divider: false,
      leading: { type: "IconButton", key: "close", icon: "close", ...tw("Cerrar", "Close", "labelText"), onPressed: { go: { close: true } } },
      ...tw("Kino Radio", "Kino Radio", "title"),
    } }),
    body: page,
    bottomNavigationBar: { type: "NavigationBar", key: "nav", items: NAV, value: tab, onChanged: press("tab") },
  };
}
