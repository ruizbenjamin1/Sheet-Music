# REGISTRO

Una entrada por tarea terminada, **la más nueva arriba de todo**. Formato:

```
### E1-03 — <título>  (AAAA-MM-DD)
- Qué se hizo.
- Archivos tocados.
- Pendiente para la próxima tarea (si hay).
```

## Cierres de etapa

| Etapa | Fecha | Pruebas | Auditoría | Correcciones | PR |
| --- | --- | --- | --- | --- | --- |
| D (rediseño) | 2026-12-11 | OK: pytest 268/268, npm test 273/273, lint, build, npm audit sin altas; migración v2→v3 y regresión completa en Chromium | Aprobada con correcciones menores (desborde a 320 px, contraste de tapas) | D-08 | Sin PR: fusión local en `main` |
| D | 2026-12-11 | OK: pytest 268/268, npm test 236/236, lint, build, npm audit sin altas; regresión completa en Chromium | Aprobada con correcciones menores de contraste y foco | D-05 | Sin PR: fusión local en `main` |
| 8 | 2026-12-11 | OK: pytest 268/268, npm test 236/236, lint, build, npm audit sin altas; lectura manuscrita real de punta a punta | Aprobada con una corrección (interruptor recordado) | E8-05 | Sin PR: fusión local en `main` |
| 7 | 2026-12-11 | OK: pytest 265/265, npm test 234/234, lint, build, npm audit sin altas; 246 simplificaciones verificadas y 5 versiones en Chromium | Aprobada con una corrección (armadura con tonalidad fácil) | E7-05 | Sin PR: fusión local en `main` |
| 6 | 2026-12-11 | OK: pytest 232/232, npm test 230/230, lint, build, npm audit sin altas; las 40 piezas abiertas y tocadas en Chromium | Aprobada después de corregir el catálogo (piezas que no eran de piano) | E6-06 | Sin PR: fusión local en `main` |
| 5 | 2026-12-11 | OK: pytest 227/227, npm test 225/225, lint, build, npm audit sin altas; manual con backend real a 360/1280 px claro y oscuro | Aprobada con sugerencias: 0 bloqueantes, 0 a corregir | E5-09 (sugerencias) | Sin PR: fusión local en `main` |
| 4 | 2026-12-10 | OK: pytest 154/154, npm test 207/207, lint, build, npm audit sin altas; manual a 360/390/1280 px claro y oscuro con MIDI, teclado en pantalla y micrófono simulados | Aprobada con correcciones: 0 bloqueantes, 4 a corregir + 2 fallas de pruebas | E4-11 a E4-13 | Sin PR: fusión local en `main` |
| 3 | 2026-12-03 | OK: pytest 154/154, npm test 87/87, lint, build, npm audit sin altas; manual a 360/390/1280 px claro y oscuro con espía de audio | Aprobada con correcciones: 0 bloqueantes, 4 a corregir | E3-09 a E3-11 | Sin PR: fusión local en `main` |
| 2 | 2026-11-21 | OK: pytest 154/154, npm test 45/45, lint, build, npm audit sin altas; manual a 360/390/1280 px claro y oscuro con espía de audio | Aprobada: 0 bloqueantes, 3 a corregir | E2-11 a E2-13 | Sin PR: fusión local en `main` |
| 1 | 2026-11-20 | OK: pytest 140/140, lint, build, humo, manual a 360/390/1280 px claro y oscuro; lectura real con IA 16/16 compases | Aprobada: 0 bloqueantes; 1 de seguridad a corregir (lectura de archivos de la IA) | E1-14 a E1-16, E1-26, E1-27 | Sin PR: fusión local en `main` |
| 0 | 2026-11-20 | OK (pytest 3/3, lint, build, humo, 360 px) | Aprobada: 0 bloqueantes, 2 a corregir | E0-09, E0-10 | Sin PR: fusión local en `main` |

---

### D-07 y D-08 — Pruebas, auditoría y corrección del rediseño  (2026-12-11)
- Migración real v2 → v3 sin perder partituras ni explicaciones; navegación, atrás y recargar en todas las rutas (incluidas rutas raras); práctica completa que aparece en Progreso y "Seguí donde dejaste"; versión fácil agrupada; borrar; hoja "Abrir partitura". 0 errores de consola, texto AA, reducir movimiento sin transiciones.
- D-08: ficha que desbordaba a 320 px, contraste del compositor en las tapas, avisos si no se puede guardar o leer una práctica, prueba del tope de 2000 prácticas, "Saltar al contenido".
- Final: pytest 268/268, npm test 273/273, lint, build, npm audit sin altas. Aprobada.

### D-06 — Rediseño de la organización  (2026-12-11)
- Pedido de Benjamin: "medio básico, le falta hasta organización". La app deja de ser una página larga: navegación fija (pestañas abajo en el celular, barra lateral en la compu) con Inicio, Descubrir, Mis partituras y Progreso; la partitura abierta ocupa la pantalla entera. Rutas en el hash (`lib/router.ts`); recargar con una partitura guardada la reabre (`#/partitura/<id>`).
- Inicio como tablero: "Seguí donde dejaste", tu semana y racha, abiertas hace poco, recomendadas por nivel; en el celular, fila compacta "Abrir partitura" + cámara. Descubrir con colecciones armadas del catálogo. Mis partituras en grilla con versiones agrupadas. Tapas SVG generadas por pieza.
- Progreso nuevo: cada práctica se guarda (IndexedDB v3, almacén `practice`, migración probada sin perder datos).
- Sin librerías nuevas; JS 140,7 KB gzip. Botones listos en 1,39 s con Slow 4G y CPU 4× más lenta. npm test 272/272, lint y build OK.

### D-03 y D-05 — Pruebas, auditoría y corrección del diseño  (2026-12-11)
- Regresión completa en Chromium con el backend real (abrir, reproducir, teclado, manos, corregir, practicar, Entender, digitación, Descubrir, versión fácil, manuscrita, Tus partituras): todo anda, 0 errores de consola. Sin scroll horizontal a 320, 360 y 1280 en claro y oscuro; reducir movimiento deja todo quieto; texto activo AA.
- D-05: texto de ejemplo de los buscadores a AA, borde en los interruptores apagados (3:1), foco visible en el menú ⋯, aviso "Tocá un compás…" arriba de la partitura en el celular, enlaces de crédito más altos y estilos sin uso borrados.
- Final: pytest 268/268, npm test 236/236, lint, build, npm audit sin altas; JS inicial 128,8 KB gzip. Aprobada.
- Sin probar: un iPhone real.

