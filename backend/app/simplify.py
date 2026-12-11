"""Versión fácil de una partitura (E7-01), con music21 y el análisis de E5-01.

`simplify_musicxml(texto, nivel, transponer)` devuelve otro MusicXML con el mismo compás, tempo y número de compases
(formato y reglas de cada nivel en docs/omr.md, "Simplificar (E7-01)"). Mano derecha = pentagrama de arriba,
izquierda = el de abajo (la misma regla que el análisis).

Cada pentagrama se reconstruye compás por compás: se arma una sola línea (voz) con la nota de arriba (derecha) o la
de abajo (izquierda), se retoca según el nivel y se escribe de nuevo, rellenando con silencios para que cierre.
"""

from __future__ import annotations

import copy
import logging
import re
from collections import Counter
from dataclasses import dataclass
from fractions import Fraction
from math import floor

from music21 import bar
from music21 import chord as m21chord
from music21 import harmony, key, metadata, note, pitch, spanner, stream, tie
from music21 import interval as m21interval
from music21.common import opFrac
from music21.musicxml.m21ToXml import GeneralObjectExporter

from .analysis import AnalysisError, _chords, _hand_of_parts, _keys, load_piece

log = logging.getLogger(__name__)

LEVELS = (1, 2, 3)
EASY_KEYS = {"major": ("C", "G", "F"), "minor": ("A", "E", "D")}
BASS_LOW, BASS_HIGH = 36, 60  # Do2-Do4 (nivel 3)
EIGHTH = Fraction(1, 2)
FAILED = "No pude armar la versión fácil de esta partitura."
SUFFIX = re.compile(r"\s*\(versión fácil \d\)\s*$")


class SimplifyError(AnalysisError):
    """Error para mostrarle al usuario (en español, sin detalles técnicos)."""


@dataclass
class Src:
    """Una nota o acorde del original dentro de un compás (tiempos en negras desde el comienzo del compás)."""

    start: Fraction
    end: Fraction
    pitches: list[pitch.Pitch]
    tie_in: bool
    tie_out: bool


@dataclass
class Item:
    """Una nota o un silencio de la voz nueva."""

    start: Fraction
    end: Fraction
    pitch: pitch.Pitch | None  # None = silencio
    tie_in: bool = False
    tie_out: bool = False


def _frac(x) -> Fraction:
    return Fraction(float(x)).limit_denominator(960)


# --------------------------------------------------------------------------- leer un compás

def _sources(m: stream.Measure, mlen: Fraction) -> list[Src]:
    out = []
    for n in m.recurse().notes:
        if isinstance(n, harmony.Harmony) or n.duration.isGrace or float(n.quarterLength) <= 0:
            continue
        if isinstance(n, note.Note):
            ps = [n.pitch]
        elif isinstance(n, m21chord.Chord):
            ps = list(n.pitches)
        else:
            continue
        if not ps:
            continue
        start = _frac(n.getOffsetInHierarchy(m))
        if start >= mlen:
            continue
        end = min(start + _frac(n.quarterLength), mlen)
        t = n.tie.type if n.tie is not None else None
        out.append(Src(start, end, ps, t in ("stop", "continue"), t in ("start", "continue")))
    return out


def _line(srcs: list[Src], top: bool, mlen: Fraction) -> list[Item]:
    """Una sola voz: en cada momento suena la nota más aguda (`top`) o la más grave de todo lo que suena."""
    cuts = {Fraction(0), mlen}
    for s in srcs:
        cuts |= {s.start, s.end}
    cuts = sorted(c for c in cuts if 0 <= c <= mlen)
    items: list[Item] = []
    last_src: Src | None = None
    for a, b in zip(cuts, cuts[1:]):
        best: tuple[Src, pitch.Pitch] | None = None
        for s in srcs:
            if s.start <= a and s.end >= b:
                p = (max if top else min)(s.pitches, key=lambda x: x.ps)
                if best is None or (p.ps > best[1].ps if top else p.ps < best[1].ps):
                    best = (s, p)
        if best is None:
            if items and items[-1].pitch is None:
                items[-1].end = b
            else:
                items.append(Item(a, b, None))
            last_src = None
        elif best[0] is last_src and items and items[-1].pitch is not None:
            items[-1].end = b
        else:
            s, p = best
            items.append(Item(a, b, p, tie_in=s.tie_in and a == s.start))
            last_src = s
        if best is not None:
            items[-1].tie_out = best[0].tie_out and b == best[0].end
    return items


