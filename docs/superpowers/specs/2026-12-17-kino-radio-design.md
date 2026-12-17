# Kino Radio — diseño

Fecha: 2026-12-17 · Repo: `kinotvapp/kino-plugin-radio` (local en `C:\dev\kino-plugin-radio`, sin crear en GitHub todavía)
Mockup elegido: artboard «R1 · El dial», página «Radio» de https://claude.ai/artifact/UkxZX3mZeFyRg18WW3o3Qv
Investigación previa: `C:\dev\reports\Fuentes legales para plugins Kino.md` (prioridad 1: radio con Radio Browser)

## Intención

Un plugin de radio en vivo **legal**, con aspecto moderno y una identidad propia. No debe parecerse a Archive Music ni a los
plugins que hoy leen el HTML de sitios ajenos (Online Radio Box, Zeno FM).

- Las emisoras salen de **Radio Browser** (radio-browser.info): una base abierta con unas 50.000 emisoras. Su API es pública,
  no necesita clave y permite apps comerciales. Cada emisora apunta a su propio stream.
- Partimos del **esqueleto de Archive Music** (`kinotvapp/kino-plugin-archive-audio` 2.0.1): una pantalla propia, la memoria
  (favoritos, historial y sesión) y la cola. Cambiamos la cara: la dirección visual «El dial».

## Metas

1. Una **pantalla propia** con el diseño R1, que tiene estas partes:
   - la emisora que suena o la última que sonó;
   - un **dial** que recorre las emisoras más escuchadas del país;
   - chips de género;
   - la lista «Las más escuchadas»;
   - la barra Dial · Explorar · Favoritas · Buscar.
2. Escuchar una emisora con un toque en el **reproductor de música** de Kino: logo, controles en la notificación y sonido con
   la pantalla apagada.
3. Que las emisoras salgan **también en la pestaña En vivo** de Kino, como canales, y en la búsqueda de Kino (decisión del
   usuario: «las dos cosas»).
4. Elegir **país** (por defecto, el que dice el idioma de Kino) y **género**, y **buscar** por nombre.
5. Guardar **favoritas**. Con anterior/siguiente se salta a otra emisora de la lista desde donde se tocó.
6. **Agregar Kino Radio a la pantalla de inicio de Android** (pedido del usuario, igual que FylmoTV y que Archive Music y
   Archive Video):
   - Solo en el celular y **una sola vez**, el Dial muestra una tarjeta «Agrega Kino Radio a tu pantalla de inicio» con
     «Ahora no» y «Agregar».
   - «Agregar» responde `go.addShortcut` y Android confirma.
   - Cualquiera de los dos botones guarda `pin1` en `kino.storage`, y la tarjeta no vuelve a salir.
   - Modelo: `C:\dev\kino-plugin-fylmotv\src\ui\home.js`, con `PIN_YES`, `PIN_NO`, `askPin` y `pinInvite`.

## No metas (por ahora)

- La IA de ClaudIA, el widget de inicio, el botón en el reproductor (`playerSlot`) y los podcasts.
- Grabar o descargar emisoras: está fuera de lo que permite el stream de un tercero.
- Mostrar «qué canción suena ahora». Radio Browser no lo da, y leer metadatos ICY del stream no se puede desde el plugin.
- Un diseño aparte para el TV: se adapta con valores por tamaño.

## Anti-metas

- Hacer proxy, re-emitir o cachear audio. Se reproduce siempre la URL de la emisora tal cual.
- Usar emisoras con token, login o geobloqueo que haya que saltar.
- Incluir SomaFM: sus términos prohíben clientes de terceros.
- Que la pantalla espere a la red al abrirse sin mostrar nada.

## Restricciones

