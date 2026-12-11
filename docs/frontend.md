# Frontend

React 19 + Vite + TypeScript en `frontend/`. Sin framework de estilos: CSS propio en `src/index.css` con tokens (variables de color, tipo, espacio, radio, sombra y movimiento) y modo oscuro. Identidad, nombre provisional (**Pauta**), paleta y reglas: ver [`docs/diseno.md`](diseno.md).

## Comandos

```powershell
cd frontend
npm install
npm run dev      # http://localhost:5173
npm run dev:https  # https con --host, para probar MIDI y micrófono desde el celular (E4-07; ver README)
npm run build    # chequea tipos y arma dist/
npm run lint     # oxlint
npm test         # pruebas de lib/scoreEdit, lib/library, lib/activeKeys, manos separadas, lib/scorePrefs, lib/keyboard, lib/noteNames, lib/prefs, lib/noteInput, modo Esperar (lib/practice y lib/waitPractice), modo Con tempo (lib/tempo y lib/tempoPractice), pantalla de práctica (lib/practiceView, lib/practiceSound), resultado al terminar (lib/practiceResult), micrófono (lib/micPitch con audio sintético, lib/micInput), frenar el Transport (E3-11), MusicXML roto, Entender (lib/explain) y Digitación (lib/fingering), cancelar la explicación (lib/api; node --test, sin navegador)
```

`dev:https` corre Vite en modo `https`: solo en ese modo se activa `@vitejs/plugin-basic-ssl`, que arma un certificado propio en `node_modules/.vite/basic-ssl/` (ignorado por git, dura 30 días). Web MIDI y el micrófono solo andan en contexto seguro (https o localhost).

## Organización

- `src/main.tsx`: arranca React e importa las tipografías (`@fontsource/fraunces` 600 y `@fontsource/atkinson-hyperlegible-next` 400/600/700, solo subconjunto latino; ver `docs/diseno.md`) y los estilos: `index.css` (tokens y pantallas de herramienta) y `shell.css` (navegación y secciones, D-06).
- `src/App.tsx`: la app. Tres pantallas en un estado `screen`: `home` (las secciones, con la navegación), `reading` (progreso de la lectura) y `score` (encabezado + partitura + barra del reproductor). En `home`, la sección sale de la ruta (ver "Secciones y rutas (D-06)"). Si el backend no responde muestra un aviso, pero igual se puede abrir un MusicXML o el ejemplo. Diseño de cada pantalla: ver "Pantallas (celular primero)".
- `src/lib/router.ts`: rutas con el hash (`#/descubrir`…), `navigate`, `goBack` y la transición entre secciones (D-06). Pruebas en `tests/router.test.ts`.
- `src/components/AppShell.tsx`: la navegación (pestañas abajo en el celular, barra lateral desde 1024 px) y el contenido de la sección.
- `src/components/HomeTab.tsx`, `Discover.tsx`, `LibraryTab.tsx`, `ProgressTab.tsx`: las cuatro secciones (D-06). `OpenPanel.tsx`: "Abrir una partitura" (panel y hoja `OpenSheet`). `cards.tsx`: encabezados de sección, fichas del catálogo, filas que se deslizan. `Cover.tsx`: tapas generadas (lógica en `lib/cover.ts`, pruebas en `tests/cover.test.ts`). `Menu.tsx`: el menú ⋯ (partitura y fichas). `icons.tsx`: todos los íconos.
- `src/lib/progress.ts`: prácticas guardadas y sus cuentas (racha, días, mejor resultado por pieza); `src/lib/shelf.ts`: agrupar versiones fáciles, ordenar y buscar en Mis partituras, últimas abiertas, colecciones y recomendadas; `src/lib/format.ts`: fechas y saludo. Pruebas en `tests/progress.test.ts`, `tests/shelf.test.ts` y `tests/format.test.ts`.
- `src/components/HeroScore.tsx`: la pieza animada del inicio y de la lectura (SVG + animaciones CSS, sin librerías; D-02). Ver `docs/diseno.md`, "Pantallas (D-02)".
- `src/components/ScoreView.tsx`: dibuja un MusicXML con OSMD y expone la instancia (ver abajo). Se carga con `React.lazy` para no bajar OSMD hasta que hace falta. En modo corrección, tocar una nota la elige y la marca.
- `src/components/EditBar.tsx`: barra de corrección (ver "Corrección").
- `src/components/DoubtText.tsx`: motivo del compás dudoso en la barra de corrección (2 líneas, "más" para verlo entero; ver "Compases dudosos").
- `src/lib/scoreEdit.ts`: ediciones sobre el MusicXML (DOM del XML, sin OSMD) y `checkMusicXml` (ver "MusicXML roto"). Pruebas en `tests/scoreEdit.test.ts` y `tests/musicxml.test.ts` (con `@xmldom/xmldom` como DOM en Node).
- `src/lib/noteMap.ts`: relaciona cada nota dibujada por OSMD con su `<note>` del XML, busca la nota más cercana a un toque, dibuja la marca de la elegida y escribe los nombres de las notas (`drawNoteNames`).
- `src/components/Player.tsx`: reproductor (reproducir / pausa / detener / velocidad) con el cursor de OSMD. Detalle en `docs/audio.md`. Exporta también `PianoCredits` (créditos de los samples).
- `src/lib/playback.ts`: saca las notas de la partitura con el cursor de OSMD y arma la lista de samples del piano.
- `src/lib/activeKeys.ts`: mano de cada nota y qué teclas suenan ahora (`useActiveKeys()`), para el teclado animado. Ver `docs/audio.md`, "Teclas que suenan". Pruebas en `tests/activeKeys.test.ts`.
- `src/components/Keyboard.tsx` y `src/lib/keyboard.ts`: teclado animado arriba del reproductor (ver "Teclado animado"). Pruebas de las cuentas en `tests/keyboard.test.ts`.
- `src/components/HandPicker.tsx`: selector "Las dos / Derecha / Izquierda" (ver "Manos separadas"). Pruebas en `tests/hands.test.ts`.
- `src/lib/noteNames.ts`: nombres de notas Do Re Mi / C D E con alteraciones (ver "Nombres de notas"). Pruebas en `tests/noteNames.test.ts`.
- `src/lib/prefs.ts`: preferencias que se recuerdan en el dispositivo (`usePref`, `useFlagPref`, `useNumberPref`; ver "Preferencias").
- `src/lib/scorePrefs.ts`: velocidad y mano recordadas por partitura (ver "Lo que se recuerda de cada partitura").
- `src/lib/piano.ts`: Tone.js y el `Sampler` compartidos por el reproductor y el editor (se liberan al salir de la partitura). `src/lib/useEditAudio.ts`: sonido al corregir y "Tocar desde el compás N" (ver `docs/audio.md`, "Sonido al corregir").
- `src/lib/noteInput.ts`: entrada de notas para practicar (teclado MIDI, en pantalla y de la compu; E4-01). Ver `docs/audio.md`, "Entrada de notas". Pruebas en `tests/noteInput.test.ts`.
- `src/lib/micPitch.ts` y `src/lib/micInput.ts`: el micrófono como entrada (detector de altura propio, una nota por vez; captura con AudioWorklet, permisos, medidor; E4-06). Ver `docs/audio.md`, "Micrófono (E4-06)". Pruebas en `tests/micPitch.test.ts` (con `tests/helpers/pianoSynth.ts`) y `tests/micInput.test.ts`.
- `src/components/PracticeBar.tsx`: barra de práctica (opciones, progreso, teclado tocable; E4-03). `src/lib/practiceView.ts`: textos y cuentas de esa pantalla; `src/lib/practiceSound.ts`: hace sonar lo que se toca en pantalla y con la compu. Ver "Práctica (E4-03)". Pruebas en `tests/practiceView.test.ts` y `tests/practiceSound.test.ts`.
- `src/lib/practiceResult.ts`: resultado al terminar de practicar (porcentaje, desglose, compases con más errores, rango de "Practicar estos compases" y mejor resultado por partitura; E4-05). Ver "Resultado al terminar (E4-05)". Pruebas en `tests/practiceResult.test.ts`.
- `src/lib/practice.ts` y `src/lib/waitPractice.ts`: modo Esperar (lógica pura y la capa que la conecta con la entrada de notas, el cursor y el acompañamiento; E4-02). Ver `docs/audio.md`, "Modo Esperar". Pruebas en `tests/practice.test.ts` y `tests/waitPractice.test.ts`.
- `src/lib/tempo.ts` y `src/lib/tempoPractice.ts`: modo Con tempo (lógica pura: momentos ideales, ventanas, calificaciones, tempo medido; y la capa con el reloj de Tone, metrónomo, cursor y acompañamiento; E4-04). `usePracticeState` sirve para las dos sesiones. Ver `docs/audio.md`, "Modo Con tempo". Pruebas en `tests/tempo.test.ts` y `tests/tempoPractice.test.ts`.
- `src/lib/audioUnlock.ts`: en iPhone / iPad, hace que el audio suene aunque el teléfono esté en silencio (ver `docs/audio.md`).
- `src/lib/library.ts`: partituras guardadas en el dispositivo (IndexedDB). Ver "Guardado en el dispositivo". Pruebas en `tests/library.test.ts` (con `fake-indexeddb` 6.2.8, Apache-2.0, solo para las pruebas).
- `src/components/ExplainPanel.tsx` y `src/lib/explain.ts`: pantalla Entender (E5-04). Ver "Entender (E5-04)". Pruebas en `tests/explain.test.ts`.
- `src/lib/fingering.ts`: digitación en el MusicXML (dedo de una nota, sacar los sugeridos, copia sin dedos para dibujar; E5-05). Ver "Digitación (E5-05)". Pruebas en `tests/fingering.test.ts`.
- `src/lib/download.ts`: descargar el MusicXML corregido (`downloadMusicXml(xml, título)`).
- `src/lib/api.ts`: cliente del backend. `explainScore(musicxml, onProgress, signal)` pide la explicación igual que la lectura (sondea cada 1,5 s; al cancelar, `DELETE /api/explain/{id}`). El `POST` va **sin** la señal: si se cancela mientras sale, se espera la respuesta y se manda igual el `DELETE` con su id (E5-09; pruebas en `tests/api.test.ts`). `readScore(file, onProgress, signal)` sube, sondea cada 1,5 s y devuelve `{ musicxml, warnings, doubtful }` (`doubtful` = `doubtful_measures` limpios con `cleanDoubtful`: enteros ≥ 1, sin repetir, en orden). La señal se pasa a cada `fetch` y corta también la espera; al cancelar rechaza con un `DOMException` `AbortError` (el trabajo sigue en el backend hasta vencer).
- `public/samples/`: partituras de ejemplo **de dominio público** para probar sin backend.
- `vite.config.ts`: proxy `/api` y configuración de la PWA.

## OpenSheetMusicDisplay (OSMD)

- `new OpenSheetMusicDisplay(div, { autoResize: false, backend: 'svg', followCursor: true })`, `await osmd.load(xml)`, `osmd.render()`.
- **Zoom**: `autoResize` está apagado; un `ResizeObserver` sobre `.score-paper` (con 150 ms de espera) pone `osmd.zoom` y llama `render()` cuando cambia el ancho. Zoom = automático × el del usuario. Automático = `ancho / 640`, entre 0,55 y 1 (a 375 px queda ~0,59 y entran 3–4 compases por renglón; desde 640 px es 1). El del usuario son las lupas del encabezado: 0,7 / 0,85 / 1 / 1,2 / 1,45 / 1,75 (vuelve a 1 al abrir otra partitura). Si no cambian ni el ancho ni el zoom, no se redibuja. `render()` deja el cursor donde estaba, también mientras suena.
- El cursor (`osmd.cursor`) recorre la partitura: `reset()`, `next()`, `show()`, `hide()`, `Iterator.EndReached`.
- Con `StrictMode` el efecto se monta dos veces: limpiar el contenedor al desmontar (`dispose()`, `clear()`, vaciar el div).
- Título y compositor se muestran en el encabezado de la pantalla (`App.tsx` los lee de `osmd.Sheet.TitleString` / `ComposerString`; si no hay título, el nombre del archivo). En el dibujo están apagados (`drawTitle`, `drawSubtitle` y `drawComposer` en `false`).
- La partitura se dibuja siempre sobre papel claro (`.score-paper`, `--paper` `#fffefa` y tinta `--ink`), también en modo oscuro.

### ScoreView (para el reproductor)

