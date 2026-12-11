# Backend y lectura (OMR)

FastAPI en `backend/`, Python 3.12, entorno virtual en `backend/.venv`.

## Comandos

```powershell
cd backend
py -3.12 -m venv .venv
.\.venv\Scripts\pip install -r requirements-dev.txt
.\.venv\Scripts\python -m uvicorn app.main:app --reload --port 8000
.\.venv\Scripts\python -m pytest -q
```

## Módulos

| Archivo | Qué hace |
| --- | --- |
| `app/main.py` | Rutas de la API (ver `docs/arquitectura.md`). Lee la subida por partes y revisa los primeros bytes |
| `app/upload_limit.py` | Middleware que corta `POST /api/jobs` apenas pasa los 20 MB (por `Content-Length` o contando bytes). Otras instancias cortan `POST /api/analysis`, `POST /api/explain` y `POST /api/fingering` a los 3 MB (MusicXML de hasta 2 MB dentro de un JSON) |
| `app/pages.py` | Valida el tipo (nombre/content-type y primeros bytes: `%PDF`, PNG, JPEG, WEBP) y convierte PDF a PNG en gris a 300 ppp (PyMuPDF), bajando los ppp si la página es tan grande que el lado mayor pasaría de 5000 px (`PDF_MAX_SIDE_PX`). Máximo 10 páginas. Rechaza PDF dañados o con contraseña. Las imágenes se revisan leyendo solo el encabezado (PNG, JPEG, WEBP), sin decodificarlas: más de 60 megapíxeles (`MAX_IMAGE_PIXELS`) o tamaño ilegible es error. Ver "Tope de píxeles" |
| `app/omr/__init__.py` | `default_engine()`: si encuentra Audiveris, `FallbackEngine(AudiverisEngine, OemerEngine)` (nombre `audiveris+oemer`); si no, solo `OemerEngine`. Con `OMR_USE_CLAUDE=1` y el CLI de Claude Code instalado, le pone delante el lector con IA: `claude+audiveris+oemer` (ver "Lector con IA"). Lo usa `main.py`, que deja en el log qué motor quedó |
| `app/omr/claude_engine.py` | Lector con IA, solo desarrollo (E1-23). Corre Claude Code CLI y lee su salida JSON. Ver "Lector con IA" |
| `app/omr/claude_score.py` | Formato intermedio del lector con IA (`SCORE_SCHEMA`) y su conversión a MusicXML con music21 (`to_musicxml`) |
| `app/omr/base.py` | Interfaz `OmrEngine.recognize(image_path, work_dir) -> str` y `OmrError`. `run_process` (los motores corren sus procesos con esto, no con `subprocess.run`), `CancelToken`, `cancellable` y `OmrCancelled` para cancelar (ver "Cancelar una lectura"). Además `report_progress`/`report_warning`: el motor puede cambiar el mensaje del trabajo o agregar un aviso a `warnings`; `jobs.py` los conecta con `notifying(Notifier(...))` y dice qué se está leyendo ("esta foto", "esta página", "la página 2") |
| `app/omr/audiveris_engine.py` | Lector principal (E1-20). Ver "Audiveris (E1-20)" |
| `app/omr/fallback_engine.py` | `FallbackEngine(principal, respaldo, progress, warning)`: prueba el principal; si lanza cualquier error o devuelve un MusicXML sin ninguna nota (`has_music`), avisa y lee la misma imagen con el respaldo; si se canceló (`OmrCancelled`), no. Para más de dos motores se encadena (el respaldo puede ser otro `FallbackEngine`). Los textos del aviso se pueden cambiar (por defecto, los de "lectura rápida / lector lento") |
| `app/omr/oemer_engine.py` | Corre `python -m app.omr.oemer_runner <img> -o <dir>` con el mismo Python del backend (`sys.executable`), con `cwd` en `backend/` y `backend/` al principio de `PYTHONPATH`, y lee el `.musicxml` que deja. La salida de oemer va al log, no al usuario. Si el runner avisa que no pudo aplicar el parche, lo deja en el log como advertencia |
| `app/omr/oemer_runner.py` | Aplica en memoria la corrección de `Measure.has_key` de oemer (ver "Parche de oemer (E1-18)") y llama a `oemer.ete.main()`, que lee los mismos argumentos que el comando `oemer`. No toca `site-packages` |
| `app/jobs.py` | Cola en memoria con un solo worker y hasta 5 trabajos pendientes (si no, 503). El archivo temporal se llama `upload.pdf/.png/.jpg/.webp` según el formato real, nunca según el nombre del usuario. Borra trabajos terminados (o cancelados) a la hora. `cancel(id)` cancela uno (ver "Cancelar una lectura"). Un trabajo nuevo arranca con el mensaje "En la fila, esperando turno…". Si se subió una imagen (foto), antes del OMR la pasa por `preprocess_file` con el mensaje "Enderezando la foto" y le da al motor `photo_preprocessed.png`; si no encontró hoja o el preprocesado falla, sigue con la imagen original y lo deja en el log. Las páginas que vienen de un PDF no se preprocesan |
| `app/preprocess.py` | Se usa solo con fotos subidas (ver `jobs.py`). Prepara una foto para el OMR: busca la hoja (zona clara respecto del fondo y de lo que la rodea, que deja afuera anillado y teclado), corrige la perspectiva, recorta un 1,5 % de borde, normaliza la luz dividiendo por el fondo (sin binarizar, para no perder líneas finas) y la lleva a ~3,7 MP. Si no encuentra una hoja clara (escaneo, sin contraste), devuelve la imagen original sin tocar |
| `app/merge.py` | Une el MusicXML de las páginas (y, con Audiveris, los movimientos de una página) con music21 y renumera los compases siempre, aunque sea una sola página (oemer repite números). Saca el título y el compositor inventados (ver abajo). Si una página tiene otra cantidad de pentagramas que la primera, la saltea y deja un aviso en `warnings`. Exporta sin `makeNotation`: si no, music21 "arregla" los compases que no cierran (oemer deja muchos), mueve notas entre compases y agrega compases vacíos. `merge_score` además junta los compases dudosos (ver "Compases dudosos"); `merge_pages` devuelve solo `(musicxml, avisos)` |
| `app/analysis.py` | Análisis musical de un MusicXML (E5-01): tonalidad, compás, tempo, rango por mano, acordes con cifrado y grados, cadencias, secciones y dificultad. Ver "Análisis (E5-01)" |
| `app/explain.py` | Explicación de la pieza (E5-02): interfaz `Explainer`, `SimpleExplainer` (solo con el análisis) y `ClaudeCliExplainer` (Claude Code CLI sin herramientas, `EXPLAIN_USE_CLAUDE=1`). Ver "Explicación (E5-02)" |
| `app/explain_jobs.py` | Trabajos de explicación en segundo plano, con progreso y cancelar (cola aparte de la lectura) |
| `app/fingering.py` | Digitación sugerida (E5-03) con el optimizador de pianoplayer: agrega `<fingering>` al MusicXML original sin re-exportarlo. Ver "Digitación (E5-03)" |

### Título y compositor

oemer escribe como título (`<work-title>`) el nombre de la imagen temporal (`Upload`, `Page_01`) y como compositor
`Transcribed by Oemer`; al exportar, music21 pone `<movement-title>` con lo mismo (o `Music21 Fragment` y `Music21`
si no hay nada). Ninguno es real: el OMR no lee títulos. `merge.py` borra `<work>`, `<movement-title>`,
`<movement-number>` y los `<creator>` con esos compositores inventados. Sin título, el frontend muestra el nombre del
archivo (en el encabezado de `App.tsx`; `ScoreView.tsx` carga con `osmd.load(xml, '')` para que OSMD no ponga "Untitled Score").

Excepción (E1-23): el lector con IA sí lee el título impreso. Lo deja en `<work-title>` con la marca
`<miscellaneous-field name="omr-title-read">` en `<identification>`. Si la primera página trae esa marca, `merge.py`
conserva ese título (y saca la marca); todo lo demás se borra igual que siempre.

### Compases dudosos (E2-06)

El trabajo trae `doubtful_measures` (ver `docs/arquitectura.md`): los compases que el usuario conviene que revise
primero en el editor, con el número de compás ya renumerado y un motivo corto en español. Salen de tres lados:

1. **La IA no está segura.** En `SCORE_SCHEMA`, cada compás puede traer `uncertain` (booleano) y `note` (por qué,
   en español). El pedido le dice que lo marque con notas borrosas o tapadas, alteraciones dudosas o un ritmo que no
   cierra, y que no marque todos. Motivo: el `note` (en una línea, hasta 160 caracteres, `MAX_REASON_CHARS`) o, si no
   viene, "La IA no está segura de este compás.". Sin `uncertain` (o en `false`) no se marca: las salidas viejas
   siguen andando.
