# Kino Radio — plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.
> En este usuario, Kino se ejecuta con el skill `orquestar`: el líder reparte, el `Implementador` escribe y el líder revisa.

**Goal:** construir el plugin Kino Radio 1.0.0, con emisoras de Radio Browser, una pantalla R1 «El dial», reproducción como
música y además canales en En vivo.

**Architecture:** un solo `plugin.js` sin paso de build, con secciones numeradas, igual que Archive Music
(`C:\dev\kino-plugin-archive-audio`), de donde se copian el kit (`sdk/`, `kino.d.ts`, `contract.json`), el arnés de pruebas
y los patrones de memoria, cola y pantalla. Para `channels` el modelo es Online Radio Box
(`C:\dev\kino-plugin-onlineradiobox\src\live.js`). Las secciones de `plugin.js`:

1. cliente de Radio Browser
2. textos
3. modelo de emisora
4. catálogo (search, home, browse, episodes, resolve)
5. canales
6. memoria
7. cola
8. pantalla

**Tech Stack:** el JavaScript del motor de Kino (sin APIs de Node, sin `setTimeout`) y el kit `sdk/` de apiVersion 39.
Las pruebas corren con `node --test test/*.test.mjs`.

**Spec:** `docs/superpowers/specs/2026-12-17-kino-radio-design.md`. El mockup es el artboard «R1 · El dial» de
https://claude.ai/artifact/UkxZX3mZeFyRg18WW3o3Qv. Su HTML local está en
`C:\Users\User\AppData\Local\Temp\claude\c237366b8a8ea80b\4adff415-9567-4b0b-bce0-e5d52f27d3e5\scratchpad\aa\project\RadioDial.dc.html`.

## Global Constraints

- **Manifiesto:**
  - `id: "kino-radio"`, `name: "Kino Radio"`, `version: "1.0.0"`, `apiVersion: 35`, `categories: ["radio"]`.
  - `hosts: ["api.radio-browser.info", "*.api.radio-browser.info"]`.
  - `streamHosts: "any"`. **No** se usa `liveStreamHosts`, porque `streamHosts` cubre los canales.
  - `capabilities: ["search","home","browse","episodes","resolve","channels","screen","queue"]`. **Sin** `download`.
  - `screen: { label: "Kino Radio", icon: <de la tabla de ui.md>, menuOpens: "screen", opensFrom: ["menu","settings"], settingsButton: { label: "Abrir Kino Radio", labelEn: "Open Kino Radio" } }`.
  - `theme`: `background` `#0D1020`, `surface` `#151A30`, `accent` `#FF7A1A`, `onAccent` `#2A1300`, `highlight` `#F4EEE4`.
  - Ajustes: `country` (un `select` cuyo default es `auto`) y `autoplay` (un `toggle` cuyo default es true, «Al terminar la lista, seguir con emisoras parecidas» / "When the list ends, keep playing similar stations").
- **Radio Browser:**
  - Cada petición lleva `User-Agent: KinoRadio/<versión>`.
  - Los servidores salen de `https://all.api.radio-browser.info/json/servers`, quitando los nombres repetidos. Si eso
    falla, se usan `de1`, `fi1` y `nl1` `.api.radio-browser.info`. El servidor elegido se guarda en `srv1` y, si falla, se
    prueba el siguiente.
  - Siempre `hidebroken=true`, y se descartan las emisoras con `lastcheckok` en 0 y las de SomaFM (`url`, `url_resolved`
    o `homepage` que contengan `somafm.com`).
  - `resolve` cuenta el clic con `/json/url/{uuid}`.
- **Identidad:** el `uuid` de la emisora. Una emisora suena como `ref: "st:<uuid>"` (`kind: "music"`) desde la pantalla y
  como `ref: "live:<uuid>"` en `channels`.
  - La constante `PLAY_KIND = "music"` hace que la pantalla use `"live"` si se cambia (decisión del spec). Las pruebas
    cubren los dos valores.
