"""Compases dudosos (E2-06): los marca la IA, los marca la conversión y los marca el chequeo al unir.

Sin CLI real ni oemer: la IA se simula con su JSON intermedio y Audiveris/oemer con MusicXML armado acá.
"""

from __future__ import annotations

import subprocess
import time
from pathlib import Path

from fastapi.testclient import TestClient

from app.jobs import JobManager
from app.main import app
from app.merge import DOUBTFUL_FIELD, merge_pages, merge_score
from app.omr import ClaudeEngine, claude_engine
from app.omr.claude_score import FILLED, MISSING_STAFF, SCORE_SCHEMA, TRIMMED, UNCERTAIN, to_musicxml
from tests.helpers import make_pdf, page_xml
from tests.test_claude_engine import cli_stdout, ev, sample


def full_measure(**extra):
    m = {
        "staves": [
            {"voices": [{"events": [ev(["C4"], "4")]}]},
            {"voices": [{"events": [ev(["C3"], "4")]}]},
        ]
    }
    m.update(extra)
    return m


def doubtful_of(*pages: str) -> list[dict]:
    return merge_score(list(pages)).doubtful_measures


# --- Lector con IA ---


def test_el_schema_trae_uncertain_y_note_opcionales():
    measure = SCORE_SCHEMA["properties"]["measures"]["items"]
    assert measure["properties"]["uncertain"]["type"] == "boolean"
    assert measure["properties"]["note"]["type"] == "string"
    assert measure["required"] == ["staves"]


def test_compas_uncertain_de_la_ia_aparece_con_su_motivo():
    measures = [
        full_measure(),
        full_measure(uncertain=True, note="  Alteración\n dudosa en la mano derecha "),
        full_measure(uncertain=True),
        full_measure(uncertain=False, note="esto no cuenta"),
    ]
    merged = merge_score([to_musicxml(sample(measures=measures))])
    assert merged.doubtful_measures == [
        {"measure": 2, "reason": "Alteración dudosa en la mano derecha"},
        {"measure": 3, "reason": UNCERTAIN},
    ]
    # La marca interna no sale en el MusicXML final.
    assert DOUBTFUL_FIELD not in merged.musicxml


def test_sin_el_campo_la_lista_queda_vacia():
    xml = to_musicxml(sample(measures=[full_measure(), full_measure()]))
    assert DOUBTFUL_FIELD not in xml
    assert doubtful_of(xml) == []
    assert doubtful_of(page_xml(2, 3)) == []


def test_compas_que_la_conversion_completo_o_recorto_aparece():
    short = full_measure()
    short["staves"][0]["voices"][0]["events"] = [ev(["C4"], "2")]  # media en 4/4: falta
    long = full_measure()
    long["staves"][1]["voices"][0]["events"] = [ev(["C3"], "4"), ev(["D3"], "1")]  # se pasa
    missing = {"staves": [{"voices": [{"events": [ev(["C4"], "4")]}]}]}  # falta la mano izquierda
    both = full_measure(uncertain=True, note="Ritmo que no cierra")
    both["staves"][0]["voices"][0]["events"] = [ev(["C4"], "3")]
    xml = to_musicxml(sample(measures=[full_measure(), short, long, missing, both]))
    assert doubtful_of(xml) == [
        {"measure": 2, "reason": FILLED},
        {"measure": 3, "reason": TRIMMED},
        {"measure": 4, "reason": MISSING_STAFF},
        {"measure": 5, "reason": "Ritmo que no cierra " + FILLED},
    ]


def test_el_motor_con_ia_deja_la_marca_en_la_pagina(monkeypatch, tmp_path):
    img = tmp_path / "foto.png"
    img.write_bytes(b"x")
    data = sample(measures=[full_measure(), full_measure(uncertain=True, note="Notas borrosas")])

    def run(cmd, **kwargs):
        return subprocess.CompletedProcess(cmd, 0, stdout=cli_stdout(data), stderr="")

    monkeypatch.setattr(claude_engine, "run_process", run)
    xml = ClaudeEngine(Path("claude")).recognize(img, tmp_path)
    assert doubtful_of(xml) == [{"measure": 2, "reason": "Notas borrosas"}]


def test_el_prompt_pide_marcar_las_dudas():
    assert '"uncertain": true' in claude_engine.PROMPT and '"note"' in claude_engine.PROMPT


# --- Audiveris / oemer (MusicXML que no cierra) ---


def _incomplete(xml: str, measure: int, staff: int, duration: int = 2) -> str:
    """Achica a `duration` la nota del pentagrama `staff` en el compás `measure` de `page_xml`."""
    head, sep, rest = xml.partition(f'<measure number="{measure}">')
    body, end, tail = rest.partition("</measure>")
    old = f"<duration>4</duration><voice>{staff}</voice><type>whole</type>"
    assert old in body
    body = body.replace(old, f"<duration>{duration}</duration><voice>{staff}</voice><type>half</type>")
    return head + sep + body + end + tail