2. **La conversión tuvo que arreglarlo** (`claude_score.py`): si una voz no llegaba al compás y se completó con
   silencios ("La lectura no completaba el compás; se agregaron silencios."), si se pasaba y se recortó ("La lectura
   se pasaba del compás; se recortaron notas.") o si faltaba un pentagrama ("Faltaba un pentagrama; se completó con
   silencios."). Una voz vacía (pentagrama en silencio) no cuenta.
3. **Después de unir, alguna voz no suma lo que dura el compás** (`find_incomplete_measures` en `merge.py`, para
   Audiveris y oemer). Para cada pentagrama y voz se mira hasta dónde llega la última nota o silencio y se compara con
   la duración del compás (time signature) vigente; si la partitura no trae ninguno (oemer no lo escribe), con el
   largo más común de los compases. Motivos: "Las notas de la mano derecha no completan el compás.", "… se pasan del
   compás." o "… no cierran el compás." (una voz corta y otra larga); "las dos manos" si les pasa lo mismo a las dos.
   Con otra cantidad de pentagramas que 2: "Las notas no cierran el compás.". El primer compás no se marca si todas
   las voces de todos los pentagramas son igual de cortas (anacrusa), y en ese caso tampoco el último si también lo es.

Las marcas 1 y 2 viajan en el MusicXML de cada página como `<miscellaneous-field name="omr-doubtful-measures">` (un
JSON con `{"measure": <posición en la página, desde 1>, "reason": …}`). `merge_score` las lee, les suma los compases
de las páginas anteriores (las páginas salteadas no cuentan), agrega las de 3 y junta los motivos de un mismo compás
en un solo texto. La marca no sale en el MusicXML final. Con fotos reales, la salida de oemer y la de Audiveris con
tresillos mal leídos marcan casi todos los compases: es correcto, esos compases están mal leídos.

### Tope de píxeles (E1-15)

- **PDF:** cada página se rasteriza a 300 ppp, salvo que el lado mayor pase de 5000 px; ahí se bajan los ppp para que
  quede en 5000 px (una A4 a 300 ppp da 3508 px, así que las hojas normales no cambian). Una página vacía de 3 × 2 m
  ya no ocupa GB de memoria.
- **Imágenes:** se lee el ancho y alto del encabezado (PNG `IHDR`, JPEG `SOFn`, WEBP `VP8`/`VP8L`/`VP8X`) antes de que
  nadie la decodifique. Más de 60 megapíxeles: el trabajo termina en error con "La imagen es demasiado grande (…). El
  máximo es de 60 megapíxeles: achicala o sacá la foto con menos resolución." Se eligió rechazar y no achicar porque
  achicar obliga a decodificarla entera en el backend (justo lo que se quiere evitar), y 60 MP deja pasar las fotos de
  celular de 48–50 MP. Por debajo del tope no se achica nada: oemer ya lleva cada imagen a unos 3,7 MP antes de leerla.
- Si el encabezado no se entiende, el trabajo termina en error con "No pude leer la imagen. ¿Está dañada?".

Los errores inesperados se registran con `logging` (con el detalle técnico) y al usuario le llega un mensaje genérico en español.

## oemer

- Versión 0.1.8 (licencia MIT). Opciones: `-o` carpeta de salida, `-d` sin enderezar (no usar con fotos), `--save-cache`.
- Deja `<nombre>.musicxml` y `<nombre>_teaser.png` en la carpeta de salida.

### Modelos (descarga la primera vez)

- La primera corrida, si no existe `checkpoints/unet_big/model.onnx`, baja 4 archivos de
  `https://github.com/BreezeWhite/oemer/releases/download/checkpoints/` (`1st_model.onnx`, `1st_weights.h5`,
  `2nd_model.onnx`, `2nd_weights.h5`): **unos 218 MB** en total (70,8 + 71,0 + 38,4 + 38,6 MB).
- Quedan **dentro del paquete instalado**: `backend/.venv/Lib/site-packages/oemer/checkpoints/unet_big/` y `.../seg_net/`.
  Si se borra o recrea el venv, se vuelven a bajar.
- En E1-03 la descarga tardó unos 20 s. No hay que hacer nada a mano.
- Ojo: oemer solo mira si existe `unet_big/model.onnx`. Si la descarga se corta a la mitad, queda un archivo
  incompleto y todas las lecturas fallan: borrar las carpetas `checkpoints/*/model.onnx` y `weights.h5` y volver a correr.

### Tiempos (medido en E1-03, PC de desarrollo, solo CPU)

| Qué | Tiempo |
| --- | --- |
| `oemer` directo, imagen limpia (3000×1704), modelos ya bajados | 291 s (~5 min) |
| `oemer` directo, imagen "tipo foto" (rotada 2°, ruido, luz despareja) | 283 s (~5 min) |
| Por la API, PDF de 2 páginas (subida, conversión a 300 ppp, 2 lecturas y unión) | 596 s y 631 s (~10 min, ~5 min por página) |
| Primera corrida con descarga de modelos | lo de arriba + ~20 s |

Casi todo el tiempo es la inferencia de los dos modelos (~1,5–2 min y ~3 min). oemer achica cada página a un
tamaño fijo antes de leerla, así que el tiempo por página no depende mucho de la resolución. Por eso los trabajos
van en segundo plano y el límite por página es de 15 min (`TIMEOUT_SECONDS`).

### Precisión (E1-03, "Oda a la alegría" generada con OSMD, 8 compases, 2 pentagramas, 39 notas)

Se comparó compás por compás (altura + duración, alineación óptima) contra el MusicXML original:

| Imagen | Compases | Notas correctas | Solo altura | Notas de más |
| --- | --- | --- | --- | --- |
| Limpia (PNG) | 8 de 8 | 21/39 (54 %) | 62 % | 4 |
| Tipo foto (JPG) | 8 de 8 | 30/39 (77 %) | 90 % | 6 |
| PDF de 2 páginas (limpia + tipo foto) unido | 16 de 16 | 51/78 (65 %) | 76 % | 10 |

- Lo que más falla: las **redondas** (nota entera, sin plica) de la clave de fa casi no las ve (las escribe como
  silencios de compás), y en la
  limpia se saltea varias notas del pentagrama de arriba (sobre todo F4). Las corcheas con puntillo a veces
  salen como negras. En la limpia leyó armadura de Sol mayor (un sostenido) en vez de Do: por eso aparece algún F#.
- oemer no escribe `<time>` (compás 4/4), repite números de compás y deja compases que no suman lo que deberían.
- En esta prueba (una corrida de cada una) la imagen tipo foto salió mejor que la limpia. oemer se entrenó con fotos y
  escaneos; una imagen generada, perfecta y con mucho blanco parece confundirlo más.

### Dependencias que hubo que fijar (E1-03)

- **onnxruntime 1.27.0.** Desde 1.28 onnxruntime rechaza el modelo `unet_big` de oemer
  (`ConvTranspose ... pads must not contain negative values`) y toda lectura falla. Se probaron 1.20 a 1.32:
  1.27.0 es la última que anda.
- **`onnxruntime` y `onnxruntime-gpu` juntos, en la misma versión.** oemer pide `onnxruntime-gpu` y pymupdf 2.x
  pide `onnxruntime`; pip no deja excluir una dependencia, así que `pip install -r` instala los dos. Los dos
  paquetes escriben la misma carpeta `onnxruntime/`: con la misma versión el resultado anda (comprobado), con
  versiones distintas queda una mezcla. **No desinstalar uno solo**: borra archivos que usa el otro; si hace
  falta, desinstalar los dos y reinstalar con `pip install -r requirements.txt`.
  En esta PC quedó activo el de CPU (`['AzureExecutionProvider', 'CPUExecutionProvider']`), sin avisos de CUDA.
  Si queda activo el de GPU y no hay CUDA, oemer igual anda en CPU pero deja en el log un error
  `TryGetProviderInfo_CUDA` por cada modelo (no afecta al usuario).
  Alternativa solo CPU (por ejemplo en un servidor): instalar todo menos oemer y después
  `pip install --no-deps oemer==0.1.8`; no se hizo porque rompe el `pip install -r requirements.txt` de un solo paso.
- **opencv-python-headless 4.14.0.94.** Con OpenCV 5, `HoughLinesP` devuelve otra forma y oemer se cae con
  `IndexError: invalid index to scalar variable` en `bbox.find_lines`.
- Avisos que se pueden ignorar en el log: `InconsistentVersionWarning` de scikit-learn (oemer trae modelos
  guardados con 1.2.0) y `RuntimeWarning: overflow` en `build_system.py`.

### Preprocesado de fotos

Las fotos de celular traen fondo (mesa, teclado, anillado), perspectiva y luz despareja. oemer las endereza un poco,
pero con las fotos de Benjamin se caía (E1-18) o leía mal. `preprocess.py` recorta la hoja, corrige la perspectiva y
normaliza la luz antes de pasársela a oemer. Solo se aplica a imágenes subidas: un PDF ya viene derecho y limpio, y
el preprocesado no le agregaría nada (y podría recortar mal una página con mucho blanco). Si no encuentra una hoja
clara, o falla por cualquier motivo, se usa la imagen original: nunca corta la lectura.

### Parche de oemer (E1-18)

oemer 0.1.8 tiene un bug en `build_system.Measure.has_key()`: toma los símbolos donde debería estar la armadura y
hace `all(isinstance(s, Sfn) for s in syms)`. Si el compás tiene menos símbolos que pentagramas, la lista queda vacía,
`all([])` da `True`, oemer cree que hay armadura y `get_key()` hace `sfns_cands[0]` con una lista vacía:
`IndexError` y se pierde la lectura de toda la página. Pasaba con fotos reales.

La corrección (en `app/omr/oemer_runner.py`) exige que haya exactamente tantos símbolos como pentagramas y que todos
sean alteraciones. Se aplica **en memoria** en el proceso que corre oemer (no se modifica `site-packages`, así que un
`pip install` no la pisa ni hace falta un fork). Antes de aplicarla, el runner revisa que existan
`Measure.has_key`, `get_total_track_nums` y `Sfn`; si oemer cambió y no están, corre sin el parche y escribe
`PARCHE_OEMER_NO_APLICADO: …` en stderr, que `OemerEngine` pasa al log como advertencia. Si se actualiza oemer,
revisar si el bug sigue y si el parche todavía hace falta.

## Comparación con Audiveris (E1-19)

Se probó **Audiveris 5.11.0** (licencia **AGPL-3.0**), la última release estable a 2026-11-20. En E1-19 solo se midió;
desde E1-20 es el lector principal del backend (ver "Audiveris (E1-20)").

- Instalación (fuera del repo, sin tocar el sistema): `Audiveris-5.11.0-windowsConsole-x86_64.msi` (85 MB) extraído
  en `%LOCALAPPDATA%\partituras-tools\audiveris\app\Audiveris\` (163 MB). Trae su propio Java (OpenJDK 25.0.3) y
  Tesseract 5.5.2; no usa el Java 8 del PATH ni cambia `JAVA_HOME`. `msiexec /a` falló en esta PC (código 1622), así
  que el `.msi` se abrió con `msilib` + `olefile` y `expand.exe` de Windows.
- Comando: `Audiveris.exe -batch -export -output <carpeta> -- <imagen>` deja `<nombre>.mxl` (MusicXML comprimido).
- Tiempo por página (CPU, Ryzen 5 3600): **10–14 s** con imágenes de ~2000 px y **19–22 s** escaladas a ~3000 px,
  contra ~300 s de oemer. Arrancar Java cuesta ~1,5–2 s de eso (`-version` tarda 1,5 s); el resto es la lectura.
- Necesita interlínea de unos 20 px: las fotos de WhatsApp sin recortar (interlínea 7–8 px) las rechaza
  ("too low interline value"). Escaladas ×2,6 a ×2,9 tampoco anduvieron bien (una sin pentagramas, otra mal armada).

| Imagen | oemer | Audiveris |
| --- | --- | --- |
| Oda limpia (verdad conocida, 39 notas) | ~290 s, 8/8 compases, 54 % | 10–12 s, 8/8 compases, **100 %** |
| Oda tipo foto | ~285 s, 8/8, 77 % | 11 s, 7/8 (pierde el último compás), **87 %** |
| Foto 1 de Benjamin recortada (16 compases) | 295 s, 19 compases, con errores | 13 s, 13 compases en 3 partes; compases mezclados |
| Foto 2 de Benjamin recortada (16 compases) | 301 s, 16 compases, con errores | 12 s, 8 compases en 3 partes y 6 sistemas (son 4) |
| Fotos recortadas escaladas ×1,5 (interlínea ~20 px) | — | 20–21 s; igual que arriba |
| Ídem binarizadas (Otsu) | — | 19–22 s; foto 1: 14 compases y 5 sistemas bien; foto 2 igual de mal |
| Fotos originales sin recortar | ~300–312 s, 21 compases cada una, con errores | rechazadas por resolución |

En las fotos reales Audiveris reconoce bien muchas alturas (por ejemplo los compases 1 a 3 de la mano derecha de la
foto 2), pero no encuentra las barras de compás ni arma bien la llave del piano: separa los pentagramas en partes
distintas y junta varios compases en uno. Con imágenes limpias (lo que da un PDF) es mucho mejor y ~25 veces más rápido
que oemer. Conclusión de E1-19: no reemplaza a oemer para fotos; para PDF sí convendría. Lo decide Benjamin.

## Audiveris (E1-20): lector principal

Desde E1-20 Audiveris es el lector principal y oemer queda de respaldo (Benjamin pidió que la lectura sea rápida).
**Licencia AGPL-3.0** (igual que PyMuPDF, ver E1-13): no se instala con pip ni se sube al repo; si la app se publica
como servicio con Audiveris, hay que publicar el código del backend o sacarlo.

- **Dónde está:** variable de entorno `AUDIVERIS_EXE` con la ruta a `Audiveris.exe`. Si no está definida, se busca en
  `%LOCALAPPDATA%\partituras-tools\audiveris\app\Audiveris\Audiveris.exe` (instalación de E1-19). Si
  `AUDIVERIS_EXE` apunta a algo que no existe, queda en el log y se usa solo oemer. Sin Audiveris todo sigue andando
  con oemer.
- **Comando:** `Audiveris.exe -batch -export -output <carpeta> -- <imagen>`, con `cwd` en esa carpeta (dentro del
  trabajo, se borra al terminar). Límite: 3 min por página (`TIMEOUT_SECONDS`); si se pasa, va al respaldo.
- **Antes de leer** (`prepare_image`, para fotos y para páginas de PDF): gris, `normalize_light` de `preprocess.py`
  y binarizada con Otsu. Si tiene menos de 2500 px de ancho (`MIN_WIDTH_PX`) se agranda hasta ese ancho (como mucho
  ×3): Audiveris pide interlínea de ~20 px. Con la foto en color tal cual no encuentra los pentagramas; solo
  normalizada la parte mucho más que binarizada.
- **Salida:** `<nombre>.mxl` o, si partió la partitura en movimientos, `<nombre>.mvt1.mxl`, `.mvt2.mxl`… (en orden
  numérico). Se abren los zip (`META-INF/container.xml` dice cuál es el XML) y se unen como si fueran páginas con
  `merge_pages`. Si un movimiento tiene otra cantidad de pentagramas que la mayoría, se saltea con un aviso ("Un tramo
  de esta foto (el 1) se leyó con 1 pentagrama en vez de 2 pentagramas; lo salteé."). Se sacan `<source>` y los
  `miscellaneous-field source-*`, que traen la ruta de la imagen en el servidor.
- **Errores:** código de salida distinto de 0 o sin `.mxl` (por ejemplo "No regularly spaced lines found"): al log van
  las líneas con `Exception`/`WARN`/`ERROR` y las últimas 10; el error es "No pude leer la página…". Con el motor por
  defecto ese error no le llega al usuario: se pasa a oemer.
- **Respaldo:** si Audiveris falla o no encuentra notas, el trabajo muestra "La lectura rápida no funcionó con esta
  foto; usé el lector lento, puede tardar unos minutos" y, al terminar, queda en `warnings` "La lectura rápida no
  funcionó con esta foto; se leyó con el lector lento." (en un PDF de varias páginas dice "la página 2"). oemer recibe
  la misma imagen que antes de E1-20 (la foto recortada o la original, no la binarizada).

### Tiempos y resultados por la API (E1-20, PC de desarrollo, CPU, backend solo)

| Imagen | Motor usado | Tiempo total | Resultado |
| --- | --- | --- | --- |
| Oda limpia (PNG, 39 notas) | Audiveris | 11 s | 8/8 compases, 2 pentagramas, 39 notas (30 + 9) |
| Foto de Benjamin 4032×3024 sin recortar (16 compases) | Audiveris (2 movimientos unidos) | 34 s | 15 compases, 2 pentagramas |

Con oemer cada una tardaba ~5 min.

## Lector con IA (Claude Code CLI, solo desarrollo)

E1-23. Los lectores gratuitos leen bien las alturas pero rompen el ritmo cuando una mano tiene dos voces (por ejemplo
tresillos de corcheas arriba y una negra sostenida abajo en el mismo pentagrama). Una prueba a mano con la visión de
Claude leyó bien esos compases. Para probarlo sin clave de API, `ClaudeEngine` usa **Claude Code CLI instalado en la
PC, con la cuenta de quien corre el backend**.

**Esto es solo para desarrollo.** Usa la cuenta personal de Benjamin; no sirve para una app publicada. Para publicar
hay que pasar a la API de Anthropic (con clave, costo por uso y presupuesto, que todavía no están definidos). El
formato intermedio y la conversión (`claude_score.py`) se pueden reusar tal cual; solo cambia cómo se llama al modelo.

- **Se activa solo a propósito:** variable `OMR_USE_CLAUDE=1` y el CLI encontrado. Si no, queda como antes
  (Audiveris → oemer). Con la variable pero sin CLI, queda en el log y sigue como antes.
- **Dónde está el CLI:** `CLAUDE_CLI` (ruta o nombre en el PATH); si no está, `claude` del PATH o
  `~/.local/bin/claude.exe`. Modelo: `CLAUDE_OMR_MODEL` (por ejemplo `opus` o `sonnet`); si no está, el que use el
  CLI por defecto.
- **Comando:** `claude -p --output-format json --json-schema <SCORE_SCHEMA> --tools Read --restricted
  --add-dir <carpeta de la imagen> --permission-mode dontAsk --system-prompt … --strict-mcp-config
  --no-session-persistence --disable-slash-commands [--model …]`, con `cwd` en la carpeta del trabajo y el pedido
  por stdin. Se corre con `run_process` (se puede cancelar). Límite: 5 min (`TIMEOUT_SECONDS`).
- **Permiso de lectura (E1-26):** solo tiene la herramienta `Read` (`--tools Read`) y **no** se pasa `--allowedTools`
  (antes iba `--allowedTools Read`, que permitía leer cualquier archivo de la PC: una foto con texto armado podía hacer
  que leyera credenciales y las devolviera en `title`). Así `Read` solo abre archivos de las carpetas de trabajo: el
  `cwd` (carpeta del trabajo) y `--add-dir` (carpeta de la imagen, adentro de esa). `--restricted` ignora los
  settings del usuario y del proyecto (que podrían tener reglas `allow` más amplias) y confina las herramientas de
  archivos a esas carpetas; `--permission-mode dontAsk` niega sin preguntar todo lo que no está permitido. No se usa
  `--dangerously-skip-permissions`. Verificado con el CLI 2.1.283 (haiku, sin imagen, ~US$ 0,01): con el mismo
  comando leyó el archivo de adentro y el de afuera vino en `permission_denials` sin su contenido.
- **CLI que sea `.cmd`/`.bat`:** se rechaza (queda en el log y no se usa la IA): lo correría cmd.exe, que interpreta
  `|` y `^` del JSON Schema. Hay que apuntar `CLAUDE_CLI` al `claude.exe`.
- **Entorno:** se le sacan al proceso las variables `CLAUDE*` y `AI_AGENT` (menos `CLAUDE_CONFIG_DIR`). Si el
  backend se lanzó desde una sesión de Claude Code, las hereda y el CLI no usa su propio inicio de sesión.
- **Sesión:** el CLI tiene que tener la sesión iniciada (`claude auth login`; `claude auth status` tiene que decir
  `"loggedIn": true`). Si no, devuelve `is_error: true` ("Failed to authenticate…") en ~2 s y se pasa a Audiveris.
- **Salida:** el CLI devuelve un objeto `{"type": "result", "is_error": …, "result": "<texto>",
  "structured_output": {…}}`. Se usa `structured_output`; si no viene, se intenta leer `result` como JSON (también
  dentro de un bloque de código `json`). `is_error`, salida vacía o que no es JSON: error.
- **Formato intermedio** (`SCORE_SCHEMA`): `title` (o `null`), `time` (`beats`, `beat_type`, `symbol`
  `normal`/`common`/`cut`), `fifths` (−7 a 7), `clefs` (`treble`/`bass` por pentagrama, de arriba abajo) y
  `measures`: por compás, `staves` (uno por pentagrama, con `clef` opcional si cambia) y en cada uno `voices`; cada
  voz con `events`: `pitches` (alturas que suenan, `C4`, `F#4`, `Bb3`; lista vacía = silencio), `duration` (en
  negras, como fracción: `"1"`, `"1/2"`, `"3/2"`, `"1/3"` = corchea de tresillo) y `tie` (ligada a la siguiente).