### D-02 — Pasada por todas las pantallas  (2026-12-11)
- Inicio: pieza protagonista propia en SVG + CSS (una partitura en el atril que "suena": una línea bermellón la recorre y aprieta las teclas de un teclado chico); quieta con reducir movimiento, equipos lentos, ahorro de datos o fuera de pantalla. En la compu, dos columnas. Switch real para "Está escrita a mano".
- Leyendo, Descubrir (fichas por nivel), partitura (título que ya no se corta a 360 px, números de compás solo al principio del renglón con digitación, barras opacas), Entender, Práctica y versión fácil con la nueva identidad y animaciones cortas; nada nuevo se mueve mientras se toca.
- Sin librerías nuevas (three.js descartado por peso: queda propuesto en docs/diseno.md). JS gzip 127,5 → 128,8 KB. Inicio con CPU 4× más lenta: primer pintado 0,41 s; LCP 1,86 s en Slow 4G.
- npm test 236/236, lint y build OK.

### D-01 — Identidad  (2026-12-11)
- Concepto "Tinta sobre papel pautado": papel marfil, azul tinta y bermellón de lápiz bicolor; en oscuro, laca negra de piano con texto marfil; la partitura siempre en papel claro. Todo en `docs/diseno.md`.
- Nombre provisional **Pauta** (alternativas: Atril, Corchea; antes de publicar, buscar en INPI, EUIPO y USPTO). Logo SVG, favicon, íconos PWA y manifiesto nuevos.
- Fraunces + Atkinson Hyperlegible Next (OFL, @fontsource, ~56 KB). ~470 valores sueltos pasados a tokens; todo el texto AA en claro y oscuro (se corrigió un botón con contraste 2,3:1).
- npm test 236/236, lint y build OK; revisado a 360 y 1280 px en claro y oscuro.

### E8-03 y E8-05 — Pruebas, auditoría y corrección  (2026-12-11)
- Lectura manuscrita real de punta a punta (autógrafo del preludio de Bach, backend real con IA): termina, 2 compases dudosos, sin pasar por Audiveris. Sin IA, 503 en español; dato inválido, 400; impresa, sigue el camino de siempre.
- Auditoría sin bloqueantes. E8-05: el interruptor arranca apagado en cada subida (si quedaba prendido, las impresas iban por el lector lento) y el aviso dice "varios minutos por página"; prueba en navegador con la lectura real: se dibuja, marca los dudosos y suena.
- Final: pytest 268/268, npm test 236/236, lint, build, npm audit sin altas. Aprobada.
- Sin probar: una lectura impresa real completa después del cambio (cubierta por pytest).

### E8-02 — Interruptor "Está escrita a mano"  (2026-12-11)
- En el inicio, recordado entre visitas; con el interruptor prendido avisa que tarda 1–2 min por página y que hay que revisar los dudosos, y manda `handwritten=true`. Sin IA, muestra el error del servidor. Con más de 8 dudosos: "Revisá N compases marcados en amarillo, de a uno".
- npm test 236/236, lint y build OK; probado a 360 px claro y oscuro con /api simulado.

### E8-01 — Modo manuscrita en el lector con IA  (2026-12-11)
- `handwritten` en `POST /api/jobs`: usa solo el lector con IA con un pedido para escritura a mano (marca dudosos en vez de inventar, tope de 8 min). Sin IA prendida, 503 en español. El modo impreso no cambia. pytest 268/268.
- Medición con autógrafos de dominio público (Wikimedia Commons, solo locales): Bach WTC1 preludio 1 (99 s, tonalidad y mano derecha bien, izquierda mal), Chopin preludio en La♭ (92 s, todo dudoso), Beethoven op. 90 (34 s, aproximado), bocetos op. 101 (8 s, dijo ilegible sin inventar). Sirve para manuscritas prolijas; ritmo y mano izquierda flojos.

### E7-03 y E7-05 — Pruebas, auditoría y corrección  (2026-12-11)
- Calidad musical: las 40 piezas del catálogo y la Oda simplificadas en los 3 niveles, con y sin tonalidad fácil (246 corridas): mismo número de compases, sin errores. En Chromium, 5 versiones (la más larga, 75 compases) se dibujan y suenan; practicar, entender y digitación andan sobre una versión fácil. ~1–2 s por versión.
- Hallazgo: el Canon de Pachelbel declara mal su armadura y con tonalidad fácil salía con 2 bemoles → E7-05: la armadura sale de la tonalidad detectada; `level` solo acepta 1, 2 o 3.
- Final: pytest 265/265, npm test 234/234, lint, build y npm audit sin altas. Aprobada.
- Para después: `listEasyVersions` lee toda la biblioteca al abrir una partitura (pesado con muchas partituras).

### E7-02 — Versión fácil en la app  (2026-12-11)
- Diálogo "Versión fácil" (nivel 1/2/3 explicado, tonalidad fácil, espera y errores) desde el menú ⋯ y desde las piezas intermedias y difíciles de Descubrir. La versión se guarda aparte con `originalId`, "Versión fácil N · Ver la original" y en la original "Versiones fáciles: 1 · 3". La original se guarda si hacía falta; el crédito del catálogo ahora se guarda.
- npm test 234/234, lint y build OK; probado en Chromium con el backend real (la Oda y piezas del catálogo, niveles 1–3, con y sin tonalidad): dibuja, suena y vuelve a la original.

### E7-01 — Simplificar en el servidor  (2026-12-11)
- `app/simplify.py` + `POST /api/simplify` (`{musicxml, level, transpose}` → `{musicxml}`): nivel 1 sin adornos ni acordes (nota de arriba / de abajo, una voz por mano), nivel 2 bajo en la fundamental en tiempos fuertes y nada más corto que corchea, nivel 3 melodía a negras y un bajo por compás; `transpose` lleva a Do/Sol/Fa o La m/Mi m/Re m. Mismo compás y número de compases, título "(versión fácil N)".
- 36 pruebas (la Oda, 4 del catálogo, casos armados), pytest 262/262. La pieza más larga del catálogo en ~1 s.
- Se pierden a propósito articulaciones, letras, ligaduras de expresión y 8va. Falta abrirla en OSMD (E7-02).