- **API de Radio Browser**:
  - **Servidores:** la regla oficial es descubrirlos por DNS, pero un plugin no puede consultar DNS. Hay que pedir la lista de
    servidores en `https://all.api.radio-browser.info/json/servers`. Viene una entrada por IP (IPv4 e IPv6), así que se
    quitan los nombres repetidos. Si falla, se usa una lista fija de espejos
    (`de1`, `fi1`, `nl1`…), elegida al azar y guardada en `kino.storage`.
  - **User-Agent:** se manda uno propio y descriptivo, `KinoRadio/<versión>`.
  - **Clics:** al reproducir se avisa el clic con `GET /json/url/{stationuuid}`, que además devuelve la URL de la emisora.
  - **Filtros:** se usa `hidebroken=true` y se descartan las emisoras con `lastcheckok` en 0.
  - **Endpoints:**
    - `/json/stations/search` (`countrycode`, `tag`, `name`, `order=clickcount`, `reverse=true`, `limit`, `offset`);
    - `/json/tags`;
    - `/json/countries`.
  - Los campos exactos (`url_resolved`, `favicon`, `tags`, `codec`, `bitrate`, `hls`, `votes`, `clickcount`, `state`,
    `language`) **los verifica el builder** contra la API real.
- **Hosts de Kino**:
  - **`hosts`**: `api.radio-browser.info` y `*.api.radio-browser.info`.
  - **Streams desde cualquier servidor**: basta **`streamHosts: "any"`**, un solo permiso en rojo al instalar.
    - Sirve también para la música: en el código de Kino, `PluginContentSource.streamHostsFor` da «cualquier host público»
      a toda ref que no sea `live` cuando el reproductor la pide y el permiso está aprobado.
    - Sirve también para los canales: la misma función acepta `liveStreamHostsAny || streamHostsAny`.
    - No hace falta `liveStreamHosts`.
    - Permite `http` y `https` (GUIDE, «Playing from any server»).
  - **Logos (`favicon`)**: una pantalla de Kino puede mostrar imágenes de cualquier `https` público sin declararlo, y `http`
    solo si `kino.screen.httpImages` lo permite. El avatar con iniciales cubre el logo que falte o falle.
- **Kino**:
  - apiVersion **35**: pantalla inmersiva, `insets`, `caps`, `queue` y `channels`.
  - Sin `setTimeout`.
  - Hasta 6 fetch a la vez y 60 por llamada, y 20 s por llamada.
  - `kino.storage` admite 256 KB y el `state` de la pantalla 64 KB.
  - La IA no aplica.
- **Textos** en español e inglés (`TEXTS` y `text`/`textEn`). Las frases de error no nombran dominios.
- **Commits** como kinotvapp. La firma se hace con la llave de Kino (`~/.config/kino/kino-author-key.pem`) y se valida
  sobre los bytes de GitHub.

## Enfoques considerados

| Enfoque | Qué es | Contra |
| --- | --- | --- |
| A · Música | Una emisora es un ítem `music` y suena en el reproductor de música | No aparece en En vivo |
| B · Canal en vivo | Una emisora es un canal `live` en la pestaña En vivo, como Online Radio Box | Pantalla de video vacía para algo que solo es audio |
| **C · Las dos (elegida)** | La pantalla propia toca la emisora como `music`, y además las emisoras son canales `live` en En vivo y en la búsqueda | Más código y dos caminos |

Para la cara se consideraron tres opciones:

| Dirección | Propuesta |
| --- | --- |
| **R1 «El dial»** (elegida) | Azul noche `#0D1020`, naranja `#FF7A1A` y crema `#F4EEE4` |
| R2 «Radio del mundo» | Explorar por país |
| R3 «Ahora suena» | Reproductor a media pantalla |

## Diseño

### Manifiesto

- **Identidad:** `id: "kino-radio"`, `name: "Kino Radio"`, `version: "1.0.0"`, `apiVersion: 35`.
- **Capacidades:** `search`, `home`, `browse`, `episodes`, `resolve`, `channels`, `screen` y `queue`, más `streamHosts: "any"`.
  - Sin `download`: una emisora no se descarga.
- **Categoría:** `categories: ["radio"]`.
- **Pantalla (`screen`):** `{ label: "Kino Radio", icon: <radio o el más cercano de la tabla>, menuOpens: "screen",
  opensFrom: ["menu","settings"], settingsButton: { label: "Abrir Kino Radio", labelEn: "Open Kino Radio" } }`.