```tsx
<ScoreView
  musicxml={string}                 // MusicXML sin comprimir (la versión actual, con correcciones)
  zoom?={number}                    // zoom del usuario (1 = normal), se multiplica por el automático
  onOsmdChange?={(osmd: OpenSheetMusicDisplay | null) => void}
  onError?={(mensaje: string) => void}
  editing?={boolean}                // modo corrección: tocar una nota la elige
  selected?={number | null}         // índice del <note> elegido (ver indexNotes)
  onSelect?={(index: number | null, overlapping: number) => void}
  doubtful?={number[]}              // compases dudosos (desde 1) para marcar en amarillo
  onMeasureTap?={(compás: number) => void}  // fuera de Corregir: tocar un compás (0 = el primero)
  noteNames?={'es' | 'en' | null}   // nombres abajo de cada nota (E3-03); null = sin nombres
  errorMeasures?={{ measure, level }[]}  // compases con errores al practicar (desde 1), tinte rojo según level 1–3 (E4-03, E4-05)
  explainMarks?={{ measures, seq, scroll } | null}  // compases que explica Entender (desde 1), azul suave (E5-04)
  fingerings?={boolean}             // dibujar la digitación; apagada se dibuja una copia sin <fingering> (E5-05)
/>
```

`onOsmdChange` recibe la instancia ya cargada y dibujada, y `null` cuando se desmonta o mientras se vuelve a cargar después de una corrección. `App.tsx` la guarda en el estado `osmd` (y guarda aparte título y compositor, para que no parpadeen al redibujar); los controles de reproducción van en la barra fija de abajo (`<section className="player-bar">`).

Hay **una instancia de OSMD por montaje**: cuando cambia `musicxml` (una corrección, deshacer, rehacer) se vuelve a llamar `osmd.load()` en la misma instancia y `render()`. OSMD deja el dibujo viejo hasta el `render()`, y mientras tanto el papel guarda su alto (`min-height`) para que la página no salte. Las cargas van en fila. Si el dibujo falla después de una corrección, `App` vuelve a la versión anterior y lo avisa en la barra de corrección.

## Corrección (E2-01 a E2-03)

**Fuente de verdad: el MusicXML** (`screen.musicxml` en `App.tsx`). Cada edición parsea el texto con `DOMParser`, cambia solo los `<note>` que toca (y lo mínimo alrededor), lo serializa y se vuelve a dibujar. El reproductor toca siempre lo dibujado: OSMD pasa a `null` y vuelve, y `Player` recalcula los pasos.

### Cómo se usa

- Botón **Corregir** (lápiz) en el encabezado de la partitura. La barra del reproductor se cambia por la **barra de corrección** (`EditBar`, fija abajo) y el reproductor se desmonta (se frena lo que sonaba). **Listo** vuelve al reproductor con la versión corregida.
- **Tocar una nota** la elige: la cabeza se pinta de azul (`#3b4cca`, siempre sobre papel blanco) con un recuadro detrás. Arriba de la barra se ve qué es ("Fa♯4 · negra con puntillo · tresillo", "Silencio de blanca"). Si en el mismo lugar hay dos notas (dos voces en la misma cabeza), se avisa "tocá de nuevo para elegirla" y cada toque pasa a la siguiente. Tocar donde no hay notas saca la selección. La nota elegida se lleva a la vista arriba de la barra (`scrollIntoView` con `scroll-padding`).
- Barra (celular primero, botones de 44–48 px, en la zona del pulgar), de arriba abajo:
  1. qué nota es · Deshacer · Rehacer · **Listo**;
  2. altura: bajar / subir un **grado**, bajar / subir **½ tono**, **♭ ♮ ♯** (el que tiene la nota se ve marcado);
  3. figura: redonda, blanca, negra, corchea, semicorchea y **puntillo** (dibujos propios en SVG);
  4. **Silencio** (en un silencio dice "A nota"), **Borrar**, **+ Acorde**, **− Acorde**.
  Los botones que no aplican quedan apagados (por ejemplo, alturas en un silencio). Si una edición no se puede hacer, el motivo aparece en rojo en la barra.
- La barra mide su alto y lo pone en `--bar-h` (lo usan el `padding` de abajo de la partitura y el `scroll-padding`).
- En la compu, atajos: ↑/↓ grado, Mayús+↑/↓ medio tono, ←/→ nota anterior / siguiente de la misma voz, Supr/Retroceso borrar, Esc sacar la selección, Ctrl+Z deshacer, Ctrl+Y o Ctrl+Mayús+Z rehacer.
- Volver al inicio ya no pide confirmación: las correcciones se guardan solas (ver "Guardado en el dispositivo").
- Corregir una nota de un compás dudoso lo da por revisado (ver "Compases dudosos"). Deshacer no lo vuelve a marcar.

### Qué hace cada edición (`lib/scoreEdit.ts`)

Las notas se identifican por su **índice**: el orden de los `<note>` en el documento (parte → compás → elemento). `indexNotes(doc)` devuelve para cada uno parte, compás, pentagrama, voz, momento dentro del compás (en redondas, siguiendo `<duration>`, `<backup>`, `<forward>` y `<chord/>`), altura, figura, puntillos, tresillo, `divisions`, armadura, clave y pulso. Solo `score-partwise` (si no, la barra avisa que no se puede corregir).

- Una nota de acorde (`<chord/>`) sin `<voice>` toma la voz de la primera nota del acorde (si no, no se podía elegir con OSMD). Las demás notas sin `<voice>` son de la voz 1.
- `<divisions>` en 0, negativo o vacío: se sigue con 1 (sin `NaN`) y la nota queda con `divisionsOk: false` hasta el próximo `<divisions>` válido. En esas notas se rechazan figura, puntillo, silencio y borrar una nota sola (la barra avisa que el compás tiene las duraciones mal escritas); cambiar la altura y los acordes sí andan.
- `applyEdit` no corrige un MusicXML con `<parsererror>` (cortado o dañado): avisa en vez de guardarlo roto. `serializeMusicXml` tira error si el documento tiene `<parsererror>`.

- **Grado**: cambia `<step>` (y la octava al pasar de si a do) con la alteración que pide la armadura.
- **½ tono**: suma o resta un semitono y lo escribe según la armadura (Fa♯ en Sol mayor); fuera de la armadura, sostenidos al subir y bemoles al bajar (salvo armaduras con bemoles).
- **♯ ♭ ♮**: pone `<alter>` 1, -1 o 0. En MusicXML `<alter>` es la altura real; el signo que se dibuja lo calcula OSMD (armadura y compás), por eso se borra `<accidental>` al cambiar la altura.
- Al cambiar la altura se sacan las **ligaduras de prolongación** de la nota y de su pareja (si no, quedarían colgando).
- **Figura y puntillo** (E2-10, como MuseScore: **el compás queda completo**): a todo el acorde. `<duration>` = `divisions` × 4 × figura × puntillo × (normal / actual si hay `<time-modification>`): el tresillo se mantiene. Si no da entero (la figura o los silencios nuevos), se multiplican `divisions` y todas las duraciones de la parte (no cambia ningún tiempo).
  - **Alargar** se come el tiempo de lo que sigue en la **misma voz** dentro del compás (hasta un `<backup>`, `<forward>` o una nota de otra voz): lo tapado entero se borra (con sus adornos y ligaduras); lo tapado en parte se cambia por **silencios** (como cuando MuseScore escribe encima).
  - **Acortar** deja el hueco como silencios de esa voz justo después (se rompe la ligadura que salía de la nota).
  - Los silencios van de mayor a menor, cada uno empezando en un múltiplo de su valor (4/4, desde el 2.º tiempo: negra + blanca); en compases compuestos (6/8, 9/8, 12/8) también valen figuras con puntillo y las que no cruzan un pulso (corchea + silencio de negra).
  - **No pasa de la barra de compás** (largo según la cifra de compás vigente; en anacrusas o sin cifra, lo que dura el compás más largo de sus voces). Si no entra, no cambia nada y la barra avisa: "Una redonda no entra en lo que queda del compás: como mucho, una blanca."
  - **Tresillos**: una nota de tresillo no pasa del final de su tresillo (marcas `<tuplet>` o, si no hay, las notas seguidas con la misma `<time-modification>`): "Una negra no entra dentro del tresillo: como mucho, una corchea." Los silencios nuevos llevan el tresillo y la marca de fin pasa a la última nota que queda. Una nota común que cortaría un tresillo por la mitad se rechaza ("Esa figura cortaría un tresillo por la mitad…"); comérselo entero sí se puede.
  - **Compás que la lectura dejó largo o corto**: no empeora. Alargar se come lo que sigue (la voz dura lo mismo); en un compás largo, acortar achica lo que sobra en vez de poner silencio; en uno corto, la última nota puede alargarse hasta la barra.
  - **Las otras voces no se mueven**: si la voz termina antes o después, se corrige el `<backup>` / `<forward>` que sigue (o se agrega uno).
  - Las barras de corcheas se rearman en los grupos que tocaron (corcheas y semicorcheas, con ganchos; un silencio corta la barra); una nota que vuelve a ser corchea se une con las vecinas sin barra del mismo pulso. En un adorno solo cambia el dibujo.
- **Silencio**: la nota (o el acorde entero) pasa a `<rest/>` de la misma duración, sin plica ni barras; en un silencio, vuelve a nota (en la línea del medio del pentagrama o en `display-step`).
- **Borrar**: en un acorde saca esa nota; si es sola, queda un silencio de igual duración (no se rompe el compás).
- **+ Acorde**: agrega con `<chord/>` una nota una tercera arriba de la más aguda (con la armadura), con la misma figura y tresillo, y la deja elegida para moverla con ↑ ↓. **− Acorde**: saca la elegida; si es la primera del acorde, la segunda toma su lugar (así no se pierden barras ni tresillos).
- Los elementos nuevos van en el orden de la DTD de `<note>`. Al serializar se agrega `<?xml …?>` si falta.
- **Digitación** (E5-05): toda edición le saca el dedo **sugerido** (su `<technical id="sug-…">`) a la nota y a su acorde; los escritos a mano quedan (ver "Digitación (E5-05)").

### Deshacer y rehacer

`App.tsx` guarda `history = { past, future }` con versiones `{ musicxml, selected }` (hasta 100). Cada edición apila la versión anterior y vacía `future`. Deshacer / rehacer vuelve también la nota que estaba elegida. El historial no se guarda: al reabrir una partitura guardada empieza vacío.

### Del dibujo al XML (`lib/noteMap.ts`)

OSMD no guarda de qué `<note>` sale cada nota dibujada. Después de cada `render()` se recorren `GraphicSheet.MeasureList` → `staffEntries` → `graphicalVoiceEntries` → `notes` y se aparean con `indexNotes` por **parte** (`Instrument.IdString` = `id` del `<part>`), **compás** (`SourceMeasure.measureListIndex`), **pentagrama** (índice del `Staff` en el instrumento) y **voz** (`Voice.VoiceId` = `<voice>`). Dentro de eso: si hay la misma cantidad de momentos y las alturas coinciden, uno a uno en orden de tiempo; si no, por momento dentro del compás (`VoiceEntry.Timestamp`), juntando notas del XML que empiezan a la vez sin `<chord/>` (OSMD las junta), y lo que sobra por orden. Dentro de un acorde, por altura MIDI (`halfTone + 12`). Los adornos (`<grace/>`) van de a uno.

- Probado con 20 MusicXML (el ejemplo, salidas de Audiveris, oemer y de la lectura con IA: dos voces en un pentagrama, voces repartidas entre pentagramas, acordes, tresillos, silencios de compás, adornos): todas las notas apareadas con la misma altura, voz y compás. Y 40 ediciones al azar por partitura: OSMD siempre dibuja y el apareo sigue completo.
- El toque se pasa a coordenadas del SVG (`getScreenCTM().inverse()`); la posición de cada nota es `PositionAndShape.AbsolutePosition` (centro de la cabeza, en unidades de OSMD = 10 unidades del SVG). Cuenta hasta 28 px de pantalla.
- La marca: el `<path>` de la cabeza de esa nota (en un acorde, la cabeza más cercana a su posición) se pinta con `style.fill`, y un `<rect>` va al principio del SVG (detrás de todo). Se vuelve a poner después de cada `render()` (zoom, ancho, corrección).
- Una corrección en una partitura de ~300 notas tarda ~0,25 s hasta verse.

## Teclado animado (E3-02)

