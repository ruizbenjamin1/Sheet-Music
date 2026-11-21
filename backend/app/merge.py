"""Une el MusicXML de varias páginas en una sola partitura."""

from __future__ import annotations

import copy
import json
import logging
import xml.etree.ElementTree as ET
from collections import Counter
from dataclasses import dataclass, field
from fractions import Fraction

from music21 import converter, meter, stream
from music21.musicxml.m21ToXml import GeneralObjectExporter


def _staves(n: int) -> str:
    return f"{n} pentagrama" if n == 1 else f"{n} pentagramas"


# Compositores que no son de verdad: los escriben oemer ("Transcribed by Oemer") o music21
# cuando la partitura no trae uno.
INVENTED_COMPOSERS = {"transcribed by oemer", "music21"}
XML_DECLARATION = '<?xml version="1.0" encoding="UTF-8"?>' + chr(10)


# Marca que deja el lector con IA (`omr/claude_score.py`) cuando el título lo leyó de la hoja.
TITLE_READ_FIELD = "omr-title-read"
# Marca que deja el lector con IA con los compases dudosos de la página (E2-06): un JSON con una
# lista de {"measure": <posición del compás en la página, desde 1>, "reason": "<texto>"}.
# Es interna: no sale en el MusicXML final (los dudosos van en `doubtful_measures` del trabajo).
DOUBTFUL_FIELD = "omr-doubtful-measures"
MAX_REASON_CHARS = 160

log = logging.getLogger(__name__)


def read_title(xml: str) -> str | None:
    """El título de la página si está marcado como leído de la hoja (lector con IA); si no, None."""
    try:
        root = ET.fromstring(xml.encode("utf-8") if isinstance(xml, str) else xml)
    except ET.ParseError:
        return None
    marked = any(
        f.get("name") == TITLE_READ_FIELD for f in root.iter("miscellaneous-field")
    )
    title = (root.findtext("work/work-title") or "").strip()
    return title if marked and title else None


def _drop_invented_metadata(xml: str, title: str | None = None) -> str:
    """Saca el título y el compositor que inventan el motor y music21.

    oemer pone como título el nombre de la imagen temporal ("Upload", "Page_01") y como
    compositor "Transcribed by Oemer"; music21 completa con "Music21 Fragment" y "Music21".
    El OMR no lee títulos, así que el título queda vacío y el frontend muestra el nombre
    del archivo. La excepción es `title`: el que leyó el lector con IA de la hoja.
    """
    root = ET.fromstring(xml)
    for tag in ("work", "movement-number", "movement-title"):
        for el in root.findall(tag):
            root.remove(el)
    for iden in root.findall("identification"):
        for misc in iden.findall("miscellaneous"):
            for misc_field in misc.findall("miscellaneous-field"):
                if misc_field.get("name") in (TITLE_READ_FIELD, DOUBTFUL_FIELD):
                    misc.remove(misc_field)
            if len(misc) == 0:
                iden.remove(misc)
    if title:
        work = ET.Element("work")
        ET.SubElement(work, "work-title").text = title
        root.insert(0, work)
    for iden in root.findall("identification"):
        for creator in iden.findall("creator"):
            if (creator.text or "").strip().lower() in INVENTED_COMPOSERS:
                iden.remove(creator)
    return XML_DECLARATION + ET.tostring(root, encoding="unicode")


SKIPPED_PAGE = "La página {n} se leyó con {got} en vez de {want}; la salteé."


def clean_reason(text: object) -> str:
    """Una línea y corta: el motivo se muestra en la app."""
    return " ".join(text.split())[:MAX_REASON_CHARS] if isinstance(text, str) else ""


def read_doubtful(xml: str) -> list[tuple[int, str]]:
    """Compases dudosos que marcó el lector con IA en una página: [(posición desde 1, motivo)]."""
    try:
        root = ET.fromstring(xml.encode("utf-8") if isinstance(xml, str) else xml)
    except ET.ParseError:
        return []
    out: list[tuple[int, str]] = []
    for f in root.iter("miscellaneous-field"):
        if f.get("name") != DOUBTFUL_FIELD:
            continue
        try:
            items = json.loads(f.text or "[]")
        except json.JSONDecodeError:
            log.warning("La marca de compases dudosos no es JSON; la ignoro")
            continue
        for item in items if isinstance(items, list) else []:
            if not isinstance(item, dict):
                continue
            pos, reason = item.get("measure"), clean_reason(item.get("reason"))
            if isinstance(pos, int) and not isinstance(pos, bool) and pos >= 1 and reason:
                out.append((pos, reason))
    return out