### E6-04 y E6-06 — Pruebas, auditoría y corrección del catálogo  (2026-12-11)
- Primera pasada: pruebas automáticas OK y las 40 piezas abren y suenan, pero 15 no eran de piano (una tablatura de guitarra y 14 de un solo instrumento) y había títulos y tonalidades que no coincidían con el archivo → E6-06.
- E6-06: el importador solo acepta una parte de teclado con 2 pentagramas, sin TAB; 25 piezas reemplazadas; tonalidad desde la armadura; título y compositor del catálogo escritos en el MusicXML; tope de 5 MB al descomprimir y sin entidades; enlaces de licencia y fuente a 44 px.
- Segunda pasada: pytest 232/232, npm test 230/230; las 40 abren, suenan, muestran el título del catálogo y la tonalidad coincide. Aprobada.
- Pendiente: quedaron pocas fáciles (5 fáciles, 22 intermedias, 13 difíciles); el crédito no se guarda en "Tus partituras".

### E6-03 — Pantalla Descubrir  (2026-12-11)
- Sección "Descubrir" en el inicio: buscador (espera 250 ms, cancela el pedido anterior), filtros Todas / Fácil / Intermedia / Difícil, cada pieza con compositor, tonalidad, compases, nivel, licencia y fuente con enlaces. Abre como el ejemplo (se guarda con la primera corrección) y muestra el crédito arriba de la partitura. Sin backend, aviso en español.
- npm test 230/230, lint y build OK; probado en Chromium a 360 y 1280 px con /api simulado.
- Pendiente: el crédito no se guarda en "Tus partituras".

### E6-01 y E6-02 — Catálogo libre y búsqueda  (2026-12-11)
- Fuente: PDMX (Zenodo, dataset CC BY 4.0), solo archivos marcados CC0 o dominio público, sin conflicto de licencia ni paywall. Descartadas: OpenScore (no tiene piano solo), Mutopia (sin MusicXML), IMSLP (casi todo PDF, licencias mezcladas), corpus de music21 (licencias por obra).
- `catalog/`: 40 piezas de piano solo de compositores muertos hace más de 100 años (15 fáciles, 18 intermedias, 7 difíciles), 0,26 MB, con `index.json` (título, compositor, licencia y fuente, tonalidad, compases, dificultad) y `LICENSES.md`. Importador reproducible `backend/scripts/import_catalog.py` (descarga ~2 GB fuera del repo).
- `GET /api/catalog?q=&level=&composer=` (sin importar tildes) y `GET /api/catalog/{id}` (MusicXML, id validado contra el índice). pytest 232/232.

### E5-06, E5-07 y E5-09 — Pruebas, auditoría y correcciones de la Etapa 5  (2026-12-11)
- Pruebas (una sola pasada con la auditoría): pytest 226/226, npm test 222/222, lint, build, npm audit sin altas; con el backend real (explicador simple) Entender y Digitación completos a 360 y 1280 px claro y oscuro; API con entradas rotas, entidades XML, DTD externo y tamaños: todo rechazado en español. Migración de IndexedDB v1 → v2 OK.
- Auditoría: aprobada con sugerencias, 0 bloqueantes, 0 a corregir. Se hicieron 3 en E5-09 (cancelar durante el POST, marca propia de los dedos sugeridos, tiempos reales en docs). Después: pytest 227/227, npm test 225/225, lint y build OK.
- Para más adelante: limitar pedidos a la vez de análisis y digitación antes de publicar (16,5 s y 10,4 s con 2605 compases); título cortado a 360 px y números de compás pegados a los dedos (Etapa D); revisar si OSMD dibuja un dedo sugerido cuando la nota ya tenía otro `<technical>`.

### E5-04 y E5-05 — Pantalla Entender y digitación  (2026-12-11)
- Entender: botón en el encabezado (modo aparte), hoja desde abajo en el celular y panel a la derecha en la compu. Pide la explicación con progreso y Cancelar; resumen, partes, lo importante, lo difícil y cómo practicarla; tocar una parte o un compás resalta en azul y "Escuchar esta parte" suena y frena al final. Se guarda en IndexedDB por partitura (almacén `explanations`) y avisa si la partitura cambió (hash de las notas).
- Digitación: interruptor en el menú ⋯ (se recuerda); pide los dedos y los guarda como una versión (se puede deshacer); apagado no se dibujan. Corregir una nota borra su dedo sugerido y ofrece "Actualizar digitación". El dedo llega al teclado animado y a la práctica (`PlayNote.finger`).
- npm test 222/222, lint y build OK; probado en Chromium a 360 y 1280 px con /api simulado.
- Decisiones por defecto: la explicación se pide sola al entrar; tocar un compás hace sonar su frase; la digitación se pide para las dos manos; corregir una nota borra el dedo de todo su acorde.

### E5-03 — Digitación sugerida  (2026-12-11)
- `app/fingering.py` + `POST /api/fingering` (`{musicxml, hands}`): devuelve el mismo MusicXML con `<fingering placement>` en cada nota de la mano pedida, sin re-exportar (se respetan dedos ya escritos, ligaduras y adornos sin dedo). Cabeceras `X-Fingering-Added` / `X-Fingering-Missing`.
- pianoplayer 3.0.2 (MIT, solo el núcleo; dependencias rich/markdown-it-py/mdurl MIT y Pygments BSD), fijado en requirements.txt. Búsqueda limitada a 7 notas: la Oda en 0,03 s (antes 8,5 s), un rag de 85 compases en 0,8 s.
- 16 pruebas, pytest 226/226. Falta probar con lecturas reales.

### E5-02 — Explicación con IA  (2026-12-11)
- `app/explain.py` + `app/explain_jobs.py` (cola propia): `POST /api/explain`, `GET /api/explain/{id}`, `DELETE /api/explain/{id}` (mata el CLI). Con `EXPLAIN_USE_CLAUDE=1`, Claude Code CLI local sin herramientas (`--tools ""`, `--restricted`, carpeta vacía; verificado que no lee archivos ni corre comandos); si no, o si falla dos veces, un explicador simple con el análisis (`fallback: true`).
- A la IA no va el MusicXML sino el análisis y las notas por compás en texto corto (Oda 4,3 mil caracteres). Resultado: resumen, puntos clave, secciones, frases, dificultades por compás y consejos.
- 28 pruebas con CLI falso, pytest 210/210. Corrida real con la Oda: 15 s, explicación clara y prudente con lo dudoso.