Arriba del reproductor, dentro de la barra fija de abajo (`PlayerBar` en `App.tsx`). No aparece mientras se corrige (la barra del reproductor se cambia por la de corrección).

- **Fila de arriba** (`.player-tools`, 44 px de alto): botón **Teclado** (`aria-pressed`, se recuerda en `partituras.teclado`, visible de fábrica) y, a la derecha, el selector de **manos** (ver "Manos separadas"), que con sus colores hace también de leyenda. El botón no entra en la fila de Detener / Reproducir / Velocidad a 360 px sin achicar "Reproducir", por eso va en su propia fila.
- **Qué teclas**: solo el rango de la pieza (`keyboardRange` en `lib/keyboard.ts`): de la nota más grave a la más aguda del MusicXML (`indexNotes`, sin silencios), con **2 teclas blancas de aire** a cada lado, empezando y terminando en blanca, al menos **15 blancas** (se agrega parejo a los dos lados) y dentro del piano de 88 (La0–Do8). Sin notas: Do3 a Do6. El ejemplo queda en 19 blancas.
- **Ancho**: la tecla blanca ocupa `ancho disponible / blancas`, entre **28 px** (más angosta no se sigue con el ojo ni con el dedo) y **46 px** (en la compu no hace falta un teclado gigante). Si no entra (a 360 px, el ejemplo: 19 × 28 = 532 px en 336), se puede deslizar a lo ancho: aparece centrado y **sigue a las notas que suenan** (`followScroll`: si ya se ven no se mueve; si no, las centra, con scroll suave salvo `prefers-reduced-motion`). Si las dos manos están tan lejos que no entran juntas, sigue a la derecha. Teclas negras de 0,6 del ancho, centradas sobre la unión de sus blancas, al 60 % del alto. Alto: 92 px en el celular, 112 px desde 600 px. En la compu, hasta 960 px de ancho y centrado.
- **Colores** (variables `--hand-right` / `--hand-left` en `index.css`): claro azul `#2563eb` y naranja `#d9650a`; oscuro `#3366e6` y `#c2570c` (azul y naranja se distinguen también con daltonismo). Son profundos para que una tecla prendida contraste al menos **3:1** con una apagada, tanto en las blancas como en las negras (E3-09): claro, azul 5,2 / 3,3 y naranja 3,6 / 4,7 (blanca / negra); oscuro, azul 4,0 / 3,9 y naranja 3,5 / 4,4. Las teclas blancas en oscuro son gris claro (`#e6e3ec`) para no encandilar. **Las dos manos en la misma tecla**: mitad y mitad, la izquierda a la izquierda y la derecha a la derecha, con una rayita clara entre las dos.
- **Cada ataque se ve** (Mi Mi): cada tecla prendida es una capa `.kb-lit` con `key` = el `attack` del store (`docs/audio.md`, "Teclas que suenan"), así que con cada ataque nuevo se vuelve a montar y su animación arranca de nuevo: aparece al 25 % y llega al color lleno en 0,16 s. Esa animación se deja también con `prefers-reduced-motion` (es un cambio de brillo, no un movimiento; si no, las notas repetidas no se verían).
- **Alto de la barra**: `PlayerBar` mide su alto con un `ResizeObserver` y lo pone en `--bar-h` (como la barra de corrección), así la partitura deja lugar abajo y el cursor no queda tapado. Con el teclado: ~227 px a 360 px de ancho y ~247 px en la compu.
- Para lectores de pantalla el teclado es una imagen (`role="img"`) con una descripción; no anuncia cada nota.

## Práctica (E4-03)

Un modo como Corregir: botón **Practicar** en el encabezado. Frena el reproductor (`stopAudio`) y la barra de abajo pasa a ser la **barra de práctica** (`PracticeBar`, dentro del mismo `PlayerBar` que mide `--bar-h`; el reproductor se desmonta). **Salir** (en las opciones) o **Listo** (practicando) vuelven al reproductor. Volver al inicio o abrir otra partitura también salen. Usa el modo Esperar (`WaitPractice`, ver `docs/audio.md`, "Modo Esperar") o Con tempo (`TempoPractice`, E4-04, ver `docs/audio.md`, "Modo Con tempo"); el estado de las dos sesiones se lee con `usePracticeState` (`lib/tempoPractice.ts`) y la pantalla usa los campos que tienen en común (`PracticeState` de `lib/practiceView.ts`).

**Opciones** (lo primero que se ve; a 360 px con "Teclado MIDI" conectado: 351 px con Esperar y 375 px con tempo; en la compu 383 / 433 px. Con "Micrófono" escuchando, a 360 px: 399 px con Esperar, 441–459 px con tempo; en la compu 481 px con tempo):

- **Tocás con**: "En pantalla" / "Teclado MIDI" / "Micrófono" (segmentado; se recuerda en `partituras.entradaPractica`). Debajo de 440 px de ancho se ven los nombres cortos "Pantalla · MIDI · Micrófono" (`short` en `INPUT_OPTIONS`; el nombre accesible sigue siendo el largo), porque los tres enteros no entran en 360 px. Elegir MIDI llama `connectMidi()` en ese clic (también "Practicar" y "Empezar" si quedó recordado); elegir otra entrada llama `stopMidi()` (deja de escuchar el teclado y suelta sus notas; volver a MIDI reconecta, E4-13). Abajo se ve el estado: "Conectado: <nombre>"; con varios teclados, un selector "Teclado: Todos (N) / cada uno" (`selectMidiInput`); si falta algo, `state.message` en rojo (sin Web MIDI, sin HTTPS, permiso negado, nada enchufado…) y "Probar de nuevo" cuando sirve (negado, error). Sin HTTPS dice qué hacer, como el del micrófono: en desarrollo "usá la dirección https de «npm run dev:https»"; si no, "abrí la app con la dirección que empieza con https://".
- **Micrófono** (E4-06, ver `docs/audio.md`, "Micrófono (E4-06)"): elegirlo arranca el audio (`unlockAppleAudio` + `ensureRunning`, el micrófono entra por el AudioContext) y llama `connectMic()` en ese clic (también "Practicar" y "Empezar" si quedó recordado); elegir otra entrada llama `stopMic()`. Abajo (`MicStatus`): un **medidor chico** (barra verde, `role="meter"`, −60 a 0 dBFS) con "Escucho: Sol4" (la nota que detecta, con los nombres de la pieza; "–" si nada), así se sabe si escucha; si falta algo, `MIC_MESSAGES` en rojo (sin HTTPS, permiso negado, sin micrófono, ocupado, se cortó…) y "Probar de nuevo"; y una ayuda chica: "El micrófono escucha una nota por vez: en los acordes alcanza con una." + "Usá auriculares: si no, el micrófono también escucha el acompañamiento y el metrónomo." (solo si va a sonar algo: acompañamiento prendido o con tempo). Las sesiones van con `chordMode: 'any'` (`chordModeFor`, E4-11: una nota cualquiera de cada paso alcanza, también con "Las dos"; ver `docs/audio.md`).
- **Teclado de la compu**: siempre activo mientras se practica (`startComputerKeyboard()` al montar la barra), con cualquier entrada. En la compu (sin pantalla táctil) una ayuda chica: "Teclado de la compu: A…K blancas, W E T Y U negras, Z / X octava (A = Do4)" (la octava se actualiza).
- **Mano**: `HandPicker` con `purpose="practice"` ("Qué mano practicás"). Empieza en la mano elegida en el reproductor; no se guarda aparte.
- **Modo**: "Esperar" / "Con tempo" (`PRACTICE_MODES`). No se recuerda: empieza en Esperar.
- **Solo con tempo** (E4-04; compactado en E4-05 para que no tape la partitura):
  - **Velocidad** (fila propia, abajo del modo) de la práctica: − "75 % · ♩ = 75" + (de 25 a 150 %, por las paradas de `nudgeSpeed`: de a 5 hasta 50 % y de a 10 después). Empieza en la del reproductor y no se guarda.
  - **Ajustes ▾** (al lado del selector de modo; botón con `aria-expanded`, plegado de fábrica y no se recuerda): abre un recuadro abajo del modo con:
    - **Metrónomo** (interruptor; de fábrica prendido, se recuerda en `partituras.metronomo`). La cuenta de entrada suena igual.
    - **Latencia**: deslizador de 0 a 300 ms de a 10 con el valor al lado ("40 ms"), se recuerda en `partituras.latencia` (`useNumberPref` de `lib/prefs.ts`), con la ayuda de una línea "Subila si te marca «tarde» aunque toques justo." (`LATENCY_HELP`).
  - Ayuda del modo: "Cuenta de un compás y el cursor avanza solo: cada nota sale a tiempo, temprano, tarde o faltó." (con Esperar: "La partitura espera a que toques las notas justas."). En el celular (< 600 px) la de tempo va dentro de "Ajustes" y las filas de opciones van a 4 px en vez de 6.
  - Alto con tempo a 360 px: 375 px plegado, 551 px con "Ajustes" abierto (antes de E4-05 eran ~550 px siempre).
- **Acompañamiento** (la otra mano suena sola; de fábrica prendido, se recuerda en `partituras.acompanamiento`; apagado y sin tocar con "Las dos"; con el micrófono es otra preferencia, `partituras.acompanamientoMic`, **apagada de fábrica** porque sin auriculares el micrófono la escucha) y **Repetir** (`loop`). Interruptores tipo pastilla con `aria-pressed`, 44 px.
- **Desde qué compás**: el que estaba elegido para el reproductor (tocar un compás antes de entrar; `Player` lo avisa con `onStartChange`). "Desde el compás 5 · Desde el principio". Tocar un compás de la partitura mientras se practica lo cambia (en las opciones, el cursor va ahí; practicando, `restart({ fromMeasure, toMeasure: null })`). "Desde el principio" y "Toda la pieza" tienen 44 px de área táctil sin agrandar la línea (margen negativo; la línea sigue midiendo 36 px). Después de "Practicar estos compases" dice "Compases 3 a 7 · Toda la pieza" (el rango sigue para el próximo "Empezar" hasta tocar "Toda la pieza" o un compás de la partitura). Abajo de la partitura (en el celular, arriba: abajo la tapaba la barra; D-05) dice "Tocá un compás para practicar desde ahí."
- **Mientras carga** ("Cargando el piano…", "Preparando el micrófono…", "Preparando el sonido…"), todas las opciones se apagan (`disabled`, al 55 %; `HandPicker` tiene la prop `disabled`) menos **Salir**: "Empezar" decide en el clic qué esperar (piano, micrófono) y arranca con esas opciones (E4-13). El compás y el rango sí se leen al arrancar (`startRef`): tocar un compás de la partitura mientras carga hace empezar desde ahí.
- **Salir** y **Empezar** (52 px). Con tempo, "Empezar" espera siempre a que el audio ande (el reloj de la práctica es el del AudioContext): mientras, "Preparando el sonido…" (o "Cargando el piano…" si además hace falta el piano); si el audio no arranca, no empieza y avisa "Para practicar con tempo hace falta el sonido (la cuenta y el metrónomo)…". Con el micrófono también se espera a que ande el audio (el sonido entra por el AudioContext; si no, "Para escuchar el micrófono hace falta activar el audio…") y a que el micrófono esté listo (sin permiso no empieza: el motivo ya se ve arriba); mientras, "Preparando el micrófono…". Con Esperar, como antes: "Empezar" prepara el audio en el clic como `useEditAudio`: `unlockAppleAudio()` + `ensureRunning(tone)` sin `await` antes, y después `loadPiano(tone)`. Si hace falta el piano para empezar (se toca en pantalla, o hay acompañamiento y la introducción tiene que sonar) espera a que cargue ("Cargando el piano…"); con MIDI sin acompañamiento arranca enseguida y el piano carga atrás (para el teclado de la compu). Si Tone.js todavía no bajó: "Cargando el sonido… En un momento tocá «Empezar» otra vez." Si el audio no arranca o el piano no carga, se practica igual sin sonido y se avisa en rojo ("No pude activar el sonido…", "No pude cargar el sonido del piano: practicás sin sonido…").

**Alto máximo** (E4-13): la barra de práctica (`.practice-bar`) llega como mucho hasta 8 px debajo del encabezado (`max-height: calc(100dvh - safe-top - 65px)`, con `100vh` de respaldo) y lo que no entra se ve con scroll (`overflow-y: auto`, `overscroll-behavior: contain`). Solo pasa en pantallas bajas: a 360 × 600 con Micrófono + Con tempo + "Ajustes" abierto las opciones miden 616 px y la barra queda en 535 px con scroll hasta "Empezar". Practicando, el resultado y a 360 × 780 o en la compu no cambia nada (el reproductor y Corregir no usan esa clase).

