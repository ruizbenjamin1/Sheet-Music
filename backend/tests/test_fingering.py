"""Digitación sugerida (E5-03) con pianoplayer, sobre la Oda y MusicXML armados en la prueba."""

from __future__ import annotations

import copy
import re
import xml.etree.ElementTree as ET
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.analysis import MAX_MUSICXML_BYTES, AnalysisError, MusicXmlTooLarge
from app.fingering import UNSUPPORTED, add_fingering
from app.main import app
from tests.test_analysis import piano_xml, quarters, whole

ODA = Path(__file__).resolve().parents[2] / "frontend" / "public" / "samples" / "oda-a-la-alegria.musicxml"
# Lo que da pianoplayer 3.0.2 con su propio comando (`annotate`) sobre la Oda, en el orden de las notas.
ODA_PIANOPLAYER = "223424321522342433543452543251123221152"


def fingers(note_el: ET.Element) -> list[ET.Element]:
    return note_el.findall("./notations/technical/fingering")


def plays(note_el: ET.Element) -> bool:
    ties = {t.get("type") for t in note_el.findall("tie")}
    return note_el.find("pitch") is not None and note_el.find("grace") is None and not ties & {"stop", "continue"}


def staff(note_el: ET.Element) -> int:
    return int(note_el.findtext("staff") or 1)


def without_added_fingering(root: ET.Element) -> ET.Element:
    """Saca lo que agregó la digitación (los <technical id="sug-…"> y los <notations> que quedan vacíos)."""
    root = copy.deepcopy(root)
    for note in root.iter("note"):
        for notations in note.findall("notations"):
            for technical in notations.findall("technical"):
                if (technical.get("id") or "").startswith("sug-"):
                    notations.remove(technical)
            if len(notations) == 0:
                note.remove(notations)
    return root


@pytest.fixture(scope="module")
def oda_xml() -> str:
    return ODA.read_text(encoding="utf-8")


def test_oda_las_dos_manos(oda_xml):
    out, added, missing = add_fingering(oda_xml, "both")
    assert (added, missing) == (39, 0)
    root = ET.fromstring(out.encode("utf-8"))
    notes = [n for n in root.iter("note") if plays(n)]
    assert all(len(fingers(n)) == 1 and fingers(n)[0].text in "12345" for n in notes)
    assert "".join(fingers(n)[0].text for n in notes) == ODA_PIANOPLAYER
    # Derecha arriba, izquierda abajo.
    assert {fingers(n)[0].get("placement") for n in notes if staff(n) == 1} == {"above"}
    assert {fingers(n)[0].get("placement") for n in notes if staff(n) == 2} == {"below"}


def test_cada_dedo_sugerido_va_marcado_con_id_propio():
    # Un dedo escrito a mano con placement (como los de MuseScore) y un id que ya existe en el documento.
    notes = (
        _n("C", after='<notations><technical><fingering placement="above">3</fingering></technical></notations>')
        + _n("D", after='<notations id="sug-1"><tied type="start"/></notations><tie type="start"/>')
        + _n("E")
        + _n("F")
    )
    out, added, _ = add_fingering(_single_staff(notes))
    assert added == 3
    root = ET.fromstring(out.encode("utf-8"))
    c, d, e, f = root.iter("note")
    # El escrito a mano queda sin marca (y no se le agrega otro).
    assert [t.get("id") for t in c.iter("technical")] == [None]
    ids = [t.get("id") for n in (d, e, f) for t in n.iter("technical")]
    assert all(i.startswith("sug-") for i in ids) and len(set(ids)) == 3 and "sug-1" not in ids
    # Cada uno en su propio <technical> con un solo <fingering>.
    assert all(len(list(t)) == 1 and t[0].tag == "fingering" for n in (d, e, f) for t in n.iter("technical"))


