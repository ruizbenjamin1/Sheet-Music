/**
 * Preferencias chicas que se recuerdan en el dispositivo (localStorage, claves `partituras.…`).
 * Si no hay localStorage (modo privado, bloqueado) o está lleno, valen mientras la app está abierta.
 */
import { useSyncExternalStore } from 'react'

/** Teclado animado arriba del reproductor: '1' visible, '0' oculto (E3-02). */
export const KEYBOARD_PREF = 'partituras.teclado'
/** Nombres de notas: 'es' Do Re Mi, 'en' C D E (E3-03). */
export const NAME_STYLE_PREF = 'partituras.nombresNotas'
/** Nombres abajo de cada nota en la partitura: '1' sí, '0' no (E3-03). */
export const SCORE_NAMES_PREF = 'partituras.nombresEnPartitura'
/** Velocidad y mano de cada partitura (JSON; ver `lib/scorePrefs.ts`) (E3-05). */
export const SCORE_PREFS_PREF = 'partituras.porPartitura'
/** Con qué se practica: 'screen' teclado en pantalla, 'midi' teclado MIDI (E4-03), 'mic' micrófono (E4-06). */
export const PRACTICE_INPUT_PREF = 'partituras.entradaPractica'
/** Al practicar una mano, la otra suena de acompañamiento: '1' sí, '0' no (E4-03). */
export const ACCOMPANIMENT_PREF = 'partituras.acompanamiento'
/**
 * Acompañamiento cuando se practica con el micrófono (E4-06): aparte, y apagado de fábrica,
 * porque sin auriculares el micrófono lo escucha. '1' sí, '0' no.
 */
export const ACCOMPANIMENT_MIC_PREF = 'partituras.acompanamientoMic'
/** Metrónomo al practicar con tempo: '1' sí, '0' no (E4-04). */
export const METRONOME_PREF = 'partituras.metronomo'
/** Latencia del teclado / adaptador a compensar al practicar con tempo, en ms (E4-04). */
export const LATENCY_PREF = 'partituras.latencia'
/** Mejor resultado de cada partitura por modo y mano (JSON; ver `lib/practiceResult.ts`) (E4-05). */
export const BEST_RESULTS_PREF = 'partituras.mejores'

/** Digitación en la partitura, el teclado y la práctica: '1' sí, '0' no (E5-05). */
export const FINGERING_PREF = 'partituras.digitacion'
/** Las últimas partituras abiertas (JSON; ver `lib/shelf.ts`, "Seguí donde dejaste") (D-06). */
export const RECENTS_PREF = 'partituras.recientes'
/** Nivel para las recomendadas del inicio: 'fácil', 'intermedia' o 'difícil' (D-06). */
export const LEVEL_PREF = 'partituras.nivel'

const memory = new Map<string, string>()
const listeners = new Set<() => void>()

/**
 * El valor guardado (o `null`). Primero el que se eligió en esta sesión (en memoria): si guardar en
 * localStorage falló (lleno o bloqueado), ahí queda el valor viejo y el cambio no se vería.
 */
export function readPref(key: string): string | null {
  const remembered = memory.get(key)
  if (remembered !== undefined) return remembered
  try {
    return localStorage.getItem(key)
  } catch {
    /* sin localStorage */
    return null
  }
}

export function setPref(key: string, value: string) {
  memory.set(key, value)
  try {
    localStorage.setItem(key, value)
  } catch {
    /* sin localStorage (modo privado): vale para esta vez */
  }
  for (const l of listeners) l()
}

/** Avisa cuando cambia cualquier preferencia (para `useSyncExternalStore`). */
export function subscribePrefs(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/**
 * Una preferencia de texto entre `allowed` (la primera es la de fábrica). Cambia en todos los
 * componentes que la usan a la vez.
 */
export function usePref<T extends string>(key: string, allowed: readonly T[]): [T, (value: T) => void] {
  const raw = useSyncExternalStore(
    subscribePrefs,
    () => readPref(key),
    () => null,
  )
  const value = allowed.includes(raw as T) ? (raw as T) : allowed[0]
  return [value, (v: T) => setPref(key, v)]
}

/** Una preferencia de sí / no ('1' / '0'). */
export function useFlagPref(key: string, fallback: boolean): [boolean, (on: boolean) => void] {
  const [value, set] = usePref(key, fallback ? (['1', '0'] as const) : (['0', '1'] as const))
  return [value === '1', (on: boolean) => set(on ? '1' : '0')]
}

/** Un número entero entre `min` y `max` (lo que no es número o está fuera vale `fallback` / se limita). */
export function parseNumberPref(raw: string | null, fallback: number, min: number, max: number): number {
  if (raw === null || raw.trim() === '') return fallback
  const n = Number(raw)
  if (!Number.isFinite(n)) return fallback
  return Math.min(max, Math.max(min, Math.round(n)))
}

/** Una preferencia numérica (entero entre `min` y `max`). */
export function useNumberPref(key: string, fallback: number, min: number, max: number): [number, (value: number) => void] {
  const raw = useSyncExternalStore(
    subscribePrefs,
    () => readPref(key),
    () => null,
  )
  return [parseNumberPref(raw, fallback, min, max), (v: number) => setPref(key, String(parseNumberPref(String(v), fallback, min, max)))]
}
