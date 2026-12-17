# Kino Radio, a Kino plugin

Live radio from all over the world for [Kino](https://github.com/kinotvapp/kino-light): thousands of free stations by
country and genre, from [Radio Browser](https://www.radio-browser.info), an open community database of internet radio
(version 1.0.2, SDK `apiVersion` 35). One manifest, one JavaScript file, no build step. Kino Radio plays each station's
**own stream**: it never proxies, re-broadcasts, caches or records audio.

## What it follows from Radio Browser

| Rule | How |
| --- | --- |
| Server list and failover | Servers are found at `https://all.api.radio-browser.info/json/servers` (a plugin cannot query DNS, the official way). Repeated names (one entry per IP) are dropped. If that fails, a fixed list of mirrors (`de1`, `fi1`, `nl1`) is used. The chosen server is saved (`srv1`) and another is tried, up to 3 attempts, when it fails. |
| User-Agent | Every request sends its own: `KinoRadio/<version>`. |
| Click counting | Playing a station calls `GET /json/url/{stationuuid}`, which counts the click and answers the stream's current address. |
| No dead stations | `hidebroken=true`, and stations whose last check failed are dropped. |
| No SomaFM | Its terms forbid third-party clients, so it is not included. |

## Permission

One red permission at install: `"streamHosts": "any"`. Every station streams from its own server, so Kino must be
allowed to open any public host. That single flag covers the music player and the live channels, over `http` and `https`.
`hosts` itself is only `api.radio-browser.info` and `*.api.radio-browser.info`.

## What it does

| Capability / export | How |
| --- | --- |
| `screen` | Its own immersive screen (below). |
| `search`, `home`, `browse`, `episodes`, `resolve` | Stations by name for Kino's search; Home rows of the most listened stations of the person's country; "Ver más" pages of 50. `episodes` answers for every station (one entry). `resolve` returns the stream with its MIME type (`audio/mpeg`, `audio/aac`, HLS...). |
| `channels` | The stations also appear in Kino's **En vivo** tab as live channels, by genre, with search. |
| `queue` | `upNext` keeps playing when the queue ends: the next station of the list, then similar stations (same genre, same country) when the `autoplay` setting is on. `playerEvent` records what played. |

### The screen

- **El dial**: the station playing or the last one, a dial that sweeps the country's most listened stations, genre chips
  and the "Las más escuchadas" list.
- **Explorar**: browse by genre, 50 at a time, up to about 200 stations.
- **Favoritas**: the stations you saved.
- **Buscar**: by name, in your country first and then worldwide.
- On a phone, a card invites you once to add Kino Radio to the Android home screen (`go.addShortcut`; "Agregar" or "Ahora no", never on TV).
- On TV the tabs go on top.

## Settings

| Setting | What it does |
| --- | --- |
| País (`country`) | Automatic (the country of Kino's language) or one of CO, MX, AR, ES, CL, PE, VE, EC, US, BR, GT, SV, HN, NI, CR, PA, DO, UY, BO. |
| Seguir con emisoras parecidas (`autoplay`) | On by default. Off: `upNext` stops at the end of the list. |

## Storage

`kino.storage` keys: `pin1` (the home-screen invitation was answered), `srv1` (the Radio Browser server in use),
`fav1` (favorite stations, at most 200), `hist1` (last 20 stations played), `sess1` (the playback session `upNext`
follows) and `tags1` (genres of a country, cached 24 h).

## `PLAY_KIND`

`PLAY_KIND` in `plugin.js` is `"music"`: a station opens in Kino's music player (logo, notification controls, sound with
the screen off). An endless stream in that player has **not been verified on a device yet**. If it misbehaves, set
`PLAY_KIND = "live"` and stations play as live channels instead (refs `live:<uuid>`). Nothing else changes.

## What it does not do

| Not here | Why |
| --- | --- |
| Recording or downloading | A third party's stream; not allowed. |
| "Now playing" song titles | Radio Browser does not give them and a plugin cannot read ICY metadata. |
| ClaudIA / AI | Out of scope for 1.0.0. |
| Home widget, player slot button, podcasts | Left for later. |
| SomaFM, stations with login, token or geoblocks | See above. |

## Develop and test

Kino's kit is the `sdk/` folder.

```
node --test test/*.test.mjs                       # behaviour with a fake Radio Browser
node sdk/validate.mjs .                           # the manifest, as Kino checks it
node sdk/run.mjs . screenEvent open               # one call against the real Radio Browser
node sdk/run.mjs . screenEvent search "" '"caracol"' --trigger submit
node sdk/run.mjs . resolve st:<station uuid>
node test/make-icon.mjs                           # regenerates icon.png
```

## Install

In Kino, Ajustes > Plugins, type `kinotvapp/kino-plugin-radio` (once the repository is published).

## License and credits

The code is MIT (see `LICENSE`). Station data comes from [Radio Browser](https://www.radio-browser.info), run by
volunteers; the streams and logos belong to each station.
