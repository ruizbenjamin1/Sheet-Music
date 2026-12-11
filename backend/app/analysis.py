"""Análisis musical local de un MusicXML (E5-01), con music21 y reglas simples.

`analyze_musicxml(texto)` devuelve un dict listo para JSON (formato en docs/omr.md, "Análisis (E5-01)"):
tonalidad y cambios, compás, tempo, rango por mano, acordes con cifrado y grados, cadencias, secciones que se
repiten y una dificultad del 1 al 10 con sus razones.

Todo es heurístico y prudente: si un acorde no está claro se marca `uncertain` en vez de inventarlo.
Los compases se cuentan por posición desde 1 (`measure`); el índice desde 0 que usa el frontend es `measure - 1`.
"""

from __future__ import annotations

import bisect
import logging
import math
import re
from functools import lru_cache
import xml.etree.ElementTree as ET
from dataclasses import dataclass, field

from music21 import chord as m21chord
from music21 import clef as m21clef
from music21 import converter, harmony, interval, key, meter, note, pitch, stream, tempo

log = logging.getLogger(__name__)

MAX_MUSICXML_BYTES = 2 * 1024 * 1024
DEFAULT_BPM = 100  # el mismo que usa el reproductor del frontend si la partitura no dice tempo
PHRASE_MEASURES = 4

EPS = 1e-6


class AnalysisError(Exception):
    """Error para mostrarle al usuario (en español, sin detalles técnicos)."""


class MusicXmlTooLarge(AnalysisError):
    """El MusicXML pasa de `MAX_MUSICXML_BYTES`."""


TOO_LARGE = "La partitura es demasiado grande para analizarla (el máximo es 2 MB)."


# --------------------------------------------------------------------------- nombres en español

STEP_ES = {"C": "Do", "D": "Re", "E": "Mi", "F": "Fa", "G": "Sol", "A": "La", "B": "Si"}
ACC_ES = {"#": "♯", "-": "♭"}
ACC_EN = {"#": "#", "-": "b"}


def name_es(p: pitch.Pitch, octave: bool = False) -> str:
    """`F#4` -> `Fa♯4` (con octava) o `Fa♯`. Octava científica: Do4 es el Do central."""
    acc = "".join(ACC_ES.get(c, "") for c in p.name[1:])
    out = STEP_ES[p.step] + acc
    if octave and p.octave is not None:
        out += str(p.octave)
    return out


def name_en(p: pitch.Pitch) -> str:
    """`B-` -> `Bb`, `F#` -> `F#` (cifrado americano)."""
    return p.step + "".join(ACC_EN.get(c, "") for c in p.name[1:])


def key_name_es(k: key.Key) -> str:
    return f"{name_es(k.tonic)} {'mayor' if k.mode == 'major' else 'menor'}"


def key_dict(k: key.Key) -> dict:
    return {
        "tonic": name_en(k.tonic),
        "tonic_es": name_es(k.tonic),
        "mode": k.mode,
        "name_es": key_name_es(k),
        "fifths": k.sharps,
    }


# --------------------------------------------------------------------------- lectura

@dataclass
class Event:
    """Una nota o acorde de una mano: lo que suena entre `start` y `end` (en negras desde el principio)."""

    start: float
    end: float
    pitches: list[pitch.Pitch]
    hand: str  # "right" | "left"
    attack: bool  # False si es la continuación de una ligadura
    measure: int = 0  # índice desde 0

    @property
    def midis(self) -> list[int]:
        return [round(p.ps) for p in self.pitches]


@dataclass
class Piece:
    score: stream.Score
    starts: list[float]  # comienzo de cada compás (negras)
    ends: list[float]
    events: list[Event]
    by_measure: list[list[Event]] = field(default_factory=list)
    time_sigs: list[meter.TimeSignature | None] = field(default_factory=list)  # vigente en cada compás
    key_sigs: list[tuple[int, key.KeySignature]] = field(default_factory=list)  # (índice de compás, armadura)

    @property
    def measures(self) -> int:
        return len(self.starts)

    def measure_of(self, offset: float) -> int:
        i = bisect.bisect_right(self.starts, offset + EPS) - 1
        return max(0, min(i, self.measures - 1))

    def beat_length(self, m: int) -> float:
        ts = self.time_sigs[m] if m < len(self.time_sigs) else None
        if ts is None:
            return 1.0
        return float(ts.beatDuration.quarterLength) or 1.0


def _check_xml(text: str) -> None:
    if not isinstance(text, str) or not text.strip():
        raise AnalysisError("No llegó ninguna partitura para analizar.")
    if len(text.encode("utf-8")) > MAX_MUSICXML_BYTES:
        raise MusicXmlTooLarge(TOO_LARGE)
    # Sin entidades propias: evita trucos de XML (expansión de entidades) antes de parsear.
    if "<!ENTITY" in text:
        raise AnalysisError("No pude leer la partitura: no parece un MusicXML válido.")
    try:
        root = ET.fromstring(text.lstrip("﻿").encode("utf-8"))
    except ET.ParseError as exc:
        log.info("MusicXML ilegible para analizar: %s", exc)
        raise AnalysisError("No pude leer la partitura: no parece un MusicXML válido.") from exc
    if root.tag not in ("score-partwise", "score-timewise"):
        raise AnalysisError("No pude leer la partitura: no parece un MusicXML válido.")


