from __future__ import annotations

import time
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from music21 import chord, clef, converter, harmony, key, meter, note, stream, tempo
from music21 import duration as m21duration
from music21.musicxml.m21ToXml import GeneralObjectExporter

from app.analysis import AnalysisError, load_piece
from app.catalog import get_catalog
from app.main import app
from app.simplify import SimplifyError, simplify_musicxml

ODA = Path(__file__).resolve().parents[2] / "frontend" / "public" / "samples" / "oda-a-la-alegria.musicxml"
CATALOG = ["scarlatti-k32", "satie-gnossienne-1", "debussy-la-fille-aux-cheveux-de-lin", "chopin-nocturno-op9-2"]


# --------------------------------------------------------------------------- ayudas

def build(rh, lh, ts="4/4", fifths=0, mode=None, pickup=None) -> str:
    """MusicXML armado a mano: `rh` y `lh` son listas de compases (cada uno, una lista de notas/silencios o de voces)."""
    score = stream.Score()
    for staff, measures in (("rh", rh), ("lh", lh)):
        p = stream.Part()
        for i, content in enumerate(measures):
            m = stream.Measure(number=i + 1 - (1 if pickup else 0))
            if i == 0:
                m.append(clef.TrebleClef() if staff == "rh" else clef.BassClef())
                m.append(key.KeySignature(fifths) if mode is None else key.KeySignature(fifths).asKey(mode))
                m.append(meter.TimeSignature(ts))
                if staff == "rh":
                    m.append(tempo.MetronomeMark(number=90))
            if content and isinstance(content[0], list):  # voces
                for voice in content:
                    v = stream.Voice()
                    for n in voice:
                        v.append(n)
                    m.insert(0, v)
            else:
                for n in content:
                    m.append(n)
            if pickup and i == 0:
                m.paddingLeft = float(meter.TimeSignature(ts).barDuration.quarterLength) - pickup
            p.append(m)
        score.insert(0, p)
    return GeneralObjectExporter(score).parse().decode("utf-8")


def N(name, ql=1.0):
    return note.Note(name, quarterLength=ql)


def C(names, ql=1.0):
    return chord.Chord(names, quarterLength=ql)


def R(ql=1.0):
    return note.Rest(quarterLength=ql)


def parts_of(xml: str):
    return list(converter.parseData(xml, format="musicxml").parts)


def measures_of(part):
    return list(part.getElementsByClass(stream.Measure))


def check_same_shape(src: str, out: str, level: int) -> None:
    """Mismo número de compases, compases completos y mismo compás; sin acordes (nivel 1 o más)."""
    ps, po = parts_of(src), parts_of(out)
    assert len(ps) == len(po)
    for a, b in zip(ps, po):
        ma, mb = measures_of(a), measures_of(b)
        assert len(ma) == len(mb)
        ts = ma[0].getElementsByClass(meter.TimeSignature).first()
        assert mb[0].getElementsByClass(meter.TimeSignature).first().ratioString == ts.ratioString
        for i, (x, y) in enumerate(zip(ma, mb)):
            assert abs(float(y.highestTime) - float(x.highestTime)) < 1e-6 or (
                0 < i < len(ma) - 1 and abs(float(y.highestTime) - float(ts.barDuration.quarterLength)) < 1e-6
            ), f"compás {i + 1} no cierra"
        notes = [n for n in b.recurse().notes if not isinstance(n, harmony.Harmony)]
        assert not [n for n in notes if isinstance(n, chord.Chord)], "quedaron acordes"
        assert not [n for n in notes if n.duration.isGrace]
        assert not list(b.recurse().getElementsByClass(stream.Voice)), "quedaron voces"
    assert load_piece(out).measures == load_piece(src).measures


def notes_of(part):
    return [n for n in part.recurse().notes if not isinstance(n, harmony.Harmony)]


