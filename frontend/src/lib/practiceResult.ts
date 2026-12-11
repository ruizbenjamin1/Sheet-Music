/**
 * Resultado al terminar de practicar (E4-05), sin React ni DOM (pruebas en
 * tests/practiceResult.test.ts, `npm test`): porcentaje, intensidad de los compases con errores,
 * qué rango practicar después y el mejor resultado de cada partitura (en el dispositivo).
 *
 * Compases desde 0 adentro (como `PlayStep.measure`); los textos y la partitura usan desde 1.
 */
import { handsFor, type HandChoice } from './activeKeys.ts'
import type { PlayScore } from './playback.ts'
import type { MeasureCount } from './practice.ts'
import { MAX_SCORES } from './scorePrefs.ts'

/** Modo de práctica (el mismo que `PracticeMode` de `practiceView.ts`). */
export type ResultMode = 'wait' | 'tempo'

/** Lo que hace falta de una sesión terminada (Esperar o Con tempo). */
export type ResultInput = {
  mode?: 'tempo'
  correct: number
  wrong: number
  onTime?: number
  early?: number
  late?: number
  missed?: number
  measures: readonly (MeasureCount & { missed?: number })[]
}

/**
 * Porcentaje de notas bien, entero hacia abajo (100 % solo si no hubo ningún error), o `null` si
 * no hay nada que contar.
 * - Esperar: bien / (bien + equivocadas).
 * - Con tempo: (a tiempo + temprano + tarde) / (notas esperadas + equivocadas), con notas
 *   esperadas = tocadas + faltaron.
 */
export function resultPercent(s: ResultInput): number | null {
  const total = s.correct + s.wrong + (s.mode === 'tempo' ? (s.missed ?? 0) : 0)
  if (total === 0) return null
  return Math.floor((s.correct / total) * 100)
}

/** Errores de un compás: equivocadas + faltaron (con tempo). */
function errorsOf(m: MeasureCount & { missed?: number }): number {
  return m.wrong + (m.missed ?? 0)
}

/** Un compás con errores para pintar: `measure` desde 1, `level` 1 (1 error), 2 (2) o 3 (3 o más). */
export type MeasureHeat = { measure: number; errors: number; level: 1 | 2 | 3 }

/** Los compases con errores, en orden, con la intensidad del tinte según cuántos. */
export function measureHeat(measures: readonly (MeasureCount & { missed?: number })[] | null | undefined): MeasureHeat[] {
  if (!measures) return []
  const out: MeasureHeat[] = []
  for (const m of measures) {
    const errors = errorsOf(m)
    if (errors > 0) out.push({ measure: m.measure + 1, errors, level: errors >= 3 ? 3 : errors === 2 ? 2 : 1 })
  }
  return out.sort((a, b) => a.measure - b.measure)
}

/** Los `n` compases con más errores (desde 1; a igual cantidad, el primero), en ese orden. */
export function worstMeasures(heat: readonly MeasureHeat[], n = 3): number[] {
  return [...heat]
    .sort((a, b) => b.errors - a.errors || a.measure - b.measure)
    .slice(0, n)
    .map((h) => h.measure)
}

/** Lo más largo que se propone practicar de una vez con "Practicar estos compases". */
export const MAX_PRACTICE_SPAN = 8

/**
 * Qué compases practicar después (desde 0, `to` inclusive), o `null` si no hubo errores.
 * Del primero al último con errores si entran en `MAX_PRACTICE_SPAN` compases; si están más
 * separados, la ventana de `MAX_PRACTICE_SPAN` compases seguidos con más errores (a igualdad, la
 * más corta y después la primera), recortada del primero al último compás con errores que tiene.
 */
export function practiceRange(
  measures: readonly (MeasureCount & { missed?: number })[] | null | undefined,
  maxSpan = MAX_PRACTICE_SPAN,
): { from: number; to: number } | null {
  const bad = (measures ?? [])
    .filter((m) => errorsOf(m) > 0)
    .map((m) => ({ measure: m.measure, errors: errorsOf(m) }))
    .sort((a, b) => a.measure - b.measure)
  if (bad.length === 0) return null
  const first = bad[0].measure
  const last = bad[bad.length - 1].measure
  if (last - first + 1 <= maxSpan) return { from: first, to: last }
  let best: { from: number; to: number; errors: number } | null = null
  for (let i = 0; i < bad.length; i++) {
    let errors = 0
    let j = i
    while (j < bad.length && bad[j].measure - bad[i].measure < maxSpan) errors += bad[j++].errors
    const candidate = { from: bad[i].measure, to: bad[j - 1].measure, errors }
    if (
      !best ||
      candidate.errors > best.errors ||
      (candidate.errors === best.errors && candidate.to - candidate.from < best.to - best.from)
    ) {
      best = candidate
    }
  }
  return best && { from: best.from, to: best.to }
}

