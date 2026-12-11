# TAREAS

Tareas por etapa. Una etapa por vez, en orden. Forma de trabajo y etiquetas: ver `CLAUDE.md`.

Toda etapa termina con dos tareas `[test]`: **pruebas** y **auditoría** (ver `docs/pruebas.md`). Sin las dos aprobadas, la etapa no se cierra.

## Progreso

| Etapa | Nombre | Tareas | Hechas | Estado |
| --- | --- | --- | --- | --- |
| 0 | Base del proyecto | 10 | 10 | Cerrada |
| 1 | MVP: subir, leer, ver y tocar | 25 | 24 | Cerrada (E1-13 se decide antes de publicar) |
| 2 | Corregir (adelantada por pedido de Benjamin) | 13 | 12 | Cerrada (falta la prueba de Benjamin, E2-07) |
| 3 | Aprender | 11 | 10 | Cerrada (falta la prueba de Benjamin, E3-08) |
| 4 | Practicar (MIDI) | 13 | 12 | Cerrada (falta la prueba de Benjamin con el Casio, E4-10) |
| 5 | Entender (IA) | 9 | 8 | Cerrada (falta la prueba de Benjamin, E5-08) |
| 6 | Descubrir (catálogo) | 6 | 5 | Cerrada (falta la prueba de Benjamin, E6-05) |
| 7 | Simplificar | 5 | 4 | Cerrada (falta la prueba de Benjamin, E7-04) |
| 8 | Manuscritas | 5 | 4 | Cerrada (falta la prueba de Benjamin, E8-04) |
| 9 | Escalar | — | — | Pendiente (espera decisiones de hosting y presupuesto) |
| D | Diseño e identidad (al final, antes de publicar: pedido de Benjamin) | 8 | 3 | Reabierta: rediseño de la organización (D-06) |

Las etapas 2 a 9 se detallan en tareas cuando se abre cada una.

---

## Etapa 0 — Base del proyecto

Objetivo: el repo tiene la forma de trabajo armada y el frontend y el backend arrancan y se hablan en la compu de Benjamin.

- [x] **E0-01** `[coord]` Base del repo: `CLAUDE.md`, `TAREAS.md`, `REGISTRO.md`, `docs/`, `.claude/agents/`, `README.md`, `.gitignore`.
- [x] **E0-02** `[ui]` Esqueleto del frontend: React + Vite + TypeScript, OSMD y Tone.js instalados, PWA configurada (manifest, service worker).
- [x] **E0-03** `[omr]` Esqueleto del backend: FastAPI, entorno virtual en `backend/.venv`, oemer y music21 instalados, `GET /api/health`.
- [x] **E0-04** `[ui]` Conectar frontend y backend: proxy `/api` en Vite y pantalla de estado que muestra si el backend responde.
- [x] **E0-05** `[test]` Pruebas: `pytest` del backend, `npm run build` y `npm run lint` del frontend, y prueba de humo con los dos servidores levantados.
- [x] **E0-06** `[test]` Auditoría de la etapa: revisar todo el código y la configuración nuevos según `docs/pruebas.md`.
- [x] **E0-09** `[ui]` Corrección de auditoría: con el backend apagado, el proxy responde 502 y la app mostraba "El servidor respondió 502." en vez de avisar que no hay conexión.
- [x] **E0-10** `[coord]` Corrección de auditoría: versión de Node en `README.md` (Vite 8 pide 20.19+ o 22.12+) y nota sobre pruebas en `docs/omr.md`.
- [x] **E0-07** `[yo]` Benjamin levanta los dos servidores con los pasos del `README.md` y confirma que en http://localhost:5173 ve "Servidor de lectura conectado".
- [x] **E0-08** `[yo]` Benjamin aprobó la Etapa 0: se fusionó en `main` local y él hace el push (sin PR, porque el repo no tenía `main`).

## Etapa 1 — MVP: subir, leer, ver y tocar

Objetivo: subir un PDF o una foto de una partitura impresa, que se lea a MusicXML, se vea en pantalla y suene con piano.

Nota: en el backend ya hay un borrador de E1-02 a E1-05 (`backend/app/pages.py`, `omr/`, `jobs.py`, `merge.py`, `main.py`), escrito al armar la base y **sin probar con partituras reales**. Las tareas parten de ese borrador.

