"""Análisis musical (E5-01): con la Oda del frontend (dominio público) y MusicXML armados en la prueba."""

from __future__ import annotations

import re
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from music21 import pitch

from app.analysis import MAX_MUSICXML_BYTES, AnalysisError, MusicXmlTooLarge, analyze_musicxml, name_es
from app.main import app

ODA = Path(__file__).resolve().parents[2] / "frontend" / "public" / "samples" / "oda-a-la-alegria.musicxml"

DIVISIONS = 4  # semicorchea = 1


def _note_xml(name: str, dur: float, voice: int, staff: int, chord: bool = False) -> str:
    if name == "r":
        body = "<rest/>"
    else:
        m = re.fullmatch(r"([A-G])(#|b)?(\d)", name)
        assert m, name
        alter = {"#": "<alter>1</alter>", "b": "<alter>-1</alter>"}.get(m.group(2) or "", "")
        body = f"<pitch><step>{m.group(1)}</step>{alter}<octave>{m.group(3)}</octave></pitch>"
    return (
        f"<note>{'<chord/>' if chord else ''}{body}<duration>{int(dur * DIVISIONS)}</duration>"
        f"<voice>{voice}</voice><staff>{staff}</staff></note>"
    )


def _staff_xml(events: list[tuple[list[str] | str, float]], voice: int, staff: int) -> str:
    out = []
    for pitches, dur in events:
        names = [pitches] if isinstance(pitches, str) else pitches
        for i, n in enumerate(names):
            out.append(_note_xml(n, dur, voice, staff, chord=i > 0))
    return "".join(out)


def piano_xml(measures, fifths: int = 0, time: str | None = "4/4", bpm: int | None = None,
              key_changes: dict[int, int] | None = None) -> str:
    """MusicXML de piano (2 pentagramas). `measures`: lista de (mano derecha, mano izquierda), cada una una lista de
    (alturas o "r", duración en negras). `key_changes`: {compás desde 1: armadura}."""
    key_changes = key_changes or {}
    parts = []
    for i, (rh, lh) in enumerate(measures, start=1):
        attrs = ""
        if i == 1:
            time_xml = ""
            if time:
                beats, beat_type = time.split("/")
                time_xml = f"<time><beats>{beats}</beats><beat-type>{beat_type}</beat-type></time>"
            attrs = (
                f"<attributes><divisions>{DIVISIONS}</divisions><key><fifths>{fifths}</fifths></key>{time_xml}"
                "<staves>2</staves><clef number=\"1\"><sign>G</sign><line>2</line></clef>"
                "<clef number=\"2\"><sign>F</sign><line>4</line></clef></attributes>"
            )
        elif i in key_changes:
            attrs = f"<attributes><key><fifths>{key_changes[i]}</fifths></key></attributes>"
        tempo = ""
        if i == 1 and bpm:
            tempo = (
                "<direction><direction-type><metronome><beat-unit>quarter</beat-unit>"
                f"<per-minute>{bpm}</per-minute></metronome></direction-type><sound tempo=\"{bpm}\"/></direction>"
            )
        rh_len = sum(d for _, d in rh)
        parts.append(
            f'<measure number="{i}">{attrs}{tempo}{_staff_xml(rh, 1, 1)}'
            f"<backup><duration>{int(rh_len * DIVISIONS)}</duration></backup>{_staff_xml(lh, 2, 2)}</measure>"
        )
    return (
        '<?xml version="1.0" encoding="UTF-8"?><score-partwise version="4.0"><part-list>'
        '<score-part id="P1"><part-name>Piano</part-name></score-part></part-list>'
        f'<part id="P1">{"".join(parts)}</part></score-partwise>'
    )


def whole(*pitches: str) -> list:
    return [(list(pitches), 4)]


def quarters(*names: str) -> list:
    return [(n, 1) for n in names]


# --------------------------------------------------------------------------- la Oda (ejemplo del frontend)


@pytest.fixture(scope="module")
def oda() -> dict:
    return analyze_musicxml(ODA.read_text(encoding="utf-8"))


