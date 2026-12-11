"""Trabajos de explicación (E5-02) en segundo plano, con progreso y cancelar, como la lectura (`jobs.py`).

Es una cola aparte de la de lectura (su propio worker): pedir una explicación no espera a que termine una lectura
larga, y viceversa. Reusa `CancelToken`/`cancellable` de `omr/base.py`, así `DELETE` mata el proceso del CLI.
"""

from __future__ import annotations

import logging
import threading
import time
import uuid
from concurrent.futures import Future, ThreadPoolExecutor
from dataclasses import dataclass, field

from .analysis import AnalysisError, load_piece
from .explain import FALLBACK_WARNING, Explainer, build_input
from .omr.base import CancelToken, Notifier, OmrCancelled, cancellable, notifying

log = logging.getLogger(__name__)

JOB_TTL_SECONDS = 60 * 60
MAX_PENDING_JOBS = 5

UNEXPECTED_ERROR = "Hubo un error inesperado al armar la explicación. Probá de nuevo."
CANCELLED = "Cancelaste la explicación."


class QueueFullError(RuntimeError):
    """Hay demasiadas explicaciones esperando."""


@dataclass
class ExplainJob:
    id: str
    status: str = "queued"  # queued | running | done | error | cancelled
    message: str = "En la fila, esperando turno…"
    warnings: list[str] = field(default_factory=list)
    result: dict | None = None
    error: str | None = None
    finished_at: float | None = None
    token: CancelToken = field(default_factory=CancelToken, repr=False)
    future: Future | None = field(default=None, repr=False)
    lock: threading.Lock = field(default_factory=threading.Lock, repr=False)

    def update(self, **fields) -> None:
        with self.lock:
            if self.status == "cancelled":
                return
            for name, value in fields.items():
                setattr(self, name, value)

    def public(self) -> dict:
        return {
            "id": self.id,
            "status": self.status,
            "message": self.message,
            "warnings": self.warnings,
            "error": self.error,
            "result": self.result,
        }


class ExplainJobManager:
    def __init__(self, explainer: Explainer, workers: int = 1, max_pending: int = MAX_PENDING_JOBS):
        self.explainer = explainer
        self.max_pending = max_pending
        self._jobs: dict[str, ExplainJob] = {}
        self._lock = threading.Lock()
        self._pool = ThreadPoolExecutor(max_workers=workers)

    def _pending(self) -> int:
        return sum(1 for j in self._jobs.values() if j.status in ("queued", "running"))

    def submit(self, musicxml: str) -> ExplainJob:
        self._cleanup()
        job = ExplainJob(id=uuid.uuid4().hex)
        with self._lock:
            if self._pending() >= self.max_pending:
                raise QueueFullError()
            self._jobs[job.id] = job
        job.future = self._pool.submit(self._run, job, musicxml)
        return job

    def get(self, job_id: str) -> ExplainJob | None:
        with self._lock:
            return self._jobs.get(job_id)

    def cancel(self, job_id: str) -> ExplainJob | None:
        job = self.get(job_id)
        if job is None:
            return None
        with job.lock:
            if job.status not in ("queued", "running"):
                return job
            job.status, job.message, job.error, job.result = "cancelled", CANCELLED, None, None
            job.finished_at = time.time()
        if job.future is not None:
            job.future.cancel()
        job.token.cancel()
        log.info("Explicación %s cancelada", job.id)
        return job

    def shutdown(self, wait: bool = True) -> None:
        self._pool.shutdown(wait=wait)

    def _run(self, job: ExplainJob, musicxml: str) -> None:
        if job.token.cancelled:
            return
        try:
            with cancellable(job.token):
                job.update(status="running", message="Analizando la partitura")
                inp = build_input(load_piece(musicxml))
                job.token.check()
                job.update(message="Armando la explicación")
                notifier = Notifier(progress=lambda text: job.update(message=text), warning=lambda text: None)
                with notifying(notifier):
                    result = self.explainer.explain(inp)
                job.token.check()
                warnings = [FALLBACK_WARNING] if result.get("fallback") else []
                job.update(status="done", message="Listo", result=result, warnings=warnings)
        except OmrCancelled:
            log.info("Explicación %s cortada porque se canceló", job.id)
        except AnalysisError as exc:
            job.update(status="error", error=str(exc), message="Error")
        except Exception:
            log.exception("Error inesperado en la explicación %s", job.id)
            job.update(status="error", error=UNEXPECTED_ERROR, message="Error")
        finally:
            job.update(finished_at=time.time())

    def _cleanup(self) -> None:
        now = time.time()
        with self._lock:
            old = [k for k, j in self._jobs.items() if j.finished_at and now - j.finished_at > JOB_TTL_SECONDS]
            for k in old:
                del self._jobs[k]