# --------------------------------------------------------------------------- niveles

def _snap_eighths(items: list[Item], mlen: Fraction) -> list[Item]:
    """Nivel 2, derecha: nada más corto que una corchea y sin tresillos (grilla de corcheas)."""
    kept: list[list] = []  # [comienzo de la celda, fin, nota del tiempo fuerte, tie_out]
    for it in items:
        if it.pitch is None:
            continue
        cell = floor(it.start / EIGHTH) * EIGHTH
        if kept and kept[-1][0] == cell:
            kept[-1][1] = max(kept[-1][1], it.end)
            kept[-1][3] = it.tie_out
        else:
            kept.append([cell, it.end, it, it.tie_out])
    out: list[Item] = []
    pos = Fraction(0)
    for i, (cell, end, it, tie_out) in enumerate(kept):
        if cell >= mlen or cell < pos:
            continue
        limit = kept[i + 1][0] if i + 1 < len(kept) else mlen
        new_end = max(cell + EIGHTH, floor(end / EIGHTH + Fraction(1, 2)) * EIGHTH)
        new_end = min(new_end, limit, mlen)
        if new_end <= cell:
            continue
        if cell > pos:
            out.append(Item(pos, cell, None))
        out.append(Item(cell, new_end, it.pitch, tie_in=it.tie_in, tie_out=tie_out))
        pos = new_end
    if pos < mlen:
        out.append(Item(pos, mlen, None))
    return out


def _quarters(items: list[Item], mlen: Fraction) -> list[Item]:
    """Nivel 3, derecha: la nota que suena en cada tiempo, todo a negras."""
    out = []
    t = Fraction(0)
    while t < mlen:
        b = min(t + 1, mlen)
        found = next((it for it in items if it.pitch is not None and it.start <= t < it.end), None)
        if found is None:  # el tiempo empieza con un silencio: la primera nota que entra adentro
            found = next((it for it in items if it.pitch is not None and t < it.start < b), None)
        out.append(Item(t, b, found.pitch if found else None))
        t = b
    return out


def _units(mlen: Fraction, ts) -> list[tuple[Fraction, Fraction]]:
    """Tiempos fuertes del compás (cada uno dura hasta el siguiente): 4/4 -> 2 blancas, 6/8 -> 2 negras con puntillo,
    3/4, 2/4, 3/8... -> una sola nota por compás. Un compás incompleto (anacrusa) es una sola nota."""
    if ts is None or mlen != _frac(ts.barDuration.quarterLength):
        return [(Fraction(0), mlen)]
    beat = _frac(ts.beatDuration.quarterLength) or Fraction(1)
    beats = round(mlen / beat)
    if beats == 4:
        half = mlen / 2
        return [(Fraction(0), half), (half, mlen)]
    if beats == 2 and beat == Fraction(3, 2):
        return [(Fraction(0), beat), (beat, mlen)]
    return [(Fraction(0), mlen)]


def _fit_octave(name: str, target: float, lo: float | None = None, hi: float | None = None) -> pitch.Pitch:
    """La nota `name` en la octava más cercana a `target` (semitonos), dentro de [lo, hi] si se pide."""
    best = None
    for octave in range(0, 9):
        p = pitch.Pitch(name)
        p.octave = octave
        if (lo is not None and p.ps < lo) or (hi is not None and p.ps > hi):
            continue
        if best is None or abs(p.ps - target) < abs(best.ps - target):
            best = p
    if best is None:  # no cabe en el rango: la más cercana sin rango
        return _fit_octave(name, target)
    return best


def _bass_line(
    srcs: list[Src], units: list[tuple[Fraction, Fraction]], chords: list[tuple[float, dict]], beat_len: float,
    lo: float | None = None, hi: float | None = None,
) -> list[Item]:
    """Izquierda de los niveles 2 y 3: una sola nota por tiempo fuerte (la fundamental del acorde)."""
    out: list[Item] = []
    for a, b in units:
        inside = [s for s in srcs if s.start < b and s.end > a]
        if not inside:
            out.append(Item(a, b, None))
            continue
        playing = [p for s in inside if s.start <= a for p in s.pitches] or [p for s in inside for p in s.pitches]
        lowest = min(playing, key=lambda p: p.ps)
        entry = None
        for off, c in chords:
            if off <= float(a) + 0.02 * beat_len:
                entry = c
        if entry is not None and not entry["uncertain"]:
            name = entry["_root"].name
        else:
            name = lowest.name
        target = min(p.ps for s in inside for p in s.pitches)
        out.append(Item(a, b, _fit_octave(name, target, lo, hi)))
    return out