- **Prohibido:** proxy, re-emisión, caché de audio y saltarse tokens, geobloqueo o login.
- **Claves de `kino.storage`:** `pin1`, `srv1`, `fav1` (máximo 200), `hist1` (máximo 20), `sess1`, `ctry1` (1 h) y `tags1` (24 h).
  Las escrituras pasan por `safeSet`, que nunca lanza.
- **Límites de Kino:**
  - Sin `setTimeout`.
  - Hasta 6 fetch a la vez y 60 por llamada, y 20 s por llamada.
  - El `state` no pasa de 64 KB.
  - Las escrituras de cola solo ocurren dentro de un toque.
- **Textos** en español e inglés. Las frases de error no nombran dominios.
- **Commits** como kinotvapp en la rama `main` local, staging explícito, sin `Co-Authored-By` y sin push.
  - El repo de GitHub y la firma son del cierre y los pide el usuario.

## Review Focus

1. **El servidor de Radio Browser elegido está caído o tarda:** se espera que se pruebe otro y que la pantalla muestre los
   datos o «Reintentar», nunca que se quede colgada. La prueba va en la Task 2.
2. **Una emisora sin logo, con logo `http` o con logo roto:** se espera un avatar con iniciales y ningún nodo descartado.
   La prueba va en la Task 6.
3. **Un stream `.m3u8` (`hls` en 1) o AAC+:** se espera el `mime` correcto en `resolve`. La prueba va en la Task 3.
4. **Un país sin emisoras o un género vacío:** se espera un estado vacío amable con la opción de cambiar el país. La prueba
   va en la Task 6.
5. **El permiso de cola apagado o una ref ajena a la sesión:** se espera que la emisora suene y que nada falle o reviva una
   lista vieja. La prueba va en la Task 5.

---

### Task 1: esqueleto del repo y manifiesto

**Files:**
- Create:
  - `kino-plugin.json`, `plugin.js` (mínimo), `.gitignore`, `LICENSE` (MIT, kinotvapp)
  - `test/harness.mjs`, `test/manifest.test.mjs`
- Copy from `C:\dev\kino-plugin-archive-audio`: `sdk/`, `kino.d.ts`, `contract.json`

**Interfaces:**
- Produces:
  - el manifiesto de Global Constraints;
  - `test/harness.mjs` con `fakeRadio({ stations, tags, countries, servers, fail })` (un fetch falso de Radio Browser) y
    `plugin({ config, lang, fetchImpl, protocol?, queueRevoked? })`, con la misma forma que en Archive Music.

- [ ] **Step 1:** escribir la prueba `manifest.test.mjs`: la valida `validateManifest`, y los campos son los de Global Constraints.
- [ ] **Step 2:** FAIL.
- [ ] **Step 3:** crear el manifiesto y un `plugin.js` con lo mínimo para que `node sdk/validate.mjs .` acepte el plugin
  (exports vacíos que devuelven `[]` y un `screen()` con un `Text`).
- [ ] **Step 4:** PASS; `node sdk/validate.mjs .` dice «Kino would accept this plugin».
- [ ] **Step 5:** commit `feat: esqueleto de Kino Radio (manifiesto, kit, arnés)`.

### Task 2: cliente de Radio Browser y modelo de emisora

**Files:**
- Modify: `plugin.js` (secciones 1-3)
- Test: `test/client.test.mjs`

**Interfaces:**
- Produces:
  - `async api(path, params) → any`: elige el servidor, manda el User-Agent y cambia de servidor si falla. Lanza
    `unavailable` con frase amable si fallan todos.
  - `Station = { uuid, name, logo?, tags: string[], countrycode, state?, codec?, bitrate?, hls: boolean, votes, clicks }`.
  - `stationOf(raw) → Station | null`: devuelve null si la emisora está rota, es de SomaFM o le falta uuid o nombre.
  - `async topStations({ countrycode, tag?, limit, offset }) → Station[]`, ordenada por `clickcount` descendente.
  - `async searchStations(text, { countrycode? }) → Station[]`.
  - `async countryTags(countrycode) → string[]`, con caché `tags1` y la lista de respaldo del spec.
  - `countryOf(config, lang) → "CO"…`: `auto` lee la región de `kino.lang` (es-CO → CO) y usa `US` si no la hay.