def test_oda_no_cambia_nada_mas(oda_xml):
    out, _, _ = add_fingering(oda_xml, "both")
    # El encabezado (<?xml ?> y <!DOCTYPE>) queda igual, letra por letra.
    head = oda_xml[: oda_xml.index("<score-partwise")]
    assert out.startswith(head) and "<!DOCTYPE score-partwise" in out
    original = ET.fromstring(oda_xml.encode("utf-8"))
    cleaned = without_added_fingering(ET.fromstring(out.encode("utf-8")))
    assert ET.tostring(cleaned) == ET.tostring(original)


@pytest.mark.parametrize("hand,staff_no", [("right", 1), ("left", 2)])
def test_una_sola_mano(oda_xml, hand, staff_no):
    out, added, _ = add_fingering(oda_xml, hand)
    root = ET.fromstring(out.encode("utf-8"))
    for n in root.iter("note"):
        if staff(n) == staff_no and plays(n):
            assert len(fingers(n)) == 1
        else:
            assert fingers(n) == []
    assert added == (30 if hand == "right" else 9)


def test_acordes_dedos_distintos_y_en_orden():
    xml = piano_xml([(whole("C4", "E4", "G4"), whole("C3", "E3", "G3"))] * 2)
    out, added, missing = add_fingering(xml)
    assert missing == 0 and added == 12
    root = ET.fromstring(out.encode("utf-8"))
    by_staff: dict[int, list[list[int]]] = {1: [], 2: []}
    current: list[tuple[int, int]] = []
    for n in root.iter("note"):
        if n.find("chord") is None and current:
            by_staff[current[0][0]].append([f for _, f in current])
            current = []
        current.append((staff(n), int(fingers(n)[0].text)))
    by_staff[current[0][0]].append([f for _, f in current])
    for chord in by_staff[1]:  # derecha, de abajo hacia arriba: dedos que suben (1-3-5)
        assert len(set(chord)) == 3 and chord == sorted(chord)
    for chord in by_staff[2]:  # izquierda, de abajo hacia arriba: dedos que bajan (5-3-1)
        assert len(set(chord)) == 3 and chord == sorted(chord, reverse=True)


def _single_staff(notes_xml: str, clef: str = "G", extra_before_root: str = "") -> str:
    line = "2" if clef == "G" else "4"
    return (
        f'<?xml version="1.0" encoding="UTF-8"?>{extra_before_root}<score-partwise version="4.0"><part-list>'
        '<score-part id="P1"><part-name>P</part-name></score-part></part-list><part id="P1"><measure number="1">'
        f"<attributes><divisions>1</divisions><clef><sign>{clef}</sign><line>{line}</line></clef></attributes>"
        f"{notes_xml}</measure></part></score-partwise>"
    )


def _n(step: str, octave: int = 4, dur: int = 1, inner: str = "", after: str = "") -> str:
    return f"<note>{inner}<pitch><step>{step}</step><octave>{octave}</octave></pitch><duration>{dur}</duration>{after}</note>"


def test_respeta_dedos_escritos_ligaduras_adornos_letra_y_comentarios():
    notes = (
        _n("C", after="<notations><technical><fingering>3</fingering></technical></notations>")  # escrito: queda
        + _n("D", after='<tie type="start"/><notations><tied type="start"/></notations>')
        + _n("D", after='<tie type="stop"/>')  # continúa la ligadura: no lleva dedo
        + "<!-- un comentario -->"
        + '<note><grace/><pitch><step>F</step><octave>4</octave></pitch><type>eighth</type></note>'  # adorno
        + _n("E", after="<lyric><text>la</text></lyric>")
    )
    xml = _single_staff(notes, extra_before_root="<!-- antes -->")
    out, added, missing = add_fingering(xml)
    assert "<!-- antes -->" in out and "<!-- un comentario -->" in out
    root = ET.fromstring(out.encode("utf-8"))
    c, d1, d2, grace, e = root.iter("note")
    assert [f.text for f in fingers(c)] == ["3"]  # no se duplica ni se cambia
    assert fingers(c)[0].get("placement") is None
    assert len(fingers(d1)) == 1
    assert len(d1.findall("notations")) == 1 and d1.find("notations/tied") is not None  # dentro del que ya estaba
    assert d1.find("notations/technical").get("id", "").startswith("sug-")
    assert fingers(d2) == [] and fingers(grace) == []
    children = [child.tag for child in e]
    assert children.index("notations") < children.index("lyric")  # orden del esquema de MusicXML
    assert (added, missing) == (2, 0)