def test_oda_datos_generales(oda):
    assert oda["key"]["name_es"] == "Do mayor"
    assert oda["key"]["tonic"] == "C" and oda["key"]["mode"] == "major" and oda["key"]["fifths"] == 0
    assert oda["key_changes"] == []
    assert oda["time_signature"] == "4/4"
    assert oda["time_changes"] == []
    assert oda["tempo_bpm"] == 100
    assert oda["measures"] == 8


def test_oda_rango_por_mano(oda):
    assert oda["hands"]["right"] == {"lowest": {"name_es": "Do4", "midi": 60}, "highest": {"name_es": "Sol4", "midi": 67}}
    assert oda["hands"]["left"] == {"lowest": {"name_es": "Sol2", "midi": 43}, "highest": {"name_es": "Do3", "midi": 48}}


def test_oda_acordes(oda):
    by_measure = {}
    for c in oda["chords"]:
        by_measure.setdefault(c["measure"], []).append(c)
    first = by_measure[1][0]
    assert first == {"measure": 1, "beat": 1.0, "duration": 4.0, "symbol": "C", "name_es": "Do", "roman": "I",
                     "notes": ["Do", "Mi", "Sol"], "uncertain": False}
    assert [c["roman"] for c in by_measure[2]] == ["V"]
    assert by_measure[2][0]["uncertain"]  # sin la tercera (Si) no se sabe: queda marcado
    # Compás 8: Sol en el bajo y después Do (V - I), cada uno en su mitad.
    assert [(c["beat"], c["symbol"], c["roman"]) for c in by_measure[8]] == [(1.0, "G", "V"), (3.0, "C", "I")]


def test_oda_cadencias_y_secciones(oda):
    assert [(c["measure"], c["type"]) for c in oda["cadences"]] == [(4, "semicadencia"), (8, "auténtica")]
    assert [(s["start"], s["end"], s["label"], s["kind"], s["repeats_of"]) for s in oda["sections"]] == [
        (1, 4, "A", "nueva", None),
        (5, 8, "A'", "variación", 1),
    ]


def test_oda_dificultad(oda):
    d = oda["difficulty"]
    assert d["score"] <= 2 and d["level"] == "fácil"
    assert d["reasons"] and all(isinstance(r, str) for r in d["reasons"])
    assert d["details"]["tempo_assumed"] is False


# --------------------------------------------------------------------------- MusicXML armados en la prueba


def test_menor_con_dominante_y_cadencia_autentica():
    # La menor: Am | Dm | E7 | Am (armadura sin alteraciones, con Sol♯ en el E7).
    xml = piano_xml([
        (quarters("A4", "C5", "E5", "C5"), whole("A2", "A3")),
        (quarters("D5", "F5", "A4", "F5"), whole("D3", "D4")),
        (quarters("G#4", "B4", "D5", "B4"), whole("E3", "E2")),
        ([("A4", 4)], whole("A2", "A3")),
    ], bpm=80)
    r = analyze_musicxml(xml)
    assert r["key"]["name_es"] == "La menor"
    assert [c["symbol"] for c in r["chords"]] == ["Am", "Dm", "E7", "Am"]
    assert [c["roman"] for c in r["chords"]] == ["i", "iv", "V7", "i"]
    assert r["chords"][2]["notes"] == ["Mi", "Sol♯", "Si", "Re"]
    assert r["cadences"][-1]["type"] == "auténtica"
    assert r["cadences"][-1]["chords"] == ["V7", "i"]


def test_septima_de_dominante_y_semicadencia():
    xml = piano_xml([
        (quarters("E4", "G4", "C5", "G4"), whole("C3")),
        (quarters("F4", "A4", "C5", "A4"), whole("F2")),
        (quarters("B4", "D5", "F5", "D5"), whole("G2")),
        (quarters("B4", "D5", "G5", "D5"), whole("G2")),
    ])
    r = analyze_musicxml(xml)
    assert [c["roman"] for c in r["chords"]] == ["I", "IV", "V7", "V"]
    assert r["chords"][2]["symbol"] == "G7" and r["chords"][2]["name_es"] == "Sol7"
    assert r["cadences"] and r["cadences"][-1]["type"] == "semicadencia"


