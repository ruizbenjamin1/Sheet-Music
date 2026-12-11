# Arquitectura

```
Navegador (PWA, React)                         Backend (FastAPI, Python)
┌────────────────────────────┐   POST /api/jobs   ┌──────────────────────────────┐
│ Subida PDF / foto          │ ─────────────────▶ │ pages.py  PDF → PNG (300 ppp) │
│                            │   GET /api/jobs/id │ omr/      Audiveris → oemer   │
│ OSMD dibuja el MusicXML    │ ◀───────────────── │ merge.py  une páginas (music21)│
│ Tone.js lo toca            │   GET …/musicxml   │ jobs.py   cola en segundo plano│
└────────────────────────────┘                    └──────────────────────────────┘
```

El formato central es **MusicXML**. El backend solo convierte la entrada en MusicXML. El MusicXML que devuelve no trae título (el OMR no lo lee); el frontend muestra el nombre del archivo. Ver, tocar, teclado, práctica y demás pasa en el navegador.

## Contrato de la API

Todas las rutas empiezan con `/api`. Los errores vienen como `{"detail": "<mensaje en español>"}`.

| Método y ruta | Qué hace | Respuesta |
| --- | --- | --- |
| `GET /api/health` | Comprueba que el backend está vivo y qué lector usa | `{"ok": true, "engine": "audiveris+oemer"}` (Audiveris con oemer de respaldo), o `"oemer"` si Audiveris no está instalado. En desarrollo, con `OMR_USE_CLAUDE=1`, `"claude+audiveris+oemer"` (lector con IA primero) |
| `POST /api/jobs` | Sube un archivo (`multipart`, campo `file`; opcional `handwritten=true` para manuscritas, E8-01: solo lector con IA, `503` si no está prendido). PDF, PNG, JPG o WEBP, hasta 20 MB y 10 páginas | `202` con el trabajo |
| `GET /api/jobs/{id}` | Estado del trabajo | el trabajo |
| `GET /api/jobs/{id}/musicxml` | Resultado | MusicXML (`409` si no está listo) |
| `DELETE /api/jobs/{id}` | Cancela la lectura (E1-27). En cola: se saca sin llegar al motor. Leyendo: se mata el proceso del motor (CLI de Claude, Audiveris u oemer, con sus hijos) y no se pasa al motor de respaldo. Ya terminado (`done`, `error` o `cancelled`): no cambia nada | `200` con el trabajo (`status: "cancelled"`, `message: "Cancelaste la lectura."`, `error: null`; o como estaba si ya había terminado). `404` si no existe |
| `POST /api/analysis` | Análisis musical de un MusicXML (E5-01). Cuerpo JSON `{"musicxml": "<texto del MusicXML>"}` (hasta 2 MB de MusicXML). Sincrónico | `200` con el análisis (formato en `docs/omr.md`, "Análisis (E5-01)"). `400` si falta `musicxml`, no es un MusicXML válido o no tiene notas; `413` si pasa los 2 MB (si el cuerpo pasa los 3 MB se corta antes de leerlo); `500` si el análisis falla por otra cosa |
| `POST /api/simplify` | Versión fácil de un MusicXML (E7-01). Cuerpo JSON `{"musicxml": "<texto>", "level": 1\|2\|3, "transpose": false}` (hasta 2 MB). Sincrónico (1-2 s). Qué hace cada nivel: `docs/omr.md`, "Simplificar (E7-01)" | `200` con `{"musicxml": "<texto de la versión fácil>"}` (mismo compás y compases, título con "(versión fácil N)"). `400` si falta algo, el nivel no es 1, 2 o 3, o no es un MusicXML válido; `413` si pasa los 2 MB (si el cuerpo pasa los 3 MB se corta antes de leerlo); `500` si falla por otra cosa |
| `GET /api/catalog` | Catálogo de partituras libres (E6-02). Parámetros opcionales: `q` (texto en título o compositor, sin importar tildes ni mayúsculas), `level` (`fácil`, `intermedia`, `difícil`) y `composer`. Ordena por dificultad | `200` con `{"pieces": [...], "total": n}` (formato de cada pieza en `docs/omr.md`, "Catálogo (E6-01, E6-02)") |
| `GET /api/catalog/{id}` | El MusicXML de una pieza del catálogo (texto XML, ya descomprimido). El `id` solo se compara con los del índice | `200` con el XML (`application/xml`); `404` "No encontré esa partitura en el catálogo." |
| `POST /api/explain` | Pide la explicación de la pieza (E5-02). Cuerpo JSON `{"musicxml": "…"}` (hasta 2 MB). Corre en segundo plano | `202` con el trabajo de explicación. `400` si falta `musicxml` o no es MusicXML; `413` si pasa los 2 MB; `503` si ya hay 5 explicaciones en marcha |
| `GET /api/explain/{id}` | Estado, progreso y resultado de la explicación | el trabajo de explicación. `404` si no existe o venció (a la hora) |
| `DELETE /api/explain/{id}` | Cancela la explicación (en cola se saca; corriendo se mata el proceso de la IA). Ya terminada: no cambia | el trabajo (`status: "cancelled"`, `message: "Cancelaste la explicación."`). `404` si no existe |
| `POST /api/fingering` | Digitación sugerida (E5-03, pianoplayer). Cuerpo JSON `{"musicxml": "…", "hands": "both" \| "right" \| "left"}` (`hands` opcional, por defecto `both`; hasta 2 MB). Sincrónico | `200` con el **mismo MusicXML** más `<fingering>` (1–5) en cada nota de la mano pedida, cada uno en su propio `<technical id="sug-N">` (la marca de sugerido) (`application/vnd.recordare.musicxml+xml`) y las cabeceras `X-Fingering-Added` (notas con dedo) y `X-Fingering-Missing` (notas que quedaron sin dedo). `400` si falta `musicxml`, `hands` no vale, no es MusicXML o no hay notas para esa mano; `413` si pasa los 2 MB; `500` si falla el cálculo |

