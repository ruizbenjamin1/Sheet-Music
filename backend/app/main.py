"""API del backend: recibe un PDF o una foto de partitura y devuelve MusicXML.

Flujo:
  POST /api/jobs           -> sube el archivo, devuelve el id del trabajo
  GET  /api/jobs/{id}      -> estado y progreso
  GET  /api/jobs/{id}/musicxml -> resultado cuando está listo
  DELETE /api/jobs/{id}    -> cancela la lectura (en cola o leyendo)
  POST /api/analysis       -> análisis musical de un MusicXML (tonalidad, acordes, secciones, dificultad)
  POST /api/explain        -> pide la explicación de un MusicXML (trabajo en segundo plano)
  GET  /api/explain/{id}   -> estado, progreso y resultado de la explicación
  DELETE /api/explain/{id} -> cancela la explicación
  POST /api/fingering      -> el mismo MusicXML con digitación sugerida (pianoplayer)
"""

from __future__ import annotations

import logging
import os

from fastapi import FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, Response
from typing import Literal

from pydantic import BaseModel, ConfigDict, field_validator

from .analysis import TOO_LARGE as ANALYSIS_TOO_LARGE
from .analysis import AnalysisError, MusicXmlTooLarge, analyze_musicxml, check_musicxml
from .catalog import get_catalog
from .explain import default_explainer
from .explain_jobs import ExplainJobManager
from .explain_jobs import QueueFullError as ExplainQueueFull
from .fingering import add_fingering
from .jobs import JobManager, QueueFullError
from .omr import default_engine, default_handwritten_engine
from .simplify import simplify_musicxml
from .pages import InputError, check_upload, kind_of
from .upload_limit import UploadLimitMiddleware

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")

MAX_UPLOAD_MB = 20
MAX_UPLOAD_BYTES = MAX_UPLOAD_MB * 1024 * 1024
CHUNK_BYTES = 1024 * 1024

TOO_BIG = f"El archivo pesa más de {MAX_UPLOAD_MB} MB."
QUEUE_FULL = "Hay muchas partituras leyéndose en este momento. Probá de nuevo en unos minutos."
NO_AI_FOR_HANDWRITTEN = "Para leer partituras escritas a mano hace falta el lector con IA, que no está prendido."

app = FastAPI(title="Partituras API", version="0.1.0")

# Corta la subida apenas pasa el límite, antes de que se lea todo el cuerpo.
# Margen de 1 MB para las cabeceras del multipart. Va antes que CORS para que
# CORS quede por fuera y el 413 llegue al navegador con sus cabeceras.
app.add_middleware(
    UploadLimitMiddleware, path="/api/jobs", max_bytes=MAX_UPLOAD_BYTES + 1024 * 1024, detail=TOO_BIG
)

# Lo mismo para el análisis: el MusicXML llega dentro de un JSON (2 MB de partitura, con margen para el JSON).
for _path in ("/api/analysis", "/api/explain", "/api/fingering", "/api/simplify"):
    app.add_middleware(UploadLimitMiddleware, path=_path, max_bytes=3 * 1024 * 1024, detail=ANALYSIS_TOO_LARGE)

allowed_origins = os.environ.get("ALLOWED_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173").split(",")
app.add_middleware(
    CORSMiddleware,
    allow_origins=[o.strip() for o in allowed_origins if o.strip()],
    allow_methods=["GET", "POST", "DELETE"],
    allow_headers=["*"],
    expose_headers=["X-Fingering-Added", "X-Fingering-Missing"],
)

# Audiveris (rápido) con oemer de respaldo; si Audiveris no está instalado, solo oemer.
app.state.jobs = JobManager(default_engine(), handwritten_engine=default_handwritten_engine())
logging.getLogger(__name__).info("Motor de lectura: %s", app.state.jobs.engine.name)
# Explicación (E5-02): con EXPLAIN_USE_CLAUDE=1 y el CLI instalado, con IA; si no, la simple.
app.state.explain = ExplainJobManager(default_explainer())
logging.getLogger(__name__).info("Explicador: %s", app.state.explain.explainer.name)