- [ ] **Step 1: pruebas.**
  - Los servidores repetidos se quitan.
  - Si el servidor guardado falla, se cambia al siguiente.
  - Si fallan todos, se lanza `unavailable` y el mensaje no nombra un dominio.
  - Se filtran las emisoras rotas y las de SomaFM.
  - `tags` se parte por comas y se limpia.
  - Se manda el User-Agent.
  - `countryOf` con `es-CO`, `en` y `auto`.
- [ ] **Step 2:** FAIL.
- [ ] **Step 3:** implementar, verificando los campos contra la API real con una petición (el builder check ya confirmó
  `stationuuid`, `url_resolved`, `favicon`, `tags`, `codec`, `bitrate`, `hls`, `lastcheckok`, `clickcount`, `state`,
  `language` y `countrycode`).
- [ ] **Step 4:** PASS.
- [ ] **Step 5:** commit `feat: cliente de Radio Browser y modelo de emisora`.

### Task 3: catálogo de Kino (search, home, browse, episodes, resolve)

**Files:**
- Modify: `plugin.js` (sección 4)
- Test: `test/catalog.test.mjs`

**Interfaces:**
- Produces:
  - `itemOf(station, kind = PLAY_KIND)`: un ítem de Kino con `ref` `st:`/`live:`, `title`, `artist` («género · ciudad o
    país») y `poster` (el logo).
  - Exports `search`, `home` (las filas «Las más escuchadas en <país>» y «Tus favoritas»), `browse` (refs `top:<CC>`,
    `tag:<CC>:<tag>` y `q:<texto>`, 50 por página, con la página como cursor), `episodes` (una pista) y `resolve`.
  - `resolve`:
    - funciona con los dos prefijos;
    - cuenta el clic con `/json/url/<uuid>`;
    - devuelve `{ url, mime, label? }` con el `mime` sacado del codec;
    - si la URL no sirve, usa `url_resolved`.

- [ ] **Step 1: pruebas.**
  - `resolve` cuenta el clic y devuelve `audio/mpeg`, `audio/aac` o `application/x-mpegURL`, según el codec o el `hls`.
  - Un uuid inválido da `not_found`.
  - `episodes` devuelve una sola pista.
  - `home` sin favoritas tiene una fila.
  - `browse` pagina.
  - `checked()` del kit pasa sin descartes en `search`, `home` y `browse`.
- [ ] **Step 2:** FAIL.
- [ ] **Step 3:** implementar.
- [ ] **Step 4:** PASS.
- [ ] **Step 5:** commit `feat: catálogo de emisoras para la búsqueda, el Home y la reproducción`.

### Task 4: canales en vivo

**Files:**
- Modify: `plugin.js` (sección 5)
- Test: `test/channels.test.mjs`

**Interfaces:**
- Consumes: la Task 3.
- Produces: el export de canales con la forma que pide el contrato de `channels` (léase el modelo en
  `C:\dev\kino-plugin-onlineradiobox\src\live.js` y la sección «Live channels» de `C:\dev\kino-plugin-archive\GUIDE.md`):
  - el top del país;
  - los géneros como grupos, si el contrato lo permite;
  - la búsqueda de En vivo.

- [ ] **Step 1: pruebas.**
  - Los canales tienen `ref` `live:<uuid>`.
  - `resolve` de un canal devuelve el stream.
  - Pasan los chequeos del kit (`node sdk/run.mjs . live channels top` sin errores en la API falsa).
- [ ] **Step 2:** FAIL.
- [ ] **Step 3:** implementar.
- [ ] **Step 4:** PASS.
- [ ] **Step 5:** commit `feat: emisoras en la pestaña En vivo`.

### Task 5: memoria y cola