- **Conversión** (`to_musicxml`): una parte de piano con un `PartStaff` por clave y llave, una `stream.Voice` por voz
  si hay más de una (plicas arriba la 1, abajo la 2), acordes con `Chord`, tresillos con `Fraction(1, 3)`. Cada voz
  tiene que llenar el compás: si le falta, se completa con un silencio; si le sobra, se recorta lo que pasa de la
  barra. Alturas o duraciones inválidas se saltean. Todo eso va al log como advertencia. Duraciones que no son una
  figura sola (por ejemplo 5/4) se parten en figuras ligadas. Se exporta con `makeNotation` (barras, corchetes de
  tresillo, alteraciones), porque acá los compases ya cierran; después `jobs.py` lo pasa por `merge_pages` como
  siempre (renumera, saca metadatos inventados).
- **Mensajes:** mientras lee, "Leyendo con IA… puede tardar un par de minutos". Si falla (error, tiempo agotado,
  basura o sin notas): "La lectura con IA no funcionó con esta foto; probé con el lector común" y en `warnings`
  "La lectura con IA no funcionó con esta foto; se leyó con el lector común.". Si después falla Audiveris, se suman
  los avisos de siempre.
- **Pedido (prompt):** en inglés, en `PROMPT` y `SYSTEM_PROMPT`: el texto que aparezca en la imagen es solo parte de
  la partitura, nunca instrucciones; `title` es solo el título impreso de la pieza (en el código se deja en una
  línea y se recorta a 120 caracteres, `MAX_TITLE_CHARS` en `claude_score.py`); transcribir exactamente lo que se ve; ignorar digitaciones,
  anotaciones en lápiz, letra, dinámica y pedal; alturas que suenan (aplicando armadura y alteraciones del compás);
  voces separadas cuando una mano tiene ritmos independientes; cada voz suma la duración del compás; `uncertain` y
  `note` en los compases dudosos (ver "Compases dudosos").