**Practicando** (185 px a 360 px, 229 px en la compu):

- Arriba: "Compás 4 · 13 de 30" (paso actual de los que hay para tocar, y "· vuelta 2" con Repetir) y "12 bien · 3 mal" (verde / rojo); a la derecha **Opciones** (ícono de controles: descarta la sesión y vuelve a las opciones; "Empezar" arma una nueva) y **Listo**. Debajo, una barrita de avance (`role="progressbar"`).
- Mensajes en rojo si hacen falta (el teclado MIDI se desenchufó, se cortó el micrófono, problemas de sonido).
- **Sonido frenado** (E4-13): la pantalla lee `getAudio()` de la sesión (`PracticeSession`, `lib/practiceSession.ts`, E4-12) con `useSyncExternalStore(practice.subscribe, practice.getAudio)`. Si queda en `'blocked'` (el AudioContext no se pudo retomar: celular bloqueado, otra app), un aviso en rojo: "El sonido se frenó (¿se bloqueó el celular o cambiaste de app?). Tocá «Seguir» para volver a empezar desde el mismo compás." con **Seguir** (`practice.restart()` en el toque, que retoma el audio). Con la tarjeta del resultado dice "Tocá «Otra vez» para seguir." y no lleva botón.
- **Tocar un compás practicando** retoma el AudioContext dentro del toque (`ensureRunning` en `handleMeasureTap` de `App`, si no está `running`); la sesión vuelve a empezar después en un efecto (`restart`, que también lo intenta y avisa si no anda).
- Con el micrófono, una línea finita arriba del teclado con el medidor y "Escucho: Mi4" (a 360 px la barra pasa de 185 a ~198 px). El teclado no se puede tocar (como con MIDI) y muestra en verde / rojo lo que detecta.
- **Teclado animado** (ver abajo) y, en la compu, la ayuda del teclado de la compu.
- **Con tempo**: durante la cuenta, "Preparate" y el número de la cuenta (4, 3, 2, 1) en un círculo del color de acento que late con cada clic (sin animación con `prefers-reduced-motion`); con Repetir, "Vuelta 2: preparate". Tocando: "Compás 4 · tarde" (la última calificación: a tiempo en verde, temprano / tarde en ámbar, equivocada en rojo; desde 600 px de ancho también los ms, "tarde (+150 ms)") y "12 bien · 3 mal · ♩ = 96" (mal = equivocadas + faltaron; ♩ = el tempo medido, "♩ = –" mientras no alcanza; al pasar el mouse, el pedido).
- **Al terminar** (sin Repetir): la tarjeta del resultado (ver "Resultado al terminar (E4-05)"); el teclado y la barrita de avance se esconden.
- Si esa mano no tiene notas desde ese compás: "No hay notas de la mano izquierda desde el compás 5. Elegí otra mano o empezá desde otro compás."

**Teclado al practicar** (`Keyboard` con `practice`, `rangeMidis`, `rangeOptions`, `onKeyDown` / `onKeyUp`):

- **Próximas teclas** (`expected`): borde de 3 px y un punto, del color de la mano (no relleno: el relleno sigue siendo "está sonando", que muestra el acompañamiento). Las dos manos en la misma tecla: mitad y mitad. Los colores de mano ya contrastan ≥ 3:1 con las teclas (ver "Teclado animado").
- **Apretadas** (`pressed`): verde `#15803d` si estuvo bien, rojo `#dc2626` si no (los mismos en claro y oscuro: contra la tecla apagada, claro 5,0 / 3,4 y 4,8 / 3,5; oscuro 4,0 / 3,9 y 3,8 / 4,1, blanca / negra). Cada equivocada nueva vuelve a animar la tecla (`key` con `lastWrong.seq`).
- Nombres en las que suenan, las apretadas y las próximas.
- **Rango**: las notas de la mano practicada (con acompañamiento, las de las dos manos), con 1 blanca de aire y al menos 8 blancas (`practiceMidis`). Así lo que hay que tocar siempre está y las teclas son lo más anchas posible (con "Derecha" en la Oda a la alegría, 46 px).
- **Tocable con el dedo / mouse** solo con "En pantalla" (con MIDI es solo un dibujo): pointer events en el contenedor (`PointerKeys` de `lib/keyboard.ts`, un puntero por dedo, así entran acordes). Apoyar aprieta (`pressScreenNote`), levantar / `pointercancel` / salir del teclado suelta (`releaseScreenNote`), deslizar a otra tecla suelta la anterior y aprieta la nueva. En `pointerdown` se suelta la captura implícita del toque (si no, el dedo queda "pegado" a la primera tecla y no se entera de que salió). `touch-action: none` (no hace scroll ni zoom), sin menú del toque largo. Al desmontarse suelta todo.
- Tocable, las teclas pueden achicarse hasta **18 px** (en vez de 28) para no tener que deslizarlo (con el dedo tocando no se puede): a 360 px entran unas 2½ octavas (las dos manos de la Oda a la alegría, 17 blancas de 19,7 px). Si igual no entra, sigue a las próximas teclas (si no entran las dos manos, a la derecha). Alto: 104 px en el celular, 124 px desde 600 px.
- Para lectores de pantalla es un grupo con una descripción (no anuncia cada nota).

**Sonido**: `startUserNoteSound()` (`lib/practiceSound.ts`) hace sonar con el piano compartido las notas de `'screen'` y `'computer'` mientras están apretadas (`triggerAttack` al apretar con la fuerza del evento, `triggerRelease` al soltar; la misma altura de dos fuentes se suelta con la última); las de `'midi'` no (suena el Casio) y las de `'mic'` tampoco (ya sonaron afuera y el micrófono las volvería a escuchar). Si el piano no cargó, no suenan. Tocar una tecla en pantalla también retoma el `AudioContext` si el celular lo cortó.

**Partitura**: los compases con notas equivocadas, y con tempo también los que tienen notas que faltaron (`measureHeat(state.measures)` de `lib/practiceResult.ts` → `errorMeasures` de `ScoreView`), llevan un tinte rojo (`#e5484d`, con `markMeasures`), distinto del amarillo de los dudosos, **más fuerte cuantos más errores** (E4-05): 1 error al 16 %, 2 al 30 %, 3 o más al 46 %. Las notas negras siguen leyéndose (el papel es siempre blanco) y la lista de los peores también está escrita en la tarjeta del resultado, así no depende solo del color. Se pintan mientras se practica y quedan al terminar; se borran al salir o al empezar otra sesión. El cursor marca el paso que hay que tocar; al salir se esconde y vuelve al principio.

**Al salir** (`Listo`, `Salir`, volver al inicio): `dispose()` de la sesión, se desactiva el teclado de la compu, se suelta lo de la pantalla, se corta el sonido de lo apretado, `stopMidi()` y `stopMic()` (detiene las pistas: se apaga el aviso de "usando el micrófono").

Probado en Chromium sin ventana (Playwright) con el ejemplo, a 360 × 780 (táctil) y 1280 × 800, claro y oscuro: tocar un compás en el reproductor y entrar arranca ahí ("Desde el compás 3", "Desde el principio" vuelve al 1); 12 pasos con el teclado en pantalla (con dos equivocadas: 12 bien · 2 mal, dos compases en rojo) y el piano suena; un dedo de verdad (CDP) aprieta, al deslizar pasa a la otra tecla y al salir del teclado suelta, sin mover la página; el mouse igual; el teclado de la compu toca 10 pasos y suena; se termina la pieza ("¡Terminaste! 30 de 35 notas bien."); con un MIDI simulado (`navigator.requestMIDIAccess` de mentira) se ve "Conectado", las dos manos avanzan, el canal 10 se ignora, una equivocada cuenta y **no suena nada** de la app; con acompañamiento y "Derecha" por MIDI suenan solo las 2 notas de la izquierda; tocar un compás practicando vuelve a empezar desde ahí; MIDI recordado con dos teclados muestra el selector; sin Web MIDI, el mensaje. Falta probar con el Casio de verdad (E4-10) y en un iPhone.

Con tempo (E4-04), probado igual a 360 × 780 y 1280 × 800 con un teclado MIDI de mentira que toca la derecha con su momento (ver `docs/audio.md`, "Modo Con tempo"): opciones, cuenta "Preparate 4", "Compás 3 · a tiempo / 9 bien · 1 mal · ♩ = 102", el final con las calificaciones y los compases en rojo, 50 % con latencia 100 ms y Repetir ("Vuelta 2: preparate 4"). Capturas en el scratchpad de la sesión (`e4-04/`).

E4-13, probado igual a 360 × 600, 360 × 780 y 1280 × 800, claro y oscuro (con el piano demorado 2,5 s y un backend de mentira con 2 compases dudosos): mientras dice "Cargando el piano…" están apagadas todas las opciones menos "Salir", tocar "Izquierda" no hace nada y la sesión arranca con "Derecha"; tocar el compás 1 mientras carga la hace empezar desde ahí; "Desde el principio" mide 44 px y la línea 36; MIDI → Pantalla → Micrófono deja 0 oyentes del teclado y volver a MIDI lo reconecta (1 oyente, la nota llega); a 360 × 600 con Micrófono + Con tempo + Ajustes la barra empieza en 65 px (el encabezado termina en 57) y se llega a "Empezar" con scroll; el aviso de dudosos se esconde al practicar y vuelve con "Listo".

Decisiones tomadas por defecto (a confirmar con Benjamin): acompañamiento prendido de fábrica; "Repetir" repite desde el compás elegido hasta el final (no hay "hasta el compás"); la mano de práctica empieza en la del reproductor y no se guarda aparte; "Opciones" descarta la sesión en curso; con Esperar la velocidad del acompañamiento es la del reproductor (no hay control); con tempo hay velocidad propia que empieza en la del reproductor y no se guarda; el modo no se recuerda; metrónomo prendido de fábrica.

## Resultado al terminar (E4-05)

Al terminar una práctica sin Repetir, la barra muestra una **tarjeta del resultado** (`ResultCard` en `PracticeBar.tsx`, cuentas y textos en `lib/practiceResult.ts`) en lugar del teclado. A 360 px mide 231 px con Esperar y 287 px con tempo (en la compu 231 / 256 px).

- **Porcentaje grande** ("88 %", "notas bien"), entero **hacia abajo** (100 % solo sin ningún error; `resultPercent`):
  - Esperar: `bien / (bien + equivocadas)`.
  - Con tempo: `(a tiempo + temprano + tarde) / (notas esperadas + equivocadas)`, con notas esperadas = tocadas + faltaron. Temprano y tarde cuentan como bien; cuántas a tiempo va aparte en el desglose.
  - Sin nada para contar (no hubo notas ni equivocadas): sin porcentaje, solo "¡Terminaste!".
- Al lado: "¡Terminaste!" (con "(compases 3 a 5)" si no fue la pieza entera) y la línea del **mejor resultado** (ver abajo).
- **Desglose** en pastillas (`resultBreakdown`): Esperar "30 bien · 4 equivocadas"; con tempo "23 a tiempo · 1 temprano · 2 tarde · 4 faltaron · 1 equivocada" (siempre las cinco; las que son 0 en gris). Colores: verde bien / a tiempo, ámbar temprano / tarde, rojo faltaron / equivocadas (los de la app: ≥ 4,7:1 sobre la pastilla en claro y oscuro).
- Con tempo: "Tocaste a ♩ = 96 (pedido: 100)." o, si no alcanzaron las notas para medirlo, "No alcanzaron las notas para medir tu tempo (pedido: ♩ = 100)." (`tempoResultText`).
- **Más errores**: "Más errores: compases 4, 3 y 7." (los 3 con más equivocadas + faltaron, de más a menos; a igual cantidad, el primero; `worstMeasures`) o "¡Sin errores!". En la partitura se pintan todos con intensidad según la cantidad (ver "Partitura" en "Práctica").
- **Practicar estos compases (3 a 7)** (solo si hubo errores): `restart({ fromMeasure, toMeasure, loop: true })` de la misma sesión (mismo modo, mano, velocidad, entrada; con tempo también el `meter` de ese compás). Prende **Repetir** y deja el rango para el próximo "Empezar" (en las opciones: "Compases 3 a 7 · Toda la pieza"). El rango (`practiceRange`):
  - del primer al último compás con errores si entran en **8 compases** (`MAX_PRACTICE_SPAN`, unas dos frases);
  - si están más separados, la **ventana de 8 compases seguidos con más errores** (a igualdad, la más corta y después la primera), recortada del primero al último compás con errores que tiene. Así no se propone repetir casi toda la pieza por dos errores sueltos lejos.
  - Tocar un compás de la partitura o "Toda la pieza" deja el rango.
