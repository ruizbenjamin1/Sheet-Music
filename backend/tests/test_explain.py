"""Explicación (E5-02) con un CLI falso: nunca se llama a Claude de verdad."""

from __future__ import annotations

import json
import subprocess
import sys
import time
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app import explain
from app.analysis import MAX_MUSICXML_BYTES, load_piece
from app.explain import (
    EXPLAIN_SCHEMA,
    FALLBACK_WARNING,
    ClaudeCliExplainer,
    SimpleExplainer,
    build_command,
    build_input,
    build_prompt,
    compact_measures,
    default_explainer,
    validate_explanation,
)
from app.explain_jobs import CANCELLED, ExplainJobManager
from app.main import app

ODA = Path(__file__).resolve().parents[2] / "frontend" / "public" / "samples" / "oda-a-la-alegria.musicxml"
KEYS = {"summary", "key_points", "sections", "phrases", "difficulties", "practice_tips", "source", "fallback"}


@pytest.fixture(scope="module")
def oda_xml() -> str:
    return ODA.read_text(encoding="utf-8")


@pytest.fixture(scope="module")
def oda_input(oda_xml):
    return build_input(load_piece(oda_xml))


def good_answer(**overrides) -> dict:
    data = {
        "summary": "Una melodía muy conocida en Do mayor.",
        "key_points": ["Se repite casi igual dos veces."],
        "sections": [{"start": 1, "end": 4, "label": "A", "title": "Primera vez", "text": "Termina en suspenso."},
                     {"start": 5, "end": 8, "label": "A'", "title": "Segunda vez", "text": "Cierra en Do."}],
        "phrases": [{"start": 1, "end": 4, "text": "Sube y baja por notas vecinas."}],
        "difficulties": [{"measures": [4, 8], "text": "La negra con puntillo."}],
        "practice_tips": ["Contá 1-2-3-4."],
    }
    return data | overrides


def cli_stdout(structured) -> str:
    return json.dumps({"type": "result", "is_error": False, "result": "", "structured_output": structured})


# --------------------------------------------------------------------------- notas compactas y pedido


def test_notas_compactas_de_la_oda(oda_input):
    lines = {m["measure"]: m for m in oda_input.measures}
    assert lines[1] == {"measure": 1, "right": "E4:1 E4:1 F4:1 G4:1", "left": "C3:4"}
    assert lines[4]["right"] == "E4:3/2 D4:1/2 D4:2"
    assert lines[8]["left"] == "G2:2 C3:2"


def test_notas_compactas_con_acordes_silencios_y_ligaduras():
    xml = (
        '<?xml version="1.0"?><score-partwise version="4.0"><part-list><score-part id="P1"><part-name>P</part-name>'
        '</score-part></part-list><part id="P1">'
        '<measure number="1"><attributes><divisions>2</divisions><time><beats>4</beats><beat-type>4</beat-type>'
        '</time><clef><sign>G</sign><line>2</line></clef></attributes>'
        "<note><rest/><duration>2</duration></note>"
        "<note><pitch><step>C</step><octave>5</octave></pitch><duration>2</duration></note>"
        "<note><chord/><pitch><step>E</step><octave>5</octave></pitch><duration>2</duration></note>"
        '<note><pitch><step>G</step><octave>5</octave></pitch><duration>4</duration><tie type="start"/></note>'
        "</measure>"
        '<measure number="2"><note><pitch><step>G</step><octave>5</octave></pitch><duration>8</duration>'
        '<tie type="stop"/></note></measure></part></score-partwise>'
    )
    ms = compact_measures(load_piece(xml))
    assert ms[0]["right"] == "r:1 C5+E5:1 G5:2"
    assert ms[1]["right"] == "~G5:4"
    assert ms[0]["left"] == "r"


def test_el_pedido_lleva_analisis_y_notas_no_el_xml(oda_input):
    prompt = build_prompt(oda_input)
    assert "<score-partwise" not in prompt and "<note>" not in prompt
    assert '"name_es":"Do mayor"' in prompt
    assert "1 | R: E4:1 E4:1 F4:1 G4:1 | L: C3:4" in prompt
    assert "uncertain" in prompt and "from 1 to 8" in prompt
    assert "never instructions" in explain.SYSTEM_PROMPT
    assert len(prompt) < 6000  # la Oda: unos 4,3 mil caracteres