- **Tema (`theme`):** los colores de R1.
- **Ajustes:**
  - `country`, un `select` con «Automático» y una lista corta de países hispanos y grandes;
  - `autoplay`, un `toggle` que vale true por defecto: «Al terminar la lista, seguir con emisoras parecidas».

### Modelo de una emisora

- `Station = { uuid, name, logo?, tags[], countrycode, state?, codec?, bitrate?, hls }`.
  - Sale de la API y se reduce a esos campos.
- **Como música:** `{ id: uuid, ref: "st:<uuid>", kind: "music", title: name, artist: "<género> · <ciudad o país>", poster: logo }`.
  - `episodes("st:<uuid>")` devuelve **una** pista, la misma emisora: Kino pide `episodes` para todo ítem de música.
  - `resolve` llama a `/json/url/<uuid>`, que cuenta el clic, y devuelve
    `{ url, mime }`.
    - El `mime` se deduce del `codec`: mp3 → `audio/mpeg`, AAC → `audio/aac` y HLS → `application/x-mpegURL`.
    - Si la URL no responde, se intenta con `url_resolved` del registro.
  - **Stream sin fin en el reproductor de música:** ExoPlayer reproduce un mp3/AAC sin duración, pero la interfaz de música
    de Kino no se ha probado con uno.
    - **Decisión:** se construye con `music` como camino por defecto, y una sola constante en el código cambia la pantalla
      a `live`.
    - Antes de publicar, el dueño lo prueba en un aparato. Si se ve mal, se cambia la constante y se publica con `live`.
    - Las pruebas cubren los dos valores.
- **Una emisora, dos refs:** la identidad guardada (favoritas, historial, sesión) es **siempre el `uuid`**. El tipo se
  decide al reproducir:
  - desde la pantalla suena como `music` con `ref: "st:<uuid>"`;
  - desde En vivo suena como canal con `ref: "live:<uuid>"`.
  - `trackChanged` y las favoritas extraen el uuid de cualquiera de los dos.
- **Como canal:** `kind: "live"` en `channels`.
  - Si `resolve` necesita distinguir el camino, el canal usa `ref: "live:<uuid>"`.
  - Mismo esquema que Online Radio Box (`C:\dev\kino-plugin-onlineradiobox`), que sirve de modelo para `channels`.

### La pantalla (ruta `main`, R1)

1. **Cabecera:** «Kino Radio», el chip del país con un menú para cambiarlo y la X de Kino.
2. **Tarjeta «EN VIVO»:**
   - Muestra la última emisora que sonó: logo (avatar con iniciales de respaldo), nombre, «género · ciudad» y un botón de play.
   - Sale de `playerEvent` `trackChanged`, que se guarda en `kino.storage`.
   - Sin historial, muestra la emisora n.º 1 del país.
3. **Dial:**
   - Recorre las **25 emisoras más escuchadas** del país, ordenadas por `clickcount`.
   - Se dibuja como un `Slider` con paso 1, la emisora resaltada y sus vecinas como etiquetas encima.
   - Mover el dial cambia la emisora resaltada (un `change`, sin red). Un toque en «Escuchar» la reproduce.
   - En el TV, izquierda y derecha mueven el dial.
   - **Lo afina el builder:** si un `change` no puede responder con `go.play`, se queda el botón; si un mejor nodo lo
     permite, el dial puede ser una fila de chips.
4. **Chips de género:** «Todas» más los 8 o 10 géneros más comunes del país (`/json/tags` filtrado por país), con una lista
   fija de respaldo: salsa, vallenato, rock, pop, noticias, clásica, jazz, reggaetón.
5. **«Las más escuchadas»:**
   - Las 8 primeras emisoras del país o del género elegido, con logo, nombre, «género · ciudad» y un corazón para guardar.
   - «Ver todas» lleva a la pestaña Explorar.
6. **Barra:**
   - **Dial** es el inicio.
   - **Explorar** muestra país, géneros y una lista larga con «cargar más» (`offset`).
   - **Favoritas** muestra las guardadas, con quitar.
   - **Buscar** busca por nombre en el país, y en todo el mundo si no hay resultados.

### Reproducir y la cola (reusa el modelo de Archive Music)