def _hand_of_parts(score: stream.Score) -> list[str]:
    """Mano de cada parte (misma regla que el frontend, docs/audio.md "Mano de cada nota").

    music21 separa una parte de piano en `PartStaff` con id `P1-Staff1`, `P1-Staff2`: el de arriba es la derecha y
    los demás la izquierda. Una parte de un solo pentagrama va por su primera clave: fa = izquierda; si no, derecha.
    """
    hands = []
    seen_groups: set[str] = set()
    for p in score.parts:
        m = re.match(r"^(.*)-Staff(\d+)$", str(p.id))
        if isinstance(p, stream.PartStaff) and m:
            group = m.group(1)
            hands.append("left" if group in seen_groups else "right")
            seen_groups.add(group)
            continue
        first_clef = p.recurse().getElementsByClass(m21clef.Clef).first()
        hands.append("left" if isinstance(first_clef, m21clef.BassClef) else "right")
    return hands


def check_musicxml(text: str) -> None:
    """Revisión rápida (tamaño, XML legible, raíz de MusicXML) sin abrirlo con music21."""
    _check_xml(text)


def load_piece(text: str) -> Piece:
    """Abre el MusicXML y arma las notas por mano y compás. Lanza `AnalysisError`."""
    _check_xml(text)
    try:
        # parseData y no parse: el texto es siempre el contenido, nunca una ruta o una URL.
        score = converter.parseData(text, format="musicxml")
    except Exception as exc:  # music21 lanza de todo con un XML raro
        log.info("music21 no pudo abrir el MusicXML: %r", exc)
        raise AnalysisError("No pude leer la partitura: no parece un MusicXML válido.") from exc
    if not isinstance(score, stream.Score):
        wrapped = stream.Score()
        wrapped.insert(0, score)
        score = wrapped
    parts = list(score.parts)
    if not parts:
        raise AnalysisError("La partitura no tiene notas para analizar.")

    # Compases: los de la parte con más compases (en las lecturas son todas iguales).
    ref = max(parts, key=lambda p: len(p.getElementsByClass(stream.Measure)))
    measures = list(ref.getElementsByClass(stream.Measure))
    if not measures:
        raise AnalysisError("La partitura no tiene compases para analizar.")
    starts = [float(m.offset) for m in measures]
    ends = starts[1:] + [starts[-1] + float(measures[-1].duration.quarterLength or 0)]
    ends = [max(e, s) for s, e in zip(starts, ends)]

    time_sigs: list[meter.TimeSignature | None] = []
    key_sigs: list[tuple[int, key.KeySignature]] = []
    current_ts = None
    for i, m in enumerate(measures):
        ts = m.getElementsByClass(meter.TimeSignature).first()
        if ts is not None:
            current_ts = ts
        time_sigs.append(current_ts)
        ks = m.getElementsByClass(key.KeySignature).first()
        if ks is not None and (
            not key_sigs or key_sigs[-1][1].sharps != ks.sharps or _mode(ks) != _mode(key_sigs[-1][1])
        ):
            key_sigs.append((i, ks))

    piece = Piece(score=score, starts=starts, ends=ends, events=[], time_sigs=time_sigs, key_sigs=key_sigs)
    for p, hand in zip(parts, _hand_of_parts(score)):
        for n in p.flatten().notes:
            if isinstance(n, harmony.Harmony):  # cifrados escritos (ChordSymbol): no son notas que se tocan
                continue
            if n.duration.isGrace or float(n.quarterLength) <= 0:
                continue
            if isinstance(n, note.Note):
                pitches = [n.pitch]
            elif isinstance(n, m21chord.Chord):
                pitches = list(n.pitches)
            else:
                continue
            if not pitches:
                continue
            start = float(n.offset)
            tie = n.tie
            attack = not (tie is not None and tie.type in ("stop", "continue"))
            ev = Event(start, start + float(n.quarterLength), pitches, hand, attack)
            ev.measure = piece.measure_of(start)
            piece.events.append(ev)
    if not piece.events:
        raise AnalysisError("La partitura no tiene notas para analizar.")
    piece.events.sort(key=lambda e: (e.start, e.hand))
    piece.by_measure = [[] for _ in starts]
    for ev in piece.events:
        piece.by_measure[ev.measure].append(ev)
    return piece


def _mode(ks: key.KeySignature) -> str | None:
    return ks.mode if isinstance(ks, key.Key) else None


# --------------------------------------------------------------------------- tonalidad

# Perfiles de Krumhansl y Kessler (1982).
KK_MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88]
KK_MINOR = [6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17]


def _corr(xs: list[float], ys: list[float]) -> float:
    mx, my = sum(xs) / len(xs), sum(ys) / len(ys)
    num = sum((x - mx) * (y - my) for x, y in zip(xs, ys))
    den = math.sqrt(sum((x - mx) ** 2 for x in xs) * sum((y - my) ** 2 for y in ys))
    return num / den if den else 0.0