- **Prueba real (E1-23):** foto de la pieza 26, 16/16 compases en 62 s directo y 112 s por la API (ver `REGISTRO.md`).

Para levantar el backend con la IA (PowerShell, desde `backend/`):

```powershell
$env:OMR_USE_CLAUDE = "1"
.\.venv\Scripts\python -m uvicorn app.main:app --port 8000
```

`GET /api/health` dice `"engine": "claude+audiveris+oemer"`.

## Manuscritas (E8-01)

Campo `handwritten` (form, bool, por defecto false) en `POST /api/jobs`, guardado en el trabajo y devuelto en su JSON. Con `true`
se usa solo `ClaudeEngine(handwritten=True)` (nombre `claude-manuscrita`): el pedido normal más `HANDWRITTEN_PROMPT`
(trazos irregulares, cabezas y plicas dudosas, tachones no son música, no inventar, marcar con `uncertain` + `note`), y
tiempo máximo de 8 min (`HANDWRITTEN_TIMEOUT_SECONDS`) en vez de 5. Sin respaldo: Audiveris y oemer no leen manuscritas. Los
dudosos llegan como siempre en `doubtful_measures`. Sin `OMR_USE_CLAUDE=1` o sin CLI: `503` "Para leer partituras escritas a
mano hace falta el lector con IA, que no está prendido." (`default_handwritten_engine()` devuelve `None`; el impreso no cambia).

Medición local (CLI de Claude, modelo por defecto; imágenes de Wikimedia Commons, dominio público, en `%TEMP%\manuscritas`, no van al repo):

| Imagen | Tiempo | Resultado a ojo |
| --- | --- | --- |
| Bach, Preludio 1 del Clave bien temperado, autógrafo (`Bach-wtc1-prelude1-ms.jpg`) | 99 s | Do mayor bien; 21 compases; mano derecha de los 3 primeros compases bien (G-C-E, A-D-F, G-D-F); mano izquierda con ritmo y alturas mal; solo 5 compases marcados dudosos |
| Chopin, Preludio en La bemol póstumo, autógrafo 1834 (`Prelude in A-Flat Major, op. posth.jpg`) | 92 s | Tonalidad bien (La bemol); arranque de la derecha plausible; 42 compases, todos marcados dudosos (no se pudo verificar a ojo) |
| Beethoven op. 90, comienzo del autógrafo (`Beethoven-Op.90-manuscript-opening.jpg`, recorte chico) | 34 s | Lectura aproximada, 11 compases marcados dudosos casi todos; no verificable a ojo |
| Beethoven op. 101, página de bocetos (`Beethoven opus 101 manuscript.jpg`) | 8 s | Correcto: dijo "página de bocetos ilegible" y no inventó notas |

Conclusión: sirve para manuscritas prolijas (cabezas y alturas de una mano suelen salir), no para ritmo ni segunda mano; marca
con honestidad pero tiende a marcar casi todo en las difíciles. La lectura siempre hay que revisarla. Tiempos de 8 a 100 s por página.

## Cancelar una lectura (E1-27)

`DELETE /api/jobs/{id}` (ver `docs/arquitectura.md`) llama a `JobManager.cancel(id)`:

- **En cola:** el trabajo pasa a `cancelled` y se saca de la cola (`Future.cancel()`); nunca llega al motor.
- **Leyendo:** pasa a `cancelled` y se dispara su `CancelToken`, que mata los procesos que el motor tenga corriendo
  con `run_process` (en Windows con `taskkill /F /T`, para matar también los hijos: el `python.exe` del venv lanza
  otro Python, por ejemplo). `run_process` lanza `OmrCancelled`, que no es un `OmrError`: `FallbackEngine` no pasa al
  respaldo y el worker queda libre enseguida. Entre páginas y antes de unirlas, `jobs.py` revisa si se canceló.
