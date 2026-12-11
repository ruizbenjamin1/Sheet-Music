/**
 * Explicación de la pieza (E5-04): el formato que devuelve el backend (`result` de
 * `GET /api/explain/{id}`, ver docs/omr.md "Explicación (E5-02)"), limpio y con las cuentas que usa
 * la pantalla "Entender" (qué partes tocan un compás, textos de compases).
 *
 * Compases desde 1, como el backend (índice de la app = compás − 1).
 * Sin dependencias del navegador más allá del DOM del XML: se prueba con `node --test`.
 */
// Con extensión para que las pruebas (`node --test`) puedan importar este archivo.
import { indexNotes, parseMusicXml } from './scoreEdit.ts'
import { scoreKey } from './scorePrefs.ts'

export type ExplainSection = { start: number; end: number; label: string; title: string; text: string }
export type ExplainPhrase = { start: number; end: number; text: string }
export type ExplainDifficulty = { measures: number[]; text: string }

export type Explanation = {
  summary: string
  key_points: string[]
  sections: ExplainSection[]
  phrases: ExplainPhrase[]
  difficulties: ExplainDifficulty[]
  practice_tips: string[]
  /** `claude` (con IA) o `simple` (armada con el análisis, sin IA). */
  source: string
  /** La IA falló y se usó la simple. */
  fallback: boolean
}

/** Lo que se guarda en el dispositivo por partitura (ver `saveExplanation` en lib/library). */
export type SavedExplanation = {
  /** `scoreKey` del MusicXML original (la misma clave que "Lo que se recuerda de cada partitura"). */
  key: string
  /** `contentKey` de la partitura con la que se pidió: si cambia, la explicación puede no coincidir. */
  contentKey: string
  explanation: Explanation
  /** Avisos del trabajo (por ejemplo, que la IA falló y se usó la simple). */
  warnings: string[]
  savedAt: number
}

/** Hasta cuántos elementos por lista se aceptan (el backend ya recorta a 30). */
const MAX_ITEMS = 60

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function texts(value: unknown): string[] {
  return Array.isArray(value) ? value.map(text).filter(Boolean).slice(0, MAX_ITEMS) : []
}

function measureNumber(value: unknown, measures: number): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= measures ? value : null
}

/** Inicio y fin válidos (desde 1, inicio ≤ fin, el fin recortado al último compás). */
function span(item: Record<string, unknown>, measures: number): { start: number; end: number } | null {
  const start = measureNumber(item.start, measures)
  if (start === null) return null
  const rawEnd = typeof item.end === 'number' && Number.isInteger(item.end) ? Math.min(item.end, measures) : start
  return { start, end: Math.max(start, rawEnd) }
}

function objects(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value)
    ? value.filter((v): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)).slice(0, MAX_ITEMS)
    : []
}

/**
 * Deja la explicación en el formato esperado: textos sin espacios de más, partes con compases que
 * existen (`measures` = cantidad de compases de la partitura), listas siempre presentes. Si no tiene
 * resumen, `null` (no sirve para mostrar).
 */
export function cleanExplanation(raw: unknown, measures = Infinity): Explanation | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const r = raw as Record<string, unknown>
  const summary = text(r.summary)
  if (!summary) return null
  const sections: ExplainSection[] = []
  for (const s of objects(r.sections)) {
    const range = span(s, measures)
    const body = text(s.text)
    if (!range || !(body || text(s.title))) continue
    sections.push({ ...range, label: text(s.label), title: text(s.title), text: body })
  }
  const phrases: ExplainPhrase[] = []
  for (const p of objects(r.phrases)) {
    const range = span(p, measures)
    const body = text(p.text)
    if (range && body) phrases.push({ ...range, text: body })
  }
  const difficulties: ExplainDifficulty[] = []
  for (const d of objects(r.difficulties)) {
    const body = text(d.text)
    if (!body) continue
    const list = Array.isArray(d.measures) ? d.measures.map((m) => measureNumber(m, measures)) : []
    const clean = [...new Set(list.filter((m): m is number => m !== null))].sort((a, b) => a - b)
    difficulties.push({ measures: clean, text: body })
  }
  return {
    summary,
    key_points: texts(r.key_points),
    sections,
    phrases,
    difficulties,
    practice_tips: texts(r.practice_tips),
    source: text(r.source) || 'simple',
    fallback: r.fallback === true,
  }
}

/**
 * Clave del **contenido musical** de la partitura: notas (parte, compás, pentagrama, voz, momento,
 * altura, figura, silencio, acorde, adorno), no el texto. Así no cambia si solo cambia la forma de
 * escribir el XML ni por la digitación (E5-05), y sí cambia al corregir una nota.
 */
export function contentKey(xml: string): string {
  let notes
  try {
    notes = indexNotes(parseMusicXml(xml))
  } catch {
    return scoreKey(xml)
  }
  const digest = notes
    .map((n) =>
      [n.partId, n.measure, n.staff, n.voice, Math.round(n.onset * 1e6), n.midi ?? 'r', n.type ?? '', n.dots, n.chord ? 1 : 0, n.grace ? 1 : 0].join(','),
    )
    .join(';')
  return scoreKey(digest)
}

/** Lo que explica un compás (desde 1): la sección, la frase y las dificultades que lo incluyen. */
export function partsAt(explanation: Explanation, measure: number) {
  return {
    section: explanation.sections.find((s) => s.start <= measure && measure <= s.end) ?? null,
    phrase: explanation.phrases.find((p) => p.start <= measure && measure <= p.end) ?? null,
    difficulties: explanation.difficulties.filter((d) => d.measures.includes(measure)),
  }
}

/** Los compases de `start` a `end` (desde 1). */
export function measuresBetween(start: number, end: number): number[] {
  const out: number[] = []
  for (let m = start; m <= end && out.length < 2000; m++) out.push(m)
  return out
}

/** "Compás 4", "Compases 1 a 4". */
export function rangeText(start: number, end: number): string {
  return start === end ? `Compás ${start}` : `Compases ${start} a ${end}`
}

/** "Compás 4", "Compases 4 y 8", "Compases 2, 4 y 8". */
export function measuresText(measures: readonly number[]): string {
  if (measures.length === 0) return ''
  if (measures.length === 1) return `Compás ${measures[0]}`
  return `Compases ${measures.slice(0, -1).join(', ')} y ${measures[measures.length - 1]}`
}