def _key_corr(hist: list[float], tonic_pc: int, mode: str) -> float:
    profile = KK_MAJOR if mode == "major" else KK_MINOR
    rotated = [profile[(pc - tonic_pc) % 12] for pc in range(12)]
    return _corr(hist, rotated)


@lru_cache(maxsize=None)
def _key_for(tonic_pc: int, mode: str) -> key.Key:
    """Tonalidad con la escritura de menos alteraciones (Fa♯ y no Sol♭, Si♭ y no La♯)."""
    for f in sorted(range(-7, 8), key=lambda x: (abs(x), -x)):
        k = key.KeySignature(f).asKey(mode)
        if k.tonic.pitchClass == tonic_pc:
            return k
    return key.Key(pitch.Pitch(tonic_pc).name, mode)


def _histogram(events: list[Event]) -> list[float]:
    hist = [0.0] * 12
    for ev in events:
        for p in ev.pitches:
            hist[p.pitchClass] += ev.end - ev.start
    return hist


def _choose_key(events: list[Event], ks: key.KeySignature | None) -> tuple[key.Key, float, bool]:
    """Devuelve (tonalidad, confianza 0-1, si sale de la armadura escrita)."""
    hist = _histogram(events)
    if sum(hist) <= 0:
        k = ks.asKey("major") if ks is not None else key.Key("C")
        return k, 0.0, ks is not None
    best_pc, best_mode, best_corr = max(
        ((pc, mode, _key_corr(hist, pc, mode)) for pc in range(12) for mode in ("major", "minor")),
        key=lambda t: t[2],
    )
    if ks is not None:
        if isinstance(ks, key.Key):  # la partitura dice el modo
            return ks, max(0.0, _key_corr(hist, ks.tonic.pitchClass, ks.mode)), True
        # Entre la mayor y la relativa menor de la armadura; la última nota del bajo ayuda a decidir.
        last_bass = min(_last_notes(events), default=None, key=lambda p: p.ps)
        options = []
        for mode in ("major", "minor"):
            k = ks.asKey(mode)
            score = _key_corr(hist, k.tonic.pitchClass, mode)
            if last_bass is not None and last_bass.pitchClass == k.tonic.pitchClass:
                score += 0.1
            options.append((score, k))
        score, k = max(options, key=lambda t: t[0])
        # Si la armadura no cuadra para nada con las notas (por ejemplo, el lector la leyó mal), manda el análisis.
        if best_corr - min(score, 1.0) <= 0.25:
            return k, max(0.0, min(score, 1.0)), True
    return _key_for(best_pc, best_mode), max(0.0, best_corr), False


def _last_notes(events: list[Event]) -> list[pitch.Pitch]:
    if not events:
        return []
    last = max(e.start for e in events)
    return [p for e in events if abs(e.start - last) < EPS for p in e.pitches]


def _keys(piece: Piece) -> tuple[dict, list[dict], list[tuple[int, key.Key]]]:
    """Tonalidad principal, cambios (por cambio de armadura) y la tonalidad vigente desde cada compás."""
    segments: list[tuple[int, key.KeySignature | None]] = list(piece.key_sigs) or [(0, None)]
    if segments[0][0] != 0:
        segments.insert(0, (0, None))
    keyed: list[tuple[int, key.Key]] = []
    infos = []
    for i, (start, ks) in enumerate(segments):
        end = segments[i + 1][0] if i + 1 < len(segments) else piece.measures
        evs = [e for m in range(start, end) for e in piece.by_measure[m]]
        k, conf, from_sig = _choose_key(evs, ks)
        if not keyed or keyed[-1][1].tonic.name != k.tonic.name or keyed[-1][1].mode != k.mode:
            keyed.append((start, k))
            infos.append((start, k, conf, from_sig))
    # Tonalidad principal: la del principio (si es muy corta, igual es la que se ve al abrir la partitura).
    _, k0, conf0, from_sig0 = infos[0]
    main = key_dict(k0) | {"confidence": round(conf0, 2), "from_signature": from_sig0}
    changes = [{"measure": start + 1} | key_dict(k) for start, k, _, _ in infos[1:]]
    return main, changes, keyed


def _key_at(keyed: list[tuple[int, key.Key]], m: int) -> key.Key:
    current = keyed[0][1]
    for start, k in keyed:
        if start <= m:
            current = k
    return current


# --------------------------------------------------------------------------- acordes