def tempo_of(xml: str):
    return [m.number for m in converter.parseData(xml, format="musicxml").recurse().getElementsByClass(tempo.MetronomeMark)]


# --------------------------------------------------------------------------- Oda a la alegría

@pytest.mark.parametrize("level", [1, 2, 3])
def test_oda(level):
    src = ODA.read_text(encoding="utf-8")
    out = simplify_musicxml(src, level)
    check_same_shape(src, out, level)
    score = converter.parseData(out, format="musicxml")
    assert "(versión fácil %d)" % level in score.metadata.movementName
    assert "Beethoven" in score.metadata.composer
    assert any(isinstance(x, tempo.MetronomeMark) for x in score.recurse())


def test_oda_nivel_3_solo_negras_y_redondas():
    out = simplify_musicxml(ODA.read_text(encoding="utf-8"), 3)
    right, left = parts_of(out)[:2]
    assert {float(n.quarterLength) for n in notes_of(right)} <= {1.0}
    assert {float(n.quarterLength) for n in notes_of(left)} <= {4.0}
    assert len([n for n in notes_of(left)]) <= len(measures_of(left))


# --------------------------------------------------------------------------- casos armados

def test_acordes_nivel_1_arriba_y_abajo():
    src = build([[C(["C4", "E4", "G4"], 2), C(["D4", "F4", "A4"], 2)]], [[C(["C2", "G2", "E3"], 4)]])
    out = simplify_musicxml(src, 1)
    check_same_shape(src, out, 1)
    right, left = parts_of(out)
    assert [n.pitch.nameWithOctave for n in notes_of(right)] == ["G4", "A4"]
    assert [n.pitch.nameWithOctave for n in notes_of(left)] == ["C2"]


def test_dos_voces_una_sola():
    src = build(
        [[[N("G5", 4)], [N("E4"), N("F4"), N("E4"), N("D4")]]],
        [[[N("C3", 4)], [N("C2", 2), R(2)]]],
    )
    out = simplify_musicxml(src, 1)
    check_same_shape(src, out, 1)
    right, left = parts_of(out)
    assert [n.pitch.nameWithOctave for n in notes_of(right)] == ["G5"]
    assert [n.pitch.nameWithOctave for n in notes_of(left)] == ["C2", "C3"]  # la de abajo; cuando calla, sigue la otra
    assert measures_of(right)[0].highestTime == 4


def test_adornos_fuera():
    grace = note.Note("D5")
    grace.getGrace(inPlace=True)
    src = build([[grace, N("C5", 2), N("E5", 2)]], [[R(4)]])
    out = simplify_musicxml(src, 1)
    check_same_shape(src, out, 1)
    assert [n.pitch.nameWithOctave for n in notes_of(parts_of(out)[0])] == ["C5", "E5"]


def test_nivel_2_izquierda_fundamental_en_tiempos_fuertes():
    rh = [[N("E5"), N("D5"), N("C5"), N("G4")]] * 2
    lh = [[C(["C3", "E3", "G3"], 1), C(["C3", "E3", "G3"], 1), C(["G2", "B2", "D3"], 1), C(["G2", "B2", "D3"], 1)]] * 2
    out = simplify_musicxml(build(rh, lh), 2)
    left = parts_of(out)[1]
    got = [(n.pitch.name, float(n.quarterLength)) for n in notes_of(left)]
    assert got == [("C", 2.0), ("G", 2.0)] * 2


def test_nivel_2_compas_de_3_una_blanca_con_puntillo():
    rh = [[N("C5", 3)]] * 2
    lh = [[C(["F2", "A2", "C3"], 3)]] * 2
    out = simplify_musicxml(build(rh, lh, ts="3/4", fifths=-1), 2)
    assert [(n.pitch.name, float(n.quarterLength)) for n in notes_of(parts_of(out)[1])] == [("F", 3.0)] * 2