@app.exception_handler(RequestValidationError)
async def validation_error(request: Request, exc: RequestValidationError) -> JSONResponse:
    # Los errores de validación de FastAPI vienen en inglés: al usuario le damos uno en español.
    logging.getLogger(__name__).info("Solicitud inválida en %s: %s", request.url.path, exc.errors())
    if request.url.path in ("/api/analysis", "/api/explain", "/api/fingering", "/api/simplify"):
        return JSONResponse(status_code=400, content={"detail": "Falta la partitura o la solicitud está mal armada."})
    return JSONResponse(status_code=400, content={"detail": "Falta el archivo o la solicitud está mal armada."})


@app.get("/api/catalog")
def catalog_list(q: str = "", level: str = "", composer: str = "") -> dict:
    """Catálogo de partituras libres: busca por texto y filtra por nivel y compositor (E6-02)."""
    pieces = get_catalog().search(q[:100], level[:20], composer[:100])
    return {"pieces": pieces, "total": len(pieces)}


@app.get("/api/catalog/{piece_id}")
def catalog_piece(piece_id: str) -> Response:
    found = get_catalog().read(piece_id)
    if found is None:
        raise HTTPException(status_code=404, detail="No encontré esa partitura en el catálogo.")
    return Response(content=found, media_type="application/xml")


@app.get("/api/health")
def health() -> dict:
    return {"ok": True, "engine": app.state.jobs.engine.name}


async def _read_limited(file: UploadFile) -> bytes:
    """Lee el archivo por partes y corta apenas pasa el límite."""
    chunks: list[bytes] = []
    total = 0
    while chunk := await file.read(CHUNK_BYTES):
        total += len(chunk)
        if total > MAX_UPLOAD_BYTES:
            raise HTTPException(status_code=413, detail=TOO_BIG)
        chunks.append(chunk)
    return b"".join(chunks)


@app.post("/api/jobs", status_code=202)
async def create_job(file: UploadFile = File(...), handwritten: bool = Form(False)) -> dict:
    filename = file.filename or "partitura"
    try:
        kind_of(filename, file.content_type)
    except InputError as exc:
        raise HTTPException(status_code=415, detail=str(exc)) from exc

    jobs: JobManager = app.state.jobs
    if handwritten and jobs.handwritten_engine is None:
        raise HTTPException(status_code=503, detail=NO_AI_FOR_HANDWRITTEN)
    if jobs.is_full():
        raise HTTPException(status_code=503, detail=QUEUE_FULL)

    data = await _read_limited(file)
    if not data:
        raise HTTPException(status_code=400, detail="El archivo está vacío.")
    try:
        fmt = check_upload(filename, file.content_type, data)
    except InputError as exc:
        raise HTTPException(status_code=415, detail=str(exc)) from exc

    try:
        job = jobs.submit(data, filename, fmt, handwritten)
    except QueueFullError as exc:
        raise HTTPException(status_code=503, detail=QUEUE_FULL) from exc
    return job.public()


def _get_job(job_id: str):
    job = app.state.jobs.get(job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="No encuentro ese trabajo (puede haber vencido).")
    return job


@app.get("/api/jobs/{job_id}")
def job_status(job_id: str) -> dict:
    return _get_job(job_id).public()


@app.get("/api/jobs/{job_id}/musicxml")
def job_result(job_id: str) -> Response:
    job = _get_job(job_id)
    if job.musicxml is None:
        raise HTTPException(status_code=409, detail="Todavía no está listo.")
    return Response(content=job.musicxml, media_type="application/vnd.recordare.musicxml+xml")


@app.delete("/api/jobs/{job_id}")
def cancel_job(job_id: str) -> dict:
    """En cola: se saca. Leyendo: se corta el motor. Ya terminado: queda como estaba."""
    job = app.state.jobs.cancel(job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="No encuentro ese trabajo (puede haber vencido).")
    return job.public()


class AnalysisRequest(BaseModel):
    musicxml: str