- [x] **E1-01** `[yo]` Benjamin junta 3 o 4 partituras impresas propias para probar (al menos un PDF de varias páginas y una foto de celular) y las pone en `muestras/`. No se suben a git.
- [x] **E1-02** `[omr]` PDF o imagen a páginas (`pages.py`): pruebas con un PDF de 1 y de varias páginas, límite de páginas y archivos rotos.
- [x] **E1-03** `[omr]` Motor oemer detrás de `OmrEngine`: correrlo con una muestra, confirmar la descarga de modelos la primera vez y medir cuánto tarda por página. Revisar que no choquen `onnxruntime` y `onnxruntime-gpu`.
- [x] **E1-04** `[omr]` Trabajos en segundo plano y API (`POST /api/jobs`, `GET /api/jobs/{id}`, `GET /api/jobs/{id}/musicxml`): pruebas con un motor falso, errores claros en español. Incluye lo que encontró la auditoría de la Etapa 0: sufijo del archivo temporal fijo según el tipo (no el nombre que manda el usuario), revisar los primeros bytes para confirmar PDF o imagen, no mostrar errores técnicos en inglés, límite de trabajos en cola, cortar la subida al pasar los 20 MB, y pasar la señal de cancelación a `fetch` en `api.ts`.
- [x] **E1-05** `[omr]` Unir páginas en una sola partitura (`merge.py`): pruebas con dos páginas de ejemplo.
- [x] **E1-06** `[ui]` Pantalla de subida: elegir PDF o imagen, sacar foto con el celular, abrir un MusicXML directo, botón "Probar con un ejemplo" (`public/samples/oda-a-la-alegria.musicxml`), barra de progreso con el mensaje del backend.
- [x] **E1-07** `[ui]` Mostrar la partitura con OSMD, que se adapte al ancho de pantalla.
- [x] **E1-08** `[audio]` Tocar la partitura: Tone.js con samples de piano, cursor de OSMD sincronizado, botones reproducir / pausa / detener y control de velocidad.
- [x] **E1-09** `[ui]` PWA: íconos PNG 192 y 512, caché de los samples para usar sin conexión, comprobar que se puede instalar.
- [x] **E1-14** `[omr]` Corrección de auditoría: el título que se ve es "Upload" o "Page_01" y el compositor "Transcribed by Oemer"; sacar esos datos que inventa oemer para que la app use el nombre del archivo.
- [x] **E1-15** `[omr]` Corrección de auditoría: poner un tope de píxeles a las páginas de PDF y a las imágenes (una página enorme puede ocupar GB de memoria).
- [x] **E1-16** `[omr]` Corrección de auditoría: renumerar compases también con una sola página, y que el mensaje de cola sea "En la fila, esperando turno…".
- [x] **E1-17** `[omr]` ~~Lectura más rápida con la placa de video.~~ Cancelada: Benjamin quiere una solución que no dependa de la placa de nadie. Dato para el futuro: onnxruntime-gpu 1.27 pide CUDA 13 (~1,2 GB de librerías por pip).
- [x] **E1-19** `[omr]` Comparar lectores en CPU con las fotos de Benjamin y la Oda generada: oemer, Audiveris y homr (homr no se probó: también es lento sin placa). Tiempo por página y precisión, con y sin recortar y enderezar la hoja antes de leer.
- [x] **E1-18** `[omr]` La primera foto de Benjamin (WhatsApp) hizo fallar a oemer al leer la armadura (`IndexError` en `get_key`). Reproducir con sus fotos de `muestras/` y ver si se puede evitar.
- [x] **E1-20** `[omr]` Lectura rápida: Audiveris 5.11.0 pasa a ser el lector principal y oemer queda de respaldo (`AudiverisEngine` + `FallbackEngine`, ruta en `AUDIVERIS_EXE`). Antes de leer: gris, luz normalizada, binarizada y ancho mínimo de 2500 px. Une los movimientos que arma Audiveris. **Licencia de Audiveris: AGPL-3.0** (como PyMuPDF en E1-13): no va en `requirements.txt` ni en el repo, pero si la app se publica como servicio con Audiveris obliga a compartir el código del backend; entra en la misma decisión de E1-13.
- [x] **E1-21** `[audio]` En el celular no se escuchaba: arreglo para iPhone en silencio y para tocar antes de que cargue el sonido, con diagnóstico visible en desarrollo. Falta confirmarlo en el iPhone de Benjamin.
- [x] **E1-22** `[ui]` Rediseño para celular: "Sacar una foto" como botón principal, partitura que se ajusta al ancho con lupas, reproductor fijo abajo, detalles de app nativa (zonas seguras del iPhone, sin zoom en inputs). Falta probarlo en el iPhone de Benjamin.
- [x] **E1-23** `[omr]` Lector con IA para probar en desarrollo: `ClaudeEngine` corre Claude Code CLI local (cuenta de Benjamin, sin clave de API) y devuelve un JSON compacto (compás, armadura, claves, voces con duraciones en fracciones) que se pasa a MusicXML con music21. Se activa solo con `OMR_USE_CLAUDE=1`: Claude → Audiveris → oemer. Probado con la foto de la pieza 26: 16/16 compases en 1–2 min. Para publicar hay que pasar a la API de Anthropic.
- [x] **E1-24** `[test]` Pruebas finales de la etapa (después de E1-17 a E1-23): automáticas, humo y prueba manual con el ejemplo y una foto.
- [x] **E1-25** `[test]` Auditoría final de lo que cambió desde la auditoría anterior (commits desde a023cfe).
- [x] **E1-26** `[omr]` Corrección de auditoría (seguridad): la IA solo puede leer la carpeta del trabajo (`--restricted`, sin regla allow amplia), verificado de verdad; se rechaza un CLI `.cmd`/`.bat`; el texto de la imagen nunca se toma como instrucciones.
- [x] **E1-27** `[omr]` "Cancelar" frena de verdad: `DELETE /api/jobs/{id}` mata el proceso del lector y no pasa al respaldo.
- [ ] **E1-13** `[yo]` (no bloquea el cierre: se decide antes de publicar) Benjamin decide qué hacer con PyMuPDF, que tiene licencia AGPL: si la app se publica como servicio, obliga a compartir el código del backend. Opciones: publicar el código, o cambiarlo por pypdfium2 (Apache/BSD). Se puede decidir hasta antes de publicar.
- [x] **E1-10** `[test]` Medir la precisión de oemer con las muestras de E1-01 (notas bien leídas sobre el total, a ojo por compás). Si es mala, proponer probar homr.
- [x] **E1-11** `[test]` Pruebas de la etapa (automáticas + prueba manual completa: subir, leer, ver, tocar).
- [x] **E1-12** `[test]` Auditoría de la etapa.