**Files:**
- Modify: `plugin.js` (secciones 6-7, portadas de las secciones 13-14 de Archive Music y adaptadas al uuid)
- Test: `test/memory.test.mjs`, `test/queue.test.mjs`

**Interfaces:**
- Produces:
  - `safeSet`;
  - `favAdd(station)`, `favRemove(uuid)`, `favList()` y `isFav(uuid)`;
  - `recordPlayed(station)` y `historyList()`;
  - `startSession({ kind: "list"|"radio", uuids, pending: Station[], seed?, at })` y `readSession()`;
  - `pinAsked()` y `setPinAsked()`;
  - `upNext({ current })`;
  - `playerEvent(event, ctx)`: `trackChanged` guarda la emisora si es de este plugin.
  - Regla de `upNext`:
    - si la ref actual es de la sesión y quedan pendientes, entrega hasta 50;
    - si la lista se acabó y `autoplay` está prendido, entrega «parecidas» (mismo país y primer tag, sin repetir los
      uuids de la sesión ni los del historial);
    - si `autoplay` está apagado, entrega `[]`;
    - si la ref no es de la sesión, entrega parecidas a esa emisora o `[]` con `autoplay` apagado.

- [ ] **Step 1: pruebas.**
  - Memoria:
    - con datos dañados no lanza;
    - con el almacenamiento lleno, la caché cede.
  - Cola:
    - una lista entrega su resto y después las parecidas;
    - con `autoplay` apagado se detiene;
    - una ref ajena nunca revive una lista vieja;
    - con `queueRevoked` no hay error;
    - ninguna respuesta pasa de 50;
    - `trackChanged` de `st:` y de `live:` guarda el mismo uuid.
- [ ] **Step 2:** FAIL.
- [ ] **Step 3:** implementar.
- [ ] **Step 4:** PASS.
- [ ] **Step 5:** commit `feat: favoritas, historial y cola de emisoras`.

### Task 6: pantalla R1, el Dial

**Files:**
- Modify: `plugin.js` (sección 8)
- Test: `test/screen.test.mjs` (el setup se copia de `C:\dev\kino-plugin-archive-audio\test\screen.test.mjs`)

**Interfaces:**
- Consumes: las Tasks 2 a 5. El patrón de pantalla (inmersiva o barra fusionada, `busy`/`LOADED`, el espacio de arriba según
  `insets`, el arg de `ListTile` como string, el `id` de `go.play` que valida con `[A-Za-z0-9._~-]`) se copia de la sección
  15 de Archive Music.
- Produces: `screen(ctx)` y `screenEvent(ev)`.
  - El estado es `{ tab: "dial"|"explore"|"favs"|"search", dial?, explore?, results?, error? }`.
  - El Dial muestra, en este orden:
    - cabecera con chip de país;
    - tarjeta «EN VIVO» (la última de `historyList()`, o la n.º 1 del país);
    - dial con las 25 primeras, una etiqueta de la emisora resaltada y sus vecinas, y el botón «Escuchar»;
    - chips de género;
    - «Las más escuchadas» (8);
    - la tarjeta de pantalla de inicio, solo en el celular y solo si `!pinAsked()`;
    - la barra de abajo.
  - Eventos:

    | Evento | Qué hace |
    | --- | --- |
    | `open` | Carga el top del país y los tags, sin pedir nada al tocar |
    | `dial` (change) | Cambia la emisora resaltada, sin red |
    | `listen` | Sesión `list` con las del dial desde la resaltada, y `go.play` |
    | `play` (arg `"<lista>:<i>"`) | Sesión `list` y `go.play` |
    | `genre` (arg tag) | Recarga «Las más escuchadas» y el dial con ese género |
    | `country` | Menú de países; guarda el ajuste `country` con `config` y recarga |
    | `fav` / `unfav` | Guarda o quita, con un parche de `state` para redibujar |
    | `pinYes` | `setPinAsked()` y `go.addShortcut: true` |
    | `pinNo` | `setPinAsked()` |
    | `tab` | Cambia de pestaña |
    | `retry` | Vuelve a cargar |
  - Colores de R1: los roles de Kino más el `theme` del manifiesto. Los logos van en un avatar con iniciales de respaldo.