/** Primer y último compás (desde 0) con notas de esa mano en la pieza, o `null` si no tiene. */
export function pieceSpan(score: PlayScore, choice: HandChoice): { first: number; last: number } | null {
  const hands = handsFor(choice)
  let first = Infinity
  let last = -Infinity
  for (const step of score.steps) {
    if (!step.notes.some((n) => hands.includes(n.hand))) continue
    first = Math.min(first, step.measure)
    last = Math.max(last, step.measure)
  }
  return first === Infinity ? null : { first, last }
}

/** Primer y último compás (desde 0) que cubrió la sesión (los que tenían notas para tocar). */
export function sessionSpan(measures: readonly MeasureCount[]): { first: number; last: number } | null {
  if (measures.length === 0) return null
  let first = Infinity
  let last = -Infinity
  for (const m of measures) {
    first = Math.min(first, m.measure)
    last = Math.max(last, m.measure)
  }
  return { first, last }
}

/** Si la sesión cubrió toda la pieza (de esa mano): solo eso cuenta para el mejor resultado. */
export function coversWholePiece(measures: readonly MeasureCount[], score: PlayScore, choice: HandChoice): boolean {
  const piece = pieceSpan(score, choice)
  const done = sessionSpan(measures)
  if (!piece || !done) return false
  return done.first <= piece.first && done.last >= piece.last
}

/** "(compases 3 a 5)" o "(compás 4)" (desde 0 → texto desde 1). */
export function rangeText(span: { first: number; last: number }): string {
  return span.first === span.last ? `(compás ${span.first + 1})` : `(compases ${span.first + 1} a ${span.last + 1})`
}

/** "compás 4", "compases 3 y 7", "compases 4, 3 y 7" (desde 1, en el orden dado). */
export function measureList(measures: readonly number[]): string {
  if (measures.length === 0) return ''
  if (measures.length === 1) return `compás ${measures[0]}`
  return `compases ${measures.slice(0, -1).join(', ')} y ${measures[measures.length - 1]}`
}

// ---------- Mejor resultado por partitura ----------

/** Un mejor resultado guardado: `p` porcentaje, `d` cuándo (ms), `s` velocidad (con tempo, %). */
export type BestRecord = { p: number; d: number; s?: number }
/** Por partitura: `t` última vez que se guardó algo (para olvidar las viejas) y un mejor por modo y mano. */
type BestEntry = { t: number; r: Record<string, BestRecord> }
export type BestStore = Record<string, BestEntry>

/** Clave dentro de la partitura: modo y mano ("tempo.right"). */
export function bestSlot(mode: ResultMode, hands: HandChoice): string {
  return `${mode}.${hands}`
}

function validRecord(value: unknown): BestRecord | null {
  if (!value || typeof value !== 'object') return null
  const v = value as Record<string, unknown>
  if (typeof v.p !== 'number' || !Number.isFinite(v.p) || v.p < 0 || v.p > 100) return null
  const record: BestRecord = { p: Math.floor(v.p), d: typeof v.d === 'number' ? v.d : 0 }
  if (typeof v.s === 'number' && Number.isFinite(v.s)) record.s = v.s
  return record
}

/** Lee el JSON guardado (`partituras.mejores`); lo roto o raro se descarta. */
export function parseBestStore(raw: string | null): BestStore {
  if (!raw) return {}
  try {
    const value: unknown = JSON.parse(raw)
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
    const store: BestStore = {}
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      if (!entry || typeof entry !== 'object') continue
      const e = entry as Record<string, unknown>
      const r: Record<string, BestRecord> = {}
      if (e.r && typeof e.r === 'object' && !Array.isArray(e.r)) {
        for (const [slot, rec] of Object.entries(e.r as Record<string, unknown>)) {
          const valid = validRecord(rec)
          if (valid) r[slot] = valid
        }
      }
      if (Object.keys(r).length > 0) store[key] = { t: typeof e.t === 'number' ? e.t : 0, r }
    }
    return store
  } catch {
    return {}
  }
}

/** El mejor resultado guardado de esa partitura con ese modo y mano. */
export function bestFrom(store: BestStore, key: string | null, slot: string): BestRecord | null {
  if (!key) return null
  return store[key]?.r[slot] ?? null
}