- **Opciones**, **Otra vez** (`restart()`, mismo rango) y **Listo** siguen.
- La parte de arriba (porcentaje, título, mejor) es `role="status"`.

**Mejor resultado por partitura** (en el dispositivo, `localStorage` `partituras.mejores`):
- JSON `{ clave: { t: ms, r: { "wait.right": { p: %, d: ms, s?: velocidad } } } }`. **Clave** = `scoreKey(original)`, la misma de "Lo que se recuerda de cada partitura" (hash del MusicXML original; la pasa `App` como `scoreKey`). Adentro, uno por **modo y mano** (`bestSlot`: `wait.both`, `tempo.right`…). Con tempo se guarda también la velocidad (`s`).
- Se calcula **una vez por final** (`useLayoutEffect` cuando `finished` pasa a `true`): se lee lo guardado, se compara (`compareBest`) y, si la práctica **cubrió la pieza entera** de esa mano (`coversWholePiece`: del primer al último compás con notas de esa mano; empezar en el compás 1 aunque esa mano entre después también vale) y es **mayor** que el guardado (o no había), se guarda (`withBest`). Igualarlo no lo cambia.
- Qué dice (`bestText`): "¡Tu mejor resultado!" (primera vez) / "¡Tu mejor resultado! Antes: 80 %." / "Igualaste tu mejor resultado." / "Tu mejor: 92 %." Con tempo, si el mejor fue a otra velocidad: "(al 75 %)". Una parte: "Para tu mejor resultado (88 %) cuenta la pieza entera." y no se guarda.
- Igual que `scorePrefs`: lo roto se descarta al leer (`parseBestStore`), se recuerdan las últimas 200 partituras (`MAX_SCORES`, las que hace más que no mejoran se olvidan), y `setPref` aguanta el `localStorage` lleno o bloqueado (vale mientras la app está abierta). Sin clave (no debería pasar en la pantalla de partitura) no se muestra ni se guarda.

Probado en Chromium sin ventana (Playwright) con el ejemplo, "Derecha" y un teclado MIDI de mentira, a 360 × 780 (táctil) y 1280 × 800, claro y oscuro:
- Esperar con 4 equivocadas (2 + 1 en el compás 3, 1 en el 6): "88 % · ¡Tu mejor resultado! · 30 bien · 4 equivocadas · Más errores: compases 3 y 6 · Practicar estos compases (3 a 6)"; compás 3 al 46 % y 6 al 16 %; se guarda `wait.right: 88`.
- Recargar y tocar con 6 equivocadas: "83 % · Tu mejor: 88 %." (no cambia lo guardado). "Practicar estos compases (1 a 7)" arranca "Compás 1 · 1 de 27" con Repetir; en las opciones "Compases 1 a 7 · Toda la pieza". Sin Repetir, terminar el rango con 1 equivocada: "96 % · ¡Terminaste! (compases 1 a 7) · Para tu mejor resultado (88 %) cuenta la pieza entera." y no se guarda.
- Con tempo (el pianista de E4-04 con dos tarde, una temprano, tres sin tocar y una equivocada): "83 % · 23 a tiempo · 1 temprano · 2 tarde · 4 faltaron · 1 equivocada · Tocaste a ♩ = 100 (pedido: 100). · Más errores: compases 3, 4 y 7 · Practicar estos compases (3 a 7)"; se guarda `tempo.right: 83, s: 100`; el botón arranca "Preparate 4" en el compás 3; "Listo" deja el Transport frenado.

Decisiones tomadas por defecto (a confirmar con Benjamin): porcentaje hacia abajo; temprano / tarde cuentan como bien en el porcentaje; el mejor con tempo es uno por mano sin importar la velocidad (se muestra a qué velocidad fue); el rango de "Practicar estos compases" (8 compases); al terminar se esconde el teclado; "Ajustes" plegado de fábrica.

## Entender (E5-04)

Un modo como Corregir y Practicar (no se mezclan): botón **Entender** (lamparita) en el encabezado, antes de Practicar. Frena el reproductor y la barra de abajo pasa a ser el panel (`ExplainPanel`). **Listo** vuelve al reproductor; volver al inicio o abrir otra partitura también salen.

- **Dónde**: en el celular, una hoja que sube desde abajo (hasta el 58 % del alto, 520 px como mucho, con scroll adentro); desde 900 px de ancho, un panel fijo a la derecha de 380 px y la partitura se corre. La hoja pone su alto en `--bar-h` (en la compu, 0).
- **Al abrir**: si hay una guardada, se muestra; si no, se pide sola (`explainScore`: "Mandando la partitura…" y después el `message` del trabajo, con **Cancelar**). Si falla, el error del backend y "Probar de nuevo". Cancelar sin una guardada: "Cancelaste la explicación." y "Pedir la explicación".
- **Contenido**: lo elegido (arriba), el resumen, "Explicación básica, armada con el análisis de la partitura (sin IA)." si `source` es `simple`, los `warnings` del trabajo (por ejemplo, cuando la IA falló y se usó la simple), **Partes** (las secciones, con su letra, título y compases), **Lo importante**, **Lo difícil** (las que tienen compases se pueden tocar; las generales son texto) y **Cómo practicarla**.
- **Elegir**: tocar una parte o una dificultad la muestra arriba, **resalta sus compases** en azul suave (`#3b82f6` al 20 %, distinto del amarillo de los dudosos y del rojo de la práctica) y lleva el primero a la vista. Tocar un compás de la partitura muestra su sección, su frase y sus dificultades, y resalta la frase que lo tiene (si no hay, la sección; si no, el compás); ahí la partitura no se mueve. La ✕ deja de mirar.
- **Escuchar esta parte / este compás**: suena del primer al último compás de lo elegido, con la velocidad y la mano del reproductor, y frena sola al terminar (`playFrom(compás, { to, speed, hands })` de `useEditAudio`, que usa `toStep` de `schedulePlayback`: corta en el primer paso de un compás mayor o que vuelve atrás por una repetición, `endStepOfMeasure`). Mientras suena dice **Parar**.
- **Guardado**: en IndexedDB (`lib/library.ts`, base `partituras` **versión 2**, almacén `explanations` con clave `key`), un registro por partitura: `{ key, contentKey, explanation, warnings, savedAt }`. Se eligió IndexedDB y no `localStorage` porque una explicación puede pesar varios KB. `key` = `scoreKey(original)`, la misma clave de "Lo que se recuerda de cada partitura" (así sirve también para el ejemplo y los MusicXML abiertos directo, que no siempre están guardados). Si no se puede guardar, se muestra igual y avisa que la próxima vez hay que pedirla de nuevo.
- **La partitura cambió**: `contentKey(xml)` (`lib/explain.ts`) es un hash de las **notas** (parte, compás, pentagrama, voz, momento, altura, figura, acorde, adorno; con `indexNotes`), no del texto: no cambia por la forma de escribir el XML ni por la digitación (E5-05) y sí al corregir una nota. Si la de ahora no es la de cuando se pidió: "La partitura cambió desde esta explicación." con **Volver a pedir** (también está siempre en el encabezado del panel).
- `cleanExplanation(result, compases)` deja el resultado en el formato esperado: sin resumen no sirve; partes con compases que no existen se descartan (el final se recorta); dificultades con compases ordenados y sin repetir (pueden quedar vacías: generales).

Decisiones tomadas por defecto (a confirmar con Benjamin): se pide sola al entrar si no hay una guardada; tocar un compás resalta su frase (o sección) entera; "Escuchar" usa la velocidad y la mano del reproductor.

## Digitación (E5-05)

Menú ⋯ → **Digitación** (`menuitemcheckbox`, apagada de fábrica, se recuerda en `partituras.digitacion`).

- **Prenderla**: si la partitura no tiene dedos sugeridos, se piden solos (`requestFingering(xml, 'both')` → `POST /api/fingering`; "Pidiendo la digitación…" arriba de la partitura) y el MusicXML que vuelve queda como **una versión nueva** de la partitura (se puede deshacer desde Corregir y se guarda sola como una corrección: sobrevive a recargar; el ejemplo y los MusicXML abiertos directo quedan guardados en "Tus partituras" desde ahí). Se pide una vez por versión (hash del texto) y no mientras se corrige o se practica; si mientras tanto la partitura cambió o se empezó a practicar, la respuesta se descarta y se vuelve a pedir después. Con `X-Fingering-Missing` > 0, un aviso suave que se cierra: "Quedaron N notas sin dedo sugerido (pasa en acordes o pasajes muy apretados)." Si falla, el error y "Probar de nuevo".
- **Números de compás** (D-02): con dedos en el dibujo, `ScoreView` pone `EngravingRules.RenderMeasureNumbersOnlyAtSystemStart = true` antes de cada `render` (solo al principio de cada renglón, como en las ediciones impresas): en el medio del renglón quedaban pegados a los dedos de arriba. Sin dedos, todos los compases llevan número como siempre.
- **Apagarla**: solo esconde. OSMD 2.3.1 no deja de dibujar los dedos con `EngravingRules.RenderFingerings = false` (se quedan los del dibujo anterior), así que `ScoreView` dibuja **una copia sin ningún `<fingering>`** (`withoutFingerings`; los índices de los `<note>` no cambian). Lo guardado no se toca. Prender o apagar vuelve a cargar el dibujo (como una corrección).
- **Sugeridos y escritos a mano** (E5-09): el backend pone cada dedo en su propio `<technical id="sug-N">` (con `placement` `above` derecha, `below` izquierda). Los escritos a mano pueden traer `placement` (MuseScore, Finale) pero no ese `id`, así que la marca de "sugerido" es el `id`, no `placement`. Todo lo que borra (corregir, "Quitar digitación sugerida") saca **solo los `<technical id="sug-…">`** enteros. El conteo `countSuggestedFingerings` es sobre el texto. Los sugeridos de antes de E5-09 (con `placement` y sin `id`) quedan como escritos a mano.
- **Al corregir** (`editDocument` en `lib/scoreEdit.ts`): cualquier edición le saca el dedo sugerido a la nota corregida y a todo su acorde (`removeSuggestedFingering`, también los `<technical>` / `<notations>` que quedan vacíos). Al salir de Corregir, con la digitación prendida: "Corregiste notas que tenían dedo sugerido: ahora no lo tienen." con **Actualizar digitación** (también en el menú ⋯ mientras haya dedos sugeridos): vuelve a pedirla con la versión actual; el backend respeta los dedos que ya están y los usa de ancla, así solo se completan los que faltan.
- **Quitar digitación sugerida** (menú ⋯, si hay): saca los sugeridos como una versión nueva y apaga el interruptor.
- **Teclado animado y práctica**: con la digitación prendida, el dedo (1–5) va en un circulito blanco con borde del color de la mano, en el lugar del punto de "próxima tecla" (`.kb-finger`): en las teclas que suenan (reproductor) y en las próximas a tocar (práctica, prop `fingers` de `Keyboard` y `PracticeBar`). El dedo sale de OSMD (`Note.Fingering.value`, `parseFinger`: el primer número de 1 a 5) en `extractScore` (`PlayNote.finger`), pasa por `pressKeys` (`ActiveKey.finger`, el del último ataque de esa tecla) y por `expectedNotes` / Con tempo (`ExpectedNote.finger`). Sin dedo, todo queda como antes (la propiedad no aparece).

Decisiones tomadas por defecto (a confirmar con Benjamin): se pide para las dos manos; al prenderla se pide sola también al abrir otra partitura sin dedos; corregir saca el dedo de todo el acorde; apagar esconde también los dedos escritos a mano.