# (sufijo del cifrado, intervalos desde la fundamental, nombres de intervalo para escribir las notas)
QUALITIES = [
    ("", (0, 4, 7), ("P1", "M3", "P5")),
    ("m", (0, 3, 7), ("P1", "m3", "P5")),
    ("dim", (0, 3, 6), ("P1", "m3", "d5")),
    ("7", (0, 4, 7, 10), ("P1", "M3", "P5", "m7")),
    ("maj7", (0, 4, 7, 11), ("P1", "M3", "P5", "M7")),
    ("m7", (0, 3, 7, 10), ("P1", "m3", "P5", "m7")),
    ("m7b5", (0, 3, 6, 10), ("P1", "m3", "d5", "m7")),
    ("dim7", (0, 3, 6, 9), ("P1", "m3", "d5", "d7")),
]
SEVENTH_PENALTY = 0.08  # una cuatríada tiene que ganarse el lugar
MIN_SEVENTH_SHARE = 0.15  # la séptima tiene que sonar al menos este tanto del segmento
BASS_ROOT_BONUS = 0.25
BASS_IN_CHORD_BONUS = 0.05
MAX_NONCHORD_SHARE = 0.3  # más notas de afuera que esto: dudoso (o se parte el segmento)


@dataclass
class Fit:
    root_pc: int
    quality: str
    score: float
    nonchord: float  # parte del peso que no es del acorde (0-1)
    has_third: bool
    total: float
    bass: pitch.Pitch | None


def _segment_weights(
    piece: Piece, m: int, a: float, b: float
) -> tuple[list[float], dict[int, dict[str, float]], pitch.Pitch | None]:
    """Peso (duración que suena) de cada clase de altura entre a y b, cómo se escribe y el bajo al empezar."""
    weights = [0.0] * 12
    spellings: dict[int, dict[str, float]] = {}
    sounding_at_start: list[pitch.Pitch] = []
    attacked: list[tuple[float, pitch.Pitch]] = []
    evs = piece.by_measure[m]
    if m > 0:  # algo largo que viene del compás anterior sin ligadura
        evs = [e for e in piece.by_measure[m - 1] if e.end > a + EPS] + evs
    for ev in evs:
        overlap = min(ev.end, b) - max(ev.start, a)
        if overlap <= EPS:
            continue
        for p in ev.pitches:
            weights[p.pitchClass] += overlap
            spellings.setdefault(p.pitchClass, {})
            spellings[p.pitchClass][p.name] = spellings[p.pitchClass].get(p.name, 0) + overlap
            if ev.start <= a + EPS:
                sounding_at_start.append(p)
            else:
                attacked.append((ev.start, p))
    if sounding_at_start:
        bass = min(sounding_at_start, key=lambda p: p.ps)
    elif attacked:
        first = min(t for t, _ in attacked)
        bass = min((p for t, p in attacked if abs(t - first) < EPS), key=lambda p: p.ps)
    else:
        bass = None
    return weights, spellings, bass


def _fit_chord(weights: list[float], bass: pitch.Pitch | None, k: key.Key) -> Fit | None:
    total = sum(weights)
    present = [pc for pc in range(12) if weights[pc] > EPS]
    if total <= EPS or not present:
        return None
    best: Fit | None = None
    for root in range(12):
        for suffix, ivs, _ in QUALITIES:
            tones = {(root + i) % 12 for i in ivs}
            if (root + ivs[0]) % 12 not in present:
                continue  # sin la fundamental no proponemos el acorde
            if len(ivs) == 4:
                # Séptima corta y además notas de afuera: es más probable que sea una nota de paso.
                covers_all = all(weights[pc] <= EPS or (pc - root) % 12 in ivs for pc in range(12))
                if weights[(root + ivs[3]) % 12] < MIN_SEVENTH_SHARE * total and not covers_all:
                    continue
                # Cuatríada incompleta: solo sin la quinta y con la fundamental en el bajo (lo común en el piano).
                missing = [i for i in ivs if weights[(root + i) % 12] <= EPS]
                if missing and not (missing == [ivs[2]] and bass is not None and bass.pitchClass == root):
                    continue
            inside = sum(weights[pc] for pc in tones)
            score = inside - (total - inside)
            if bass is not None:
                if bass.pitchClass == root:
                    score += BASS_ROOT_BONUS * total
                elif bass.pitchClass in tones:
                    score += BASS_IN_CHORD_BONUS * total
            if len(ivs) == 4:
                score -= SEVENTH_PENALTY * total
            has_third = weights[(root + ivs[1]) % 12] > EPS
            fit = Fit(root, suffix, score, (total - inside) / total, has_third, total, bass)
            if best is None or fit.score > best.score + EPS:
                best = fit
    if best is None:
        return None
    if not best.has_third and best.quality in ("", "m"):
        # Sin tercera no se sabe si es mayor o menor: se usa la de la tonalidad (y queda dudoso).
        diatonic = _scale_pcs(k)
        if k.mode == "minor":
            diatonic = diatonic | {(k.tonic.pitchClass + 11) % 12}  # sensible
        major_ok = (best.root_pc + 4) % 12 in diatonic and (best.root_pc + 7) % 12 in diatonic
        best.quality = "" if major_ok else "m"
    return best


def _runner_up_close(fit: Fit, weights: list[float]) -> bool:
    """Otro acorde (tríada con otra fundamental) casi igual de bueno: no está claro."""
    total = fit.total
    for root in range(12):
        if root == fit.root_pc:
            continue
        for _, ivs, _ in QUALITIES[:3]:
            tones = {(root + i) % 12 for i in ivs}
            if weights[root] <= EPS:
                continue
            inside = sum(weights[pc] for pc in tones)
            score = inside - (total - inside)
            if fit.bass is not None:
                if fit.bass.pitchClass == root:
                    score += BASS_ROOT_BONUS * total
                elif fit.bass.pitchClass in tones:
                    score += BASS_IN_CHORD_BONUS * total
            if score >= fit.score - 0.1 * total:
                return True
    return False


