"""Digitación sugerida (E5-03) con pianoplayer (MIT): agrega `<fingering>` a las notas del MusicXML.

Se trabaja **sobre el árbol del MusicXML original** (ElementTree, conservando comentarios y el encabezado
`<?xml …?>`/`<!DOCTYPE …>` tal cual): solo se agrega `<notations><technical><fingering>` a las notas de la mano
pedida. No se re-exporta con music21, así no se pierde nada de lo que el usuario editó.

De pianoplayer se usa solo el optimizador (`pianoplayer.hand.Hand`) y su modelo de nota (`INote`, `keypos`). Las
notas se leen acá (mismo recorrido de MusicXML que pianoplayer, pero con la regla de manos del proyecto y ordenadas
en el tiempo), así cada dedo vuelve a su elemento `<note>` sin tener que aparear nada.

Mano (misma regla que docs/audio.md, "Mano de cada nota"): en una parte de varios pentagramas, el de arriba
(`<staff>1`) es la derecha y los demás la izquierda; una parte de un pentagrama va por su primera clave (fa =
izquierda, otra = derecha).

Qué notas llevan dedo: todas las de la mano pedida con altura, salvo las de adorno (`<grace>`), las notas guía
(`<cue>`) y las que continúan una ligadura (no se vuelven a tocar). Si una nota ya trae `<fingering>` (por ejemplo,
escrita por el usuario), se respeta: pianoplayer la usa de ancla y no se le agrega otro.

Marca de lo sugerido (E5-09): cada dedo agregado va en **su propio** `<technical id="sug-N">` (el `id` de
`<technical>` es el atributo estándar de MusicXML 3.1/4.0; `<fingering>` no tiene `id`). Así el frontend distingue los
sugeridos de los escritos a mano aunque estos traigan `placement` (MuseScore y Finale lo ponen). Los `id` no
repiten ninguno del documento.
"""

from __future__ import annotations

import logging
import re
import xml.etree.ElementTree as ET
from dataclasses import dataclass

from pianoplayer.hand import Hand
from pianoplayer.models import INote, keypos

from .analysis import AnalysisError, check_musicxml

log = logging.getLogger(__name__)

HANDS = ("both", "right", "left")
MAX_DEPTH = 7  # cuántas notas mira para adelante como mucho (pianoplayer llega a 9: 5^9 combinaciones, muy lento)
TAIL_PADDING = 11  # notas de relleno al final: pianoplayer trata distinto las últimas 10 (ver _Hand)
CHORD_STAGGER = 0.05  # como pianoplayer: un acorde se ve como notas casi juntas, de abajo hacia arriba
STEP_SEMITONE = {"C": 0, "D": 2, "E": 4, "F": 5, "G": 7, "A": 9, "B": 11}
AFTER_NOTATIONS = ("lyric", "play", "listen")  # en <note>, <notations> va antes que estos

UNSUPPORTED = "No puedo poner digitación en esta partitura: el MusicXML no tiene el formato esperado."


class FingeringError(AnalysisError):
    """Error para el usuario (en español)."""


@dataclass
class NoteRef:
    el: ET.Element
    hand: str
    start: float
    duration: float
    midi: int
    name: str  # como pianoplayer: "C", "F#", "B-"
    octave: int
    measure: int  # desde 1, por posición
    plays: bool  # False: adorno, nota guía o continuación de ligadura
    preset: int  # dedo ya escrito (0 si no hay)


def _int(text: str | None, default: int = 0) -> int:
    try:
        return int(round(float((text or "").strip())))
    except ValueError:
        return default


def _existing_finger(note_el: ET.Element) -> int:
    for f in note_el.findall("./notations/technical/fingering"):
        value = (f.text or "").strip().lstrip("+-")
        if value.isdigit() and 1 <= int(value) <= 5:
            return int(value)
    return 0


def _has_fingering(note_el: ET.Element) -> bool:
    return note_el.find("./notations/technical/fingering") is not None