## Etapa 2 — Corregir (antes Etapa 3; se adelantó el 2026-11-20 porque la lectura siempre deja errores)

Objetivo: arreglar desde el celular las notas que la lectura sacó mal, escucharlo y que quede guardado.

- [x] **E2-01** `[ui]` Tocar una nota en la partitura la selecciona: se resalta y aparece una barra de edición abajo (en lugar del reproductor mientras se edita).
- [x] **E2-02** `[ui]` Editar la nota elegida: subir o bajar (de a un grado y de a semitono), alteración (#, b, becuadro), duración, pasar a silencio, borrar, y agregar o sacar una nota de un acorde.
- [x] **E2-03** `[ui]` Las ediciones cambian el MusicXML sin perder el resto, con deshacer y rehacer; la partitura se vuelve a dibujar y el reproductor toca la versión corregida.
- [x] **E2-04** `[audio]` Al elegir o cambiar una nota, que suene; y reproducir desde el compás elegido.
- [x] **E2-05** `[ui]` Guardar en el dispositivo la partitura corregida (sin cuentas todavía), abrir las guardadas y descargar el MusicXML.
- [x] **E2-06** `[omr]` Marcar los compases dudosos (los que no cierran o que la IA marca como inseguros) para revisarlos primero.
- [x] **E2-10** `[ui]` Cambiar una duración funciona como MuseScore (decisión de Benjamin, 2026-11-21): el compás siempre queda completo; alargar se come el tiempo de las notas siguientes de esa voz y acortar deja un silencio. "Silencio" sigue silenciando todo el acorde y "Borrar" saca solo la nota.
- [x] **E2-11** `[ui]` Corrección de auditoría: un MusicXML cortado o inválido se abre sin aviso y, al corregir, el `<parsererror>` del navegador queda guardado y en la descarga.
- [x] **E2-12** `[ui]` Corrección de auditoría: en el celular el motivo de un compás dudoso se corta y no se puede leer entero; "Corregir", "Revisar" y "Revisado" miden 40 px (menos de 44).
- [x] **E2-13** `[ui]` Sugerencias de auditoría: nota de acorde sin `<voice>` que no se puede elegir; dudosos con compás inexistente; `<divisions>0`; reconectar IndexedDB si se cae (Safari).
- [ ] **E2-07** `[yo]` (Benjamin la deja para después del cierre) Benjamin corrige una partitura leída de una foto y cuenta si es cómodo.
- [x] **E2-08** `[test]` Pruebas de la etapa.
- [x] **E2-09** `[test]` Auditoría de la etapa.

## Etapa 3 — Aprender (antes Etapa 2)

Objetivo: mirar y escuchar cómo se toca la pieza: un teclado que se ilumina con un color por mano, los nombres de las notas, cada mano por separado y más lento.

Decisiones tomadas por defecto (2026-12-03, Benjamin puede cambiarlas): mano derecha = pentagrama de arriba, mano izquierda = pentagrama de abajo (con un solo pentagrama, por la clave: sol = derecha, fa = izquierda); nombres en Do Re Mi con opción C D E; la mano que no se practica no suena.

- [x] **E3-01** `[audio]` Saber de qué mano es cada nota: `extractScore` agrega la mano a cada nota y el reproductor avisa qué teclas están sonando en cada momento (empiezan y terminan sincronizadas con el sonido, también al pausar, detener, saltar de compás y cambiar velocidad).
- [x] **E3-02** `[ui]` Teclado animado arriba del reproductor: las teclas que suenan se iluminan, azul la mano derecha y naranja la izquierda. Muestra solo el rango de la pieza (con aire a los costados), entra en 360 px sin teclas diminutas, y se muestra u oculta con un botón "Teclado" (se recuerda). No aparece mientras se corrige.
- [x] **E3-03** `[ui]` Nombres de notas: en las teclas que suenan (y en los Do como referencia) y, con un interruptor, abajo de cada nota en la partitura. Do Re Mi o C D E (se recuerda).
- [x] **E3-04** `[audio]` Manos separadas: elegir Las dos / Derecha / Izquierda. La mano elegida suena y se ilumina; la otra no suena y sus teclas no se encienden. Se puede cambiar mientras suena.
- [x] **E3-05** `[audio]` Tempo ajustable: velocidad de 25 % a 150 % y que se vea el tempo real ("negra = 60"). Se recuerda por partitura.
- [x] **E3-09** `[ui]` Corrección de auditoría: una preferencia que no se puede guardar (localStorage lleno) igual tiene que cambiar mientras la app está abierta; "Do Re Mi | C D E" a 44 px; teclas iluminadas que se distingan bien en oscuro y el naranja en claro (contraste 3:1); color de los nombres con la primera clave, como el teclado; gris de los Do en oscuro.
- [x] **E3-10** `[ui]` Corrección de auditoría: `npm audit` marca crítica a `cross-spawn` 7.0.6 (solo al compilar): `npm audit fix`.
- [x] **E3-11** `[audio]` Corrección de pruebas: a veces "Reproducir" después de Detener arranca desde el compás 3 y no desde el principio (intermitente, ~4 de 12 corridas: tocar hasta el final, Reproducir, Pausa, Seguir, Detener, Reproducir).
- [x] **E3-06** `[test]` Pruebas de la etapa.
- [x] **E3-07** `[test]` Auditoría de la etapa.
- [ ] **E3-08** `[yo]` (no bloquea el cierre) Benjamin prueba en el celular (http://192.168.100.6:5173) con el ejemplo y una partitura suya y cuenta si se entiende.

## Etapa 4 — Practicar (MIDI)

Objetivo: tocar la pieza con el teclado de verdad y que la app escuche: espera la nota correcta, marca los errores y mide el tempo.

Datos (2026-12-10): el Casio CT-670 sale por MIDI DIN de 5 pines, así que necesita un adaptador USB-MIDI. Web MIDI anda en Chrome y Edge (compu y Android) pero **no en Safari ni en el iPhone**; en el iPhone la entrada es el micrófono. Web MIDI y el micrófono solo andan en `localhost` o con HTTPS: para el celular en la red de casa hace falta HTTPS en desarrollo.

Decisiones tomadas por defecto (2026-12-10, Benjamin puede cambiarlas): dos modos, **Esperar** (la app no avanza hasta que tocás la nota o el acorde entero de la mano elegida; una nota equivocada se marca pero no frena) y **Con tempo** (el cursor avanza solo, con cuenta de entrada y metrónomo, y cada nota se califica: a tiempo, temprano, tarde, faltó o equivocada). Con micrófono, en los acordes alcanza con cualquier nota del paso (cambió en E4-11; antes era la más aguda). Con el teclado MIDI la app no hace sonar el piano (suena el Casio); con el teclado en pantalla, sí.

- [x] **E4-01** `[audio]` Entrada de notas (`lib/noteInput.ts`): una sola interfaz de "nota apretada / soltada" con tres fuentes: teclado MIDI (Web MIDI, pedir permiso, elegir el dispositivo, enchufar y desenchufar sin recargar, ignorar canal 10 y velocity 0 = soltar), teclado en pantalla y teclado de la compu (para probar sin el Casio). Mensajes claros en español si el navegador no tiene MIDI (iPhone, Safari) o si no hay nada enchufado. Pruebas con un MIDI simulado.
- [x] **E4-02** `[audio]` Modo Esperar (lógica pura con pruebas): recorre los pasos de `extractScore` de la mano elegida (Las dos / Derecha / Izquierda), espera las notas del paso (acorde: todas apretadas a la vez, sin importar el orden), avanza el cursor, cuenta aciertos y notas equivocadas por compás, y la mano que no se practica puede sonar sola de acompañamiento (opcional). Desde un compás elegido y repetir un rango de compases.
- [x] **E4-03** `[ui]` Pantalla de práctica: botón "Practicar" en la partitura; elegir entrada, mano y modo; el teclado animado muestra la(s) próxima(s) tecla(s) a tocar, lo que se aprieta (verde bien, rojo mal) y se puede tocar con el dedo (es el teclado en pantalla de E4-01). Las notas equivocadas se marcan en la partitura. Entra en 360 px.
- [x] **E4-04** `[audio]` Modo Con tempo: cuenta de entrada de un compás, metrónomo que se puede apagar, el cursor avanza a la velocidad elegida y cada nota se califica (ventana de tiempo que se agranda a velocidades lentas). Mide el tempo real al que tocaste. La latencia del teclado/adaptador se puede compensar.
- [x] **E4-05** `[ui]` Resultado al terminar: porcentaje de notas bien, a tiempo / temprano / tarde / faltaron, tempo medido, compases con más errores pintados en la partitura y botón "Practicar estos compases". Se guarda el mejor resultado por partitura (en el dispositivo).
- [x] **E4-06** `[audio]` Micrófono como entrada: detectar la altura de lo que suena (una nota por vez, algoritmo propio sin librerías de licencia dudosa), con aviso de que los acordes no se detectan bien (se pide la nota más aguda). Probado con grabaciones de piano generadas con el sampler.
- [x] **E4-07** `[ui]` HTTPS en desarrollo para probar MIDI y micrófono desde el celular (`npm run dev:https`, certificado propio) y los pasos en `README.md`.
- [x] **E4-11** `[audio]` Con micrófono un paso cuenta con cualquier nota del paso de la(s) mano(s) practicada(s) (el detector no da la más aguda de un acorde y con "Las dos" el modo Esperar se trababa); equivocada = una altura que no está en el paso. Con tempo, lo mismo por momento. Sacar el aviso de "Las dos" si deja de hacer falta.
- [x] **E4-12** `[audio]` Corrección de pruebas y auditoría: (1) Con tempo y "Las dos", la misma altura en las dos manos sale como "faltó" (una sola nota esperada por altura en cada paso); (2) Con tempo, tocar un compás mientras se practica a veces saltea la cuenta y marca faltantes falsos (un evento viejo del Transport cae en la sesión nueva); (3) carrera con la sesión de audio del iPhone al cambiar rápido de entrada con micrófono, y `unlockAppleAudio` que pisa `play-and-record`; (4) "Otra vez" / tocar un compás sin `ensureRunning`; (5) prueba del respaldo sin `_nativeAudioContext`; (6) detector sin NaN con bloques vacíos; (7) código muerto de las sesiones.
- [x] **E4-13** `[ui]` Corrección de pruebas y auditoría: "Empezar" usa opciones viejas si se cambian mientras carga; "Toda la pieza" y "Desde el principio" a 44 px; barra de opciones con scroll en pantallas bajas (360 × 600); cambiar de entrada deja de escuchar el MIDI; esconder el aviso de dudosos mientras se practica y "está marcado(s)"; mensaje de MIDI sin HTTPS que diga qué hacer; código muerto de la pantalla.
- [x] **E4-08** `[test]` Pruebas de la etapa (automáticas + práctica completa con MIDI simulado, teclado en pantalla y micrófono simulado, a 360/390/1280 px).
- [x] **E4-09** `[test]` Auditoría de la etapa.
- [ ] **E4-10** `[yo]` (no bloquea el cierre; todavía no tiene el adaptador) Benjamin consigue el adaptador USB-MIDI, enchufa el Casio a la compu y practica en Chrome; y prueba el micrófono en el celular.

## Etapa 5 — Entender (IA)

Objetivo: que la app explique la pieza (de qué se trata, cómo está armada, qué mirar en cada parte, cómo practicarla) y sugiera con qué dedos tocarla.

Decisión de Benjamin (2026-12-11): por ahora la IA es **Claude Code en su compu, con su cuenta** (como la lectura con `OMR_USE_CLAUDE=1`): solo anda en su computadora, sin clave de API ni gasto extra. Queda detrás de una interfaz para pasar a la API de Claude al publicar (el presupuesto se decide ahí). Nada de MCP.

Decisiones tomadas por defecto (2026-12-11, Benjamin puede cambiarlas): la explicación se arma con un análisis local hecho con music21 (tonalidad, acordes, secciones, rango) más el MusicXML, así la IA no tiene que adivinar la armonía; se guarda en el dispositivo por partitura para no pedirla dos veces; la digitación la calcula pianoplayer (MIT, sin IA) y se dibuja en la partitura.

- [x] **E5-01** `[omr]` Análisis local con music21 (`POST /api/analysis` con el MusicXML): tonalidad (y cambios), compás, tempo, rango por mano, acordes por compás con cifrado y grados (I, IV, V7…), cadencias, secciones o frases que se repiten, y un número de dificultad simple. Pruebas con el ejemplo y MusicXML de prueba.
- [x] **E5-02** `[omr]` Explicación con IA detrás de una interfaz `Explainer`: `ClaudeCliExplainer` (Claude Code CLI local, mismas protecciones que `ClaudeEngine`: sin herramientas ni lectura de archivos, el MusicXML es dato y nunca instrucciones) recibe el MusicXML y el análisis de E5-01 y devuelve JSON: resumen, secciones (compases, qué pasa), explicación por frase, dificultades y consejos de práctica, en español rioplatense simple. Trabajo en segundo plano con progreso y cancelar (como la lectura). Se activa con `EXPLAIN_USE_CLAUDE=1`; sin eso, un explicador simple que arma el texto solo con el análisis.
- [x] **E5-03** `[omr]` Digitación sugerida con pianoplayer (revisar licencia y versión al instalar): `POST /api/fingering` devuelve el MusicXML con `<fingering>` en cada nota, para una mano o las dos. Medir tiempo y probar con el ejemplo y lecturas reales.
- [x] **E5-04** `[ui]` Pantalla "Entender": botón en la partitura, panel con el resumen y las secciones; tocar una sección o un compás muestra su explicación y lo resalta en la partitura; se puede tocar esa parte con el reproductor. En el celular, hoja que sube desde abajo. Se guarda por partitura en el dispositivo; botón "Volver a pedir".
- [x] **E5-05** `[ui]` Digitación en la partitura (OSMD dibuja `<fingering>`) con un interruptor en el menú ⋯, y el número de dedo en las teclas del teclado animado y en la práctica. Que no se pierda al corregir notas.
- [x] **E5-09** `[ui]` Correcciones chicas de la auditoría: cancelar mientras sale el pedido de explicación manda igual el DELETE; los dedos sugeridos se marcan con `<technical id="sug-N">` (no por `placement`, que también traen los dedos a mano de MuseScore); tiempos reales en docs y nota de limitar pedidos a la vez antes de publicar.
- [x] **E5-06** `[test]` Pruebas de la etapa.
- [x] **E5-07** `[test]` Auditoría de la etapa.
- [ ] **E5-08** `[yo]` (no bloquea el cierre) Benjamin pide la explicación de una pieza suya y cuenta si se entiende y si la digitación le sirve.

## Etapa 6 — Descubrir (catálogo)

Objetivo: buscar y abrir partituras de piano libres desde la app, con filtro por dificultad.

Regla: solo obras de **dominio público o CC0** (o licencias libres que permitan redistribuir, con su crédito). Nada con copyright. Benjamin pidió ahorrar tokens al máximo (2026-12-11): pocas tareas, el modelo más barato donde alcance y navegador solo al cerrar.

- [x] **E6-01** `[omr]` Fuentes y licencias: revisar la licencia exacta de PDMX, OpenScore, Mutopia e IMSLP (sobre todo si dan MusicXML de piano y si permiten redistribuir), elegir una o dos y armar un script que importe un catálogo inicial chico (30–60 piezas de piano para principiantes a intermedio) a `catalog/` con un índice JSON: título, compositor, años, licencia, fuente, tonalidad, compases y dificultad (análisis de E5-01). Solo lo que se pueda redistribuir.
- [x] **E6-02** `[omr]` `GET /api/catalog` (buscar por texto, filtrar por dificultad, compositor) y `GET /api/catalog/{id}` (el MusicXML), con pruebas.
- [x] **E6-03** `[ui]` Pantalla "Descubrir" en el inicio: buscador, filtros por nivel (fácil / intermedia / difícil), lista con tonalidad, dificultad y licencia; abrir una pieza la carga como el ejemplo (se guarda en "Tus partituras" al corregirla). Crédito y licencia visibles.
- [x] **E6-06** `[omr]` Corrección de la auditoría: 15 de las 40 piezas no son de piano (una tablatura de guitarra y 14 de un solo instrumento): filtrar en el importador por parte de teclado con dos pentagramas y reemplazarlas; tonalidad desde la armadura del archivo; título y compositor del catálogo escritos en el MusicXML; tope de tamaño al descomprimir; enlaces de licencia y fuente a 44 px.
- [x] **E6-04** `[test]` Pruebas y auditoría de la etapa (una sola pasada).
- [ ] **E6-05** `[yo]` (no bloquea el cierre) Benjamin busca y abre una pieza del catálogo y cuenta si le sirve.

## Etapa 7 — Simplificar

Objetivo: una versión más fácil de cualquier pieza, para empezar por ahí y después pasar a la original.

Decisiones tomadas por defecto (2026-12-11, Benjamin puede cambiarlas): tres niveles. **1** = sin adornos, acordes de la derecha reducidos a la nota de arriba y de la izquierda a la de abajo. **2** = lo anterior y la izquierda toca solo la nota base del acorde en los tiempos fuertes; ritmos de la derecha sin figuras más cortas que la corchea. **3** = melodía de la derecha y una nota de bajo por compás, ritmos a negras. Opción de pasar a una tonalidad fácil (Do, Sol o Fa mayor; La, Mi o Re menor). La versión fácil es una partitura aparte, enlazada a la original. Benjamin pidió ahorrar tokens: pocas tareas y una sola pasada de revisión.

- [x] **E7-01** `[omr]` `POST /api/simplify` (`{musicxml, level: 1|2|3, transpose: bool}`) con music21 y el análisis de E5-01: devuelve el MusicXML simplificado (compases completos, mismo compás y número de compases, título con "(versión fácil N)"), con pytest.
- [x] **E7-02** `[ui]` "Versión fácil" en el menú ⋯ y en las piezas difíciles de Descubrir: elegir nivel y si se pasa a una tonalidad fácil; abre la versión como partitura aparte guardada en "Tus partituras" con un enlace "Ver la original" (y desde la original, a sus versiones). Funciona con todo lo demás (tocar, practicar, entender, digitación).
- [x] **E7-05** `[omr]` Corrección de la auditoría: con tonalidad fácil, la armadura sale de la tonalidad detectada (el Canon declara mal la suya y salía con 2 bemoles); `level` solo acepta 1, 2 o 3.
- [x] **E7-03** `[test]` Pruebas y auditoría de la etapa (una sola pasada).
- [ ] **E7-04** `[yo]` (no bloquea el cierre) Benjamin prueba una versión fácil de una pieza del catálogo y cuenta si le sirve.

## Etapa 8 — Manuscritas

Objetivo: leer partituras escritas a mano con un LLM con visión (en desarrollo, el lector con IA por Claude Code CLI, `OMR_USE_CLAUDE=1`; al publicar, la API de Claude detrás de la misma interfaz). Audiveris y oemer no leen manuscritas, así que en ese modo no se usan. Imágenes de prueba manuscritas: solo locales, fuera del repo (por ejemplo CVC-MUSCIMA, licencia no comercial, en la carpeta temporal) y las de Benjamin en `muestras/`. Benjamin pidió ahorrar tokens: pocas tareas y una sola pasada de revisión.

- [x] **E8-01** `[omr]` Modo manuscrita: opción `handwritten` al subir; usa solo el lector con IA con un pedido pensado para escritura a mano (trazos irregulares, plicas y cabezas dudosas, marcar compases dudosos en vez de inventar); sin IA disponible, error claro en español. Medir con 3–5 páginas manuscritas libres de usar localmente (aciertos aproximados y tiempo), con pytest del camino nuevo.
- [x] **E8-02** `[ui]` Interruptor "Está escrita a mano" al subir una foto o PDF, con aviso de que tarda más (~1–2 min por página) y de que conviene revisar los compases marcados como dudosos.
- [x] **E8-05** `[ui]` Corrección de la auditoría: el interruptor arranca apagado en cada subida (si quedaba prendido, las impresas iban por el lector lento); el aviso dice "varios minutos por página"; prueba de punta a punta con una lectura manuscrita real.
- [x] **E8-03** `[test]` Pruebas y auditoría de la etapa (una sola pasada).
- [ ] **E8-04** `[yo]` (no bloquea el cierre) Benjamin prueba con una o dos fotos de partituras escritas a mano.

## Etapa 9 — Escalar
Cuentas de usuario y progreso guardado (Supabase); después, otros instrumentos.

## Etapa D — Diseño e identidad

Nombre de la app, logo, colores, tipografía y una pasada prolija por todas las pantallas. Va al final, antes de publicar: Benjamin prefiere que primero todo funcione (2026-11-21). Se adelanta a la Etapa 9 porque la 9 espera decisiones de hosting y presupuesto (2026-12-11).

Pedido de Benjamin (2026-12-11): trabajar como un diseñador profesional, con libertad total de lenguaje y librerías (3D, animaciones, lo que haga falta); después se corrige. El nombre que se elija es **provisional** hasta que Benjamin lo apruebe. Límites: todo con licencia libre (tipografías OFL, librerías MIT o similares), la app tiene que seguir rápida en un celular común y respetar "reducir movimiento".

- [x] **D-01** `[ui]` Identidad: dirección de diseño escrita (docs/diseno.md), nombre provisional, logo en SVG, paleta clara y oscura con contraste AA, tipografías propias servidas desde la app, tokens CSS, íconos y manifiesto de la PWA.
- [x] **D-02** `[ui]` Pasada por todas las pantallas con la nueva identidad: inicio con una pieza visual protagonista (puede ser 3D o animada), partitura y reproductor, práctica, entender, Descubrir, versión fácil y manuscritas; transiciones y microanimaciones; arreglar lo anotado (título cortado a 360 px, números de compás pegados a los dedos).
- [x] **D-05** `[ui]` Corrección de la auditoría: color del texto de ejemplo en los buscadores (no llegaba a AA en oscuro), contraste de los interruptores apagados, foco visible en el menú ⋯, aviso de la partitura cortado en el celular, enlaces de crédito más fáciles de tocar y estilos que ya no se usan.
- [x] **D-03** `[test]` Pruebas y auditoría de la etapa (una sola pasada): todo lo anterior sigue andando, contraste, 44 px, 360 px, claro y oscuro, reducir movimiento, peso del build y tiempo de carga, licencias.
- [x] **D-06** `[ui]` Rediseño de la organización (Benjamin, 2026-12-11: "medio básico, le falta hasta organización"): la app pasa de una página larga a una app con navegación (barra de pestañas abajo en el celular, lateral en la compu): **Inicio** (seguir donde dejaste, abrir una partitura, recomendadas), **Descubrir** (colecciones, compositores, niveles), **Mis partituras** (grilla con miniaturas, buscar, ordenar, versiones agrupadas) y **Progreso** si hay datos reales de práctica. Portadas y miniaturas generadas de cada pieza, jerarquía visual clara y transiciones entre secciones.
- [ ] **D-08** `[ui]` Corrección de la auditoría del rediseño: ficha que desbordaba a 320 px, contraste del compositor en las tapas, avisos si no se puede guardar o leer una práctica, prueba del tope de prácticas y "Saltar al contenido".
- [ ] **D-07** `[test]` Pruebas y auditoría del rediseño (una sola pasada).
- [ ] **D-04** `[yo]` (no bloquea el cierre) Benjamin mira el diseño y dice qué cambiar, incluido el nombre.