# "Las notas de la mano derecha no completan el compás." Si en un mismo pentagrama una voz es
# corta y otra larga: "no cierran el compás".
MEASURE_PROBLEM = "Las notas de {who} {what}."
SHORT, LONG, BOTH = "no completan el compás", "se pasan del compás", "no cierran el compás"
_TOLERANCE = Fraction(1, 1000)


def _problem_text(problems: dict[int, str], total: int) -> list[str]:
    """{pentagrama: problema} -> frases. Con piano (2 pentagramas) dice qué mano; si no, en general."""
    if total != 2:
        kinds = set(problems.values())
        return [f"Las notas {kinds.pop() if len(kinds) == 1 else BOTH}."]
    if len(problems) == 2 and len(set(problems.values())) == 1:
        return [MEASURE_PROBLEM.format(who="las dos manos", what=problems[0])]
    hands = {0: "la mano derecha", 1: "la mano izquierda"}
    return [MEASURE_PROBLEM.format(who=hands[i], what=problems[i]) for i in sorted(problems)]


def _voice_lengths(measure: stream.Measure) -> list[Fraction]:
    """Hasta dónde llega cada voz del compás, en negras, desde el principio del compás."""
    groups = [list(v.notesAndRests) for v in measure.voices]
    direct = list(measure.getElementsByClass("GeneralNote"))
    if direct:
        groups.append(direct)
    return [
        Fraction(max(float(e.offset) + float(e.quarterLength) for e in elements)).limit_denominator(192)
        for elements in groups
        if elements
    ]


def _bar_lengths(measures: list[stream.Measure], fallback: Fraction | None) -> list[Fraction | None]:
    """Lo que dura cada compás según el compás (time signature) vigente.

    Si la parte no trae ninguno (oemer no lo escribe), se usa `fallback`.
    """
    bars: list[Fraction | None] = []
    bar: Fraction | None = None
    for m in measures:
        ts = m.timeSignature or next(iter(m.getElementsByClass(meter.TimeSignature)), None)
        if ts is not None:
            bar = Fraction(float(ts.barDuration.quarterLength)).limit_denominator(192)
        bars.append(bar)
    return bars if bar is not None else [fallback] * len(measures)


def find_incomplete_measures(parts: list[stream.Stream]) -> dict[int, list[str]]:
    """Compases (por número) con alguna voz que no suma lo que dura el compás, con el motivo.

    Sin compás escrito (oemer), la duración es el largo más común de los compases de todos los
    pentagramas. El primer compás puede ser una anacrusa: si es más corto pero todas las voces de
    todos los pentagramas llegan al mismo lugar, no se marca (y en ese caso tampoco el último, si
    también es parejo y corto: suele completarla).
    """
    problems: dict[int, dict[int, str]] = {}  # número de compás -> {pentagrama: problema}
    all_measures = [list(part.getElementsByClass(stream.Measure)) for part in parts]
    all_lengths = [[_voice_lengths(m) for m in measures] for measures in all_measures]
    all_bars = [_bar_lengths(measures, None) for measures in all_measures]
    if all(b is None for bars in all_bars for b in bars):
        common = Counter(max(ls) for lengths in all_lengths for ls in lengths if ls).most_common(1)
        fallback = common[0][0] if common else None
        all_bars = [[fallback] * len(measures) for measures in all_measures]

    def even_and_short(pos: int) -> bool:
        """El compás `pos` es igual de corto en todas las voces de todos los pentagramas."""
        ends: list[Fraction] = []
        for lengths, bars in zip(all_lengths, all_bars):
            if not lengths or not lengths[pos] or bars[pos] is None:
                return False
            if max(lengths[pos]) >= bars[pos] - _TOLERANCE:
                return False
            ends += lengths[pos]
        return bool(ends) and max(ends) - min(ends) <= _TOLERANCE

    pickup = even_and_short(0)
    skip_last = pickup and even_and_short(-1)
    for index, (measures, lengths, bars) in enumerate(zip(all_measures, all_lengths, all_bars)):
        for pos, (m, ls, want) in enumerate(zip(measures, lengths, bars)):
            if want is None or not ls:
                continue
            if (pos == 0 and pickup) or (pos == len(measures) - 1 and skip_last):
                continue
            short = any(want - x > _TOLERANCE for x in ls)
            long = any(x - want > _TOLERANCE for x in ls)
            if short or long:
                what = BOTH if short and long else SHORT if short else LONG
                problems.setdefault(int(m.number), {})[index] = what
    return {number: _problem_text(p, len(parts)) for number, p in problems.items()}