Probado E5-04 y E5-05 en Chromium sin ventana (Playwright) con el ejemplo y `/api` simulado (`page.route`), a 360 × 780 (táctil) y 1280 × 800, claro (y 360 oscuro sin capturas): progreso y Cancelar; resumen, "Explicación básica…", el aviso del fallback, partes, dificultades y consejos; tocar "La respuesta" resalta 4 compases en azul; "Escuchar esta parte" suena y frena sola a los 9,7 s (4 compases a ♩ = 100); tocar una nota de la partitura muestra "Compás 1 · compases 1 a 4"; la segunda vez usa la guardada; botones de 44 px o más; hoja de 452 px a 360 px y panel de 380 px a la derecha en la compu. Digitación: 38 dedos dibujados, aviso de 1 nota sin dedo, sigue después de recargar sin volver a pedir, apagada no dibuja ninguno, el dedo "3" en la próxima tecla al practicar, corregir una nota ofrece "Actualizar digitación" y manda los dedos que quedan; después de corregir, Entender avisa "La partitura cambió desde esta explicación".

## Manos separadas (E3-04)

`components/HandPicker.tsx`: selector segmentado **"Las dos / Derecha / Izquierda"** en la fila del botón Teclado (en lugar de la leyenda de colores de E3-02: cada opción lleva su cuadradito, azul, naranja o mitad y mitad). Se ve también con el teclado oculto.

- Grupo (`role="group"`, "Qué mano suena") de tres botones con `aria-pressed`, como "Notas: Do Re Mi | C D E". La elegida es una pastilla clara con sombra sobre el fondo gris.
- 44 px de alto (el borde transparente de 3 px deja la pastilla un poco adentro sin achicar el toque). La fila pasó de 40 + 8 a 44 + 4 px: la barra mide lo mismo (~227 px a 360 px, ~247 px en la compu).
- A 360 px entra justo: hasta 400 px de ancho se achican un poco las letras (0,76 rem), el relleno, el borde y el botón Teclado (sobran ~6 px).
- La elección se recuerda por partitura (ver "Lo que se recuerda de cada partitura") y se pasa al `Player` (`hands`); se puede cambiar mientras suena (ver `docs/audio.md`, "Manos separadas"). Una partitura nueva empieza en "Las dos".

## Lo que se recuerda de cada partitura (E3-05)

`lib/scorePrefs.ts`: velocidad (25–150 %) y mano ("Las dos / Derecha / Izquierda") de cada partitura, en `localStorage` (`partituras.porPartitura`, un JSON `{ clave: { s: velocidad, h: mano, t: ms } }`).

- **Clave** = `scoreKey(original)`: hash (cyrb53) del **MusicXML original** de la partitura + su largo. Se eligió esto en vez del `id` de IndexedDB porque el ejemplo y los MusicXML abiertos directo no se guardan hasta la primera corrección (y cada vez que se abren tienen otro `id`); el original es el mismo cada vez que se abre el mismo archivo, se conserva en la partitura guardada y no cambia al corregir. Dos lecturas iguales comparten lo recordado (está bien: es la misma partitura).
- `useScorePrefs(clave)` → `[{ speed, hands }, update(cambio)]` (con `useSyncExternalStore` sobre `lib/prefs.ts`: `readPref`, `setPref`, `subscribePrefs`). Lo que no está o está mal vale de fábrica (100 %, las dos); si vuelve a quedar todo de fábrica se borra la entrada. Se recuerdan las últimas 200 partituras tocadas; las más viejas se olvidan. Borrar una partitura de "Tus partituras" no borra su entrada (es chica y se va sola con ese límite).
- Funciones puras (`clampSpeed`, `nudgeSpeed`, `realTempo`, `scoreKey`, `parseStore`, `prefsFrom`, `withPrefs`) con pruebas en `tests/scorePrefs.test.ts`.

## Nombres de notas (E3-03)

`lib/noteNames.ts`: `noteName({ step, alter }, 'es' | 'en', octava?)` → "Do", "Fa♯", "Si♭", "C", "F♯", "B♭", "Do4" (octava 4 = la del do central, como en el editor). Alteraciones dobles con dos signos (♯♯, ♭♭).

- **En el teclado**: cada tecla que suena muestra su nombre en una etiqueta clara abajo (en las negras puede salirse un poco a los costados), y los **Do** muestran siempre "Do3", "Do4"… en gris (`#55515c`: 7,7:1 en claro, 6,1:1 en oscuro) como referencia (un Do que suena lleva también la octava). Las teclas solo tienen la altura MIDI: el nombre sale de **cómo la escribe la pieza** (`pieceSpellings`: para cada clase de altura, la forma más usada en el MusicXML, así una pieza con Fa♯ no muestra Sol♭); si la pieza no usa esa altura, blancas naturales y negras con ♯ (con ♭ si la armadura del principio tiene bemoles).
- **En la partitura** (menú ⋯ → **Nombres en la partitura**, apagado de fábrica): `drawNoteNames` (`lib/noteMap.ts`) escribe el nombre de cada nota con la altura escrita en el MusicXML (grado y `<alter>`, el sonido real: un Fa con la armadura de Sol mayor dice "Fa♯"). Usa las notas apareadas de `mapNotes` (posición de la cabeza en unidades de OSMD).
  - Van **abajo de cada pentagrama**, todos los de un renglón a la misma altura (más abajo si alguna nota baja con líneas adicionales). Las notas que suenan juntas en el mismo pentagrama (acorde, dos voces) van una debajo de la otra, la más aguda arriba; la misma nota en dos voces, una vez. Sin adornos ni silencios.
  - Color según la mano (como el teclado, pero oscuros para leerse sobre el papel blanco): derecha `#1d4ed8`, izquierda `#b45309`. La mano sale con la misma regla que el reproductor (`handForStaff`): con un solo pentagrama en la parte vale la **primera** clave del pentagrama (la de su primera nota o silencio en el MusicXML), así un cambio de clave en el medio no cambia el color; con borde blanco (`paint-order: stroke`) por si pasan sobre una línea o una plica. Letra del sistema, seminegrita, 1,25 espacios de pentagrama, pero nunca menos de **10 px en la pantalla** (en el celular, con el zoom chico, se agranda).
  - Para que entren, con los nombres prendidos se agrandan las distancias entre pentagramas y sistemas de OSMD (`BetweenStaffDistance`, `MinSkyBottomDistBetweenStaves`, `StaffDistance`, `MinSkyBottomDistBetweenSystems`) en `max(1,25, 1 / zoom) × 2,3` unidades, y se vuelve a dibujar. Cambiar Do Re Mi / C D E no redibuja, solo reescribe los nombres.
  - Se vuelven a escribir después de cada `render()` (zoom, ancho, corrección), en un `<g class="note-names">` al final del SVG (encima de todo, sin recibir toques).
  - **Mientras se corrige no se ven** (estorban para tocar las notas), pero el lugar entre pentagramas queda, así la partitura no salta al entrar y salir.
  - Acordes de 3 o más notas: la tercera línea puede quedar cerca del pentagrama de abajo (solo se deja lugar para una línea).
- **Menú ⋯**: "Nombres en la partitura" (`menuitemcheckbox` con un tilde) y "Notas: Do Re Mi | C D E" (dos botones con `aria-pressed`, 44 px de alto; vale para el teclado y la partitura). Tocarlos no cierra el menú.

## Preferencias

Se guardan en `localStorage` con claves `partituras.…` (`lib/prefs.ts`; si no hay localStorage o no se puede guardar, valen mientras la app está abierta: `readPref` lee primero lo elegido en esta sesión, así el cambio se ve aunque guardar falle). `usePref` / `useFlagPref` las comparten entre componentes (`useSyncExternalStore`).

| Clave | Valores | Qué es |
| --- | --- | --- |
| `partituras.sonidoAlCorregir` | `1` / `0` | Sonido al corregir (`useEditAudio`, ver `docs/audio.md`) |
| `partituras.teclado` | `1` / `0` (de fábrica `1`) | Teclado animado visible |
| `partituras.nombresNotas` | `es` / `en` (de fábrica `es`) | Nombres Do Re Mi o C D E (teclado y partitura) |
| `partituras.nombresEnPartitura` | `1` / `0` (de fábrica `0`) | Nombres abajo de cada nota en la partitura |
| `partituras.porPartitura` | JSON (ver "Lo que se recuerda de cada partitura") | Velocidad y mano de cada partitura (E3-05) |
| `partituras.entradaMidi` | id de Web MIDI (vacío = todos) | Teclado MIDI elegido para practicar (`lib/noteInput.ts`, E4-01) |
| `partituras.entradaPractica` | `screen` / `midi` / `mic` (de fábrica `screen`) | Con qué se practica: en pantalla, teclado MIDI (E4-03) o micrófono (E4-06) |
| `partituras.acompanamiento` | `1` / `0` (de fábrica `1`) | Al practicar una mano, la otra suena sola (E4-03) |
| `partituras.acompanamientoMic` | `1` / `0` (de fábrica `0`) | Lo mismo cuando se practica con el micrófono (sin auriculares el micrófono lo escucha; E4-06) |
| `partituras.metronomo` | `1` / `0` (de fábrica `1`) | Metrónomo al practicar con tempo; la cuenta de entrada suena igual (E4-04) |
| `partituras.latencia` | entero 0–300 (ms, de fábrica `0`) | Latencia del teclado / adaptador que se compensa al practicar con tempo (E4-04) |
| `partituras.mejores` | JSON (ver "Resultado al terminar") | Mejor resultado de cada partitura por modo y mano (E4-05) |
| `partituras.digitacion` | `1` / `0` (de fábrica `0`) | Digitación en la partitura, el teclado y la práctica (E5-05) |
| `partituras.recientes` | JSON (hasta 8 `RecentEntry`, ver `lib/shelf.ts`) | Últimas partituras abiertas, para "Seguí donde dejaste" (D-06) |
| `partituras.nivel` | `fácil` / `intermedia` / `difícil` (de fábrica `fácil`) | Nivel de las recomendadas del inicio (D-06) |

## Guardado en el dispositivo (E2-05)

Sin cuentas: todo queda en el navegador (IndexedDB), en este dispositivo. `lib/library.ts` usa IndexedDB a mano (sin librerías): base `partituras` (versión 3), almacén `scores` con clave `id` (desde la versión 2, `explanations`: ver "Entender (E5-04)"; desde la versión 3, `practice`: ver "Progreso (D-06)"). Subir de versión solo crea los almacenes que faltan (`onupgradeneeded`): lo guardado antes no se toca (prueba de la migración 2 → 3 en `tests/library.test.ts`).

```ts
type SavedScore = {
  id: string                 // crypto.randomUUID (o uno armado a mano si no hay https)
  title: string              // el de OSMD, o el nombre del archivo sin extensión
  composer: string
  filename: string
  createdAt: number          // ms
  updatedAt: number          // ms; la lista se ordena por esto
  originalXml: string        // el MusicXML leído, sin correcciones
  musicxml: string           // el corregido actual
  doubtful: { measure: number; reason: string }[]  // dudosos que faltan revisar
  warnings: string[]
}
```

Funciones: `saveScore` (guarda o reemplaza; resuelve cuando la transacción quedó escrita), `getScore(id)` (o `null`), `listScores()` (resúmenes sin los XML, la más reciente primero, con `doubtfulCount`, `originalId`, `easyLevel`, `easyTranspose` y `fromCatalog`), `deleteScore(id)`, `musicXmlFilename(título)`, `cleanDoubtful(lista, compases?)` (con la cantidad de compases saca también los que no existen).

**Conexión perdida** (E2-13): si el navegador cierra la conexión solo (Safari al volver de segundo plano; evento `close`) o otra pestaña pide otra versión (`versionchange`), se olvida y la próxima operación abre una nueva. Si una operación falla porque la conexión estaba cerrada (`InvalidStateError`), se reabre y se prueba **una vez** más.

**Cuándo se guarda** (`App.tsx`, sin botón "Guardar"):

- Lo leído por el servidor se guarda solo apenas OSMD lo dibuja (si no se puede dibujar, no se guarda).
- El ejemplo y los MusicXML abiertos directo se guardan recién con la **primera corrección** (así abrir el ejemplo no llena la lista). Desde ahí se siguen guardando aunque se deshaga todo.
- Después de cada cambio (corrección, deshacer, rehacer, "Revisado") se guarda con 700 ms de espera; si llegan varios seguidos, va el último. Solo se escribe si cambió algo (XML, título, compositor o dudosos).
- Al volver al inicio, al pasar a otra app (`visibilitychange` oculto) o al cerrar (`pagehide`) se guarda en el momento lo que estaba esperando.
- En el encabezado, debajo del título, aparece "Guardando…" / "Guardado" (verde) por 2,5 s en lugar del compositor. Si falla (lleno, modo privado), un aviso rojo arriba de la partitura pide descargar el MusicXML.
- La primera vez se pide `navigator.storage.persist()` para que el navegador no lo borre si se queda sin espacio.

