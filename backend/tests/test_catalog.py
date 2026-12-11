from __future__ import annotations

import io
import json
import zipfile

from fastapi.testclient import TestClient

from app import catalog as cat
from app.main import app

PIECES = [
    {"id": "a-1", "title": "Minué en Sol", "composer": "Johann Sebastian Bach", "file": "a-1.mxl",
     "difficulty": {"score": 2, "level": "fácil"}},
    {"id": "b-2", "title": "Für Elise", "composer": "Ludwig van Beethoven", "file": "b-2.musicxml",
     "difficulty": {"score": 5, "level": "intermedia"}},
    {"id": "c-3", "title": "Nocturne", "composer": "Frédéric Chopin", "file": "../secreto.txt",
     "difficulty": {"score": 8, "level": "difícil"}},
]


def make(tmp_path, monkeypatch):
    (tmp_path / "scores").mkdir()
    (tmp_path / "index.json").write_text(json.dumps({"pieces": PIECES}), encoding="utf-8")
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr("META-INF/container.xml",
                   '<container><rootfiles><rootfile full-path="x.xml"/></rootfiles></container>')
        z.writestr("x.xml", "<score-partwise>zip</score-partwise>")
    (tmp_path / "scores" / "a-1.mxl").write_bytes(buf.getvalue())
    (tmp_path / "scores" / "b-2.musicxml").write_text("<score-partwise/>", encoding="utf-8")
    (tmp_path / "secreto.txt").write_text("no", encoding="utf-8")
    monkeypatch.setattr("app.main.get_catalog", lambda: cat.Catalog(tmp_path))
    return TestClient(app)


def test_lista_ordenada_por_dificultad(tmp_path, monkeypatch):
    r = make(tmp_path, monkeypatch).get("/api/catalog")
    assert r.status_code == 200
    assert [p["id"] for p in r.json()["pieces"]] == ["a-1", "b-2", "c-3"]
    assert r.json()["total"] == 3


def test_busca_sin_tildes_ni_mayusculas(tmp_path, monkeypatch):
    c = make(tmp_path, monkeypatch)
    assert [p["id"] for p in c.get("/api/catalog", params={"q": "FUR ELISE"}).json()["pieces"]] == ["b-2"]
    assert [p["id"] for p in c.get("/api/catalog", params={"q": "minue"}).json()["pieces"]] == ["a-1"]
    assert [p["id"] for p in c.get("/api/catalog", params={"q": "frederic"}).json()["pieces"]] == ["c-3"]


def test_filtra_por_nivel_y_compositor(tmp_path, monkeypatch):
    c = make(tmp_path, monkeypatch)
    assert [p["id"] for p in c.get("/api/catalog", params={"level": "Facil"}).json()["pieces"]] == ["a-1"]
    assert [p["id"] for p in c.get("/api/catalog", params={"level": "dificil"}).json()["pieces"]] == ["c-3"]
    assert [p["id"] for p in c.get("/api/catalog", params={"composer": "beethoven"}).json()["pieces"]] == ["b-2"]
    assert c.get("/api/catalog", params={"q": "zzz"}).json()["pieces"] == []


def test_pieza_y_ids_raros(tmp_path, monkeypatch):
    c = make(tmp_path, monkeypatch)
    assert c.get("/api/catalog/a-1").text == "<score-partwise>zip</score-partwise>"
    assert c.get("/api/catalog/b-2").text == "<score-partwise/>"
    for bad in ("zzz", "..%2Findex.json", "%2e%2e", "a-1.mxl"):
        assert c.get(f"/api/catalog/{bad}").status_code == 404
    # aunque el índice apunte afuera, solo se usa el nombre del archivo dentro de scores/
    assert c.get("/api/catalog/c-3").status_code == 404


def test_sin_catalogo(tmp_path, monkeypatch):
    monkeypatch.setattr("app.main.get_catalog", lambda: cat.Catalog(tmp_path / "nada"))
    c = TestClient(app)
    assert c.get("/api/catalog").json() == {"pieces": [], "total": 0}