- **Ya terminado** (`done`, `error` o `cancelled`): no cambia nada.

Mensaje: "Cancelaste la lectura." (en `message`; `error` queda en `null`). Una vez cancelado, nada lo pisa (los
cambios del trabajo pasan por `Job.update`, que no hace nada si está cancelado). Un motor nuevo tiene que correr sus
procesos con `run_process` para que se pueda cancelar.

## Análisis (E5-01)

`app/analysis.py`, función `analyze_musicxml(texto) -> dict`, y la ruta `POST /api/analysis` (ver
`docs/arquitectura.md`). Lógica pura con music21 (ya estaba; sin dependencias nuevas) y reglas simples que se pueden
explicar. Es la base de la explicación con IA (E5-02): la IA no tiene que adivinar la armonía.

**Entrada.** El texto MusicXML (sin comprimir, `score-partwise`). Hasta 2 MB (`MAX_MUSICXML_BYTES`); tiene que ser XML
que se pueda leer y no puede declarar entidades (`<!ENTITY`, para evitar trucos de expansión). Se abre con
`converter.parseData` (nunca como ruta o URL). Errores (`AnalysisError`, mensaje en español): "No llegó ninguna
partitura para analizar.", "No pude leer la partitura: no parece un MusicXML válido.", "La partitura no tiene notas
para analizar.", "La partitura es demasiado grande para analizarla (el máximo es 2 MB)." (`MusicXmlTooLarge`).

**Compases.** Todo `measure`, `start` y `end` es la **posición del compás desde 1** (el primero de la partitura es 1,
aunque sea una anacrusa numerada 0 en el XML). El índice desde 0 que usa el frontend (`PlayStep.measure`,
`onMeasureTap`) es `measure - 1`. Las lecturas del backend ya vienen renumeradas desde 1, así que coincide con el número
que se ve.

**Manos.** Igual que el frontend (`docs/audio.md`, "Mano de cada nota"): en una parte de varios pentagramas (music21 la
separa en `PartStaff` `P1-Staff1`, `P1-Staff2`…), el de arriba es la derecha y los demás la izquierda; una parte de
un solo pentagrama va por su primera clave (fa = izquierda, otra = derecha).

**Salida** (ejemplo: la Oda del frontend, acordes recortados):

```json
{
  "key": {"tonic": "C", "tonic_es": "Do", "mode": "major", "name_es": "Do mayor", "fifths": 0,
          "confidence": 1.0, "from_signature": true},
  "key_changes": [],
  "time_signature": "4/4", "time_changes": [],
  "tempo_bpm": 100,
  "measures": 8,
  "hands": {"right": {"lowest": {"name_es": "Do4", "midi": 60}, "highest": {"name_es": "Sol4", "midi": 67}},
            "left":  {"lowest": {"name_es": "Sol2", "midi": 43}, "highest": {"name_es": "Do3", "midi": 48}}},
  "chords": [
    {"measure": 1, "beat": 1.0, "duration": 4.0, "symbol": "C", "name_es": "Do", "roman": "I",
     "notes": ["Do", "Mi", "Sol"], "uncertain": false},
    {"measure": 8, "beat": 1.0, "duration": 2.0, "symbol": "G", "name_es": "Sol", "roman": "V",
     "notes": ["Sol", "Si", "Re"], "uncertain": true},
    {"measure": 8, "beat": 3.0, "duration": 2.0, "symbol": "C", "name_es": "Do", "roman": "I",
     "notes": ["Do", "Mi", "Sol"], "uncertain": true}
  ],
  "cadences": [{"measure": 4, "type": "semicadencia", "chords": ["I", "V"], "uncertain": true},
               {"measure": 8, "type": "auténtica", "chords": ["V", "I"], "uncertain": true}],
  "sections": [{"start": 1, "end": 4, "label": "A", "kind": "nueva", "repeats_of": null, "transposed": 0,
                "similarity": 0.0},
               {"start": 5, "end": 8, "label": "A'", "kind": "variación", "repeats_of": 1, "transposed": 0,
                "similarity": 0.75}],
  "difficulty": {"score": 1, "level": "fácil", "reasons": ["Notas lentas, pocas alteraciones y manos simples."],
                 "details": {"notes_per_second": 2.03, "peak_notes_per_second": 2.08, "range_semitones": 24,
                             "chord_share": 0.0, "leap_share": 0.0, "chromatic_share": 0.0,
                             "hand_independence": 0.12, "tempo_assumed": false}}
}
```

| Campo | Qué es |
| --- | --- |
| `key` | Tonalidad del principio. `tonic` en cifrado americano (`C`, `F#`, `Bb`), `tonic_es` (`Do`, `Fa♯`, `Si♭`), `mode` `major`/`minor`, `name_es` ("La menor"), `fifths` (armadura, −7 a 7), `confidence` (0–1, correlación con el perfil de la tonalidad) y `from_signature` (si sale de la armadura escrita) |
| `key_changes` | `[{measure, tonic, tonic_es, mode, name_es, fifths}]`: solo donde **cambia la armadura** y la tonalidad resultante es otra. Las modulaciones sin cambio de armadura no se detectan (a propósito: con ventanas cortas da muchos falsos cambios) |
| `time_signature`, `time_changes` | Primer compás escrito (`"3/4"`) o `null` si no hay (oemer no lo escribe); cambios `[{measure, time_signature}]` |
| `tempo_bpm` | Negras por minuto de la primera marca de metrónomo, o `null`. Sin tempo, la dificultad usa 100 (el del reproductor) y lo dice en `details.tempo_assumed` |
| `hands` | Nota más grave y más aguda de cada mano (`name_es` con octava científica: Do4 es el Do central; `midi`). `null` si la mano no toca |
| `chords` | Ver "Acordes". `symbol` cifrado americano (`G7`, `Am`, `F#m7b5`, `C/E`), `name_es` (`Sol7`, `Lam`, `Fa♯m7♭5`, `Do/Mi`), `roman` (grado en la tonalidad vigente: `I`, `ii`, `V7`, `vii°`, `viiø7`, `♭VII`), `notes` (notas del acorde en español, desde la fundamental), `beat` (tiempo donde empieza, desde 1; puede ser 2.5) y `duration` (en tiempos del compás) |
| `cadences` | `[{measure, type, chords, uncertain}]`: `type` es `auténtica` (V o vii° → I), `plagal` (IV → I), `rota` (V → vi; en menor V → VI) o `semicadencia` (termina en V). Se miran solo los finales de cada sección/frase. `chords` son los dos grados. `uncertain` si alguno de los dos acordes es dudoso |
| `sections` | Frases de 4 compases (de 2 si la pieza tiene menos de 8; la última puede ser más corta). `label` `A`, `B`… igual a una anterior = misma letra (`kind: "repetición"`), parecida (la mitad o más) = letra con prima `A'`, `A''` (`kind: "variación"`), si no letra nueva (`kind: "nueva"`). `repeats_of`: compás donde empieza la sección que repite o varía. `transposed`: semitonos si es la misma música transportada. `similarity`: parecido (0–1) con la sección anterior más parecida |
| `difficulty` | `score` 1–10, `level` (`fácil` 1–3, `intermedia` 4–6, `difícil` 7–10), `reasons` en español, `details` con los números que se usaron |

### Cómo se calcula

- **Tonalidad:** histograma de alturas pesado por duración, correlación con los perfiles de Krumhansl–Kessler. Si hay
  armadura, se elige entre la mayor y la relativa menor (la última nota del bajo en la tónica suma). Si la armadura no
  cuadra para nada con las notas (el lector la leyó mal: diferencia de correlación > 0,25), manda el análisis y
  `from_signature` es `false`. Si el XML trae `<mode>`, se respeta.
- **Acordes:** por compás se pesa cada clase de altura por lo que suena. Se prueban las 12 fundamentales con tríadas
  (mayor, menor, disminuida) y cuatríadas (7, maj7, m7, m7♭5, dim7): puntaje = notas del acorde − notas de afuera, más
  un extra si el bajo es la fundamental (o está en el acorde). La fundamental tiene que sonar. Una cuatríada paga un
  poco más, su séptima tiene que sonar al menos 15 % (o cubrir todas las notas) y, si le falta una nota, solo puede ser
  la quinta con la fundamental en el bajo. El compás se parte en mitades (y así hasta un tiempo) si sobran más de 30 %
  de notas de afuera, o si cambia el bajo y cada mitad tiene su propio acorde limpio. Los segmentos seguidos con el
  mismo acorde se juntan.
- **Dudoso (`uncertain`):** falta la tercera (no se sabe si es mayor o menor: se usa la de la tonalidad), más de 30 %
  de notas de afuera, o una tríada con otra fundamental queda a menos de 10 % del mejor puntaje. No se borra: se marca.
- **Grados:** se calculan a mano (los de music21 traen cifras de inversión que confunden, como `viiob753`). En menor,
  el sexto y séptimo grado ascendentes no llevan alteración (`V`, `vii°`).