**Mis partituras** (sección propia desde D-06): ver "Secciones y rutas (D-06)". Tocar una ficha abre la versión corregida con sus dudosos (sin historial de deshacer); borrar pide confirmación (`window.confirm`).

**Descargar MusicXML**: en el menú **⋯** del encabezado. Nombre = título sin `\ / : * ? " < > |` ni caracteres de control, hasta 80 letras, `.musicxml` (si queda vacío, `partitura.musicxml`). En pantallas táctiles, si el navegador puede compartir archivos (`navigator.canShare({ files })`, el iPhone) abre la hoja de compartir ("Guardar en Archivos", etc.); si no, o en la compu (donde compartir abriría un diálogo en vez de bajarlo), descarga con un link (`<a download>` con un Blob `application/vnd.recordare.musicxml+xml`).

**Menú ⋯** (`components/Menu.tsx`; si no entra en la pantalla se corre hacia adentro): se cierra tocando afuera o con Esc (el Esc no llega al editor). En el celular (< 600 px) las lupas −/+ pasan adentro del menú ("Tamaño"), porque en el encabezado no entran junto a "Corregir"; en la compu siguen en el encabezado. Después: "Nombres en la partitura", "Notas: Do Re Mi | C D E" (ver "Nombres de notas"), "Digitación" con "Actualizar digitación" / "Quitar digitación sugerida" (ver "Digitación (E5-05)") y "Descargar MusicXML".

## Compases dudosos (E2-06)

Vienen del servidor en `doubtful_measures` (ver `docs/arquitectura.md`): número de compás desde 1 = posición del `<measure>` en la parte + 1 (`NoteInfo.measure + 1`, `SourceMeasure.measureListIndex + 1`). Se guardan con la partitura y se van sacando al revisarlos. El ejemplo y los MusicXML abiertos directo no tienen.

- **Marca**: `markMeasures` (`lib/noteMap.ts`) pone un `<rect class="measure-mark">` amarillo suave (`#ffc93c`, 32 %) al principio del SVG (detrás de todo, también de la marca de la nota elegida), del ancho del compás y de todos los pentagramas del sistema, con un poco de aire arriba y abajo. Se vuelve a dibujar después de cada `render()` (zoom, ancho, corrección) y cuando cambia la lista.
- **Aviso arriba** (fuera de Corregir y de Practicar, E4-13): "La lectura no está segura de N compases. Revisalos: están marcados en amarillo." (con 1: "…de 1 compás. Revisalo: está marcado en amarillo.") con ‹ **Revisar** ›. Mientras se practica se esconde (las marcas amarillas siguen). Cualquiera de los tres pasa a Corregir y elige la **primera nota** del compás dudoso (siguiente o anterior a la nota elegida, dando la vuelta); la nota se lleva a la vista como siempre.
- **En Corregir**, arriba de la barra de corrección (prop `top` de `EditBar`): si la nota elegida está en un compás dudoso, "Compás N: motivo" con ‹ › y **Revisado**; si no, "N compases para revisar" con ‹ ›. "Revisado" lo saca y pasa al siguiente que quede.
- El motivo (`DoubtText`) ocupa hasta 2 líneas. Si no entra, aparece **"más"** tapando el final de la segunda línea (así no le quita ancho al texto); tocando el texto (o Enter en "más", con `aria-expanded`) se ve entero a lo ancho de la tira, con los botones abajo y scroll si pasa de 7 líneas. Al pasar a otro compás vuelve a achicarse.
- Al abrir (leída, guardada) se sacan los dudosos con número mayor que la cantidad de compases de la partitura (`cleanDoubtful(lista, compases)`).
- Corregir una nota de un compás dudoso también lo saca. Todo se guarda solo.

## Subida

- PDF o imagen (PNG, JPG, WEBP), hasta 20 MB (se chequea antes de subir). "Sacar una foto" es un `<input type="file" accept="image/*" capture="environment">`; se muestra solo con pantalla táctil (`(pointer: coarse)`), donde es la acción principal. En la compu el botón principal es "Elegir una foto o un PDF".
- MusicXML (`.musicxml`, `.xml`) se lee con `file.text()` sin pasar por el backend; se valida que tenga `<score-partwise` o `<score-timewise` y después con `checkMusicXml` (ver "MusicXML roto"). `.mxl` comprimido todavía no.

### MusicXML roto (E2-11)

El navegador no tira error con un XML mal formado: `DOMParser` devuelve lo que pudo leer y agrega un `<parsererror>` (Chrome adentro de la raíz, Firefox como raíz), y OSMD dibuja lo que hay. Por eso **todo lo que se abre** (archivo, ejemplo, lo que devuelve el servidor y lo guardado) pasa antes por `checkMusicXml(texto)` (`lib/scoreEdit.ts`), dentro de `openScore` en `App.tsx`:

- Primero saca los restos de `<parsererror>…</parsererror>` que hayan quedado como texto (partituras guardadas o descargadas con el error de antes).
- Lo vuelve a leer: si hay `<parsererror>` o `DOMParser` falla → `malformed`; si la raíz no es `score-partwise` / `score-timewise` → `not-score`; si no tiene ningún compás → `empty`. Si está bien, devuelve el texto (limpio) y la cantidad de compases.
- Si está roto, no abre nada: vuelve al inicio con un error según de dónde venía. Archivo: "Ese MusicXML está cortado o dañado y no se puede abrir. Exportalo de nuevo desde el editor de partituras y probá otra vez." (o "no parece un MusicXML" / "no tiene compases"). Servidor: "La lectura devolvió una partitura dañada y no la pude abrir. Probá leerla de nuevo; si sigue pasando, probá con una foto o un PDF más nítido." Guardada: "Esa partitura guardada está dañada y no se puede abrir. Si tenés el PDF, la foto o el MusicXML, volvé a abrirlo."
- Si se limpió (o la original guardada está rota y queda la actual), se abre con un aviso en la lista de avisos: "Esta partitura tenía restos de un error de lectura del MusicXML y los saqué. Revisá que esté completa (puede faltar el final)." y se vuelve a guardar limpia.
- Los `warnings` del backend se muestran arriba de la partitura, plegados (`<details>`) con la cantidad.

## Pantallas (celular primero)

Se diseña para el celular (360–430 px) y se agranda para la compu. Probado con capturas a 375 × 812, 390 × 844 (iPhone emulado) y 1280 × 800, en claro y oscuro.

- **Secciones** (Inicio, Descubrir, Mis partituras, Progreso): ver "Secciones y rutas (D-06)" y `docs/diseno.md`, "Arquitectura de información (D-06)". Los avisos (error al abrir, lectura cancelada) van arriba de la sección en la que se está (`.app-alerts`).
- **Leyendo** (`Progress`): centrado, la misma pieza en modo lectura (`<HeroScore reading />`: sin teclado; una franja de luz recorre el papel y las notas aparecen a su paso), "Leyendo la partitura…", "Suele tardar menos de un minuto.", barra (indeterminada hasta saber el total; con varias páginas avanza por página y dice "Página N de M"), nombre del archivo y "Cancelar".
- **Partitura**: encabezado fijo arriba (`.topbar`, sticky) con volver (atrás en el historial: vuelve a la sección de la que se vino), título y compositor recortados con "…" (o "Guardado" por un momento; en el celular, mientras están los tres modos, el título no va en la barra sino grande arriba de la partitura, `.score-heading`, y se va con el scroll: así no se corta y los modos se reparten la barra; D-02), **Entender** (lamparita, E5-04), **Practicar** (notas) y **Corregir** (lápiz; se esconden mientras se corrige, se practica o se entiende; en el celular, el texto va abajo del ícono), lupas −/+ (en el celular, dentro del menú) y menú **⋯** (nombres de notas, Descargar MusicXML). En modo corrección, el papel tiene un borde azul (en el celular, una línea azul arriba) y la barra de abajo es la de corrección (ver "Corrección"). La partitura va de borde a borde en el celular (en la compu, papel con bordes redondeados). Abajo, los créditos del piano en letra chica. El reproductor es una barra fija abajo (`.player-bar`): Detener (círculo), Reproducir / Pausa / Seguir (grande, en el medio) y Velocidad (muestra arriba el tempo que suena, "♩ = 60", y abajo el %; al tocarla se despliega arriba la línea "Velocidad 50 % · ♩ = 50 (original: ♩ = 100)" y un control −, slider, + y "Normal", de 25 % a 150 %). Los mensajes del reproductor (cargando, errores) aparecen dentro de la barra, arriba de los botones. Arriba de todo en la barra, el botón **Teclado** y el teclado animado (ver "Teclado animado"). En desarrollo, el diagnóstico `[dev]` es una pestañita "dev" arriba a la derecha de la barra que se abre al tocarla.

### Detalles de app nativa

- `index.html`: `viewport-fit=cover`, `theme-color` claro (`#f6f1e7`) y oscuro (`#14120f`), `apple-mobile-web-app-capable`, `color-scheme`.
- Zonas seguras del iPhone con `env(safe-area-inset-*)` (variables `--safe-*` en `index.css`): arriba en el inicio, la lectura y el encabezado; abajo en el inicio y la barra del reproductor; a los costados en todo.
- Alto con `100dvh` (y `100vh` de respaldo).
- Sin resaltado gris al tocar (`-webkit-tap-highlight-color`), `touch-action: manipulation` en botones (sin espera por doble toque), botones de al menos 44 px (los principales 52–64 px), inputs con letra de 16 px o más (el iPhone no hace zoom), hover solo con `(hover: hover) and (pointer: fine)` y efecto al apretar (`:active`).
- `scroll-padding` arriba y abajo para que `followCursor` no deje el cursor debajo de las barras.
- Animaciones cortadas con `prefers-reduced-motion` (la pieza del inicio, además, queda quieta por su cuenta; ver `docs/diseno.md`).
- Barras fijas (encabezado, reproductor, práctica, corrección) **opacas**, sin `backdrop-filter` (D-02).
- Modo claro y oscuro con tokens CSS (`docs/diseno.md`); la partitura siempre sobre papel claro.

## PWA

- `vite-plugin-pwa` con `registerType: 'autoUpdate'` (`generateSW`). Las rutas `/api` no se cachean.
- **Manifiesto:** `name` "Pauta · Partituras de piano", `short_name` "Pauta" (nombre provisional, D-01), `theme_color` `#2b3bb0`, `background_color` `#f6f1e7`.
- **Íconos** (en `public/`, hechos a partir de la marca de `favicon.svg`: renglones marfil y una negra bermellón sobre azul tinta `#2b3bb0`; ver `docs/diseno.md`, "Logo"):
  - `pwa-192x192.png` y `pwa-512x512.png` (`purpose: any`, esquinas redondeadas como el SVG);
  - `maskable-512x512.png` (`purpose: maskable`): fondo lleno, renglones de borde a borde y la nota al 78 % dentro del círculo seguro;
  - `apple-touch-icon.png` (180 × 180, fondo lleno, sin transparencia), enlazado en `index.html`;
  - `favicon.svg` sigue como favicon y como ícono `any` del manifest; `logo.svg` (marca + logotipo en trazos) va en `includeAssets`.
  - Para regenerarlos se rasteriza el SVG con un Chromium sin ventana (por ejemplo Playwright) fuera del repo; no hay script ni dependencia en el proyecto.
- **Precaché** (`globPatterns: **/*.{js,css,html,musicxml,woff2}` + íconos y manifest que agrega el plugin): entran también los chunks de OSMD (`ScoreView-*.js`) y Tone (`esm-*.js`) que se cargan con import dinámico, `samples/oda-a-la-alegria.musicxml` y las tipografías (woff2). Así la app abre y dibuja el ejemplo sin conexión.
- OSMD pesa más de 2 MB: `maximumFileSizeToCacheInBytes` está en 5 MB.
- **Samples del piano**: `runtimeCaching` `CacheFirst` para `https://tonejs.github.io/audio/salamander/*` en la caché `piano-samples` (respuestas con estado 0 y 200, hasta 60 archivos, 1 año). Se guardan al primer "Reproducir" con conexión; después suena también sin conexión.
- Sin conexión solo falla `/api` (el aviso de backend caído aparece como siempre).
- Prueba: `npm run build` + `npm run preview -- --port 4173`, y en Chromium: manifest con íconos, SW controlando la página, `Page.getInstallabilityErrors` vacío, y con `context.setOffline(true)` recargar, abrir el ejemplo y reproducir.