def _read_notes(root: ET.Element) -> list[NoteRef]:
    """Recorre las partes como lo haría un reproductor: divisiones, `<backup>`, `<forward>`, `<chord/>`."""
    notes: list[NoteRef] = []
    for part in root.findall("part"):
        staves = 1
        first_clef: str | None = None
        for attrs in part.iter("attributes"):
            staves = max(staves, _int(attrs.findtext("staves"), 1))
            if first_clef is None:
                clef = attrs.find("clef")
                if clef is not None:
                    first_clef = (clef.findtext("sign") or "").strip().upper()
        staves = max([staves] + [_int(n.findtext("staff"), 1) for n in part.iter("note")])

        def hand_of(staff: int) -> str:
            if staves >= 2:
                return "right" if staff <= 1 else "left"
            return "left" if first_clef == "F" else "right"

        divisions = 1
        measure_start = 0.0
        for m_idx, measure in enumerate(part.findall("measure")):
            pos = measure_start
            measure_end = measure_start
            last_start = measure_start
            for child in measure:
                if child.tag == "attributes":
                    d = _int(child.findtext("divisions"), 0)
                    if d > 0:
                        divisions = d
                    continue
                if child.tag in ("backup", "forward"):
                    dur = _int(child.findtext("duration")) / divisions
                    pos = max(measure_start, pos - dur) if child.tag == "backup" else pos + dur
                    measure_end = max(measure_end, pos)
                    continue
                if child.tag != "note":
                    continue
                grace = child.find("grace") is not None
                dur = 0.0 if grace else _int(child.findtext("duration")) / divisions
                if child.find("chord") is not None:
                    start = last_start
                else:
                    start = pos
                    last_start = pos
                    pos += dur
                measure_end = max(measure_end, start + dur)
                pitch = child.find("pitch")
                if pitch is None or child.find("rest") is not None:
                    continue
                step = (pitch.findtext("step") or "").strip().upper()
                if step not in STEP_SEMITONE or pitch.findtext("octave") is None:
                    continue
                alter = _int(pitch.findtext("alter"))
                octave = _int(pitch.findtext("octave"))
                ties = {t.get("type") for t in child.findall("tie")}
                notes.append(NoteRef(
                    el=child,
                    hand=hand_of(_int(child.findtext("staff"), 1)),
                    start=start,
                    duration=dur,
                    midi=(octave + 1) * 12 + STEP_SEMITONE[step] + alter,
                    name=step + ("#" * alter if alter > 0 else "-" * -alter),
                    octave=octave,
                    measure=m_idx + 1,
                    plays=not grace and child.find("cue") is None and dur > 0 and not (ties & {"stop", "continue"}),
                    preset=_existing_finger(child),
                ))
            measure_start = max(measure_end, pos)
    return notes


class _Hand(Hand):
    """`Hand` de pianoplayer con la búsqueda acotada a `MAX_DEPTH` notas.

    pianoplayer elige cuántas notas mirar según cuántas entran en 3,5 negras (de 4 a 9) y, en las últimas 10 notas,
    mira 9 siempre: con notas rápidas o al final de la pieza tarda segundos por nota. Acá se acota la profundidad y
    se agregan notas de relleno al final (en un compás de más, que no se procesa), así las últimas notas reales se
    calculan igual que las demás y nunca se entra en el modo "final" de 9 notas.
    """

    def optimize_seq(self, nseq, istart):
        if not self.autodepth:
            return super().optimize_seq(nseq, istart)
        if nseq[0].isChord:
            depth = max(3, nseq[0].NinChord - nseq[0].chordnr + 1)
        else:
            depth = 9
            for i in (4, 5, 6, 7, 8, 9):
                if nseq[i - 1].time - nseq[0].time > 3.5:
                    depth = i
                    break
        self.autodepth = False
        self.depth = min(depth, MAX_DEPTH)
        try:
            return super().optimize_seq(nseq, istart)
        finally:
            self.autodepth = True


def _fingers_for_hand(notes: list[NoteRef], hand: str) -> dict[int, int]:
    """Corre pianoplayer con las notas de una mano. Devuelve {id(elemento): dedo}."""
    playing = [n for n in notes if n.hand == hand and n.plays]
    # Misma altura en el mismo momento (dos voces en unísono): se toca una vez, con la más larga.
    groups: dict[float, dict[int, NoteRef]] = {}
    for n in playing:
        key = round(n.start, 6)
        same = groups.setdefault(key, {})
        if n.midi not in same or n.duration > same[n.midi].duration:
            same[n.midi] = n
    seq: list[tuple[INote, NoteRef]] = []
    chord_id = 0
    for start in sorted(groups):
        group = sorted(groups[start].values(), key=lambda n: n.midi)
        count = len(group)
        for j, ref in enumerate(group):
            an = INote()
            an.name, an.octave, an.pitch = ref.name, ref.octave, ref.midi
            an.x = keypos(an)
            an.isBlack = ref.midi % 12 in (1, 3, 6, 8, 10)
            an.isChord = count > 1
            an.chordnr, an.NinChord = j, count
            an.chordID = chord_id
            an.noteID = len(seq)
            an.measure = ref.measure
            an.time = start - CHORD_STAGGER * (count - j - 1)
            an.duration = ref.duration + CHORD_STAGGER * (count - 1)
            an.fingering = ref.preset
            an.is_anchor = bool(ref.preset)
            seq.append((an, ref))
        if count > 1:
            chord_id += 1
    if not seq:
        return {}
    last = seq[-1][0]
    padding = []
    for k in range(1, TAIL_PADDING + 1):
        pad = INote()
        pad.name, pad.octave, pad.pitch, pad.x, pad.isBlack = last.name, last.octave, last.pitch, last.x, last.isBlack
        pad.time, pad.duration, pad.noteID = last.time + 4 * k, 1.0, len(seq) + k
        pad.measure = last.measure + 1  # generate() corta ahí: el relleno solo sirve para mirar adelante
        padding.append(pad)
    h = _Hand(noteseq=[an for an, _ in seq] + padding, side=hand, size="M")
    h.verbose = False
    h.generate(0, last.measure + 1)  # procesa los compases 0 a last.measure
    out: dict[int, int] = {}
    by_time_pitch: dict[tuple[float, int], int] = {}
    for an, ref in seq:
        try:
            finger = abs(int(an.fingering))
        except (TypeError, ValueError):
            continue
        if 1 <= finger <= 5:
            out[id(ref.el)] = finger
            by_time_pitch[(round(ref.start, 6), ref.midi)] = finger
    # Las notas en unísono que se dejaron afuera llevan el mismo dedo.
    for n in playing:
        if id(n.el) not in out and (round(n.start, 6), n.midi) in by_time_pitch:
            out[id(n.el)] = by_time_pitch[(round(n.start, 6), n.midi)]
    return out