# --------------------------------------------------------------------------- tonalidad fácil

def _easy_interval(k: key.Key) -> m21interval.Interval | None:
    """Intervalo (el de menos semitonos) hacia la tonalidad fácil más cercana."""
    src = pitch.Pitch(k.tonic.name + "4")
    best = None
    for name in EASY_KEYS[k.mode]:
        for octave in (3, 4, 5):
            dst = pitch.Pitch(name + str(octave))
            if best is None or abs(dst.ps - src.ps) < abs(best.ps - src.ps):
                best = dst
    if best is None or best.ps == src.ps:
        return None
    return m21interval.Interval(src, best)


def _destination_signatures(keyed: list[tuple[int, key.Key]], intv) -> list[tuple[int, key.KeySignature]]:
    """Armadura de cada tramo según su tonalidad detectada, ya transportada (no la declarada más un corrimiento:
    si la fuente declara mal la armadura, esa cuenta sale mal)."""
    out = []
    for start, k in keyed:
        tonic = pitch.Pitch(k.tonic.name + "4").transpose(intv)
        sharps = key.Key(tonic.name, k.mode).sharps
        if sharps > 7:
            sharps -= 12
        elif sharps < -7:
            sharps += 12
        out.append((start, key.KeySignature(sharps).asKey(k.mode)))
    return out


def _set_key_signatures(part: stream.Stream, signatures: list[tuple[int, key.KeySignature]]) -> None:
    measures = list(part.getElementsByClass(stream.Measure))
    for m in measures:
        for ks in list(m.getElementsByClass(key.KeySignature)):
            m.remove(ks)
    for start, ks in signatures:
        if start < len(measures):
            measures[start].insert(0, copy.deepcopy(ks))


# --------------------------------------------------------------------------- armar la partitura nueva

def _clear(m: stream.Measure, mlen: Fraction) -> None:
    for v in list(m.getElementsByClass(stream.Voice)):
        m.remove(v)
    for n in list(m.getElementsByClass(note.GeneralNote)):
        if not isinstance(n, harmony.Harmony):
            m.remove(n)
    for e in list(m):  # tempos o textos de un compás de más (cortado): inflarían el compás
        if not isinstance(e, bar.Barline) and e.getOffsetBySite(m) >= mlen:
            m.remove(e)


def _write(m: stream.Measure, items: list[Item], intv, built: list) -> None:
    base = _frac(m.offset)
    for it in items:
        if it.end <= it.start:
            continue
        ql = opFrac(it.end - it.start)
        if it.pitch is None:
            m.insert(opFrac(it.start), note.Rest(quarterLength=ql))
            continue
        p = copy.deepcopy(it.pitch)
        if intv is not None:
            p.transpose(intv, inPlace=True)
        n = note.Note()
        n.pitch = p
        n.quarterLength = ql
        m.insert(opFrac(it.start), n)
        built.append((base + it.start, base + it.end, n, it.pitch.ps, it.tie_in, it.tie_out))


def _link_ties(built: list) -> None:
    for a, b in zip(built, built[1:]):
        if a[5] and b[4] and a[1] == b[0] and a[3] == b[3]:
            a[2].tie = tie.Tie("continue" if a[2].tie is not None else "start")
            b[2].tie = tie.Tie("stop")


def _measure_lengths(parts: list[stream.Part], time_sigs: list, count: int) -> list[Fraction]:
    """Largo de cada compás: el del compás de la partitura. La anacrusa y el último compás cortado quedan como en el
    original; un compás de más (mal leído) se corta al largo del compás para que la versión fácil cierre."""
    contents = []
    for i in range(count):
        content = Fraction(0)
        for p in parts:
            ms = p.getElementsByClass(stream.Measure)
            if i < len(ms):
                content = max(content, _frac(ms[i].highestTime))
        contents.append(content)
    common = Counter(c for c in contents if c > 0).most_common(1)
    default_bar = common[0][0] if common else Fraction(4)  # sin compás escrito: el largo más común
    out = []
    for i, content in enumerate(contents):
        ts = time_sigs[i] if i < len(time_sigs) else None
        bar = _frac(ts.barDuration.quarterLength) if ts is not None else default_bar
        out.append(content if i in (0, count - 1) and 0 < content < bar else bar)
    return out