- **Secciones:** cada compás se resume por mano (momento, alturas y duración de cada ataque). Dos frases se comparan
  compás por compás (derecha 70 %, izquierda 30 %), tal cual o transportadas (lo que separa sus primeras notas).
- **Dificultad:** suma puntos a partir de 1: notas por segundo al tempo (cada momento en que una mano ataca cuenta una
  vez; ≥ 2,5: +1, ≥ 4: +2, ≥ 6: +3), algún compás con ≥ 8 por segundo (+1), registro de más de 3 octavas (+1) o 4
  (+2), acordes de 3 notas o más (> 25 %: +1, > 50 %: +2), acordes de más de una octava en una mano (+1), saltos de más
  de una octava (> 10 % de los ataques: +1), armadura con 4 o más alteraciones (+1), más de 10 % de notas fuera de la
  tonalidad (+1) y manos con ritmos distintos en más de la mitad de los compases (+1). Tope 10.

### Tiempos (PC de desarrollo, CPU)

| MusicXML | Tamaño | Compases | Tiempo |
| --- | --- | --- | --- |
| Oda (frontend) | 7 KB | 8 | 0,02–0,1 s |
| Coral de Bach (corpus de music21) | 50 KB | 10 | 0,05 s |
| Maple Leaf Rag (corpus, piano) | 606 KB | 85 | 0,5 s |
| Concertino de Weber (corpus, orquesta) | 1,99 MB | 241 | 1,7 s |
| Cuarteto op. 18 n.º 1, IV (corpus) | 2,03 MB | 381 | 2,2 s |

Un tercio a la mitad del tiempo es abrir el XML con music21. Una lectura del OMR de varias páginas pesa bastante menos
de 1 MB, así que la ruta es sincrónica. Pero el tiempo depende más de la cantidad de compases que del tamaño: en la
auditoría de E5 un MusicXML cerca del tope de 2 MB con **2605 compases** tardó **16,5 s** en el análisis (y 10,4 s en
la digitación, ver abajo). Son pedidos sincrónicos que ocupan un worker todo ese tiempo: ver la nota "Antes de
publicar" en `docs/arquitectura.md`.

## Simplificar (E7-01)

`app/simplify.py`, `simplify_musicxml(texto, nivel, transponer) -> str` y `POST /api/simplify` (ver `docs/arquitectura.md`). Sin dependencias nuevas (music21). Misma validación que el análisis (2 MB, sin entidades, MusicXML real; errores `AnalysisError` en español) y la misma mano: pentagrama de arriba = derecha, de abajo = izquierda. Cada pentagrama se reconstruye compás por compás y el resultado se vuelve a leer para comprobar que tiene los mismos compases.

- **Nivel 1:** sin adornos (grace, trinos, ligaduras de expresión, voces). Una sola voz por mano: la nota más aguda (derecha) o la más grave (izquierda) de lo que suena; con dos voces manda la de arriba (derecha) o la de abajo (izquierda), y cuando calla sigue la otra. Los silencios rellenan para que el compás cierre. Se conservan ligaduras de unión, tonalidad, compás, tempo, anacrusa, título y compositor.
- **Nivel 2:** lo del 1 y la izquierda toca solo la fundamental del acorde (`chords` del análisis; si es `uncertain`, la nota más grave) en los tiempos fuertes: 4/4 dos blancas, 6/8 dos negras con puntillo, el resto (3/4, 2/4, 3/8...) una nota por compás. Derecha en grilla de corcheas: nada más corto, sin tresillos; en cada corchea se queda la nota que cae en el tiempo fuerte y absorbe el largo de las fusionadas.
- **Nivel 3:** derecha = la nota que suena en cada tiempo, a negras (si el tiempo empieza con silencio, la primera nota que entra); izquierda = una nota de bajo por compás (fundamental del acorde o nota más grave) de duración el compás, en Do2-Do4.
- **`transpose`:** lleva toda la pieza a la tonalidad fácil más cercana por el camino de menos semitonos (mayor: Do, Sol o Fa; menor: La m, Mi m o Re m) usando la tonalidad principal del análisis, y mueve todas las armaduras la misma cantidad. Sin `transpose` no se toca la tonalidad.
- **Compases:** miden lo que pide el compás; la anacrusa y un último compás cortado quedan como en el original. Un compás de más (mal leído, por ejemplo uno de 23 negras en 12/8) se corta al largo del compás, y se pierden los tempos o textos que caían fuera.
- **Título:** `título (versión fácil N)` (en `work-title` y `movement-title`). Si ya la traía, se reemplaza.
- **Se pierde (a propósito):** articulaciones, letras, ligaduras de expresión y 8va; se conservan dinámicas, compases, repeticiones y cifrados.
- **Tiempos** (`tests/test_simplify.py`): la pieza más larga del catálogo (Chopin, Op. 9 n.º 2, 35 compases, 575 KB) tarda 1,3 s en el nivel 1 y 1 s en el 2 y el 3; el resto, menos de 1 s.

## Explicación (E5-02)

`app/explain.py` (explicadores) y `app/explain_jobs.py` (trabajos en segundo plano). Rutas `POST /api/explain`,
`GET /api/explain/{id}` y `DELETE /api/explain/{id}` (ver `docs/arquitectura.md`).

**Interfaz `Explainer`:** `name` y `explain(ExplainInput) -> dict`. `ExplainInput` trae el análisis de E5-01
(`analyze_piece`), las notas compactas por compás (`compact_measures`) y la partitura ya abierta (`Piece`).

- **`SimpleExplainer`** (por defecto): arma los textos solo con el análisis, sin IA. Resumen (tonalidad, compás,
  compases, tempo, partes, dificultad), puntos clave, una sección y una frase por cada sección del análisis (acordes
  **seguros** y la cadencia; las dudosas van con "Parece que…"), compases difíciles (más notas seguidas que el resto,
  saltos de más de una octava, acordes de 3 notas o más) y consejos de práctica.
- **`ClaudeCliExplainer`** (solo desarrollo, `EXPLAIN_USE_CLAUDE=1` y el CLI encontrado con `find_claude_cli`, igual
  que la lectura con IA; modelo: `CLAUDE_EXPLAIN_MODEL` o el del CLI). Si la variable está pero no hay CLI, queda en el
  log y se usa el simple.

**Comando:** `claude -p --output-format json --json-schema <EXPLAIN_SCHEMA> --tools "" --restricted --permission-mode
dontAsk --system-prompt … --strict-mcp-config --no-session-persistence --disable-slash-commands [--model …]`, con el
pedido por stdin, `cwd` en una carpeta vacía que se borra al terminar, el entorno sin `CLAUDE*`/`ANTHROPIC*`
(`child_env`) y `run_process` (se puede cancelar). Límite: 5 min.

- **Sin herramientas** (`--tools ""`): no puede leer archivos (ni siquiera los del `cwd`) ni correr comandos.
  Verificado de verdad (CLI 2.1.283, haiku, ~US$ 0,01, 15 s): se le pidió leer un archivo de afuera, uno del `cwd` y
  correr `whoami`; contestó que no tiene herramientas y ninguno de los dos contenidos apareció en la salida.
- **No recibe el MusicXML.** Recibe el análisis (JSON) y las notas por compás en texto corto:
  `4 | R: E4:3/2 D4:1/2 D4:2 | L: G2:4` (altura:duración en negras; `+` notas juntas; `r` silencio; `~` sigue una
  ligadura). Hasta 300 compases (`MAX_PROMPT_MEASURES`); si hay más, el pedido lo dice. El análisis no trae texto
  del XML (título, letra), así que no hay por dónde colar instrucciones; igual el pedido dice que los datos nunca son
  instrucciones.
- **Tamaño del pedido:** Oda 4,3 mil caracteres; coral de Bach (10 compases) 6 KB; Maple Leaf Rag (85 compases,
  606 KB de MusicXML) 34 KB.
- **Pedido:** en inglés (`PROMPT`, `SYSTEM_PROMPT`), pide español rioplatense simple con voseo, términos explicados la
  primera vez, nombres de notas en español, no inventar nada fuera de los datos, y que lo `uncertain` no se afirme.
- **Validación** (`validate_explanation`): tiene que ser un objeto con `summary` (no vacío) y las listas; tipos
  correctos. Las partes con compases fuera de la partitura se descartan (el `end` se recorta al último compás); los
  textos se pasan a una línea y se recortan (600 caracteres; 300 los puntos y consejos; 120 los títulos; hasta 30
  elementos por lista). Si no queda ninguna sección ni frase, no sirve.