@dataclass
class MergedScore:
    musicxml: str
    warnings: list[str] = field(default_factory=list)
    # [{"measure": <número después de renumerar>, "reason": "<texto>"}], en orden de compás.
    doubtful_measures: list[dict] = field(default_factory=list)


def merge_score(pages_xml: list[str], skipped_message: str = SKIPPED_PAGE) -> MergedScore:
    """Une las páginas como `merge_pages` y además junta los compases dudosos (E2-06).

    Dudosos son los que marcó el lector con IA (porque no estaba segura, o porque al convertir
    hubo que completarlos o recortarlos) y los que, ya unidos, tienen alguna voz que no suma lo que
    dura el compás (pasa con Audiveris y oemer). Los números son los de después de renumerar; los
    de una página salteada no cuentan.
    """
    if not pages_xml:
        raise ValueError("merge_pages necesita al menos una página")

    warnings: list[str] = []
    title = read_title(pages_xml[0])
    scores = [converter.parseData(xml, format="musicxml") for xml in pages_xml]
    base = scores[0]
    base_parts = list(base.parts)
    doubts: dict[int, list[str]] = {}

    def measures_so_far() -> int:
        return len(base_parts[0].getElementsByClass(stream.Measure)) if base_parts else 0

    def add_doubts(xml: str, offset: int) -> None:
        for pos, reason in read_doubtful(xml):
            doubts.setdefault(offset + pos, []).append(reason)

    add_doubts(pages_xml[0], 0)
    for page_no, score in enumerate(scores[1:], start=2):
        parts = list(score.parts)
        if len(parts) != len(base_parts):
            warnings.append(
                skipped_message.format(n=page_no, got=_staves(len(parts)), want=_staves(len(base_parts)))
            )
            continue
        add_doubts(pages_xml[page_no - 1], measures_so_far())
        for target, part in zip(base_parts, parts):
            for measure in part.getElementsByClass(stream.Measure):
                target.append(copy.deepcopy(measure))

    total = measures_so_far()
    for part in base_parts:
        for number, measure in enumerate(part.getElementsByClass(stream.Measure), start=1):
            measure.number = number

    for number, reasons in find_incomplete_measures(base_parts).items():
        doubts.setdefault(number, []).extend(reasons)

    doubtful = []
    for number in sorted(doubts):
        if not 1 <= number <= total:
            log.warning("Compás dudoso %s fuera de la partitura (%s compases); lo ignoro", number, total)
            continue
        reason = " ".join(dict.fromkeys(doubts[number]))  # sin repetir, en orden
        doubtful.append({"measure": number, "reason": clean_reason(reason)})

    # Sin makeNotation: si no, music21 "arregla" los compases que no cierran (oemer deja muchos),
    # mueve notas de un compás a otro y agrega compases vacíos. Hay que respetar lo que leyó el motor.
    exporter = GeneralObjectExporter(base)
    exporter.makeNotation = False
    xml_bytes = exporter.parse()
    return MergedScore(_drop_invented_metadata(xml_bytes.decode("utf-8"), title), warnings, doubtful)


def merge_pages(pages_xml: list[str], skipped_message: str = SKIPPED_PAGE) -> tuple[str, list[str]]:
    """Devuelve (musicxml, avisos).

    Siempre renumera los compases (oemer repite números, aun en una sola página) y saca
    el título y compositor inventados. Si una página se leyó con otra cantidad de
    pentagramas que la primera, se saltea y se avisa (no se puede saber a qué pentagrama
    corresponde cada uno). `skipped_message` es el texto de ese aviso, con `{n}` (número de
    página), `{got}` y `{want}` (cantidad de pentagramas). Para los compases dudosos, ver
    `merge_score`.
    """
    merged = merge_score(pages_xml, skipped_message)
    return merged.musicxml, merged.warnings