SUGGESTED_ID_PREFIX = "sug-"


def _id_maker(root: ET.Element):
    """Devuelve una función que da ids `sug-N` que no están en el documento."""
    taken = {el.get("id") for el in root.iter() if el.get("id")}
    counter = 0

    def make() -> str:
        nonlocal counter
        while True:
            counter += 1
            candidate = f"{SUGGESTED_ID_PREFIX}{counter}"
            if candidate not in taken:
                taken.add(candidate)
                return candidate

    return make


def _add_fingering(note_el: ET.Element, finger: int, hand: str, suggested_id: str) -> None:
    notations = note_el.find("notations")
    if notations is None:
        notations = ET.Element("notations")
        children = list(note_el)
        index = next((i for i, c in enumerate(children) if c.tag in AFTER_NOTATIONS), len(children))
        note_el.insert(index, notations)
    # Un <technical> propio, marcado como sugerido (en <notations> puede haber varios).
    technical = ET.SubElement(notations, "technical", {"id": suggested_id})
    f = ET.SubElement(technical, "fingering", {"placement": "above" if hand == "right" else "below"})
    f.text = str(finger)


_ROOT_START = re.compile(r"<score-partwise\b")
_ROOT_END = "</score-partwise>"


def add_fingering(text: str, hands: str = "both") -> tuple[str, int, int]:
    """Devuelve (MusicXML con digitación, notas a las que se les puso dedo, notas que quedaron sin dedo).

    "Sin dedo": notas que se tocan pero para las que pianoplayer no encontró una posición posible (pasa con pocas
    notas, en acordes o repeticiones muy apretadas); no se inventa uno. Lanza `AnalysisError` en español.
    """
    if hands not in HANDS:
        raise FingeringError("Elegí la mano: las dos, la derecha o la izquierda.")
    check_musicxml(text)
    parser = ET.XMLParser(target=ET.TreeBuilder(insert_comments=True, insert_pis=True))
    try:
        root = ET.fromstring(text.lstrip("﻿").encode("utf-8"), parser=parser)
    except ET.ParseError as exc:  # check_musicxml ya lo revisó; por las dudas
        raise FingeringError("No pude leer la partitura: no parece un MusicXML válido.") from exc
    start = _ROOT_START.search(text)
    end = text.rfind(_ROOT_END)
    if root.tag != "score-partwise" or start is None or end < 0:
        raise FingeringError(UNSUPPORTED)

    notes = _read_notes(root)
    wanted = ("right", "left") if hands == "both" else (hands,)
    if not any(n.plays and n.hand in wanted for n in notes):
        which = {"both": "", "right": " para la mano derecha", "left": " para la mano izquierda"}[hands]
        raise FingeringError(f"La partitura no tiene notas{which}.")

    added = missing = 0
    new_id = _id_maker(root)
    for hand in wanted:
        try:
            fingers = _fingers_for_hand(notes, hand)
        except Exception as exc:  # noqa: BLE001 - un error de pianoplayer no puede llegarle crudo al usuario
            log.exception("pianoplayer falló con la mano %s", hand)
            raise FingeringError("No pude calcular la digitación de esta partitura.") from exc
        for n in notes:
            finger = fingers.get(id(n.el))
            if n.hand != hand or not n.plays or _has_fingering(n.el):
                continue
            if finger:
                _add_fingering(n.el, finger, hand, new_id())
                added += 1
            else:
                missing += 1

    # Se conserva el texto de antes y después de la raíz (<?xml …?>, <!DOCTYPE …>, comentarios) tal cual.
    body = ET.tostring(root, encoding="unicode")
    if missing:
        log.info("Digitación: %d notas con dedo, %d sin dedo", added, missing)
    return text[: start.start()] + body + text[end + len(_ROOT_END):], added, missing