## Reglas

- Textos en español rioplatense.
- Tiene que andar en el celular (ancho de 360 px) y en la compu.
- Mensajes de error que digan qué pasó y qué hacer.

## Descubrir (E6-03, D-06)

Sección propia (`components/Discover.tsx`, lógica en `lib/catalog.ts` y `lib/shelf.ts`) con las partituras libres del catálogo. El catálogo entero se pide **una vez** (`loadCatalog()`, `GET /api/catalog`, ver `docs/omr.md`) y se comparte con las recomendadas del inicio; buscar y filtrar es en el dispositivo (`filterCatalog`: todas las palabras en título o compositor, sin tildes, nivel y compositor exacto; mismo criterio que el backend). Sin filtros: colecciones armadas con los datos (`collections`: Para empezar = fáciles, Piezas cortas = 26 compases o menos, Un paso más = intermedias, Desafíos = difíciles) en filas que se deslizan, y "Por compositor" (los que tienen 2 o más piezas; tocar uno filtra por él). Con búsqueda, nivel o compositor: grilla de resultados con "Ver todo" para limpiar. Cada ficha: tapa, título, compositor, nivel con puntitos y compases; en las intermedias y difíciles, "Versión fácil". Tocar una pieza baja el MusicXML (`GET /api/catalog/{id}`, la tapa muestra "abriendo") y la abre por el mismo camino que "Probar un ejemplo" (`persist: false`: entra en Mis partituras con la primera corrección; queda en "Seguí donde dejaste" con su id del catálogo). Con la partitura abierta, el crédito (compositor, licencia y fuente) se ve arriba de la partitura (`ScoreScreen.credit`). Si el backend no responde: aviso "No pude cargar el catálogo…" y el resto del inicio sigue andando. Pruebas: `tests/catalog.test.ts`.

## Versión fácil (E7-02)

Menú ⋯ → **Versión fácil…** (en la partitura) y botón **Versión fácil** en las piezas "intermedia" y "difícil" de Descubrir abren el mismo diálogo (`components/EasyDialog.tsx`): Nivel 1 / 2 / 3 con una línea cada uno, interruptor "Pasar a una tonalidad fácil" y "Armar versión fácil" (con espera, Cancelar y errores del backend en español). Pide `POST /api/simplify` (`requestSimplify` en `lib/api.ts`, sincrónico). La versión es una partitura aparte, guardada en "Tus partituras" y abierta enseguida; funciona con todo lo demás.

Guardado (`lib/library.ts`, sin cambiar la versión de la base): `SavedScore` suma `originalId`, `easyLevel`, `easyTranspose` y `credit` (el crédito del catálogo ahora también se guarda). Las versiones se buscan por `originalId` (`listEasyVersions`, recorre el almacén; sin índice nuevo). `saveEasyVersion` guarda la original primero si no estaba (ejemplo o catálogo sin corregir) y después la versión (título "… (versión fácil N)", hereda el crédito). Una versión fácil de una versión enlaza a la original de más arriba. En la partitura: "Versión fácil N · Ver la original", y en la original "Versiones fáciles: 1 · 3" (las que cambian de tonalidad dicen "(otra tonalidad)"). Pruebas: `tests/library.test.ts`, `tests/api.test.ts`.

## Escrita a mano (E8-02)

En el panel "Abrir una partitura" (inicio y hoja), debajo de los botones de foto y PDF, el interruptor "Está escrita a mano" (`role="switch"`, toda la fila tocable de 44 px o más; desde D-02 se dibuja como un switch de verdad —pista de 52 × 32 y botón— sobre el mismo checkbox, arranca apagado en cada visita, no se recuerda). Prendido avisa que tarda más (varios minutos por página) y que hay que revisar los compases dudosos. `readScore`/`uploadScore` mandan `handwritten=true` solo si está prendido; el 503 sin IA se muestra tal cual. Durante la lectura: "Leyendo escritura a mano: puede tardar varios minutos por página". Con más de 8 dudosos el aviso dice "Revisá N compases marcados en amarillo, de a uno" (la tira usa "N compases para revisar"). Pruebas en `tests/api.test.ts`.

## Secciones y rutas (D-06)

La app tiene cuatro secciones con navegación persistente y dos pantallas de herramienta (sin navegación). Mapa y razones: `docs/diseno.md`, "Arquitectura de información (D-06)".

| Ruta | Pantalla |
| --- | --- |
| `#/` | Inicio |
| `#/descubrir` | Descubrir |
| `#/mis-partituras` | Mis partituras |
| `#/progreso` | Progreso |
| `#/partitura` · `#/partitura/<id>` | la partitura abierta (pantalla completa); con id si está guardada |
| `#/leyendo` | la lectura de una foto o un PDF |

- **Rutas con el hash** (`lib/router.ts`, sin librerías): andan en `vite preview`, en desarrollo y en cualquier hosting estático sin configurar nada. `useSyncExternalStore(subscribeRoute, getRoute)`. Lo desconocido va al inicio.
- **La pantalla manda en la URL** (efecto en `App.tsx`): abrir una partitura hace `navigate('#/partitura')` (deja la sección en el historial); la lectura, `#/leyendo`, y al terminar se **reemplaza** por `#/partitura` (atrás no vuelve a una lectura terminada). Si la partitura no se puede abrir o la lectura falla, `goBack`.
- **La URL manda en la pantalla**: atrás del celular (o "Volver" del encabezado, que hace `history.back()`) desde la partitura vuelve a la sección y guarda lo pendiente (`leaveScore`); desde la lectura, la cancela. Si la partitura está guardada, la URL lleva su id (`#/partitura/<id>`; se reemplaza la URL cuando se guarda por primera vez o se pasa a otra guardada) y al recargar se vuelve a abrir (si ya no está, al inicio con "Esa partitura ya no está guardada en este dispositivo."). Sin id (ejemplo, catálogo sin corregir), recargar va al inicio (desde ahí, "Seguí donde dejaste"). El id solo se acepta con letras, números y guiones (hasta 80).
- **Scroll**: cada sección recuerda hasta dónde se bajó (al volver de una partitura se sigue ahí); tocar la sección en la que se está sube arriba de todo.
- **Transición**: cambiar de sección pasa por `document.startViewTransition` (fundido corto, ver `shell.css`) con `flushSync`; sin View Transitions o con reducir movimiento, cambia directo. Si llega otra navegación antes de terminar, la anterior se saltea sin error.
- **Navegación** (`AppShell.tsx`): un solo `<nav>` que en el celular es una barra de 4 pestañas abajo (64 px + zona segura; ícono en una pastilla que se abre en la elegida, `aria-current="page"`) y desde 1024 px una barra lateral de 248 px con la marca, "Abrir partitura" (abre la hoja) y las secciones (la elegida con la marca bermellón al costado). Son enlaces `<a href="#/…">` (se pueden abrir en otra pestaña), con la navegación manejada por la app. Antes de la navegación, "Saltar al contenido" (`.skip-link`): fuera de la vista hasta que recibe foco con el teclado; lleva el foco a `<main id="contenido">` sin cambiar el hash.

### Inicio

- **Primera vez** (nada guardado, abierto ni practicado; mientras se lee la base no se muestra nada, así no salta): marca, la pieza animada (`HeroScore`), "Sacale una foto a la partitura y escuchala", el panel "Abrir una partitura" y "Para empezar a tocar" (recomendadas). En la compu, dos columnas (texto y panel / pieza).
- **Tablero**: saludo según la hora ("Buen día" / "Buenas tardes" / "Buenas noches") y una línea según la racha. **Seguí donde dejaste** (`partituras.recientes`, se actualiza al abrir una partitura y cuando se guarda por primera vez; se saltean las guardadas que se borraron): tapa, título, compositor, "abierta hoy, 14:32", el mejor resultado con barra y cantidad de prácticas (o "Todavía no la practicaste") y "Seguir". Al lado, el panel **Abrir una partitura** (desde 900 px); en el celular, en su lugar, una fila compacta (`OpenQuick`): "Abrir partitura" (abre la hoja con todas las formas) y, con pantalla táctil, un botón de cámara de 56 px que saca la foto directo (sin servidor, la cámara no aparece y una línea avisa que por ahora solo se puede abrir un MusicXML o el ejemplo); **Tu semana** (los últimos 7 días, hoy con anillo bermellón, racha y "Ver progreso", solo si hay prácticas); **Abiertas hace poco** (las otras recientes) y **Recomendadas para vos** con chips de nivel (`partituras.nivel`; `recommend`: las de ese nivel que no se abrieron ni se guardaron, de la más fácil a la más difícil).
- **Abrir una partitura** (`OpenPanel`): en pantallas táctiles "Sacar una foto" (64 px) y "Elegir foto o PDF"; en la compu una zona punteada "Elegir una foto o un PDF, o arrastralo hasta acá" (también se puede soltar un archivo sobre todo el panel: `.musicxml`/`.xml`/`.mxl` van como MusicXML, lo demás se lee). Después el interruptor de manuscrita, y "Abrir MusicXML" y "Probar un ejemplo" como baldosas (una abajo de la otra si el panel mide menos de 470 px, con `@container`). El aviso de servidor caído va adentro del panel. `OpenSheet`: el mismo panel en una hoja (abajo en el celular, diálogo centrado en la compu; Esc o tocar afuera la cierra).

### Mis partituras

Grilla de fichas con tapa (`LibraryTab.tsx`): título, compositor · fecha, "N compases para revisar" en ámbar y, abajo, las versiones fáciles como chips ("Fácil 1 · otro tono"; en fichas angostas el texto se parte en dos líneas en vez de desbordar) que abren esa versión. `groupShelf` pone cada versión bajo su original (si la original se borró, la versión queda sola). Buscar (todas las palabras, sin tildes) y ordenar Recientes / Título (`Intl.Collator('es')`, con números en orden). Menú ⋯ de cada ficha: Abrir, Versión fácil… (el diálogo de siempre, armado desde lo guardado), Borrar la versión fácil N y Borrar (avisa que las versiones quedan guardadas aparte). "Abrir" arriba a la derecha abre la hoja. Sin nada guardado, estado vacío con "Abrir una partitura" y "Ver el catálogo".

## Progreso (D-06)

Cada práctica terminada con algo para contar (Esperar o Con tempo, entera o un rango) se guarda en el almacén `practice` (clave automática, índice `at`; se guardan hasta `MAX_PRACTICES` = 2000 y después se borran las más viejas por fecha; prueba en `tests/library.test.ts`). Si no se puede guardar, arriba de la partitura: "No pude guardar esta práctica en Progreso…"; si no se pueden leer, Progreso dice "No pude leer tus prácticas en este dispositivo…" en vez del estado vacío. `PracticeBar` llama a `onResult` una vez por final; `App.tsx` le agrega la pieza:

```ts
type PracticeRecord = {
  at: number; key: string             // fecha y scoreKey del MusicXML original (la misma pieza aunque se corrija)
  title: string; composer: string
  ref: { kind: 'saved' | 'catalog'; id: string } | { kind: 'sample' } | null  // para volver a abrirla
  mode: 'wait' | 'tempo'; hands: 'both' | 'right' | 'left'
  percent: number; correct: number; wrong: number
  onTime?: number; early?: number; late?: number; missed?: number; speed?: number  // con tempo
  whole: boolean; first: number; last: number   // compases practicados, desde 1
}
```

La sección (`ProgressTab.tsx`, cuentas en `lib/progress.ts`, todo con datos reales): **racha** (días seguidos hasta hoy; si hoy no practicó pero ayer sí, sigue viva y dice "Practicá hoy para seguirla"), días practicados, prácticas y piezas; **Últimas 12 semanas** (calendario de columnas lunes a domingo, más oscuro con más prácticas, hoy con borde bermellón); **Tus piezas** (mejor porcentaje con barra, prácticas, última vez y mejor precisión de tiempo si practicó con tempo; ▶ la abre, o "No está guardada" si no se puede) y **Últimas prácticas** (porcentaje en un círculo verde ≥ 90, azul ≥ 70 o bermellón, modo y mano, entera o "compases 3 a 8", fecha, bien / equivocadas / faltaron y "% a tiempo" = a tiempo sobre tocadas). Sin prácticas: estado vacío con "Elegir algo para practicar" (va a Descubrir). El mejor resultado por modo y mano de la tarjeta del final (E4-05) sigue aparte en `partituras.mejores`.

