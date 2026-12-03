/**
 * Lo que se recuerda de cada partitura (E3-05): velocidad del reproductor y mano que suena.
 *
 * Se guarda en localStorage (`partituras.porPartitura`, un JSON) con una clave sacada del
 * **MusicXML original** de la partitura (un hash del texto): es la misma para el ejemplo, para un
 * MusicXML abierto de nuevo y para una partitura guardada (que conserva su original), y no cambia
 * al corregir. No hace falta que la partitura esté guardada en IndexedDB.
 * Se recuerdan las últimas `MAX_SCORES` partituras usadas; las más viejas se olvidan.
 */
import { useMemo, useSyncExternalStore } from 'react'
// Con extensión para que las pruebas (`node --test`) puedan importar este archivo.
import { HAND_CHOICES, type HandChoice } from './activeKeys.ts'
import { readPref, SCORE_PREFS_PREF, setPref, subscribePrefs } from './prefs.ts'

export type ScorePrefs = {
  /** Velocidad en % (100 = el tempo de la partitura). */
  speed: number
  hands: HandChoice
}

export const MIN_SPEED = 25
export const MAX_SPEED = 150
export const DEFAULT_SCORE_PREFS: ScorePrefs = { speed: 100, hands: 'both' }
/** Cuántas partituras se recuerdan como mucho. */
export const MAX_SCORES = 200

/** Paradas de los botones − / +: de a 5 hasta 50 % (donde importa para estudiar lento), después de a 10. */
export const SPEED_STEPS: readonly number[] = [25, 30, 35, 40, 45, 50, 60, 70, 80, 90, 100, 110, 120, 130, 140, 150]

/** Velocidad válida: entera, entre 25 y 150 (si no es un número, 100). */
export function clampSpeed(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_SCORE_PREFS.speed
  return Math.min(MAX_SPEED, Math.max(MIN_SPEED, Math.round(value)))
}

/** La parada siguiente (`+1`) o anterior (`-1`) a esta velocidad (aunque esté entre dos paradas). */
export function nudgeSpeed(speed: number, direction: 1 | -1): number {
  const current = clampSpeed(speed)
  const next =
    direction > 0 ? SPEED_STEPS.find((s) => s > current) : [...SPEED_STEPS].reverse().find((s) => s < current)
  return next ?? current
}

/** Tempo que suena de verdad (negras por minuto), redondeado: tempo de la partitura × velocidad. */
export function realTempo(bpm: number, speed: number): number {
  return Math.round((bpm * speed) / 100)
}

/** Clave estable de una partitura: hash (cyrb53) de su MusicXML original y su largo. */
export function scoreKey(xml: string): string {
  let h1 = 0xdeadbeef
  let h2 = 0x41c6ce57
  for (let i = 0; i < xml.length; i++) {
    const c = xml.charCodeAt(i)
    h1 = Math.imul(h1 ^ c, 2654435761)
    h2 = Math.imul(h2 ^ c, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  const hash = 4294967296 * (2097151 & h2) + (h1 >>> 0)
  return `${hash.toString(36)}.${xml.length.toString(36)}`
}

/** Una entrada guardada: `s` velocidad, `h` mano, `t` última vez que se cambió (ms). */
type Entry = { s?: number; h?: string; t: number }
export type ScorePrefsStore = Record<string, Entry>

/** Lee el JSON guardado; si está roto o no es un objeto, vacío. */
export function parseStore(raw: string | null): ScorePrefsStore {
  if (!raw) return {}
  try {
    const value: unknown = JSON.parse(raw)
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
    const store: ScorePrefsStore = {}
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      if (!entry || typeof entry !== 'object') continue
      const e = entry as Record<string, unknown>
      store[key] = {
        s: typeof e.s === 'number' ? e.s : undefined,
        h: typeof e.h === 'string' ? e.h : undefined,
        t: typeof e.t === 'number' ? e.t : 0,
      }
    }
    return store
  } catch {
    return {}
  }
}

/** Lo recordado de una partitura (lo que falte o esté mal, de fábrica). */
export function prefsFrom(store: ScorePrefsStore, key: string | null): ScorePrefs {
  const entry = key ? store[key] : undefined
  if (!entry) return DEFAULT_SCORE_PREFS
  return {
    speed: entry.s === undefined ? DEFAULT_SCORE_PREFS.speed : clampSpeed(entry.s),
    hands: HAND_CHOICES.includes(entry.h as HandChoice) ? (entry.h as HandChoice) : DEFAULT_SCORE_PREFS.hands,
  }
}

/**
 * El store con lo nuevo de esta partitura. Si queda todo de fábrica, se borra la entrada; si hay
 * más de `limit` partituras, se olvidan las que hace más que no se tocan.
 */
export function withPrefs(
  store: ScorePrefsStore,
  key: string,
  prefs: ScorePrefs,
  now: number,
  limit = MAX_SCORES,
): ScorePrefsStore {
  const next: ScorePrefsStore = { ...store }
  const speed = clampSpeed(prefs.speed)
  if (speed === DEFAULT_SCORE_PREFS.speed && prefs.hands === DEFAULT_SCORE_PREFS.hands) {
    delete next[key]
    return next
  }
  next[key] = { s: speed, h: prefs.hands, t: now }
  const keys = Object.keys(next)
  if (keys.length > limit) {
    keys.sort((a, b) => next[a].t - next[b].t)
    for (const old of keys.slice(0, keys.length - limit)) delete next[old]
  }
  return next
}

/**
 * Hook: lo recordado de la partitura con esta clave (`scoreKey` de su original) y una función para
 * cambiarlo. Con `key` en `null` (sin partitura), lo de fábrica y no guarda nada.
 */
export function useScorePrefs(key: string | null): [ScorePrefs, (patch: Partial<ScorePrefs>) => void] {
  const raw = useSyncExternalStore(
    subscribePrefs,
    () => readPref(SCORE_PREFS_PREF),
    () => null,
  )
  const prefs = useMemo(() => prefsFrom(parseStore(raw), key), [raw, key])
  const update = (patch: Partial<ScorePrefs>) => {
    if (!key) return
    // Se relee: otra actualización pudo haber pasado después del último render.
    const store = parseStore(readPref(SCORE_PREFS_PREF))
    const merged = { ...prefsFrom(store, key), ...patch }
    setPref(SCORE_PREFS_PREF, JSON.stringify(withPrefs(store, key, merged, Date.now())))
  }
  return [prefs, update]
}