def _title(score: stream.Score, level: int) -> None:
    md = score.metadata
    if md is None:
        md = metadata.Metadata()
        score.insert(0, md)
    base = SUFFIX.sub("", md.title or md.movementName or "Partitura")
    new = f"{base} (versión fácil {level})"
    md.title = new
    md.movementName = new
    for tb in list(score.recurse().getElementsByClass("TextBox")):  # títulos escritos como texto
        if SUFFIX.sub("", str(tb.content or "")).strip() == base.strip():
            tb.content = new


def simplify_musicxml(text: str, level: int, transpose: bool = False) -> str:
    """Devuelve el MusicXML de la versión fácil. Lanza `SimplifyError` (o `AnalysisError`) con un mensaje en español."""
    if level not in LEVELS:
        raise SimplifyError("El nivel tiene que ser 1, 2 o 3.")
    piece = load_piece(text)  # revisa tamaño, entidades y que sea un MusicXML real
    try:
        result = _simplify(piece, level, transpose)
        out = GeneralObjectExporter(result).parse().decode("utf-8")
        check = load_piece(out)  # que se vuelva a leer
    except SimplifyError:
        raise
    except Exception as exc:  # noqa: BLE001 - music21 lanza de todo con una partitura rara
        log.warning("Falló la versión fácil: %r", exc, exc_info=True)
        raise SimplifyError(FAILED) from exc
    if check.measures != piece.measures:
        log.warning("La versión fácil cambió el número de compases: %s -> %s", piece.measures, check.measures)
        raise SimplifyError(FAILED)
    return out


def _simplify(piece, level: int, transpose: bool) -> stream.Score:
    score = piece.score
    parts = list(score.parts)
    hands = _hand_of_parts(score)
    count = piece.measures
    keyed = None
    chords_by_measure: dict[int, list[tuple[float, dict]]] = {}
    if transpose or level >= 2:
        _, _, keyed = _keys(piece)
    if level >= 2:
        for c in _chords(piece, keyed):
            m = c["measure"] - 1
            off = (c["beat"] - 1) * piece.beat_length(m)
            chords_by_measure.setdefault(m, []).append((off, c))

    intv, signatures = None, []
    if transpose:
        intv = _easy_interval(keyed[0][1])
        if intv is not None:
            signatures = _destination_signatures(keyed, intv)

    lens = _measure_lengths(parts, piece.time_sigs, count)
    for sp in list(score.recurse().getElementsByClass(spanner.Spanner)):
        if type(sp).__name__ != "StaffGroup":  # ligaduras, 8va, etc.: apuntan a notas que ya no están
            score.remove(sp, recurse=True)

    lo = BASS_LOW - (round(intv.semitones) if intv else 0)
    hi = BASS_HIGH - (round(intv.semitones) if intv else 0)
    for part, hand in zip(parts, hands):
        built: list = []
        for i, m in enumerate(part.getElementsByClass(stream.Measure)):
            if i >= count:
                break
            mlen = lens[i]
            srcs = _sources(m, mlen)
            ts = piece.time_sigs[i]
            right = hand == "right"
            if level == 1:
                items = _line(srcs, right, mlen)
            elif right:
                line = _line(srcs, True, mlen)
                items = _snap_eighths(line, mlen) if level == 2 else _quarters(line, mlen)
            else:
                units = _units(mlen, ts) if level == 2 else [(Fraction(0), mlen)]
                items = _bass_line(
                    srcs, units, chords_by_measure.get(i, []), piece.beat_length(i),
                    *( (lo, hi) if level == 3 else (None, None) ),
                )
            _clear(m, mlen)
            _write(m, items, intv, built)
            try:
                m.makeBeams(inPlace=True)
            except Exception:  # noqa: BLE001 - sin barras se lee igual
                log.info("No pude armar las barras del compás %s", i + 1)
        _link_ties(built)
        if intv is not None:
            _set_key_signatures(part, signatures)
        part.makeAccidentals(inPlace=True)
    _title(score, level)
    return score