def test_parte_de_un_pentagrama_en_clave_de_fa_es_izquierda():
    xml = _single_staff(_n("C", 3) + _n("E", 3) + _n("G", 3), clef="F")
    out, added, _ = add_fingering(xml, "left")
    assert added == 3
    root = ET.fromstring(out.encode("utf-8"))
    assert {f.get("placement") for n in root.iter("note") for f in fingers(n)} == {"below"}
    with pytest.raises(AnalysisError) as exc:
        add_fingering(xml, "right")
    assert str(exc.value) == "La partitura no tiene notas para la mano derecha."


def test_una_sola_nota():
    out, added, missing = add_fingering(_single_staff(_n("C")))
    assert (added, missing) == (1, 0)


def test_melodia_larga_con_dos_voces():
    rh = quarters("C5", "D5", "E5", "F5")
    xml = piano_xml([(rh, quarters("C3", "G3", "E3", "G3"))] * 16)
    out, added, missing = add_fingering(xml)
    assert added + missing == 128 and missing == 0


# --------------------------------------------------------------------------- errores


@pytest.mark.parametrize(
    "texto,hands,mensaje",
    [
        ("<score-partwise/>", "las dos", "Elegí la mano"),
        ("hola", "both", "No pude leer la partitura"),
        ("<score-timewise version=\"4.0\"/>", "both", UNSUPPORTED),
        (_single_staff("<note><rest/><duration>4</duration></note>"), "both", "La partitura no tiene notas."),
    ],
)
def test_errores_en_espanol(texto, hands, mensaje):
    with pytest.raises(AnalysisError) as exc:
        add_fingering(texto, hands)
    assert str(exc.value).startswith(mensaje)


def test_tope_de_tamano():
    with pytest.raises(MusicXmlTooLarge):
        add_fingering("<score-partwise>" + " " * MAX_MUSICXML_BYTES + "</score-partwise>")


# --------------------------------------------------------------------------- API


def test_api_digitacion(oda_xml):
    client = TestClient(app)
    res = client.post("/api/fingering", json={"musicxml": oda_xml, "hands": "right"})
    assert res.status_code == 200
    assert res.headers["content-type"].startswith("application/vnd.recordare.musicxml+xml")
    assert res.headers["x-fingering-added"] == "30" and res.headers["x-fingering-missing"] == "0"
    assert len(re.findall(r"<fingering", res.text)) == 30
    # Sin "hands": las dos.
    res = client.post("/api/fingering", json={"musicxml": oda_xml})
    assert res.headers["x-fingering-added"] == "39"


def test_api_errores():
    client = TestClient(app)
    res = client.post("/api/fingering", json={"musicxml": "hola"})
    assert res.status_code == 400 and res.json()["detail"].startswith("No pude leer la partitura")
    res = client.post("/api/fingering", json={"musicxml": "<score-partwise/>", "hands": "pies"})
    assert res.status_code == 400 and res.json()["detail"].startswith("Elegí la mano")
    res = client.post("/api/fingering", json={})
    assert res.status_code == 400 and res.json()["detail"] == "Falta la partitura o la solicitud está mal armada."
    res = client.post("/api/fingering", json={"musicxml": "<score-partwise>" + " " * (MAX_MUSICXML_BYTES + 10)})
    assert res.status_code == 413