def test_nivel_2_sin_tresillos_ni_figuras_cortas():
    trip = [N("E5", 1 / 3), N("D5", 1 / 3), N("C5", 1 / 3)]
    rh = [[N("G4"), *trip, N("A4", 0.25), N("B4", 0.25), N("C5", 0.5), N("D5")]]
    src = build(rh * 2, [[R(4)]] * 2)
    out = simplify_musicxml(src, 2)
    check_same_shape(src, out, 2)
    right = parts_of(out)[0]
    for n in notes_of(right):
        assert float(n.quarterLength) >= 0.5
        assert not n.duration.tuplets
        assert (float(n.quarterLength) * 2) % 1 == 0
    first = [n.pitch.name for n in notes_of(right)][:3]
    assert first[:2] == ["G", "E"]  # se queda la nota que cae en el tiempo fuerte


def test_nivel_3_negras_y_bajo_por_compas():
    rh = [[N("E5", 0.5), N("F5", 0.5), N("G5", 2), N("A5", 1)], [N("C5", 4)]]
    lh = [[C(["G3", "B3", "D4"], 4)], [C(["C3", "E3", "G3"], 4)]]
    src = build(rh, lh)
    out = simplify_musicxml(src, 3)
    check_same_shape(src, out, 3)
    right, left = parts_of(out)
    assert [float(n.quarterLength) for n in notes_of(right)] == [1.0] * 8
    assert [n.pitch.nameWithOctave for n in notes_of(right)][:4] == ["E5", "G5", "G5", "A5"]
    low = [n.pitch.ps for n in notes_of(left)]
    assert len(low) == 2 and all(36 <= x <= 60 for x in low)
    assert [n.pitch.name for n in notes_of(left)] == ["G", "C"]


def test_anacrusa_se_conserva():
    rh = [[N("D5")], [N("G5"), N("F5"), N("E5")], [N("D5", 3)]]
    lh = [[R(1)], [N("G2", 3)], [N("G2", 3)]]
    src = build(rh, lh, ts="3/4", fifths=1, pickup=1)
    for level in (1, 2, 3):
        out = simplify_musicxml(src, level)
        check_same_shape(src, out, level)
        assert measures_of(parts_of(out)[0])[0].highestTime == 1


def test_menor_y_transposicion():
    # Do sostenido menor (4 sostenidos) -> Re menor (1 bemol)
    rh = [[N("C#5"), N("D#5"), N("E5"), N("G#5")], [N("C#5", 4)]]
    lh = [[C(["C#3", "G#3", "E4"], 4)], [C(["C#3", "G#3", "E4"], 4)]]
    src = build(rh, lh, fifths=4, mode="minor")
    out = simplify_musicxml(src, 2, transpose=True)
    check_same_shape(src, out, 2)
    k = converter.parseData(out, format="musicxml").recurse().getElementsByClass(key.KeySignature).first()
    assert k.sharps == -1
    assert [n.pitch.name for n in notes_of(parts_of(out)[0])][:2] == ["D", "E"]
    assert [n.pitch.name for n in notes_of(parts_of(out)[1])] == ["D"] * 4


def test_mayor_a_tonalidad_facil():
    rh = [[N("A4"), N("B4"), N("C#5"), N("E5")]] * 2
    lh = [[N("A2", 4)]] * 2
    src = build(rh, lh, fifths=3)  # La mayor -> Sol mayor (2 tonos abajo)
    out = simplify_musicxml(src, 1, transpose=True)
    k = converter.parseData(out, format="musicxml").recurse().getElementsByClass(key.KeySignature).first()
    assert k.sharps == 1
    assert [n.pitch.nameWithOctave for n in notes_of(parts_of(out)[0])][:3] == ["G4", "A4", "B4"]
    no = simplify_musicxml(src, 1, transpose=False)
    assert converter.parseData(no, format="musicxml").recurse().getElementsByClass(key.KeySignature).first().sharps == 3