def test_compas_que_no_cierra_de_audiveris_aparece():
    xml = _incomplete(page_xml(2, 3), measure=2, staff=2)
    assert doubtful_of(xml) == [{"measure": 2, "reason": "Las notas de la mano izquierda no completan el compás."}]
    # La mano izquierda va al final del compás en `page_xml` (después del <backup>).
    xml = _incomplete(page_xml(2, 3), measure=3, staff=2, duration=6)
    assert doubtful_of(xml) == [{"measure": 3, "reason": "Las notas de la mano izquierda se pasan del compás."}]


def test_la_anacrusa_no_es_dudosa():
    # Primer compás corto en las dos manos: es una anacrusa, no un error de lectura.
    xml = _incomplete(_incomplete(page_xml(2, 3), 1, 1), 1, 2)
    assert doubtful_of(xml) == []
    # Pero si una sola mano es corta, sí.
    assert [d["measure"] for d in doubtful_of(_incomplete(page_xml(2, 3), 1, 1))] == [1]


def test_sin_compas_escrito_usa_el_largo_mas_comun():
    # oemer no escribe <time>: la duración es la más común de los compases.
    xml = _incomplete(page_xml(2, 4), measure=3, staff=1).replace(
        "<time><beats>4</beats><beat-type>4</beat-type></time>", ""
    )
    assert [d["measure"] for d in doubtful_of(xml)] == [3]


# --- Varias páginas ---


def test_renumera_con_varias_paginas():
    ia_page = to_musicxml(sample(measures=[full_measure(), full_measure(uncertain=True, note="Dudoso")]))
    other_staves = page_xml(1, 2)  # se saltea: no corre la numeración
    audiveris_page = _incomplete(page_xml(2, 3), measure=1, staff=2)  # una sola mano corta: no es anacrusa
    merged = merge_score([page_xml(2, 3), other_staves, ia_page, audiveris_page])
    assert len(merged.warnings) == 1 and "página 2" in merged.warnings[0]
    # Página 1: compases 1-3; IA: 4-5; última: 6-8.
    assert merged.doubtful_measures == [
        {"measure": 5, "reason": "Dudoso"},
        {"measure": 6, "reason": "Las notas de la mano izquierda no completan el compás."},
    ]


def test_merge_pages_sigue_devolviendo_dos_valores():
    xml, warnings = merge_pages([page_xml(2, 2)])
    assert "<score-partwise" in xml and warnings == []


# --- API ---


class PagesEngine:
    name = "falso"

    def __init__(self, pages: list[str]):
        self.pages = list(pages)

    def recognize(self, image_path: Path, work_dir: Path) -> str:
        return self.pages.pop(0)


def _run_job(engine, pages: int) -> dict:
    original = app.state.jobs
    manager = JobManager(engine)
    app.state.jobs = manager
    try:
        client = TestClient(app)
        res = client.post("/api/jobs", files={"file": ("vals.pdf", make_pdf(pages), "application/pdf")})
        assert res.status_code == 202
        assert res.json()["doubtful_measures"] == []
        end = time.time() + 10
        while time.time() < end:
            job = client.get(f"/api/jobs/{res.json()['id']}").json()
            if job["status"] in ("done", "error"):
                return job
            time.sleep(0.02)
        raise AssertionError("el trabajo no terminó a tiempo")
    finally:
        app.state.jobs = original
        manager.shutdown(wait=True)


def test_la_api_devuelve_los_compases_dudosos():
    ia_page = to_musicxml(sample(measures=[full_measure(uncertain=True, note="Notas borrosas"), full_measure()]))
    job = _run_job(PagesEngine([_incomplete(page_xml(2, 2), 2, 1), ia_page]), pages=2)
    assert job["status"] == "done", job
    assert job["doubtful_measures"] == [
        {"measure": 2, "reason": "Las notas de la mano derecha no completan el compás."},
        {"measure": 3, "reason": "Notas borrosas"},
    ]


def test_la_api_sin_dudas_devuelve_lista_vacia():
    job = _run_job(PagesEngine([page_xml(2, 2)]), pages=1)
    assert job["status"] == "done" and job["doubtful_measures"] == []


def test_las_dos_manos_cortas_van_en_una_frase():
    xml = _incomplete(_incomplete(page_xml(2, 3), 2, 1), 2, 2)
    assert doubtful_of(xml) == [{"measure": 2, "reason": "Las notas de las dos manos no completan el compás."}]