@app.post("/api/analysis")
def analyze(body: AnalysisRequest) -> dict:
    """Análisis musical del MusicXML (E5-01). Sincrónico: tarda menos de un segundo con una lectura normal."""
    try:
        return analyze_musicxml(body.musicxml)
    except MusicXmlTooLarge as exc:
        raise HTTPException(status_code=413, detail=str(exc)) from exc
    except AnalysisError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:  # noqa: BLE001 - al usuario no le llega el detalle técnico
        logging.getLogger(__name__).exception("Falló el análisis de la partitura")
        raise HTTPException(status_code=500, detail="No pude analizar esta partitura. Probá de nuevo.") from exc


class SimplifyRequest(BaseModel):
    model_config = ConfigDict(strict=True)
    musicxml: str
    level: Literal[1, 2, 3]
    transpose: bool = False

    @field_validator("level", mode="before")
    @classmethod
    def _level_is_int(cls, v):
        if type(v) is not int:  # Literal acepta true y 2.0 como 1 y 2
            raise ValueError("level tiene que ser un entero")
        return v


@app.post("/api/simplify")
def simplify(body: SimplifyRequest) -> dict:
    """Versión fácil del MusicXML (E7-01). Sincrónico: tarda un par de segundos como mucho."""
    try:
        return {"musicxml": simplify_musicxml(body.musicxml, body.level, body.transpose)}
    except MusicXmlTooLarge as exc:
        raise HTTPException(status_code=413, detail=str(exc)) from exc
    except AnalysisError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:  # noqa: BLE001 - al usuario no le llega el detalle técnico
        logging.getLogger(__name__).exception("Falló la versión fácil de la partitura")
        raise HTTPException(status_code=500, detail="No pude armar la versión fácil. Probá de nuevo.") from exc


EXPLAIN_NOT_FOUND = "No encuentro esa explicación (puede haber vencido)."


@app.post("/api/explain", status_code=202)
def create_explanation(body: AnalysisRequest) -> dict:
    """Pide la explicación (E5-02). Revisa el MusicXML enseguida; el análisis y la IA corren en segundo plano."""
    try:
        check_musicxml(body.musicxml)
    except MusicXmlTooLarge as exc:
        raise HTTPException(status_code=413, detail=str(exc)) from exc
    except AnalysisError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    try:
        job = app.state.explain.submit(body.musicxml)
    except ExplainQueueFull as exc:
        raise HTTPException(
            status_code=503, detail="Hay muchas explicaciones en marcha. Probá de nuevo en unos minutos."
        ) from exc
    return job.public()


@app.get("/api/explain/{job_id}")
def explanation_status(job_id: str) -> dict:
    job = app.state.explain.get(job_id)
    if job is None:
        raise HTTPException(status_code=404, detail=EXPLAIN_NOT_FOUND)
    return job.public()


@app.delete("/api/explain/{job_id}")
def cancel_explanation(job_id: str) -> dict:
    job = app.state.explain.cancel(job_id)
    if job is None:
        raise HTTPException(status_code=404, detail=EXPLAIN_NOT_FOUND)
    return job.public()


class FingeringRequest(BaseModel):
    musicxml: str
    hands: str = "both"


@app.post("/api/fingering")
def fingering(body: FingeringRequest) -> Response:
    """Digitación sugerida (E5-03). Sincrónico: menos de un segundo con piezas de piano normales."""
    try:
        xml, added, missing = add_fingering(body.musicxml, body.hands)
    except MusicXmlTooLarge as exc:
        raise HTTPException(status_code=413, detail=str(exc)) from exc
    except AnalysisError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:  # noqa: BLE001
        logging.getLogger(__name__).exception("Falló la digitación")
        raise HTTPException(status_code=500, detail="No pude calcular la digitación. Probá de nuevo.") from exc
    return Response(
        content=xml,
        media_type="application/vnd.recordare.musicxml+xml",
        headers={"X-Fingering-Added": str(added), "X-Fingering-Missing": str(missing)},
    )