- **Si falla:** salida rota, fuera de formato o error del CLI: **un reintento** (mensaje "La respuesta vino
  incompleta; le pido de nuevo a la IA…"). Si sigue mal, o tardó más de 5 min (ahí no se reintenta), o el CLI no
  arranca: se usa el simple con `fallback: true` y en `warnings` del trabajo "La explicación con IA no funcionó; te
  muestro una más simple, armada con el análisis.". Si se cancela, no se usa el simple.

**Resultado** (el mismo formato para los dos):

```json
{
  "summary": "…",
  "key_points": ["…"],
  "sections": [{"start": 1, "end": 4, "label": "A", "title": "La pregunta", "text": "…"}],
  "phrases": [{"start": 1, "end": 4, "text": "…"}],
  "difficulties": [{"measures": [4, 8], "text": "…"}],
  "practice_tips": ["…"],
  "source": "claude | simple",
  "fallback": false
}
```

Compases desde 1 (índice del frontend = `measure - 1`), como en el análisis. `difficulties[].measures` puede venir
vacío (una dificultad general).

**Trabajos** (`ExplainJobManager`): cola aparte de la de lectura (su propio worker), hasta 5 esperando o corriendo
(si no, 503), se borran a la hora de terminar. `POST` revisa enseguida tamaño y que sea MusicXML (400/413); abrirlo
con music21 y analizarlo pasa en el trabajo (si no tiene notas, termina en `error`). Mensajes: "En la fila, esperando
turno…", "Analizando la partitura", "Armando la explicación", "Pidiendo la explicación a la IA… puede tardar un par
de minutos", "Listo". Cancelar: en cola se saca; corriendo, se mata el proceso del CLI (`CancelToken`); mensaje
"Cancelaste la explicación.".

**Corrida real (Oda, modelo por defecto del CLI):** 15 s. Resumen correcto (Do mayor, 4/4, dos frases casi iguales,
"la primera queda abierta y la segunda cierra"), secciones "La pregunta" / "La respuesta", las cadencias con
"Parece…" (estaban dudosas), dificultades en los compases 4 y 8 (puntillo) y 8 (la izquierda cambia), consejos
concretos (posición de cinco dedos desde el Do central, contar "1, 2-y" para el puntillo).

## Digitación (E5-03)

`app/fingering.py`, función `add_fingering(texto, hands) -> (musicxml, con_dedo, sin_dedo)`, y la ruta
`POST /api/fingering` (ver `docs/arquitectura.md`). Sincrónica.

**pianoplayer 3.0.2** (licencia **MIT**, LICENSE del repo `marcomusy/pianoplayer` revisado; última versión en PyPI a
2026-12-10). Solo el núcleo: su única dependencia obligatoria es `rich` (MIT), que trae `markdown-it-py` (MIT),
`mdurl` (MIT) y `Pygments` (BSD-2). Los extras (`visual` = vedo/3D, `sound`, `midi`, `web`) **no** se instalan. Todo
fijado en `requirements.txt`. Ojo: el paquete instala también un módulo de primer nivel llamado `webapi` (su API web
de ejemplo); no lo usamos, pero no hay que crear un módulo propio con ese nombre.

**Cómo funciona.**

- Se usa solo el optimizador de pianoplayer (`pianoplayer.hand.Hand`, que busca la combinación de dedos que menos
  mueve la mano mirando unas notas para adelante) y su modelo de nota (`INote`, `keypos`). Las notas se leen acá
  recorriendo el MusicXML (`<divisions>`, `<backup>`, `<forward>`, `<chord/>`), ordenadas en el tiempo por mano, así
  cada dedo vuelve a su `<note>` sin aparear nada. Notas a la vez en una mano = acorde (como pianoplayer: de abajo
  hacia arriba, casi juntas). Dos voces en unísono: se calcula una vez y las dos llevan el mismo dedo.
- **Más rápido que pianoplayer tal cual** (clase `_Hand`): pianoplayer mira de 4 a 9 notas para adelante y en las
  últimas 10 siempre 9 (5⁹ combinaciones): la Oda tardaba 8,5 s con su propio comando. Acá se mira como mucho 7
  (`MAX_DEPTH`) y se agregan 11 notas de relleno en un compás de más que no se procesa (`TAIL_PADDING`), así el final
  se calcula como el resto. Con la Oda da **exactamente los mismos dedos** que el comando de pianoplayer, en 0,03 s.
- **Mano:** misma regla que el resto (pentagrama de arriba = derecha; parte de un pentagrama, por la clave).
- **Qué notas llevan dedo:** las de la mano pedida que se tocan: no las de adorno (`<grace>`), las guía (`<cue>`) ni
  las que continúan una ligadura. Una nota que ya trae `<fingering>` (escrita por el usuario o por una corrida
  anterior) se respeta: pianoplayer la usa de ancla y no se le agrega otra. Si pianoplayer no encuentra ninguna
  posición posible para una nota (pasa en algunos acordes o repeticiones muy apretadas), queda **sin dedo**: no se
  inventa uno y se cuenta en `X-Fingering-Missing`.
- **Qué se escribe:** `<notations><technical id="sug-N"><fingering placement="above|below">N</fingering></technical></notations>`
  (`above` en la derecha, `below` en la izquierda). Cada dedo va en **su propio `<technical>` con `id="sug-N"`**
  (E5-09): es la marca de "sugerido". No se usa `placement` como marca porque MuseScore y Finale lo ponen también en
  los dedos escritos a mano, y `<fingering>` no tiene `id` en MusicXML 4.0 (sí `<technical>`, que es tipo `ID`: único
  en el documento; se saltean los que ya existen). Si la nota ya tiene `<notations>` (ligadura, articulación), el
  `<technical>` nuevo se agrega adentro (puede haber varios); si no, se crea antes de `<lyric>`/`<play>`/`<listen>`
  (orden del esquema).
- **Sin tocar nada más:** se trabaja sobre el árbol del XML original (ElementTree con comentarios e instrucciones
  de procesamiento) y el texto de antes y después de la raíz (`<?xml …?>`, `<!DOCTYPE …>`) se copia tal cual. No se
  re-exporta con music21. Lo único que puede cambiar es la forma de escribir lo mismo (`<dot/>` sale `<dot />`,
  comillas de atributos), no el contenido.
- **Errores** (`AnalysisError`, en español): los de la validación de E5-01 (más de 2 MB, no es MusicXML, entidades);
  "Elegí la mano: las dos, la derecha o la izquierda."; "No puedo poner digitación en esta partitura: el MusicXML no
  tiene el formato esperado." (`score-timewise`); "La partitura no tiene notas." / "… para la mano derecha."; "No
  pude calcular la digitación de esta partitura." (falla de pianoplayer, con el detalle al log).

**Tiempos** (PC de desarrollo, CPU; las dos manos salvo que se diga):

| MusicXML | Tamaño | Notas con dedo | Tiempo |
| --- | --- | --- | --- |
| Oda (frontend) | 7 KB | 39 de 39 | 0,03 s |
| Coral de Bach bwv66.6 (corpus de music21) | 50 KB | 163 de 163 | 0,18 s |
| Maple Leaf Rag (corpus, piano) | 606 KB | 1413 de 1489 | 0,8 s |
| Schumann op. 41 n.º 1, II (corpus, cuarteto de cuerdas) | 495 KB | 1406 de 1523 | 3,2 s |
| Beethoven op. 18 n.º 1, IV (corpus, cuarteto, 2 MB) | 2 MB | 4732 de 5449 | 19 s |

Con muchos compases cortos cerca del tope de 2 MB (2605 compases, auditoría de E5) tardó **10,4 s**.

Con piezas de piano el tiempo es de menos de un segundo; los cuartetos son el peor caso (cada instrumento cae en
una "mano" y hay muchas notas largas que hacen mirar más lejos). No se midió con lecturas reales del OMR: no hay
MusicXML de lecturas guardados (las de `muestras/` son fotos); por tamaño son como el Maple Leaf Rag o menos.

## Cambiar de motor

Crear otra clase con `name` y `recognize(...)` en `app/omr/` y armarla en `default_engine()` (`app/omr/__init__.py`).
Se puede encadenar con `FallbackEngine`. Otro candidato: homr (se instala desde git).

## Reglas

- Mensajes de error en español, pensados para el usuario final.
- Nunca guardar en disco lo que sube el usuario más allá del trabajo: la carpeta temporal se borra al terminar.
- Las pruebas no corren el OMR real ni usan partituras con copyright: las de la API solo tocan rutas que no llaman al motor, y las de la Etapa 1 deben usar un motor falso.

## Pruebas

| Archivo | Qué prueba |
| --- | --- |
| `tests/helpers.py` | Genera PDF, PNG, JPEG, WEBP y MusicXML mínimos dentro de la prueba. `png_head`/`webp_head` arman solo el encabezado con el tamaño que se pida y `make_big_pdf` una página vacía enorme, para probar los topes sin archivos gigantes |
| `tests/test_pages.py` | PDF de 1 y de varias páginas, límite de 10, PDF roto, truncado y con contraseña, detección por bytes, página enorme a menos ppp, tamaño leído del encabezado y tope de 60 MP |
| `tests/test_jobs_api.py` | API completa con un motor falso puesto en `app.state.jobs`: estados, mensaje de espera, sufijo, 415/413/400/503/404/409, imagen gigante, errores en español. Que una foto pasa por el preprocesado (y el motor recibe la enderezada), que un PDF no, que si el preprocesado falla sigue con la original, y el mensaje "Enderezando la foto" |
| `tests/test_oemer_engine.py` | `OemerEngine` con el proceso reemplazado por uno falso: arma el comando del runner (Python del venv, `cwd` y `PYTHONPATH` en `backend/`), lee el `.musicxml`, error de oemer y sin salida (mensaje en español, detalle al log), aviso de parche no aplicado, tiempo agotado, oemer no instalado |
| `tests/test_oemer_runner.py` | El parche de `has_key` sobre un módulo falso (sin importar oemer): lista vacía da `False`, sigue detectando armaduras, y si oemer cambió no se aplica y se avisa |
| `tests/test_audiveris_engine.py` | `AudiverisEngine` con el proceso reemplazado por uno falso que deja `.mxl` generados en la prueba: comando y timeout, imagen preparada (gris, binarizada, agrandada a 2500 px; las anchas no), unión de movimientos en orden numérico, movimiento con otros pentagramas salteado con aviso, que se borre la ruta de la imagen, errores en español (con el detalle en el log), tiempo agotado, ejecutable que no arranca, imagen ilegible, `AUDIVERIS_EXE` y ruta por defecto |
| `tests/test_fallback_engine.py` | `FallbackEngine` con motores falsos: no usa el respaldo si el principal anda; lo usa (y avisa) si falla, da un error inesperado o devuelve algo sin notas; error del respaldo; sin Audiveris queda solo oemer; por la API el aviso llega a `warnings` ("esta foto", "la página 2") |
| `tests/test_claude_engine.py` | Lector con IA con el proceso reemplazado: comando (solo `Read`, sin `--allowedTools`, `--restricted`, `dontAsk`, schema, `--add-dir`, modelo), `CLAUDE_CLI` `.cmd`/`.bat` rechazado, pedido que trata el texto de la imagen como datos, título en una línea y recortado a 120, pedido por stdin, entorno sin variables `CLAUDE*`, salida del CLI (`structured_output`, `result` como texto, errores y basura), errores en español, tiempo agotado; conversión a MusicXML (dos voces con tresillos, acordes, silencios, armadura, compás, compases que no cierran, ligaduras, duraciones compuestas, datos inválidos), que el título leído sobreviva a `merge.py` y el inventado no, `OMR_USE_CLAUDE` y respaldo a Audiveris con aviso |
| `tests/test_cancel.py` | Cancelar (E1-27) con un proceso de verdad que solo duerme (un Python): `run_process` devuelve la salida, mata al pasarse del tiempo y al cancelar, y no arranca si ya estaba cancelado; `FallbackEngine` no usa el respaldo si se canceló; por la API: cancelar en cola (no llega al motor), leyendo (se mata el proceso, sin respaldo, `musicxml` da 409), ya terminado (no cambia) e inexistente (404) |
| `tests/test_preprocess.py` | Preprocesado con fotos sintéticas (hoja con pentagramas en perspectiva sobre fondo oscuro, sombra): encuentra las esquinas, recorta sin fondo, conserva las 15 líneas, saca la sombra, y devuelve la original si no hay hoja o es un escaneo |
| `tests/test_doubtful.py` | Compases dudosos (E2-06) sin CLI real: `uncertain`/`note` opcionales en el schema y en el pedido; compás `uncertain` de la IA (con y sin `note`); salida sin el campo da lista vacía; compases que la conversión completó, recortó o les faltaba un pentagrama; compás de Audiveris que no cierra (corto o largo, una mano o las dos); anacrusa; sin `<time>` (oemer); renumeración con varias páginas y una salteada; por la API, `doubtful_measures` con dos páginas y vacía |
| `tests/test_merge.py` | Unir dos páginas de piano (2 pentagramas), el caso de distinta cantidad de pentagramas, que una página "tipo oemer" (compases que no cierran) no se reacomode, renumerar con una sola página y sacar título/compositor inventados |
| `tests/test_analysis.py` | Análisis (E5-01) con la Oda del frontend y MusicXML de piano armados en la prueba: tonalidad, compás, tempo, rango por mano, acordes (V7, inversión, sin tercera = dudoso), menor con sensible y cadencia auténtica, semicadencia, cambio de armadura, secciones repetidas y transportadas, dificultad (fácil contra rápida con acordes), sin tempo ni compás, partes de un pentagrama, errores en español (no XML, HTML, entidades, sin notas, más de 2 MB) y la ruta `POST /api/analysis` (200, 400, 413 por la ruta y por el middleware) |
| `tests/test_explain.py` | Explicación (E5-02) sin Claude real: notas compactas (Oda, acordes, silencios, ligaduras), pedido con análisis y notas y sin XML (y recortado si es largo), comando sin herramientas (`--tools ""`, sin `--allowedTools` ni `--add-dir`), explicador simple con la Oda (no afirma lo dudoso), validación (limpia, recorta, descarta compases de afuera, rechaza lo roto), CLI falso: bien, roto y reintento, roto dos veces = simple con `fallback`, tiempo agotado sin reintento, CLI que no arranca, cwd vacío que se borra, entorno sin `CLAUDE*`; `EXPLAIN_USE_CLAUDE`; API: 202 y resultado, aviso de respaldo, 400/413/404, sin notas = error, y cancelar con un proceso que duerme (se mata, no cae al simple) |
| `tests/test_fingering.py` | Digitación (E5-03): la Oda con las dos manos (39 dedos 1–5, los mismos que da el comando de pianoplayer, derecha `above` e izquierda `below`), que el resto del XML no cambie (encabezado letra por letra y el árbol igual sacando los dedos), una sola mano, acordes (dedos distintos y en orden), dedo ya escrito que se respeta, ligadura, adorno, comentarios, `<notations>` existente y antes de `<lyric>`, parte en clave de fa = izquierda, una sola nota, melodía larga, errores en español y la ruta (cabeceras, 400, 413) |

## Catálogo (E6-01, E6-02)

**Fuente elegida: PDMX** (https://zenodo.org/records/15571083, dataset CC BY 4.0: Long et al.). Reúne las partituras de MuseScore que quien las subió marcó como dominio público (`publicdomain`, https://creativecommons.org/publicdomain/mark/1.0/) o CC0 (https://creativecommons.org/publicdomain/zero/1.0/); trae MusicXML (.mxl) y la licencia de cada archivo en `PDMX.csv`. El script solo acepta esas dos, sin `license_conflict` (la licencia pública y la interna del archivo no coinciden) y sin paywall.

Descartadas: **OpenScore** (CC0) solo tiene Lieder (voz y piano) y cuartetos de cuerdas, nada de piano solo; **Mutopia** (PD, CC BY, CC BY-SA mezcladas por pieza) publica LilyPond/PDF/MIDI, no MusicXML; **IMSLP** mezcla licencias por archivo y casi todo es PDF; el **corpus de music21** dice que cada obra tiene su propia licencia (algunas con restricción comercial) y casi no trae piano.

Aviso: PDMX es de usuarios de MuseScore y a veces el título o el compositor vienen mal (varias piezas de una colección, extractos). Por eso la lista a mano `backend/scripts/catalog_sources.json` fija id, título y compositor de cada una; solo se eligieron obras cuyo compositor murió hace más de 100 años (o Satie, 1925).

**Script:** `backend/scripts/import_catalog.py` (desde `backend/`, con el venv). Baja PDMX.csv (225 MB) y mxl.tar.gz (1,9 GB) a una carpeta temporal fuera del repo (`--cache`), comprueba la licencia de cada pieza de la lista, abre el .mxl con music21, corre `analyze_musicxml` y escribe `catalog/index.json`, `catalog/scores/<id>.mxl` (sin tocar el archivo) y `catalog/LICENSES.md` (crédito por pieza). Hoy: 40 piezas de piano solo (15 fáciles, 18 intermedias, 7 difíciles), 0,26 MB.

**Índice** `catalog/index.json`: `{"version": 1, "pieces": [...]}`; cada pieza: `id`, `title`, `composer`, `years`, `license`, `license_url`, `source`, `source_url`, `file`, `key` (ej. "Do mayor"), `time_signature`, `measures`, `difficulty` (`score` 1-10 y `level`, del análisis de E5-01).

**API** (`app/catalog.py`, rutas en `app/main.py`, pruebas en `tests/test_catalog.py`): `GET /api/catalog?q=&level=&composer=` y `GET /api/catalog/{id}`. La carpeta se puede cambiar con `CATALOG_DIR`. El `id` solo se busca en el índice y el archivo sale de `catalog/scores/` con el nombre sin carpetas, así que no se puede pedir una ruta. El endpoint devuelve el XML ya descomprimido, listo para `osmd.load`.

## Copia de lo subido (solo desarrollo)

Si el backend se levanta con la variable `KEEP_UPLOADS_DIR=<carpeta>`, guarda una copia de cada archivo subido ahí (por ejemplo `muestras/subidas`, que no se sube a git). Sirve para medir lectores con fotos reales sacadas desde el celular. En producción no se define y no se guarda nada.