def test_sin_tercera_queda_dudoso():
    r = analyze_musicxml(piano_xml([(whole("C5", "G5"), whole("C3"))]))
    assert r["chords"][0]["symbol"] == "C"
    assert r["chords"][0]["uncertain"] is True


def test_bajo_distinto_de_la_fundamental():
    r = analyze_musicxml(piano_xml([(whole("C5", "G5"), whole("E3"))]))
    assert r["chords"][0]["symbol"] == "C/E" and r["chords"][0]["name_es"] == "Do/Mi"


def test_cambio_de_armadura():
    do = (quarters("C5", "E5", "G5", "E5"), whole("C3"))
    sol = (quarters("G4", "B4", "D5", "B4"), whole("G2"))
    re_ = (quarters("D5", "F#5", "A5", "F#5"), whole("D3"))
    la = (quarters("A4", "C#5", "E5", "C#5"), whole("A2"))
    xml = piano_xml([do, sol, do, do, re_, la, re_, re_], key_changes={5: 2})
    r = analyze_musicxml(xml)
    assert r["key"]["name_es"] == "Do mayor"
    assert r["key_changes"] == [
        {"measure": 5, "tonic": "D", "tonic_es": "Re", "mode": "major", "name_es": "Re mayor", "fifths": 2}
    ]
    # Los grados usan la tonalidad vigente: en Re mayor, La es V.
    assert next(c for c in r["chords"] if c["measure"] == 6)["roman"] == "V"


def test_secciones_repetidas_y_transportadas():
    a = [
        (quarters("C5", "D5", "E5", "C5"), whole("C3")),
        (quarters("E5", "F5", "G5", "G5"), whole("G2")),
        (quarters("G5", "A5", "G5", "F5"), whole("F2")),
        ([("E5", 4)], whole("C3")),
    ]
    b = [(quarters("A4", "A4", "A4", "A4"), whole("D3"))] * 4
    up2 = [([(_up(n, 2), d) for n, d in rh], [([_up(p, 2) for p in ps], d) for ps, d in lh]) for rh, lh in a]
    r = analyze_musicxml(piano_xml(a + b + a + up2))
    got = [(s["start"], s["end"], s["label"], s["kind"], s["repeats_of"], s["transposed"]) for s in r["sections"]]
    assert got == [
        (1, 4, "A", "nueva", None, 0),
        (5, 8, "B", "nueva", None, 0),
        (9, 12, "A", "repetición", 1, 0),
        (13, 16, "A", "repetición", 1, 2),
    ]


def _up(name: str, semitones: int) -> str:
    p = pitch.Pitch(name.replace("b", "-")).transpose(semitones)
    return p.nameWithOctave.replace("-", "b")


def test_dificultad_sube_con_notas_rapidas_y_acordes():
    rapido = [
        ([("C5", 0.25), ("E5", 0.25), ("G5", 0.25), ("C6", 0.25)] * 4,
         [(["C2", "G2", "E3"], 0.5), (["C4", "E4", "G4"], 0.5)] * 4)
    ] * 4
    facil = analyze_musicxml(piano_xml([(whole("C5"), whole("C3"))] * 4, bpm=60))
    dificil = analyze_musicxml(piano_xml(rapido, bpm=160))
    assert facil["difficulty"]["score"] == 1
    assert dificil["difficulty"]["score"] >= 5
    assert dificil["difficulty"]["score"] > facil["difficulty"]["score"]
    assert any("por segundo" in r for r in dificil["difficulty"]["reasons"])


def test_sin_tempo_usa_el_del_reproductor():
    r = analyze_musicxml(piano_xml([(whole("C5"), whole("C3"))]))
    assert r["tempo_bpm"] is None
    assert r["difficulty"]["details"]["tempo_assumed"] is True


def test_sin_compas_escrito():
    r = analyze_musicxml(piano_xml([(whole("C5", "E5"), whole("C3"))], time=None))
    assert r["time_signature"] is None
    assert r["chords"][0]["symbol"] == "C"