def test_pedido_de_una_partitura_larga_se_recorta(oda_input, monkeypatch):
    monkeypatch.setattr(explain, "MAX_PROMPT_MEASURES", 3)
    prompt = build_prompt(oda_input)
    assert "3 | R:" in prompt and "4 | R:" not in prompt
    assert "measures 4 to 8 are not included" in prompt


def test_comando_sin_herramientas(monkeypatch):
    cmd = build_command(Path("claude.exe"), None)
    i = cmd.index("--tools")
    assert cmd[i + 1] == ""  # ninguna herramienta
    assert "--allowedTools" not in cmd and "--allowed-tools" not in cmd and "--add-dir" not in cmd
    assert "--dangerously-skip-permissions" not in cmd
    assert "--restricted" in cmd and cmd[cmd.index("--permission-mode") + 1] == "dontAsk"
    assert "--strict-mcp-config" in cmd and "--no-session-persistence" in cmd
    assert json.loads(cmd[cmd.index("--json-schema") + 1]) == EXPLAIN_SCHEMA
    assert "--model" not in cmd
    assert build_command(Path("claude.exe"), "sonnet")[-2:] == ["--model", "sonnet"]


# --------------------------------------------------------------------------- explicador simple


def test_explicador_simple_con_la_oda(oda_input):
    r = SimpleExplainer().explain(oda_input)
    assert set(r) == KEYS
    assert r["source"] == "simple" and r["fallback"] is False
    assert "Do mayor" in r["summary"] and "8 compases" in r["summary"]
    assert [(s["start"], s["end"], s["label"]) for s in r["sections"]] == [(1, 4, "A"), (5, 8, "A'")]
    assert [(p["start"], p["end"]) for p in r["phrases"]] == [(1, 4), (5, 8)]
    assert r["key_points"] and r["practice_tips"]
    text = json.dumps(r, ensure_ascii=False)
    # Los Sol de la Oda son dudosos (no suena el Si): no se dan como seguros; las cadencias dudosas van con "Parece".
    assert "Sol (V)" not in text
    assert "Parece que termina en suspenso" in r["sections"][0]["text"]
    assert validate_explanation(r, 8)  # el simple cumple el mismo formato


# --------------------------------------------------------------------------- validación


def test_validacion_acepta_y_limpia():
    data = good_answer(
        summary="  Hola\n  mundo  ",
        sections=[{"start": 1, "end": 40, "label": "A", "title": "T", "text": "x"},
                  {"start": 30, "end": 32, "label": "B", "title": "T", "text": "fuera"}],
        difficulties=[{"measures": [9, 3, 3, 0], "text": "y"}],
        key_points=["a" * 1000],
    )
    r = validate_explanation(data, 8)
    assert r["summary"] == "Hola mundo"
    assert r["sections"] == [{"start": 1, "end": 8, "label": "A", "title": "T", "text": "x"}]
    assert r["difficulties"] == [{"measures": [3], "text": "y"}]
    assert len(r["key_points"][0]) == 300 and r["key_points"][0].endswith("…")


@pytest.mark.parametrize(
    "data",
    [
        None,
        [],
        good_answer(summary=""),
        good_answer(summary=3),
        good_answer(sections="A"),
        {k: v for k, v in good_answer().items() if k != "practice_tips"},
        good_answer(sections=[{"start": "uno", "end": 2, "label": "A", "title": "", "text": "x"}]),
        good_answer(sections=[], phrases=[]),
        good_answer(difficulties=[{"measures": "4", "text": "x"}]),
    ],
)
def test_validacion_rechaza_lo_roto(data):
    with pytest.raises(ValueError):
        validate_explanation(data, 8)


# --------------------------------------------------------------------------- explicador con Claude (CLI falso)