/**
 * El store con este resultado si es mejor que el guardado (o no había); si no, el mismo. Se
 * recuerdan las últimas `limit` partituras (las que hace más que no se guardan se olvidan).
 */
export function withBest(
  store: BestStore,
  key: string,
  slot: string,
  record: BestRecord,
  now: number,
  limit = MAX_SCORES,
): BestStore {
  const previous = bestFrom(store, key, slot)
  if (previous && previous.p >= record.p) return store
  const next: BestStore = { ...store, [key]: { t: now, r: { ...(store[key]?.r ?? {}), [slot]: record } } }
  const keys = Object.keys(next)
  if (keys.length > limit) {
    keys.sort((a, b) => next[a].t - next[b].t)
    for (const old of keys.slice(0, keys.length - limit)) delete next[old]
  }
  return next
}

/**
 * Cómo le fue comparado con lo guardado:
 * - `best`: es el mejor (no había otro, o lo superó; `previous` = el de antes si había).
 * - `tied`: igualó el mejor. `below`: no llegó (se muestra el mejor).
 * - `partial`: practicó una parte (no cuenta; `previous` = el mejor de la pieza entera si hay).
 */
export type BestOutcome =
  | { kind: 'best'; previous: BestRecord | null }
  | { kind: 'tied'; previous: BestRecord }
  | { kind: 'below'; previous: BestRecord }
  | { kind: 'partial'; previous: BestRecord | null }

export function compareBest(percent: number, previous: BestRecord | null, whole: boolean): BestOutcome {
  if (!whole) return { kind: 'partial', previous }
  if (!previous || percent > previous.p) return { kind: 'best', previous }
  if (percent === previous.p) return { kind: 'tied', previous }
  return { kind: 'below', previous }
}

/** " (al 75 %)" si el mejor con tempo fue a otra velocidad que la de ahora; si no, vacío. */
function speedNote(record: BestRecord, speed: number | undefined): string {
  return record.s !== undefined && record.s !== speed ? ` (al ${record.s} %)` : ''
}

/** La línea del mejor resultado ("¡Tu mejor resultado!", "Tu mejor: 92 %"…), o `null`. */
export function bestText(outcome: BestOutcome, speed?: number): string | null {
  switch (outcome.kind) {
    case 'best':
      return outcome.previous
        ? `¡Tu mejor resultado! Antes: ${outcome.previous.p} %${speedNote(outcome.previous, speed)}.`
        : '¡Tu mejor resultado!'
    case 'tied':
      return 'Igualaste tu mejor resultado.'
    case 'below':
      return `Tu mejor: ${outcome.previous.p} %${speedNote(outcome.previous, speed)}.`
    case 'partial':
      return outcome.previous
        ? `Para tu mejor resultado (${outcome.previous.p} %) cuenta la pieza entera.`
        : 'Para tu mejor resultado cuenta la pieza entera.'
  }
}

// ---------- Textos de la tarjeta ----------

/** Un número del desglose: "24 a tiempo", "2 equivocadas". `tone` da el color. */
export type BreakdownItem = { count: number; label: string; tone: 'ok' | 'warn' | 'bad' }

/**
 * Desglose: Esperar → bien y equivocadas; Con tempo → a tiempo, temprano, tarde, faltaron y
 * equivocadas (todas, aunque sean 0: así se lee siempre igual).
 */
export function resultBreakdown(s: ResultInput): BreakdownItem[] {
  const wrong: BreakdownItem = { count: s.wrong, label: s.wrong === 1 ? 'equivocada' : 'equivocadas', tone: 'bad' }
  if (s.mode !== 'tempo') return [{ count: s.correct, label: 'bien', tone: 'ok' }, wrong]
  const missed = s.missed ?? 0
  return [
    { count: s.onTime ?? 0, label: 'a tiempo', tone: 'ok' },
    { count: s.early ?? 0, label: 'temprano', tone: 'warn' },
    { count: s.late ?? 0, label: 'tarde', tone: 'warn' },
    { count: missed, label: missed === 1 ? 'faltó' : 'faltaron', tone: 'bad' },
    wrong,
  ]
}

/** "Tocaste a ♩ = 96 (pedido: 100)." o, si no alcanzó para medirlo, por qué. */
export function tempoResultText(tempo: number | null, target: number): string {
  if (tempo === null) return `No alcanzaron las notas para medir tu tempo (pedido: ♩ = ${target}).`
  return `Tocaste a ♩ = ${tempo} (pedido: ${target}).`
}