def _spell_root(fit: Fit, spellings: dict[int, dict[str, float]], k: key.Key) -> pitch.Pitch:
    names = spellings.get(fit.root_pc)
    if names:
        return pitch.Pitch(max(names.items(), key=lambda t: t[1])[0])
    # Si no suena (acorde sin fundamental no se propone, pero por las dudas): el grado de la escala, si es diatónica.
    steps = MAJOR_STEPS if k.mode == "major" else MINOR_STEPS
    for degree, st in enumerate(steps):
        if (k.tonic.pitchClass + st) % 12 == fit.root_pc:
            letter = STEP_ORDER[(STEP_ORDER.index(k.tonic.step) + degree) % 7]
            alter = (fit.root_pc - pitch.Pitch(letter).pitchClass + 6) % 12 - 6
            return pitch.Pitch(letter + ("#" * alter if alter > 0 else "-" * -alter))
    return pitch.Pitch(_key_for(fit.root_pc, "major").tonic.name)


@lru_cache(maxsize=None)
def _interval(name: str) -> interval.Interval:
    return interval.Interval(name)


def _scale_pcs(k: key.Key) -> set[int]:
    steps = MAJOR_STEPS if k.mode == "major" else MINOR_STEPS
    return {(k.tonic.pitchClass + st) % 12 for st in steps}


ROMAN = ["I", "II", "III", "IV", "V", "VI", "VII"]
MAJOR_STEPS = [0, 2, 4, 5, 7, 9, 11]
MINOR_STEPS = [0, 2, 3, 5, 7, 8, 10]
STEP_ORDER = "CDEFGAB"


def _roman(root: pitch.Pitch, quality: str, k: key.Key) -> str:
    """Grado en la tonalidad: V7, ii, vii°, ♭VII… Calculado a mano (los de music21 traen cifras raras)."""
    degree = (STEP_ORDER.index(root.step) - STEP_ORDER.index(k.tonic.step)) % 7
    steps = MAJOR_STEPS if k.mode == "major" else MINOR_STEPS
    expected = (k.tonic.pitchClass + steps[degree]) % 12
    diff = (root.pitchClass - expected) % 12
    if diff > 6:
        diff -= 12
    if k.mode == "minor" and degree in (5, 6) and diff == 1:
        diff = 0  # sexto y séptimo grado ascendentes de la menor: no llevan alteración
    prefix = "♯" * diff if diff > 0 else "♭" * (-diff)
    numeral = ROMAN[degree]
    if quality in ("m", "m7", "dim", "m7b5", "dim7"):
        numeral = numeral.lower()
    suffix = {"": "", "m": "", "dim": "°", "7": "7", "maj7": "maj7", "m7": "7", "m7b5": "ø7", "dim7": "°7"}[quality]
    return prefix + numeral + suffix


SUFFIX_ES = {"": "", "m": "m", "dim": "dim", "7": "7", "maj7": "maj7", "m7": "m7", "m7b5": "m7♭5", "dim7": "dim7"}


def _chord_entry(piece: Piece, m: int, a: float, b: float, keyed) -> dict | None:
    k = _key_at(keyed, m)
    weights, spellings, bass = _segment_weights(piece, m, a, b)
    fit = _fit_chord(weights, bass, k)
    if fit is None:
        return None
    root = _spell_root(fit, spellings, k)
    intervals = next(names for suffix, _, names in QUALITIES if suffix == fit.quality)
    tones = [root.transpose(_interval(n)) for n in intervals]
    symbol = name_en(root) + fit.quality
    symbol_es = name_es(root) + SUFFIX_ES[fit.quality]
    if bass is not None and bass.pitchClass != root.pitchClass:
        bass_name = next((t for t in tones if t.pitchClass == bass.pitchClass), bass)
        symbol += "/" + name_en(bass_name)
        symbol_es += "/" + name_es(bass_name)
    beat_len = piece.beat_length(m)
    return {
        "measure": m + 1,
        "beat": round(1 + (a - piece.starts[m]) / beat_len, 2),
        "duration": round((b - a) / beat_len, 2),
        "symbol": symbol,
        "name_es": symbol_es,
        "roman": _roman(root, fit.quality, k),
        "notes": [name_es(t) for t in tones],
        "uncertain": _runner_up_close(fit, weights) or not fit.has_third or fit.nonchord > MAX_NONCHORD_SHARE,
        "_fit": fit,
        "_key": k,
        "_root": root,
    }