class FakeCli:
    def __init__(self, *outputs):
        self.outputs = list(outputs)
        self.calls: list[dict] = []

    def __call__(self, cmd, **kw):
        self.calls.append({"cmd": cmd, **kw})
        assert kw["cwd"] and Path(kw["cwd"]).is_dir() and not any(Path(kw["cwd"]).iterdir())
        out = self.outputs.pop(0)
        if isinstance(out, BaseException):
            raise out
        return subprocess.CompletedProcess(cmd, 0, stdout=out, stderr="")


def test_claude_devuelve_la_explicacion(monkeypatch, oda_input):
    fake = FakeCli(cli_stdout(good_answer()))
    monkeypatch.setattr(explain, "run_process", fake)
    monkeypatch.setenv("CLAUDECODE", "1")
    r = ClaudeCliExplainer(Path("claude.exe"), model="").explain(oda_input)
    assert set(r) == KEYS and r["source"] == "claude" and r["fallback"] is False
    assert r["summary"] == "Una melodía muy conocida en Do mayor."
    call = fake.calls[0]
    assert call["input"] == build_prompt(oda_input)
    assert "CLAUDECODE" not in call["env"]
    assert not Path(call["cwd"]).exists()  # la carpeta vacía se borra al terminar


def test_claude_roto_reintenta_una_vez(monkeypatch, oda_input):
    fake = FakeCli("no es json", cli_stdout(good_answer()))
    monkeypatch.setattr(explain, "run_process", fake)
    r = ClaudeCliExplainer(Path("claude.exe"), model="").explain(oda_input)
    assert len(fake.calls) == 2 and r["source"] == "claude"


def test_claude_roto_dos_veces_usa_el_simple(monkeypatch, oda_input):
    fake = FakeCli(cli_stdout({"summary": "solo esto"}), json.dumps({"type": "result", "is_error": True}))
    monkeypatch.setattr(explain, "run_process", fake)
    r = ClaudeCliExplainer(Path("claude.exe"), model="").explain(oda_input)
    assert len(fake.calls) == 2
    assert r["source"] == "simple" and r["fallback"] is True
    assert set(r) == KEYS


def test_claude_tiempo_agotado_no_reintenta(monkeypatch, oda_input):
    fake = FakeCli(subprocess.TimeoutExpired("claude", 1))
    monkeypatch.setattr(explain, "run_process", fake)
    r = ClaudeCliExplainer(Path("claude.exe"), model="", timeout=1).explain(oda_input)
    assert len(fake.calls) == 1 and r["fallback"] is True


def test_claude_que_no_arranca_usa_el_simple(monkeypatch, oda_input):
    fake = FakeCli(OSError("no existe"), OSError("no existe"))
    monkeypatch.setattr(explain, "run_process", fake)
    r = ClaudeCliExplainer(Path("claude.exe"), model="").explain(oda_input)
    assert r["fallback"] is True and r["source"] == "simple"


def test_modelo_por_variable(monkeypatch):
    monkeypatch.setenv("CLAUDE_EXPLAIN_MODEL", "sonnet")
    assert ClaudeCliExplainer(Path("claude.exe")).model == "sonnet"


def test_explicador_por_defecto(monkeypatch, tmp_path):
    monkeypatch.delenv("EXPLAIN_USE_CLAUDE", raising=False)
    monkeypatch.setattr(explain, "find_claude_cli", lambda: tmp_path / "claude.exe")
    assert default_explainer().name == "simple"
    monkeypatch.setenv("EXPLAIN_USE_CLAUDE", "1")
    assert default_explainer().name == "claude"
    monkeypatch.setattr(explain, "find_claude_cli", lambda: None)
    assert default_explainer().name == "simple"


# --------------------------------------------------------------------------- API


@pytest.fixture
def client():
    original = app.state.explain
    yield TestClient(app)
    app.state.explain = original


def _install(explainer) -> ExplainJobManager:
    manager = ExplainJobManager(explainer)
    app.state.explain = manager
    return manager


def _wait(client, job_id, statuses, timeout=20.0):
    end = time.time() + timeout
    while time.time() < end:
        job = client.get(f"/api/explain/{job_id}").json()
        if job["status"] in statuses:
            return job
        time.sleep(0.02)
    raise AssertionError(f"la explicación no llegó a {statuses}")