Trabajo (recién creado viene con `status: "queued"` y `message: "En la fila, esperando turno…"`):

```json
{
  "id": "…", "filename": "vals.pdf", "handwritten": false,
  "status": "queued | running | done | error | cancelled",
  "message": "Leyendo página 2 de 3",
  "page": 2, "pages": 3,
  "warnings": [], "doubtful_measures": [], "error": null, "has_result": false
}
```

`doubtful_measures` (E2-06) lista los compases que conviene revisar primero en el editor. Viene vacía hasta que el
trabajo termina (y si no hay dudas, o si se canceló):

```json
"doubtful_measures": [
  { "measure": 5, "reason": "Alteración dudosa en la mano derecha" },
  { "measure": 12, "reason": "Las notas de la mano izquierda no completan el compás." }
]
```

- `measure`: número de compás en el MusicXML que devuelve `GET …/musicxml` (ya renumerado de corrido, desde 1, con
  todas las páginas unidas). Ordenados de menor a mayor y sin repetir.
- `reason`: texto corto en español (hasta 160 caracteres) para mostrar al usuario. Si hay varios motivos para el
  mismo compás, vienen juntos en el mismo texto.
- Se marcan los compases en los que el lector con IA dice que no está segura, los que hubo que completar o recortar
  al convertir, y los que después de unir tienen alguna voz que no suma lo que dura el compás (Audiveris, oemer).
  Detalle en `docs/omr.md`, "Compases dudosos". El MusicXML no trae la marca.

`POST /api/analysis` (E5-01) devuelve tonalidad (`key`, `key_changes`), compás (`time_signature`, `time_changes`),
`tempo_bpm`, `measures`, rango por mano (`hands`), acordes (`chords`, con cifrado, nombre en español y grado),
`cadences`, `sections` y `difficulty` (1 a 10 con razones). Los compases van **desde 1 por posición**; el índice desde
0 del frontend es `measure - 1`. Detalle y ejemplo en `docs/omr.md`, "Análisis (E5-01)".

Trabajo de explicación (E5-02):

```json
{
  "id": "…", "status": "queued | running | done | error | cancelled",
  "message": "Pidiendo la explicación a la IA… puede tardar un par de minutos",
  "warnings": [], "error": null,
  "result": null
}
```

`result` viene cuando `status` es `done`: `{summary, key_points[], sections[{start, end, label, title, text}],
phrases[{start, end, text}], difficulties[{measures[], text}], practice_tips[], source: "claude" | "simple",
fallback}`. Compases desde 1. Con `EXPLAIN_USE_CLAUDE=1` (solo desarrollo) la arma Claude Code CLI; si no, el
explicador simple con el análisis. Si la IA falla, `fallback: true` y un aviso en `warnings`. Si la partitura no tiene
notas, `status: "error"` con el mensaje en `error`. Detalle en `docs/omr.md`, "Explicación (E5-02)".

Errores:

| Código | Cuándo |
| --- | --- |
| `415` | Formato no soportado, o los primeros bytes no son de un PDF/PNG/JPG/WEBP (o no coinciden con el tipo declarado) |
| `413` | Archivo de más de 20 MB. La subida se corta apenas pasa el límite, sin leerla entera |
| `400` | Archivo vacío, o falta el campo `file` |
| `503` | Cola llena: ya hay 5 trabajos esperando o leyéndose. Reintentar en unos minutos |
| `404` | Trabajo inexistente o vencido (se borran a la hora), también en `DELETE` |
| `409` | `GET …/musicxml` cuando el trabajo todavía no terminó, terminó con error o se canceló |

`warnings` trae avisos para el usuario: por ejemplo, si una página se salteó o si la lectura rápida (Audiveris) no funcionó y se usó el lector lento (oemer): "La lectura rápida no funcionó con esta foto; se leyó con el lector lento.". Mientras lee con el lector lento, `message` dice "La lectura rápida no funcionó con esta foto; usé el lector lento, puede tardar unos minutos".

Un trabajo cancelado no cuenta para el tope de 5 y se borra a la hora, como los terminados. El frontend (`readScore` en `src/lib/api.ts`) manda el `DELETE` al tocar "Cancelar", sin esperar la respuesta.

Los errores al leer (PDF dañado o con contraseña, más de 10 páginas, imagen de más de 60 megapíxeles o con encabezado ilegible, el motor no pudo leer) no son códigos HTTP: el trabajo queda en `status: "error"` con el mensaje en `error`. Los mensajes siempre son en español; el detalle técnico queda solo en el log del backend.

## Desarrollo

- Frontend en :5173, backend en :8000. Vite redirige `/api` al backend.
- En producción, `VITE_API_URL` apunta al backend y `ALLOWED_ORIGINS` (backend) lista los dominios del frontend. CORS permite `GET`, `POST` y `DELETE` y deja leer las cabeceras `X-Fingering-Added` y `X-Fingering-Missing`.
- El hosting de producción no está definido.
- **Antes de publicar:** limitar los pedidos a la vez de `/api/analysis` y `/api/fingering` (semáforo, con `503` si
  está lleno, como la cola de lectura). Son sincrónicos y una partitura cerca del tope de 2 MB con muchos compases
  tarda bastante (2605 compases: 16,5 s el análisis y 10,4 s la digitación; ver `docs/omr.md`): unos pocos pedidos
  así a la vez dejan al servidor sin workers.