def test_manos_con_partes_de_un_pentagrama():
    xml = (
        '<?xml version="1.0" encoding="UTF-8"?><score-partwise version="4.0"><part-list>'
        '<score-part id="P1"><part-name>Arriba</part-name></score-part>'
        '<score-part id="P2"><part-name>Abajo</part-name></score-part></part-list>'
        '<part id="P1"><measure number="1"><attributes><divisions>1</divisions><clef><sign>G</sign><line>2</line>'
        "</clef></attributes><note><pitch><step>E</step><octave>5</octave></pitch><duration>4</duration></note>"
        "</measure></part>"
        '<part id="P2"><measure number="1"><attributes><divisions>1</divisions><clef><sign>F</sign><line>4</line>'
        "</clef></attributes><note><pitch><step>C</step><octave>3</octave></pitch><duration>4</duration></note>"
        "</measure></part></score-partwise>"
    )
    r = analyze_musicxml(xml)
    assert r["hands"]["right"]["lowest"]["name_es"] == "Mi5"
    assert r["hands"]["left"]["lowest"]["name_es"] == "Do3"


def test_nombres_en_espanol():
    assert name_es(pitch.Pitch("F#4"), octave=True) == "Fa♯4"
    assert name_es(pitch.Pitch("B-3")) == "Si♭"
    assert name_es(pitch.Pitch("C4"), octave=True) == "Do4"


# --------------------------------------------------------------------------- errores


@pytest.mark.parametrize(
    "texto",
    ["", "   ", "hola, no soy una partitura", "<html><body>hola</body></html>", "<score-partwise><part>"],
)
def test_errores_en_espanol(texto):
    with pytest.raises(AnalysisError) as exc:
        analyze_musicxml(texto)
    msg = str(exc.value)
    assert msg and "Traceback" not in msg and ("partitura" in msg)


def test_rechaza_entidades_xml():
    xml = '<?xml version="1.0"?><!DOCTYPE x [<!ENTITY a "aaaa">]><score-partwise>&a;</score-partwise>'
    with pytest.raises(AnalysisError):
        analyze_musicxml(xml)


def test_rechaza_partitura_sin_notas():
    with pytest.raises(AnalysisError) as exc:
        analyze_musicxml(piano_xml([([("r", 4)], [("r", 4)])]))
    assert "notas" in str(exc.value)


def test_tope_de_tamano():
    big = "<score-partwise>" + " " * MAX_MUSICXML_BYTES + "</score-partwise>"
    with pytest.raises(MusicXmlTooLarge) as exc:
        analyze_musicxml(big)
    assert "2 MB" in str(exc.value)


# --------------------------------------------------------------------------- API


def test_api_analisis_de_la_oda():
    client = TestClient(app)
    res = client.post("/api/analysis", json={"musicxml": ODA.read_text(encoding="utf-8")})
    assert res.status_code == 200
    body = res.json()
    assert body["key"]["name_es"] == "Do mayor"
    assert set(body) == {"key", "key_changes", "time_signature", "time_changes", "tempo_bpm", "measures", "hands",
                         "chords", "cadences", "sections", "difficulty"}


def test_api_xml_invalido_es_400():
    client = TestClient(app)
    res = client.post("/api/analysis", json={"musicxml": "esto no es xml"})
    assert res.status_code == 400
    assert res.json()["detail"].startswith("No pude leer la partitura")


def test_api_falta_el_campo():
    client = TestClient(app)
    res = client.post("/api/analysis", json={})
    assert res.status_code == 400
    assert res.json()["detail"] == "Falta la partitura o la solicitud está mal armada."


def test_api_demasiado_grande():
    client = TestClient(app)
    # Pasa los 2 MB de partitura pero no el tope del cuerpo (3 MB): lo frena la ruta.
    res = client.post("/api/analysis", json={"musicxml": "<score-partwise>" + " " * (MAX_MUSICXML_BYTES + 10)})
    assert res.status_code == 413
    assert "2 MB" in res.json()["detail"]
    # Más de 3 MB: lo corta el middleware antes de leer todo.
    res = client.post("/api/analysis", json={"musicxml": " " * (4 * 1024 * 1024)})
    assert res.status_code == 413
    assert "2 MB" in res.json()["detail"]