- [ ] **Step 1: pruebas** (todas sin descartes en `checkScreenTree` y `checkScreenAnswer`):
  - Dibujo:
    - esqueletos antes de los datos;
    - el modo inmersivo con `caps` y la barra fusionada sin `caps`;
    - la tarjeta de inicio solo en el celular y solo una vez.
  - Eventos y respuestas:
    - `open` no hace pedidos de más (cuenta los fetch);
    - `listen` guarda la sesión y responde `go.play` con `kind` igual a `PLAY_KIND`, probado con `PLAY_KIND = "live"` y con
      `"music"`;
    - `dial` cambia la emisora resaltada sin hacer fetch;
    - `pinYes` responde `addShortcut`.
  - Casos borde:
    - un país vacío muestra el estado vacío (Review Focus 4);
    - una emisora sin logo o con logo `http` no descarta ningún nodo (Review Focus 2).
  - Todo en es y en en.
- [ ] **Step 2:** FAIL.
- [ ] **Step 3:** implementar.
- [ ] **Step 4:** PASS, más `node sdk/run.mjs . screen` y la variante inmersiva (`--context '{"caps":["immersive"],"insets":{"top":37,"bottom":24,"left":0,"right":0}}'`), sin nodos descartados.
- [ ] **Step 5:** commit `feat: pantalla El dial`.

### Task 7: Explorar, Favoritas, Buscar y TV

**Files:**
- Modify: `plugin.js` (sección 8)
- Test: `test/screen.test.mjs`

**Interfaces:**
- Consumes: la Task 6.
- Produces:
  - **Explorar:** país, géneros y una lista larga con «cargar más» (`offset`).
  - **Favoritas:** con quitar, y un estado vacío amable.
  - **Buscar:** busca en el país y, si no hay nada, en todo el mundo.
  - **TV** (`device === "tv"`):
    - la barra pasa a pestañas arriba;
    - las filas se arman con `titleCard` y `focusData` cuando hay `focusDetails`;
    - el dial se mueve con izquierda y derecha;
    - nada en la esquina de cerrar;
    - nunca la tarjeta de inicio.

- [ ] **Step 1: pruebas.**
  - Cada pestaña en celular, tableta y TV, sin descartes.
  - «Cargar más» pagina.
  - Buscar sin resultados en el país busca en todo el mundo.
  - En el TV no hay barra abajo ni tarjeta de inicio.
- [ ] **Step 2:** FAIL.
- [ ] **Step 3:** implementar.
- [ ] **Step 4:** PASS, más `node sdk/run.mjs --context '{"device":"tv"}' . screen` sin descartes.
- [ ] **Step 5:** commit `feat: Explorar, Favoritas, Buscar y TV`.

### Task 8: cierre

**Files:**
- Create: `README.md` (en inglés, con el estilo de Archive Music) e `icon.png` (96 o 512 px, un dial naranja sobre azul noche,
  generado con un script de canvas o con SVG→PNG en `test/make-icon.mjs`, si el kit no trae una herramienta).

- [ ] **Step 1:** el README cubre:
  - qué hace y de dónde salen las emisoras: Radio Browser, abierto, con su condición de User-Agent y de contar los clics;
  - por qué no se incluye SomaFM;
  - el permiso `streamHosts`;
  - los ajustes;
  - el almacenamiento;
  - la constante `PLAY_KIND`;
  - lo que no hace.
- [ ] **Step 2:** `node --test test/*.test.mjs` todo PASS; `node sdk/validate.mjs .` acepta el plugin.
- [ ] **Step 3:** prueba en vivo contra la API real: `node sdk/run.mjs . screenEvent open`, una búsqueda («caracol») y un
  `resolve` de una emisora colombiana. El resumen va al reporte.
- [ ] **Step 4:** commit `docs: README e icono de Kino Radio 1.0.0`. Crear el repo en GitHub, firmar y publicar **no** forma
  parte de este plan.
