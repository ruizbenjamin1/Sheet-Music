/**
 * Progreso (D-06): cada práctica terminada se guarda en el dispositivo (almacén `practice` de
 * IndexedDB, ver `lib/library.ts`) y de ahí salen los números de la sección Progreso. Todo lo de
 * este archivo es puro (sin DOM ni IndexedDB) y se prueba en tests/progress.test.ts.
 *
 * Nada se inventa: si no hay prácticas guardadas, no hay números.
 */
import type { HandChoice } from './activeKeys.ts'

/** Cómo volver a abrir una pieza: guardada en el dispositivo, del catálogo o el ejemplo. */
export type PieceRef = { kind: 'saved'; id: string } | { kind: 'catalog'; id: string } | { kind: 'sample' }

/** Lo que entrega la barra de práctica al terminar (sin datos de la pieza). */
export type PracticeOutcome = {
  mode: 'wait' | 'tempo'
  hands: HandChoice
  /** Porcentaje de notas bien (ver `resultPercent`). */
  percent: number
  correct: number
  wrong: number
  /** Solo con tempo: cómo salieron las notas tocadas, y las que faltaron. */
  onTime?: number
  early?: number
  late?: number
  missed?: number
  /** Si se practicó la pieza entera (con esa mano). */
  whole: boolean
  /** Compases practicados, desde 1. */
  first: number
  last: number
  /** Velocidad en % (con tempo). */
  speed?: number
}

/** Una práctica guardada. `id` lo pone IndexedDB. */
export type PracticeRecord = PracticeOutcome & {
  id?: number
  /** Fecha y hora (ms). */
  at: number
  /** `scoreKey` del MusicXML original: la misma pieza aunque se haya corregido. */
  key: string
  title: string
  composer: string
  ref: PieceRef | null
}

/** Precisión de tiempo (con tempo): notas a tiempo sobre las tocadas, en %; `null` en Esperar. */
export function timingPercent(r: Pick<PracticeOutcome, 'mode' | 'onTime' | 'early' | 'late'>): number | null {
  if (r.mode !== 'tempo') return null
  const played = (r.onTime ?? 0) + (r.early ?? 0) + (r.late ?? 0)
  if (played === 0) return null
  return Math.floor(((r.onTime ?? 0) / played) * 100)
}

/** Descarta lo mal formado (la base puede tener registros de otra versión). */
export function cleanRecords(list: unknown): PracticeRecord[] {
  if (!Array.isArray(list)) return []
  return list.filter(
    (r): r is PracticeRecord =>
      !!r &&
      typeof r.at === 'number' &&
      Number.isFinite(r.at) &&
      typeof r.key === 'string' &&
      typeof r.percent === 'number' &&
      (r.mode === 'wait' || r.mode === 'tempo'),
  )
}

/** "2026-12-11" en la hora local (un día de práctica es un día del calendario de quien practica). */
export function dayKey(ms: number): string {
  const d = new Date(ms)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** El mismo día `n` días antes (a medianoche local; aguanta los cambios de horario). */
function daysBefore(ms: number, n: number): number {
  const d = new Date(ms)
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - n, 12).getTime()
}

/**
 * Racha: días seguidos con práctica que terminan hoy. Si hoy todavía no practicó pero ayer sí,
 * la racha sigue viva (cuenta hasta ayer) y `today` es false.
 */
export function streak(records: readonly Pick<PracticeRecord, 'at'>[], now = Date.now()): { days: number; today: boolean } {
  const days = new Set(records.map((r) => dayKey(r.at)))
  const today = days.has(dayKey(now))
  let n = 0
  for (let i = today ? 0 : 1; days.has(dayKey(daysBefore(now, i))); i++) n++
  return { days: n, today }
}

/** Los últimos `count` días (del más viejo a hoy) con cuántas prácticas hubo en cada uno. */
export function lastDays(
  records: readonly Pick<PracticeRecord, 'at'>[],
  count: number,
  now = Date.now(),
): { key: string; at: number; sessions: number }[] {
  const byDay = new Map<string, number>()
  for (const r of records) byDay.set(dayKey(r.at), (byDay.get(dayKey(r.at)) ?? 0) + 1)
  const out = []
  for (let i = count - 1; i >= 0; i--) {
    const at = daysBefore(now, i)
    const key = dayKey(at)
    out.push({ key, at, sessions: byDay.get(key) ?? 0 })
  }
  return out
}

export type PieceProgress = {
  key: string
  title: string
  composer: string
  ref: PieceRef | null
  sessions: number
  /** Mejor porcentaje de notas bien (de cualquier práctica de la pieza). */
  best: number
  /** Mejor precisión de tiempo (solo si practicó con tempo). */
  bestTiming: number | null
  /** Si alguna vez la practicó entera. */
  whole: boolean
  last: number
}

/** Cada pieza practicada con su mejor resultado, la practicada más recientemente primero. */
export function piecesProgress(records: readonly PracticeRecord[]): PieceProgress[] {
  const map = new Map<string, PieceProgress>()
  // De la más vieja a la más nueva: el título y la forma de abrirla quedan los de la última.
  for (const r of [...records].sort((a, b) => a.at - b.at)) {
    const timing = timingPercent(r)
    const p = map.get(r.key)
    if (!p) {
      map.set(r.key, {
        key: r.key,
        title: r.title,
        composer: r.composer,
        ref: r.ref,
        sessions: 1,
        best: r.percent,
        bestTiming: timing,
        whole: r.whole,
        last: r.at,
      })
      continue
    }
    p.sessions++
    p.best = Math.max(p.best, r.percent)
    if (timing !== null) p.bestTiming = Math.max(p.bestTiming ?? 0, timing)
    p.whole ||= r.whole
    p.last = r.at
    if (r.title) p.title = r.title
    p.composer = r.composer
    if (r.ref) p.ref = r.ref
  }
  return [...map.values()].sort((a, b) => b.last - a.last)
}

export type ProgressSummary = {
  sessions: number
  daysPracticed: number
  streak: { days: number; today: boolean }
  pieces: PieceProgress[]
  /** Las últimas prácticas, la más nueva primero. */
  recent: PracticeRecord[]
  /** Los últimos 7 días y las últimas 12 semanas (84 días), del más viejo a hoy. */
  week: { key: string; at: number; sessions: number }[]
  calendar: { key: string; at: number; sessions: number }[]
}

/** Días del calendario de Progreso. */
export const CALENDAR_DAYS = 84

export function summarize(records: readonly PracticeRecord[], now = Date.now(), recentCount = 8): ProgressSummary {
  return {
    sessions: records.length,
    daysPracticed: new Set(records.map((r) => dayKey(r.at))).size,
    streak: streak(records, now),
    pieces: piecesProgress(records),
    recent: [...records].sort((a, b) => b.at - a.at).slice(0, recentCount),
    week: lastDays(records, 7, now),
    calendar: lastDays(records, CALENDAR_DAYS, now),
  }
}

/** "Esperar" / "Con tempo" y la mano, para las listas. */
export function sessionLabel(r: Pick<PracticeOutcome, 'mode' | 'hands' | 'speed'>): string {
  const mode = r.mode === 'tempo' ? `Con tempo${r.speed && r.speed !== 100 ? ` al ${r.speed} %` : ''}` : 'Esperar'
  const hands = r.hands === 'right' ? 'mano derecha' : r.hands === 'left' ? 'mano izquierda' : 'las dos manos'
  return `${mode} · ${hands}`
}

/** "1 día", "3 días". */
export function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`
}