def _split_point(piece: Piece, m: int, a: float, b: float) -> float | None:
    beat = piece.beat_length(m)
    beats = round((b - a) / beat)
    if beats < 2:
        return None
    return a + (beats // 2) * beat


def _segment(piece: Piece, m: int, a: float, b: float, keyed) -> list[dict]:
    whole = _chord_entry(piece, m, a, b, keyed)
    mid = _split_point(piece, m, a, b)
    if mid is None:
        return [whole] if whole else []
    left = _chord_entry(piece, m, a, mid, keyed)
    right = _chord_entry(piece, m, mid, b, keyed)
    if whole is None:
        return _segment(piece, m, a, mid, keyed) + _segment(piece, m, mid, b, keyed)
    split = False
    if whole["_fit"].nonchord > MAX_NONCHORD_SHARE:
        split = True  # con un solo acorde sobran muchas notas
    elif left and right:
        bass_l, bass_r = left["_fit"].bass, right["_fit"].bass
        bass_changes = bass_l is not None and bass_r is not None and bass_l.pitchClass != bass_r.pitchClass
        differ = left["symbol"] != whole["symbol"] or right["symbol"] != whole["symbol"]
        clean = left["_fit"].nonchord <= MAX_NONCHORD_SHARE and right["_fit"].nonchord <= MAX_NONCHORD_SHARE
        split = bass_changes and differ and clean  # cambia el bajo y cada mitad tiene su propio acorde
    if not split:
        return [whole]
    return _segment(piece, m, a, mid, keyed) + _segment(piece, m, mid, b, keyed)


def _chords(piece: Piece, keyed) -> list[dict]:
    out: list[dict] = []
    for m in range(piece.measures):
        if not piece.by_measure[m] and not (m > 0 and any(e.end > piece.starts[m] + EPS for e in piece.by_measure[m - 1])):
            continue
        segs = _segment(piece, m, piece.starts[m], piece.ends[m], keyed)
        for seg in segs:
            prev = out[-1] if out else None
            if prev and prev["measure"] == seg["measure"] and prev["symbol"] == seg["symbol"]:
                prev["duration"] = round(prev["duration"] + seg["duration"], 2)
                prev["uncertain"] = prev["uncertain"] and seg["uncertain"]
                continue
            out.append(seg)
    return out


def _public_chord(c: dict) -> dict:
    return {k: v for k, v in c.items() if not k.startswith("_")}


# --------------------------------------------------------------------------- cadencias

def _degree(c: dict) -> int:
    k: key.Key = c["_key"]
    return (c["_root"].pitchClass - k.tonic.pitchClass) % 12


def _cadence(prev: dict | None, last: dict) -> str | None:
    k: key.Key = last["_key"]
    q_last = last["_fit"].quality
    d_last = _degree(last)
    d_prev = _degree(prev) if prev else None
    q_prev = prev["_fit"].quality if prev else None
    dominant = d_prev == 7 and q_prev in ("", "7")
    leading = d_prev == 11 and q_prev in ("dim", "m7b5", "dim7")
    tonic_quality = "" if k.mode == "major" else "m"
    if d_last == 0 and q_last in (tonic_quality, "", "m") and (dominant or leading):
        return "auténtica"
    if d_last == 0 and q_last in (tonic_quality, "", "m") and d_prev == 5:
        return "plagal"
    if dominant and ((k.mode == "major" and d_last == 9 and q_last == "m") or (k.mode == "minor" and d_last == 8 and q_last == "")):
        return "rota"
    if d_last == 7 and q_last in ("", "7"):
        return "semicadencia"
    return None


def _cadences(chords: list[dict], sections: list[dict]) -> list[dict]:
    out = []
    ends = sorted({s["end"] for s in sections})
    for end in ends:
        inside = [c for c in chords if c["measure"] <= end]
        if not inside or inside[-1]["measure"] < end - 1:
            continue  # la frase termina sin acordes cerca del final
        last = inside[-1]
        # El acorde anterior con otra fundamental (V7 -> V no es un movimiento: se sigue mirando para atrás).
        prev = next((c for c in reversed(inside[:-1]) if c["_root"].pitchClass != last["_root"].pitchClass), None)
        kind = _cadence(prev, last)
        if kind is None:
            continue
        figures = ([prev["roman"]] if prev else []) + [last["roman"]]
        out.append(
            {
                "measure": last["measure"],
                "type": kind,
                "chords": figures,
                "uncertain": bool(last["uncertain"] or (prev and prev["uncertain"])),
            }
        )
    return out


# --------------------------------------------------------------------------- secciones

def _measure_shape(piece: Piece, m: int, hand: str) -> tuple:
    start = piece.starts[m]
    return tuple(
        (round(e.start - start, 3), tuple(sorted(e.midis)), round(e.end - e.start, 3))
        for e in piece.by_measure[m]
        if e.hand == hand and e.attack
    )


def _shift(shape: tuple, k: int) -> tuple:
    return tuple((o, tuple(x + k for x in midis), d) for o, midis, d in shape)


def _first_midi(shapes: list[tuple]) -> int | None:
    for s in shapes:
        if s:
            return s[0][1][0]
    return None


def _similarity(p: list[tuple[tuple, tuple]], q: list[tuple[tuple, tuple]]) -> tuple[float, int]:
    """Parecido entre dos frases (0-1) y a cuántos semitonos está transportada q respecto de p."""
    length = max(len(p), len(q))
    if length == 0:
        return 0.0, 0
    candidates = {0}
    fp, fq = _first_midi([rh for rh, _ in p]), _first_midi([rh for rh, _ in q])
    if fp is not None and fq is not None:
        candidates.add(fq - fp)
    best = (0.0, 0)
    for k in sorted(candidates, key=abs):
        total = 0.0
        for (rh_p, lh_p), (rh_q, lh_q) in zip(p, q):
            total += 0.7 * (_shift(rh_p, k) == rh_q) + 0.3 * (_shift(lh_p, k) == lh_q)
        sim = total / length
        if sim > best[0] + EPS:
            best = (sim, k)
    return best


def _sections(piece: Piece) -> list[dict]:
    """Frases de 4 compases (de 2 si la pieza tiene menos de 8) comparadas entre sí.

    Igual (o igual transportada) a una anterior: misma letra. Parecida (al menos la mitad): la letra con prima (A').
    Si no: letra nueva.
    """
    size = PHRASE_MEASURES if piece.measures >= 2 * PHRASE_MEASURES else 2
    shapes = [(_measure_shape(piece, m, "right"), _measure_shape(piece, m, "left")) for m in range(piece.measures)]
    phrases = [(s, min(s + size, piece.measures)) for s in range(0, piece.measures, size)]
    out: list[dict] = []
    letters = 0
    primes: dict[str, int] = {}
    for i, (a, b) in enumerate(phrases):
        best_j, best_sim, best_k = None, 0.0, 0
        for j in range(i):
            pa, pb = phrases[j]
            sim, k = _similarity(shapes[pa:pb], shapes[a:b])
            if sim > best_sim + EPS:
                best_j, best_sim, best_k = j, sim, k
        entry = {"start": a + 1, "end": b, "label": "", "kind": "nueva", "repeats_of": None, "transposed": 0,
                 "similarity": round(best_sim, 2)}
        if best_j is not None and best_sim >= 0.99:
            entry |= {"label": out[best_j]["label"], "kind": "repetición", "repeats_of": out[best_j]["start"],
                      "transposed": best_k}
        elif best_j is not None and best_sim >= 0.5:
            base = out[best_j]["label"].rstrip("'")
            primes[base] = primes.get(base, 0) + 1
            entry |= {"label": base + "'" * primes[base], "kind": "variación", "repeats_of": out[best_j]["start"],
                      "transposed": best_k}
        else:
            entry["label"] = _letter(letters)
            letters += 1
        out.append(entry)
    return out


def _letter(i: int) -> str:
    letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ"
    return letters[i] if i < len(letters) else f"S{i + 1}"


# --------------------------------------------------------------------------- dificultad

def _difficulty(piece: Piece, bpm: float, tempo_written: bool, main_key: dict, keyed) -> dict:
    attacks = [e for e in piece.events if e.attack]
    # Notas por segundo: cada momento en que una mano ataca cuenta una vez (un acorde o dos voces juntas, una).
    onsets = {(e.hand, round(e.start, 4)) for e in attacks}
    total_quarters = max(piece.ends[-1] - piece.starts[0], EPS)
    seconds = total_quarters * 60.0 / bpm
    nps = len(onsets) / seconds if seconds > 0 else 0.0
    peak = 0.0
    for m in range(piece.measures):
        dur = (piece.ends[m] - piece.starts[m]) * 60.0 / bpm
        if dur > EPS:
            count = len({(e.hand, round(e.start, 4)) for e in piece.by_measure[m] if e.attack})
            peak = max(peak, count / dur)

    all_midis = [x for e in piece.events for x in e.midis]
    span = max(all_midis) - min(all_midis) if all_midis else 0
    chords3 = sum(1 for e in attacks if len(e.pitches) >= 3)
    chord_share = chords3 / len(attacks) if attacks else 0.0
    wide = sum(1 for e in attacks if len(e.midis) > 1 and max(e.midis) - min(e.midis) > 12)

    leaps = 0
    for hand in ("right", "left"):
        seq = [e for e in attacks if e.hand == hand]
        for x, y in zip(seq, seq[1:]):
            ref_x = max(x.midis) if hand == "right" else min(x.midis)
            ref_y = max(y.midis) if hand == "right" else min(y.midis)
            if abs(ref_y - ref_x) > 12:
                leaps += 1
    leap_share = leaps / len(attacks) if attacks else 0.0

    chromatic = 0
    notes_total = 0
    for e in attacks:
        k = _key_at(keyed, e.measure)
        scale = _scale_pcs(k)
        if k.mode == "minor":
            scale |= {(k.tonic.pitchClass + 9) % 12, (k.tonic.pitchClass + 11) % 12}
        for p in e.pitches:
            notes_total += 1
            chromatic += p.pitchClass not in scale
    chromatic_share = chromatic / notes_total if notes_total else 0.0

    both = independent = 0
    for m in range(piece.measures):
        rh = {round(e.start, 3) for e in piece.by_measure[m] if e.attack and e.hand == "right"}
        lh = {round(e.start, 3) for e in piece.by_measure[m] if e.attack and e.hand == "left"}
        if rh and lh:
            both += 1
            if rh != lh and len(lh) >= 2:
                independent += 1
    independence = independent / both if both else 0.0

    points = 0
    reasons: list[str] = []
    if nps >= 6:
        points += 3
        reasons.append(f"Muchas notas seguidas: unas {nps:.1f} por segundo al tempo de la partitura.")
    elif nps >= 4:
        points += 2
        reasons.append(f"Notas bastante rápidas: unas {nps:.1f} por segundo al tempo de la partitura.")
    elif nps >= 2.5:
        points += 1
        reasons.append(f"Ritmo movido: unas {nps:.1f} notas por segundo.")
    if peak >= 8:
        points += 1
        reasons.append("Tiene pasajes muy rápidos en algunos compases.")
    if span > 48:
        points += 2
        reasons.append("Usa casi todo el teclado: hay que moverse mucho.")
    elif span > 36:
        points += 1
        reasons.append("Usa una parte grande del teclado.")
    if chord_share > 0.5:
        points += 2
        reasons.append("Casi todo son acordes de tres notas o más.")
    elif chord_share > 0.25:
        points += 1
        reasons.append("Tiene bastantes acordes de tres notas o más.")
    if wide:
        points += 1
        reasons.append("Hay acordes de más de una octava en una mano.")
    if leap_share > 0.1:
        points += 1
        reasons.append("Hay saltos grandes (más de una octava) dentro de una mano.")
    if abs(main_key.get("fifths", 0)) >= 4:
        points += 1
        reasons.append(f"La armadura tiene muchas alteraciones ({abs(main_key['fifths'])}).")
    if chromatic_share > 0.1:
        points += 1
        reasons.append("Muchas notas alteradas fuera de la tonalidad.")
    if independence > 0.5:
        points += 1
        reasons.append("Las dos manos llevan ritmos distintos en muchos compases.")
    if not reasons:
        reasons.append("Notas lentas, pocas alteraciones y manos simples.")
    score = max(1, min(10, 1 + points))
    level = "fácil" if score <= 3 else "intermedia" if score <= 6 else "difícil"
    return {
        "score": score,
        "level": level,
        "reasons": reasons,
        "details": {
            "notes_per_second": round(nps, 2),
            "peak_notes_per_second": round(peak, 2),
            "range_semitones": span,
            "chord_share": round(chord_share, 2),
            "leap_share": round(leap_share, 2),
            "chromatic_share": round(chromatic_share, 2),
            "hand_independence": round(independence, 2),
            "tempo_assumed": not tempo_written,
        },
    }


# --------------------------------------------------------------------------- todo junto

def _tempo(score: stream.Score) -> float | None:
    for mm in score.recurse().getElementsByClass(tempo.MetronomeMark):
        try:
            bpm = mm.getQuarterBPM()
        except Exception:  # noqa: BLE001 - un tempo raro no tiene que romper el análisis
            bpm = None
        if bpm and bpm > 0:
            return float(bpm)
    return None


def _note_info(p: pitch.Pitch) -> dict:
    return {"name_es": name_es(p, octave=True), "midi": round(p.ps)}


def _hands(piece: Piece) -> dict:
    out = {}
    for hand in ("right", "left"):
        ps = [p for e in piece.events if e.hand == hand for p in e.pitches]
        out[hand] = (
            {"lowest": _note_info(min(ps, key=lambda p: p.ps)), "highest": _note_info(max(ps, key=lambda p: p.ps))}
            if ps
            else None
        )
    return out


def analyze_musicxml(text: str) -> dict:
    """Analiza un MusicXML (texto). Lanza `AnalysisError` con un mensaje en español si no se puede."""
    return analyze_piece(load_piece(text))


def analyze_piece(piece: Piece) -> dict:
    """Lo mismo que `analyze_musicxml` con la partitura ya abierta (`load_piece`)."""
    main_key, key_changes, keyed = _keys(piece)

    first_ts = next((ts for ts in piece.time_sigs if ts is not None), None)
    time_changes = []
    prev = first_ts.ratioString if first_ts is not None else None
    for m, ts in enumerate(piece.time_sigs):
        if ts is not None and ts.ratioString != prev:
            time_changes.append({"measure": m + 1, "time_signature": ts.ratioString})
            prev = ts.ratioString

    bpm = _tempo(piece.score)
    chords = _chords(piece, keyed)
    sections = _sections(piece)
    cadences = _cadences(chords, sections)
    difficulty = _difficulty(piece, bpm or DEFAULT_BPM, bpm is not None, main_key, keyed)
    return {
        "key": main_key,
        "key_changes": key_changes,
        "time_signature": first_ts.ratioString if first_ts is not None else None,
        "time_changes": time_changes,
        "tempo_bpm": round(bpm) if bpm else None,
        "measures": piece.measures,
        "hands": _hands(piece),
        "chords": [_public_chord(c) for c in chords],
        "cadences": cadences,
        "sections": sections,
        "difficulty": difficulty,
    }