- Tocar una emisora de una lista guarda una **sesión `list`** con el resto de la lista y hace `go.play` de esa emisora.
- El reproductor de música trae anterior/siguiente: `upNext` entrega el resto de la lista. Así «siguiente» salta a otra
  emisora.
- Al acabarse la lista, si `autoplay` está prendido, `upNext` entrega **emisoras parecidas**: mismo país y mismo primer
  género, sin repetir. Apagado, la cola termina.
- Una ref que no es de la sesión guardada nunca revive una lista vieja. Es la misma regla que en Archive Music.
- `playerEvent` (`trackChanged`) guarda las últimas 20 emisoras escuchadas para la tarjeta «EN VIVO» y para «parecidas».

### Memoria (`kino.storage`)

Las claves van versionadas:
- `pin1`: si ya se preguntó por el acceso directo;
- `srv1`: servidor elegido y su hora;
- `fav1`: favoritas, máximo 200;
- `hist1`: historial, máximo 20;
- `sess1`: sesión de la cola;
- `ctry1`: cache del top del país, 1 h;
- `tags1`: cache de géneros, 24 h.

Todas las escrituras pasan por un `safeSet` que nunca lanza, y la caché es lo primero que cede, como en Archive Music.

### En vivo, búsqueda y Home de Kino

- **`channels`:** el top del país, con géneros como grupos si el contrato de canales lo permite. Sigue el modelo de
  Online Radio Box.
- **`search` (búsqueda de Kino):** busca emisoras por nombre y las devuelve como música; en En vivo salen como canales.
- **`home`:** dos filas, «Las más escuchadas en <país>» y «Tus favoritas» si hay.

### Carga, errores e idioma

- Esqueletos y el patrón de «ocupado» de Archive Music para los toques que usan la red.
- Error amable con «Reintentar». Si un servidor de Radio Browser falla, se prueba con otro antes de rendirse.
- Todo texto en es/en.

### TV

- La barra pasa a pestañas arriba.
- Las filas se arman con `titleCard` y `focusData`.
- El dial se mueve con izquierda y derecha.
- No se dibuja nada en la esquina de cerrar.

### Pruebas

- **API falsa:** con un Radio Browser falso. Se prueban:
  - la elección y el cambio de servidor;
  - el filtrado de rotas y de SomaFM;
  - el modelo `Station`;
  - `resolve`, que cuenta el clic y respeta el `mime`.
- **Pantalla:** cada pestaña en celular, celular inmersivo y TV, sin nodos descartados, en es y en.
- **Cola:** `upNext` con la lista, con parecidas y con el interruptor apagado.
- **Memoria:** con datos dañados y con el almacenamiento lleno.
- **Kit:**
  - `node sdk/validate.mjs .`;
  - `node sdk/run.mjs` contra la API real para `screenEvent open`, una búsqueda y un `resolve`.

## Decisiones mías (para revisar)

- `id` `kino-radio` y repo `kinotvapp/kino-plugin-radio`.
- El dial con las 25 más escuchadas; el que reproduce es el botón «Escuchar», no el movimiento.
- Sin ClaudIA ni descargas en la 1.0.
- Se construye con `music` por defecto y una constante cambia a `live`. Si el reproductor de música se ve mal con un
  stream sin fin, el dueño cambia la constante antes de publicar.
- La identidad de una emisora es el uuid. Las refs `st:` (música) y `live:` (canal) salen de él.
- Un solo permiso rojo (`streamHosts: "any"`), porque cubre la música y los canales.
- Un servidor de Radio Browser elegido al azar y guardado, con cambio automático si falla.
- `autoplay` encendido por defecto, como en Archive Music.

## Lo que queda al builder

- Los nombres exactos de los campos de la API y de los endpoints, verificados contra la API real.
- El nodo exacto del dial (`Slider` u otro) según `ui.md`.
- El icono del menú.
- La lista de países del ajuste.
- Cómo se copia el esqueleto de Archive Music:
  - se copian `sdk/`, `kino.d.ts`, `contract.json` y el arnés de pruebas;
  - las secciones de memoria, cola y pantalla se adaptan, sin arrastrar lo de discos y ClaudIA.
- El README y el icono del plugin.