def test_ligadura_entre_compases_se_conserva():
    a, b = N("C5", 4), N("C5", 4)
    a.tie, b.tie = __import__("music21").tie.Tie("start"), __import__("music21").tie.Tie("stop")
    src = build([[a], [b]], [[R(4)], [R(4)]])
    out = simplify_musicxml(src, 1)
    ns = notes_of(parts_of(out)[0])
    assert ns[0].tie is not None and ns[0].tie.type == "start" and ns[1].tie.type == "stop"


# --------------------------------------------------------------------------- entradas malas

def test_entradas_malas():
    ok = ODA.read_text(encoding="utf-8")
    with pytest.raises(SimplifyError):
        simplify_musicxml(ok, 4)
    with pytest.raises(AnalysisError):
        simplify_musicxml("", 1)
    with pytest.raises(AnalysisError):
        simplify_musicxml("no es xml", 1)
    with pytest.raises(AnalysisError):
        simplify_musicxml(ok.replace("<score-partwise", '<!DOCTYPE x [<!ENTITY a "b">]><score-partwise', 1), 1)
    with pytest.raises(AnalysisError):
        simplify_musicxml("x" * (2 * 1024 * 1024 + 1), 1)


# --------------------------------------------------------------------------- piezas del catálogo

@pytest.mark.parametrize("piece_id", CATALOG)
@pytest.mark.parametrize("level", [1, 2, 3])
def test_catalogo(piece_id, level):
    src = get_catalog().read(piece_id).decode("utf-8")
    t = time.perf_counter()
    out = simplify_musicxml(src, level, transpose=(level == 2))
    secs = time.perf_counter() - t
    print(f"{piece_id} nivel {level}: {secs:.1f} s")
    check_same_shape(src, out, level)
    right, left = parts_of(out)[:2]
    if level == 2:
        assert all(float(n.quarterLength) >= 0.5 and not n.duration.tuplets for n in notes_of(right))
    if level == 3:
        assert {float(n.quarterLength) for n in notes_of(right)} <= {1.0, 0.5}  # 0.5 solo en compases de corchea
    # el tempo se conserva (solo se pierden los de un compás de más que se corta, como en el Chopin)
    assert tempo_of(out) and tempo_of(out) == tempo_of(src)[: len(tempo_of(out))]


# --------------------------------------------------------------------------- API

client = TestClient(app)


def test_api_simplify():
    r = client.post("/api/simplify", json={"musicxml": ODA.read_text(encoding="utf-8"), "level": 2, "transpose": False})
    assert r.status_code == 200
    assert "versión fácil 2" in r.json()["musicxml"]


def test_api_errores_en_espanol():
    ok = ODA.read_text(encoding="utf-8")
    r = client.post("/api/simplify", json={"musicxml": ok, "level": 9})
    assert r.status_code == 400
    for bad in (True, 2.0, "2", 0):
        assert client.post("/api/simplify", json={"musicxml": ok, "level": bad}).status_code == 400
    assert client.post("/api/simplify", json={"musicxml": ok, "level": 1, "transpose": "true"}).status_code == 400
    r = client.post("/api/simplify", json={"musicxml": "<hola/>", "level": 1})
    assert r.status_code == 400 and "MusicXML" in r.json()["detail"]
    r = client.post("/api/simplify", json={"level": 1})
    assert r.status_code == 400
    r = client.post("/api/simplify", json={"musicxml": "x" * (2 * 1024 * 1024 + 1), "level": 1})
    assert r.status_code == 413


@pytest.mark.parametrize("level", [1, 2, 3])
def test_pachelbel_armadura_mal_declarada(level):
    src = get_catalog().read("pachelbel-canon-en-re").decode("utf-8")  # declara Do (0) pero está en Re
    out = simplify_musicxml(src, level, transpose=True)
    sigs = {k.sharps for k in converter.parseData(out, format="musicxml").recurse().getElementsByClass(key.KeySignature)}
    assert sigs == {0}
    check_same_shape(src, out, level)