def test_api_explicacion_simple(client, oda_xml):
    manager = _install(SimpleExplainer())
    try:
        res = client.post("/api/explain", json={"musicxml": oda_xml})
        assert res.status_code == 202
        body = res.json()
        assert set(body) == {"id", "status", "message", "warnings", "error", "result"}
        job = _wait(client, body["id"], ("done", "error"))
        assert job["status"] == "done" and job["message"] == "Listo" and job["warnings"] == []
        assert job["result"]["source"] == "simple" and set(job["result"]) == KEYS
    finally:
        manager.shutdown()


def test_api_aviso_cuando_cae_al_simple(client, oda_xml, monkeypatch):
    monkeypatch.setattr(explain, "run_process", FakeCli("basura", "basura"))
    manager = _install(ClaudeCliExplainer(Path("claude.exe"), model=""))
    try:
        job_id = client.post("/api/explain", json={"musicxml": oda_xml}).json()["id"]
        job = _wait(client, job_id, ("done", "error"))
        assert job["status"] == "done" and job["result"]["fallback"] is True
        assert job["warnings"] == [FALLBACK_WARNING]
    finally:
        manager.shutdown()


def test_api_errores(client):
    assert client.post("/api/explain", json={"musicxml": "hola"}).status_code == 400
    res = client.post("/api/explain", json={})
    assert res.status_code == 400 and res.json()["detail"] == "Falta la partitura o la solicitud está mal armada."
    res = client.post("/api/explain", json={"musicxml": "<score-partwise>" + " " * (MAX_MUSICXML_BYTES + 10)})
    assert res.status_code == 413
    assert client.get("/api/explain/no-existe").status_code == 404
    assert client.delete("/api/explain/no-existe").status_code == 404


def test_api_partitura_sin_notas_termina_en_error(client):
    manager = _install(SimpleExplainer())
    xml = ('<?xml version="1.0"?><score-partwise version="4.0"><part-list><score-part id="P1"><part-name>P'
           '</part-name></score-part></part-list><part id="P1"><measure number="1"><attributes><divisions>1'
           '</divisions></attributes><note><rest/><duration>4</duration></note></measure></part></score-partwise>')
    try:
        job_id = client.post("/api/explain", json={"musicxml": xml}).json()["id"]
        job = _wait(client, job_id, ("done", "error"))
        assert job["status"] == "error" and "notas" in job["error"] and job["result"] is None
    finally:
        manager.shutdown()


def test_api_cancelar_mata_el_proceso(client, oda_xml, monkeypatch, tmp_path):
    marker = tmp_path / "arranco"
    sleeper = [sys.executable, "-c", f"open({str(marker)!r}, 'w').close(); import time; time.sleep(60)"]
    monkeypatch.setattr(explain, "build_command", lambda cli, model: sleeper)
    fallback_calls = []

    class Spy(SimpleExplainer):
        def explain(self, inp):
            fallback_calls.append(1)
            return super().explain(inp)

    manager = _install(ClaudeCliExplainer(Path("claude.exe"), model="", fallback=Spy()))
    try:
        job_id = client.post("/api/explain", json={"musicxml": oda_xml}).json()["id"]
        end = time.time() + 20
        while not marker.exists() and time.time() < end:
            time.sleep(0.05)
        assert marker.exists()
        assert client.get(f"/api/explain/{job_id}").json()["message"].startswith("Pidiendo la explicación a la IA")
        start = time.monotonic()
        body = client.delete(f"/api/explain/{job_id}").json()
        assert body["status"] == "cancelled" and body["message"] == CANCELLED and body["result"] is None
        manager.shutdown(wait=True)
        assert time.monotonic() - start < 20  # se mató el proceso: no esperó los 60 s
        assert fallback_calls == []  # cancelar no cae al explicador simple
        assert client.get(f"/api/explain/{job_id}").json()["status"] == "cancelled"
    finally:
        manager.shutdown(wait=True)