### E5-01 — Análisis local de la pieza  (2026-12-11)
- `app/analysis.py` + `POST /api/analysis` (`{"musicxml": "..."}`, hasta 2 MB, sin entidades XML): tonalidad y cambios de armadura, compás, tempo, rango por mano, acordes por tiempo con cifrado, nombre en español y grado (con `uncertain`), cadencias, secciones de 4 compases (A, A', B) y dificultad 1–10 con razones.
- 28 pruebas nuevas, pytest 182/182. Tiempo: 0,1 s la Oda, 0,5 s un rag de 85 compases, ~2 s cerca del tope.
- Límites: modulaciones sin cambio de armadura y barras de repetición no se detectan; acordes heurísticos.

### E4-12 y E4-13 — Correcciones de las pruebas y la auditoría de la Etapa 4  (2026-12-10)
- Audio: misma altura en las dos manos con tempo = una sola nota esperada; eventos viejos del Transport ignorados al volver a empezar (0 fallas en 24 corridas, antes 4 de 16); sesión de audio del iPhone sin carreras con el micrófono; `restart` reanuda el audio y avisa si queda frenado; respaldo sin `_nativeAudioContext` con pruebas; `tone` fijado en 15.1.22; detector sin NaN; base común `PracticeSession` y código muerto borrado.
- Pantalla: opciones apagadas mientras carga; "Toda la pieza" y "Desde el principio" a 44 px; barra de opciones con scroll en pantallas bajas; cambiar de entrada suelta el MIDI; aviso de dudosos escondido al practicar y en singular/plural; mensajes sin HTTPS que dicen qué hacer; aviso "El sonido se frenó" con "Seguir".
- Pruebas otra vez: pytest 154/154, npm test 207/207, lint, build, npm audit sin altas (4 moderadas de workbox-build, como antes).

### E4-08 y E4-09 — Pruebas y auditoría de la Etapa 4  (2026-12-10)
- Pruebas: pytest 154/154, npm test 199/199, lint, build, npm audit sin altas (4 moderadas de workbox-build, como antes); humo por http y https (también por la IP). Manual en Chromium a 360/390/1280 px claro y oscuro: las tres entradas, los dos modos, las tres manos, resultado, mejor resultado, salidas limpias y casos de error OK. Fallas: Con tempo, tocar un compás practicando a veces saltea la cuenta (6 de 16); a 360 × 600 la barra de opciones no entra.
- Auditoría: aprobada con correcciones, 0 bloqueantes; 4 a corregir (misma altura en las dos manos con tempo, opciones viejas al empezar, sesión de audio del iPhone con micrófono, botones de 36 px) y sugerencias. → E4-12 y E4-13.

### E4-11 — Micrófono: una nota por momento  (2026-12-10)
- `chordMode: 'top'` pasa a `'any'`: con micrófono un paso cuenta con cualquier nota del paso de las manos practicadas (también con "Las dos"); equivocada = altura que no está en el paso (incluida la octava de una nota del paso). Con tempo, cada momento es una nota esperada con sus alturas posibles; con micrófono el resultado cuenta momentos.
- npm test 199/199, lint y build OK; con micrófono simulado y una Oda con acordes en "Las dos": Esperar 30/30 y Con tempo 30/30 a tiempo.

### E4-06 — Micrófono como entrada  (2026-12-10)
- `lib/micPitch.ts`: detector propio McLeod (MPM), bloques de 2048 cada 512, claridad ≥ 0,8, volumen sobre el ruido de fondo, ataque por subida de 6 dB, 3 análisis coincidentes, notas repetidas y saltos de octava sin ataque ignorados. `lib/micInput.ts`: getUserMedia sin eco/ruido/ganancia, AudioWorklet, notas con fuente `'mic'`, mensajes en español, libera el micrófono al salir.
- En la práctica: entrada "Micrófono" con medidor y "Escucho: Sol4", aviso de acordes y de auriculares, acompañamiento con micrófono apagado de fábrica (preferencia aparte); la app no hace sonar lo detectado.
- Medido: Salamander Do2–Do7 119/122 (fallan repeticiones suaves de graves), demora 45–73 ms; con micrófono simulado, Esperar 30/30 y Con tempo 30/30 a tiempo. Límites: de La1 a Re7; acordes no dan la nota más aguda.
- npm test 197/197, lint y build OK.

### E4-05 — Resultado al terminar  (2026-12-10)
- Tarjeta de resultado: porcentaje (Esperar: bien / (bien + equivocadas); Con tempo: tocadas / (esperadas + equivocadas), redondeado hacia abajo), desglose, tempo medido, los 3 compases con más errores y compases pintados con rojo más fuerte según errores. "Practicar estos compases" (hasta 8 compases, la ventana con más errores) con Repetir.
- Mejor resultado por partitura, modo y mano en el dispositivo (`partituras.mejores`, solo con la pieza entera). Opciones de Con tempo compactadas con "Ajustes ▾" (375 px a 360 px de ancho, antes ~550).
- npm test 168/168, lint y build OK; probado en Chromium a 360 y 1280 px claro y oscuro con MIDI simulado y recarga.
- Pendiente: con Repetir la práctica no termina y no muestra resultado del rango; "Toda la pieza" mide 36 px; no se pueden borrar los mejores.

### E4-07 — HTTPS en desarrollo  (2026-12-10)
- `npm run dev:https` (`vite --mode https --host`, puerto 5173) con `@vitejs/plugin-basic-ssl` 2.3.0 (MIT, sin dependencias), solo en ese modo: `npm run dev` y `vite preview` no cambian. El certificado se arma solo en `node_modules/.vite/basic-ssl/` (ignorado por git). Sin service worker en desarrollo.
- README: "Probar MIDI y micrófono desde el celular" (IP con `ipconfig`, advertencia del certificado en Android e iPhone, iPhone sin MIDI).
- Probado en Chromium por `https://192.168.100.6`: `isSecureContext` true, Web MIDI y micrófono disponibles, proxy `/api` andando. lint y build OK.

### E4-04 — Modo Con tempo  (2026-12-10)
- `lib/tempo.ts` (pura) y `lib/tempoPractice.ts`: cuenta de entrada de un compás (4, 3, 2, 1 a la vista), metrónomo con `MembraneSynth` (se puede apagar, se recuerda), cursor, acompañamiento y clics con el reloj de Tone. Cada nota: a tiempo (± max(120 ms, 12 % de negra)), temprano / tarde (± max(250 ms, 30 % de negra)), faltó o equivocada. Tempo medido por regresión ("♩ = N"). Latencia 0–300 ms (se recuerda) y velocidad propia 25–150 %.
- npm test 158/158, lint y build OK; en Chromium con MIDI simulado a tiempo / tarde / temprano / faltantes las calificaciones salieron exactas, clics cada 0,600 s a ♩ = 100 y cursor dentro de un cuadro.
- Decisiones por defecto: la cuenta suena siempre; lo tocado durante la cuenta no cuenta; "mal" = equivocadas + faltaron; el metrónomo sigue el compás del inicio.
- Pendiente: las opciones de Con tempo miden ~550 px a 360 px (compactar en E4-05); usa un campo privado de Tone para `getOutputTimestamp` (con respaldo).

### E4-03 — Pantalla de práctica  (2026-12-10)
- Botón "Practicar" (modo como Corregir, frena el reproductor). Opciones: tocás con En pantalla o Teclado MIDI (conectar, elegir teclado, mensajes), teclado de la compu siempre activo con ayuda, mano, modo (Con tempo deshabilitado hasta E4-04), acompañamiento, repetir y desde qué compás (el tocado antes, o tocar uno mientras se practica).
- Teclado: próximas teclas con borde y punto del color de la mano, apretadas verde/rojo (≥ 3,4:1), tocable con varios dedos sin mover la página; a 360 px entran las dos manos de la Oda. Suena el piano para pantalla y compu, no para MIDI. Compases con errores en rojo suave. Al terminar "¡Terminaste! X de Y notas bien."
- npm test 134/134, lint y build OK; probado en Chromium a 360 y 1280 px claro y oscuro con MIDI simulado y espía de audio.
- Decisiones por defecto: acompañamiento prendido; repetir va del compás elegido al final; la práctica usa la velocidad del reproductor.

### E4-02 — Modo Esperar  (2026-12-10)
- `lib/practice.ts` (lógica pura): pide las notas de la mano elegida en cada paso, avanza cuando están todas apretadas a la vez (cada una apretada después de que el paso empezó: una nota sostenida del paso anterior hay que volver a tocarla; legato vale), cuenta aciertos y equivocadas por compás, salta pasos sin notas de esa mano, rango de compases y repetir. `chordMode: 'top'` para el micrófono.
- `lib/waitPractice.ts`: conecta con la entrada de notas, mueve el cursor y hace sonar el acompañamiento de la otra mano (opcional) con las teclas sincronizadas.
- npm test 123/123 (19 nuevas), lint y build OK. Docs: `docs/audio.md` "Modo Esperar (E4-02)".
- Decisiones por defecto: suena la introducción de la otra mano; si tocás más rápido que el tempo se pierde acompañamiento; una nota de la mano no practicada cuenta como error; con repetir los contadores suman.

### E4-01 — Entrada de notas  (2026-12-10)
- `lib/noteInput.ts`: una sola interfaz de "nota apretada / soltada" con fuentes teclado MIDI (Web MIDI: permiso, elegir teclado y recordarlo, enchufar y desenchufar sin recargar, canal 10 ignorado, velocity 0 = soltar, tiempo del `timeStamp` del mensaje), teclado en pantalla y teclado de la compu (A…K = Do a Do, Z/X octava). Mensajes en español para sin MIDI (iPhone/Safari), página no segura, permiso negado y nada enchufado. No hace sonar nada: la pantalla de práctica hará sonar el piano solo para pantalla y compu.
- npm test 104/104 (17 nuevas con MIDI simulado), lint y build OK. Docs: `docs/audio.md` "Entrada de notas (E4-01)".
- Decisión por defecto: con varios teclados enchufados y ninguno elegido, escucha a todos. Pedal de sustain ignorado por ahora.

### E3-09 a E3-11 — Correcciones de la auditoría y las pruebas de la Etapa 3  (2026-12-03)
- Preferencias que cambian aunque localStorage esté lleno; menú "Do Re Mi | C D E" a 44 px; colores de mano con contraste ≥ 3:1 (claro azul #2563eb / naranja #d9650a; oscuro #3366e6 / #c2570c); nombres con la mano de la primera clave; gris de los Do a #55515c. `npm audit fix` (cross-spawn 7.1.2; quedan 4 moderadas de workbox-build, como en la Etapa 2).
- "Reproducir" después de Detener arrancaba a veces en el compás 3: Tone 15 borra el stop anterior si se llama `stop()` con el Transport ya frenado. `stopTransport()` solo frena si hace falta; 0 fallas en 24 corridas (antes 1 de 20).
- pytest 154/154, npm test 87/87, lint, build y `npm audit --audit-level=high` OK.

### E3-06 y E3-07 — Pruebas y auditoría de la Etapa 3  (2026-12-03)
- Pruebas: pytest 154/154, npm test 80/80, lint, build y humo OK; manual a 360/390/1280 px claro y oscuro con espía del Sampler: teclado, nombres, manos, tempo y lo de etapas anteriores OK. Fallas: botones de 40 px, `npm audit` crítica (cross-spawn) y un arranque intermitente desde el compás 3.
- Auditoría: aprobada con correcciones, 0 bloqueantes; 4 a corregir y sugerencias. → E3-09 a E3-11.

### E3-04 y E3-05 — Manos separadas y tempo  (2026-12-03)
- Selector "Las dos / Derecha / Izquierda" en la fila del teclado (`HandPicker.tsx`, 44 px, la barra no crece); la mano se consulta en cada paso, así cambiarla mientras suena vale desde la nota siguiente sin notas colgadas.
- Velocidad de 25 % a 150 % con el tempo real a la vista ("♩ = 25"); velocidad y mano se recuerdan por partitura (hash del MusicXML original, `lib/scorePrefs.ts`, últimas 200).
- npm test 80/80, lint y build OK; probado en Chromium a 360 y 1280 px con espía del Sampler.
- Pendiente: cambios de tempo en el medio de la pieza siguen sin estar; falta iPhone real.

### E3-02 y E3-03 — Teclado animado y nombres de notas  (2026-12-03)
- Teclado en la barra de abajo con el rango de la pieza (teclas blancas de 28 a 46 px, se desliza y sigue a lo que suena), azul derecha / naranja izquierda, mitad y mitad si suena en las dos; cada ataque se ve (contador `attack`). Botón "Teclado" recordado; no aparece al corregir.
- Nombres: en las teclas que suenan y los Do de referencia; en la partitura con "Nombres en la partitura" del menú ⋯ (color por mano, alteraciones). Do Re Mi / C D E en el mismo menú. Preferencias en `lib/prefs.ts`.
- npm test 69/69, lint y build OK; probado en Chromium a 360/390/1280 px claro y oscuro.
- Pendiente: acordes de 3+ notas pueden pegar el tercer nombre al pentagrama de abajo; la barra con teclado ocupa ~227 px en el celular (revisar en la etapa de diseño).

### E3-01 — Mano de cada nota y teclas que suenan  (2026-12-03)
- `extractScore` agrega la mano a cada nota (pentagrama de arriba = derecha, los demás = izquierda; con un solo pentagrama decide la primera clave: fa = izquierda). Store `lib/activeKeys.ts` (`useActiveKeys()`) con las teclas que suenan, prendidas y apagadas con `Tone.getDraw()` junto al sonido; pausa, detener y saltar las apagan. `schedulePlayback(..., { hands })` ya filtra por mano para E3-04.
- npm test 54/54, lint y build OK; probado en Chromium con espía del Sampler.
- Pendiente: una nota repetida no muestra el corte entre ataques (ver en E3-02).

### E2-11 a E2-13 — Correcciones de la auditoría de la Etapa 2  (2026-11-21)
- MusicXML cortado o inválido: no se abre y nunca se guarda con `parsererror`. Motivo de compás dudoso legible completo; botones de 44 px. Acorde sin `<voice>`, `<divisions>` inválido, dudosos fuera de rango y reconexión de IndexedDB.
- pytest 154/154, npm test 45/45, lint y build OK.

### E2-08 y E2-09 — Pruebas y auditoría de la Etapa 2  (2026-11-21)
- Pruebas: todo OK (flujo completo del editor, sonido con espía, guardado, dudosos simulados, 4×120 ediciones al azar, sin XSS).
- Auditoría: aprobada; 3 a corregir (→ E2-11, E2-12) y sugerencias (→ E2-13). `docs/pruebas.md` suma `npm test` y `npm audit`.

### E2-04 — Sonido al corregir y reproducir desde un compás  (2026-11-21)
- En Corregir: la nota o acorde tocado suena 0,6 s; al cambiar altura suena la nueva; botón "Tocar desde el compás N" e interruptor de sonido (recordado). Fuera de Corregir: tocar un compás hace que el reproductor empiece ahí.
- Piano compartido (`lib/piano.ts`) entre reproductor y editor. Probado con espías del sampler en Chromium; falta el iPhone.

### E2-10 — Duraciones como MuseScore  (2026-11-21)
- Alargar se come las notas siguientes de esa voz (la tapada en parte pasa a silencio); acortar deja silencios. Las otras voces no se mueven. Si la figura no entra antes de la barra o del tresillo, se rechaza con un aviso que dice lo máximo que entra.
- npm test 35/35; 3300 ediciones al azar sin romper compases.

### E2-05 y E2-06 (pantalla) — Guardado y compases dudosos  (2026-11-21)
- Guardado automático en IndexedDB (lecturas apenas se dibujan; ejemplo y MusicXML recién con la primera corrección). "Tus partituras" en el inicio, abrir, borrar; descargar o compartir el MusicXML desde el menú "⋯".
- Compases dudosos con fondo amarillo, aviso con ‹ Revisar ›, "Revisado" o corregir una nota los saca; se guarda.
- npm test 26/26, lint y build OK; 140 chequeos en Chromium con /api simulado.

### E2-06 (servidor) — Compases dudosos  (2026-11-21)
- `doubtful_measures` en el trabajo: compases que la IA marca como inseguros y los que no cierran (completados o recortados, o voces que no suman). Falta mostrarlos en el editor.
- pytest 154/154.

### E2-01 a E2-03 — Editor de notas  (2026-11-21)
- Botón "Corregir": tocar una nota la elige (con dos voces en el mismo lugar, otro toque pasa a la otra); barra con grado/½ tono, ♭ ♮ ♯, figuras y puntillo, silencio, borrar, ± acorde, deshacer/rehacer, "Listo".
- `scoreEdit.ts` edita el MusicXML (respeta tresillos y no mueve las otras voces); `noteMap.ts` aparea notas dibujadas con `<note>` (verificado en 20 partituras y 240 ediciones al azar).
- El reproductor toca la versión corregida. npm test 18/18, lint y build OK.
- Decisiones a confirmar con Benjamin: cambiar una figura corre las notas siguientes de esa voz; "Silencio" en un acorde silencia todo el acorde.

### E1-26 y E1-27 — Correcciones de la auditoría final  (2026-11-20)
- E1-26: el CLI de Claude corre con `--restricted`, `--tools Read`, `--add-dir` y `dontAsk`, sin regla allow amplia. Verificado: lee el archivo de la carpeta del trabajo y rechaza uno de afuera. Rechaza CLI `.cmd`/`.bat`. Pedido endurecido: el texto de la imagen son datos, no instrucciones; título recortado a 120 caracteres.
- E1-27: `DELETE /api/jobs/{id}` (en cola: se saca; leyendo: se mata el proceso y sus hijos; terminado: 200 sin cambios). El frontend lo manda al tocar Cancelar.
- pytest 140/140, lint y build OK.

### E1-24 y E1-25 — Pruebas y auditoría finales de la Etapa 1  (2026-11-20)
- Pruebas: pytest 127/127, lint, build, npm audit sin altas; manual a 360, 390 y 1280 px, claro y oscuro (reproducir, pausa, velocidad, zoom, volver); caminos de error en español.
- Auditoría: aprobada. A corregir: lectura de archivos de la IA sin acotar (→ E1-26). Sugerencias: rechazar CLI `.cmd` (→ E1-26), Cancelar real (→ E1-27), texto de tiempo y docs (corregidos).

### E1-23 — Lector con IA (Claude Code CLI, solo desarrollo)  (2026-11-20)
- `ClaudeEngine` + `claude_score.py`: Claude lee la foto y devuelve un JSON compacto (compases, pentagramas, voces, tresillos) que music21 pasa a MusicXML. Motor `claude+audiveris+oemer` con `OMR_USE_CLAUDE=1`.
- Prueba real con la foto de la pieza 26: 16/16 compases en 62 s (directo) y 112 s por la API. En los 6 primeros: mano izquierda 5/6 exactos; mano derecha con el ritmo de tresillos bien, 1 nota mal y sin la voz del bajo sostenido (se ajustó el pedido).
- Usa la cuenta de Claude de Benjamin; para publicar hay que pasar a la API. El CLI se lanza sin las variables CLAUDE*/ANTHROPIC* que hereda de la app de escritorio.
- pytest 127/127.

### E1-22 — Diseño para celular  (2026-11-20)
- Inicio con "Sacar una foto" grande abajo; lectura con progreso simple; partitura con encabezado fijo, zoom automático al ancho y lupas; reproductor fijo abajo con Reproducir/Pausa, Detener y Velocidad; créditos del piano abajo de la partitura; diagnóstico `[dev]` plegado.
- Probado con capturas a 360, 375, 390 y 1280 px, claro y oscuro. Lint y build OK.

### E1-21 — Sonido en el celular  (2026-11-20)
- `frontend/src/lib/audioUnlock.ts`: en iPhone/iPad, sesión de audio en "playback" y audio de silencio en el primer toque. `Player.tsx` arranca el audio dentro del toque, avisa si no se activa y retoma si iOS lo interrumpe. Línea `[dev]` de diagnóstico solo en desarrollo.
- Probado en Chromium simulando iPhone; falta el iPhone real.
- Además: la foto ya no se achica antes de leer (Audiveris confundía los pentagramas del piano con dos instrumentos).

### E1-20 — Audiveris como lector principal  (2026-11-20)
- `AudiverisEngine` (gris, luz normalizada, binarizado, ancho mínimo 2500 px; une los movimientos) y `FallbackEngine` (si Audiveris falla, oemer, con aviso al usuario). Motor por defecto: `audiveris+oemer`; sin Audiveris instalado, solo oemer.
- Real por la API: Oda limpia 11 s, 8/8 compases y notas correctas; foto de Benjamin en resolución completa 34 s, 15 de 16 compases. Antes ~5 min cada una.
- pytest 99/99. Falta probar el respaldo real y la precisión nota por nota de la foto.
- Una foto de WhatsApp (baja resolución) no le sirve a Audiveris: cae a oemer.

### E1-19 (parte) — Audiveris comparado  (2026-11-20)
- Audiveris 5.11.0 (AGPL-3.0, trae su Java) en `%LOCALAPPDATA%\partituras-tools\audiveris\`, sin instalar nada en el sistema.
- ~10 s por página contra ~5 min de oemer. Oda limpia 100 % (oemer 54 %), Oda tipo foto 87 % (oemer 77 %). Con las fotos de WhatsApp de Benjamin desarma la partitura (resolución baja: interlínea 7–8 px).
- Propuesta a Benjamin: Audiveris principal y oemer de respaldo; falta probar con una foto en resolución completa. Detalle en `docs/omr.md`.

### E1-18 y parte de E1-19 — Fotos: recorte y error de oemer  (2026-11-20)
- `backend/app/preprocess.py`: detecta la hoja, corrige perspectiva, saca fondo y sombra. Conectado en `jobs.py` solo para fotos ("Enderezando la foto").
- Causa del error: bug de oemer en `Measure.has_key` (lista vacía). Parche en memoria en `backend/app/omr/oemer_runner.py`, sin tocar site-packages.
- Con las 2 fotos de Benjamin: sin recorte, oemer se caía; recortadas, leen (16 compases reales → 19 y 16 leídos). Tiempo igual: ~5 min por página. Lectura real por la API OK en 297 s.
- Siguen saliendo errores: los bordes de una cinta de color se leen como barras de compás, y quedan restos del anillado.
- pytest 73/73.
- E1-17 (placa de video) cancelada por pedido de Benjamin.

### E1-14 a E1-16 — Correcciones de la auditoría  (2026-11-20)
- E1-14: se borran título y compositor inventados por oemer y music21; `ScoreView` carga con título vacío para usar el nombre del archivo.
- E1-15: PDF con lado mayor tope de 5000 px (una A4 no cambia); imágenes de más de 60 megapíxeles se rechazan leyendo solo el encabezado.
- E1-16: compases renumerados siempre; mensaje inicial "En la fila, esperando turno…".
- pytest 56/56, lint y build OK.
- Verificado con una lectura real por la API (backend reiniciado): el MusicXML sale sin título ni compositor inventados y con compases 1 a 8. Nota: `--reload` no tomó los cambios; hay que reiniciar el backend a mano (anotado en README).

### E1-12 — Auditoría de la Etapa 1  (2026-11-20)
- Aprobada con observaciones, sin bloqueantes. A corregir: título "Upload"/"Transcribed by Oemer" (→ E1-14) y sin tope de píxeles (→ E1-15). Sugerencias: renumerar con una página y mensaje de cola (→ E1-16); cancelar no frena el trabajo en el backend (queda para más adelante: `DELETE /api/jobs/{id}`).
- Revisado y bien: corte de subida, concurrencia y limpieza de trabajos, liberación del reproductor, caché de la PWA, sin contenido con copyright, docs al día.

### E1-11 — Pruebas de la Etapa 1  (2026-11-20)
- pytest 43/43, lint y build OK, npm audit sin altas. Ejemplo: se dibuja, suena, pausa, sigue, detiene. 360 px oscuro OK.
- Errores de subida en español (400, 413, 415, 404); CORS cerrado a orígenes ajenos.
- Lectura real de la imagen generada: 308 s, OSMD la dibuja y se toca. Unión de 3 páginas: se dibuja y se toca entera.
- Falta la prueba con partituras reales de Benjamin (E1-01, E1-10).

### E1-03 — oemer funcionando  (2026-11-20)
- Probado con la Oda a la alegría rasterizada (limpia y "tipo foto") y un PDF de 2 páginas por la API. Sin muestras reales todavía.
- Modelos: 218 MB, se bajan la primera vez (~20 s) dentro del paquete en el venv.
- Tiempo: ~5 min por página en CPU; PDF de 2 páginas ~10 min.
- Precisión: 54 % (limpia), 77 % (tipo foto), 65 % el PDF unido. Falla sobre todo con redondas en clave de fa.
- Fijados `onnxruntime`/`onnxruntime-gpu` 1.27.0 (1.28+ rechaza el modelo) y `opencv-python-headless` 4.x (OpenCV 5 rompe oemer).
- Arreglo en `merge.py`: music21 reacomodaba compases incompletos (salían 17 en vez de 16). 43 pruebas OK.
- Pendientes: 5 min por página es mucho (la GPU no se usa, falta CUDA); descarga de modelos cortada deja oemer roto.

### E1-09 — PWA  (2026-11-20)
- Íconos PNG 192, 512, maskable 512 y apple-touch-icon 180 en `frontend/public/`. Precaché de 14 entradas (incluye OSMD, Tone y el ejemplo). Samples del piano con CacheFirst en la caché `piano-samples`.
- Probado con build + preview en Chromium: instalable sin errores, y sin conexión abre, dibuja y toca el ejemplo (si antes se tocó con conexión).
- Pendiente: probar la instalación en un celular real.

### E1-08 — Tocar la partitura  (2026-11-20)
- `frontend/src/components/Player.tsx` y `src/lib/playback.ts`: Reproducir/Seguir, Pausa, Detener, velocidad 50–150 % (se puede cambiar mientras suena), cursor sincronizado con `Tone.getDraw`, créditos de Salamander visibles.
- Tone se carga aparte, al entrar a la partitura. Se evitó un doble disparo intermitente de Tone 15.
- Probado sin ventana: 30 pasos correctos del ejemplo, tempo, pausa, detener, cambio de ancho, error de carga, 360 px. El sonido falta confirmarlo de oído.
- Pendientes: al pausar el cursor puede avanzar un paso; sin cambios de tempo en el medio ni dinámicas.

### E1-05 — Unir páginas  (2026-11-20)
- `merge.py`: error si no hay páginas; aviso si una página sale con otra cantidad de pentagramas (se saltea). Pruebas con MusicXML generado.
- Pendientes: las ligaduras entre páginas se pierden; decidir si saltear la página es lo que queremos.

### E1-04 — Trabajos en segundo plano y API  (2026-11-20)
- Sufijo temporal según el formato real, cola de 5 (503), corte de subida a 20 MB por middleware (`upload_limit.py`), 400 en español si falta el archivo, errores técnicos solo al log (también los de oemer).
- `api.ts`: si el backend manda un mensaje (por ejemplo 503 cola llena) se muestra ese; 502/503/504 sin mensaje = sin conexión.
- Pruebas con motor falso: camino completo y todos los códigos de error.

### E1-02 — PDF o imagen a páginas  (2026-11-20)
- `pages.py` revisa los primeros bytes (PDF, PNG, JPEG, WEBP), rechaza PDF con contraseña y páginas que no se pueden convertir.
- Pruebas con PDF de 1, 3, 10 y 11 páginas, roto, truncado y con contraseña. `pytest`: 37/37.

### E1-07 — Partitura en pantalla  (2026-11-20)
- `frontend/src/components/ScoreView.tsx`: OSMD con autoResize, título y compositor en HTML, fondo blanco también en modo oscuro, carga diferida de OSMD. Expone la instancia con `onOsmdChange`.
- Probado a 360 px y 1200 px, claro y oscuro; sin SVG duplicados con StrictMode.
- Pendiente para E1-08: confirmar el cursor tras redibujar por cambio de ancho.

### E1-06 — Pantalla de subida  (2026-11-20)
- `frontend/src/App.tsx`: elegir PDF o imagen, sacar foto, abrir MusicXML directo, ejemplo, progreso con cancelar, errores y avisos del backend. `api.ts` pasa la señal de cancelación a `fetch`.
- Pendientes: cancelar no frena el trabajo en el backend (no hay ruta); `.mxl` comprimido no soportado; el estado del backend se consulta una sola vez.

### E0-07 — Benjamin confirma que anda  (2026-11-20)
- En su navegador, http://localhost:5173 muestra "Servidor de lectura conectado". Etapa 0 cerrada.

### E0-10 — Correcciones de documentación  (2026-11-20)
- `README.md`: Node 20.19+ o 22.12+. `docs/omr.md`: aclarado qué prueban las pruebas de la API.

### E0-09 — Sin conexión con el backend  (2026-11-20)
- `frontend/src/lib/api.ts`: 502/503/504 se muestran como "No me pude conectar con el servidor de lectura".
- Lint, build, pytest y prueba de humo vuelven a pasar.

### E0-06 — Auditoría de la Etapa 0  (2026-11-20)
- Hecha por el revisor sobre todo el repo. Aprobada, sin bloqueantes.
- A corregir: mensaje con el backend apagado (→ E0-09) y PyMuPDF con licencia AGPL (→ decisión E1-13).
- Sugerencias: versión de Node y nota de pruebas (→ E0-10); `package.json` con rangos `^` (las versiones quedan fijas en `package-lock.json`).
- `npm audit`: 4 moderadas en workbox-build (solo al compilar, no llegan al navegador). El arreglo automático baja vite-plugin-pwa de versión; no se aplica.
- Licencias OK para publicar: fastapi, oemer y tone MIT; uvicorn, music21 y OSMD BSD-3; python-multipart Apache-2.0. Samples Salamander CC-BY 3.0 (mostrar créditos).
- Hallazgos del borrador de la Etapa 1, sumados a E1-04.

### E0-05 — Pruebas de la Etapa 0  (2026-11-20)
- `pytest`: 3/3. `npm run lint` y `npm run build`: OK.
- Humo: `/api/health` responde por el proxy, la página muestra "Servidor de lectura conectado", sin errores de consola, sin barra horizontal a 360 px. CORS rechaza dominios ajenos.

### E0-04 — Conectar frontend y backend  (2026-11-20)
- Proxy `/api` → `http://127.0.0.1:8000` en `frontend/vite.config.ts`.
- Pantalla de estado en `frontend/src/App.tsx` que llama a `/api/health`.
- Cliente de la API en `frontend/src/lib/api.ts` (incluye ya las llamadas de la Etapa 1).

### E0-03 — Esqueleto del backend  (2026-11-20)
- FastAPI en `backend/app/main.py`, dependencias en `backend/requirements.txt` y `requirements-dev.txt`.
- Interfaz `OmrEngine` y motor oemer en `backend/app/omr/`.
- Borrador de la Etapa 1 (páginas, trabajos, unir páginas), sin probar con partituras reales.

### E0-02 — Esqueleto del frontend  (2026-11-20)
- React 19 + Vite 8 + TypeScript, con `opensheetmusicdisplay`, `tone` y `vite-plugin-pwa`.
- Partitura de ejemplo de dominio público en `frontend/public/samples/oda-a-la-alegria.musicxml` (Beethoven, arreglo simple).

### E0-01 — Base del repo  (2026-11-20)
- `CLAUDE.md`, `TAREAS.md`, `REGISTRO.md`, `README.md`, `docs/`, `.claude/agents/`, `.gitignore`.
- Decisiones: React + Vite en vez de Next.js; oemer como primer motor OMR.
