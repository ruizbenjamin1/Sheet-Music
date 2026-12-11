/**
 * Qué teclas del piano están sonando ahora y con qué mano (para el teclado animado).
 *
 * Es un store chico, global (como el piano compartido): lo llena `schedulePlayback` desde el
 * reloj de dibujo de Tone (`Tone.getDraw()`), en el mismo momento en que suena cada nota y
 * cuando termina, y se vacía al pausar, detener, saltar de compás o salir de la pantalla.
 * Lo usan el reproductor y "Tocar desde el compás N" del editor.
 *
 * Para la UI:
 *   const keys = useActiveKeys()            // [{ midi: 60, hand: 'right', attack: 7 }, …], ordenadas por altura
 *   const off = subscribeActiveKeys((keys) => …)  // fuera de React
 *
 * Sin dependencias de Tone ni de OSMD: se puede probar con `node --test`.
 */
import { useSyncExternalStore } from 'react'

/** Mano que toca una nota: derecha = pentagrama de arriba, izquierda = el de abajo. */
export type Hand = 'right' | 'left'

/**
 * Una tecla que está sonando. La misma altura puede estar dos veces, una por mano. `finger`: el
 * dedo de la nota (1–5), si la partitura lo tiene (E5-05).
 */
export type ActiveKey = { midi: number; hand: Hand; finger?: number }

/**
 * Una tecla que suena, como la publica el store. `attack` cambia cada vez que esa tecla (altura y
 * mano) vuelve a empezar: una nota repetida (Mi Mi) se apaga y se prende en el mismo cuadro, y
 * sin esto el teclado no podría mostrar el corte.
 */
export type SoundingKey = ActiveKey & { attack: number }

export const BOTH_HANDS: readonly Hand[] = ['right', 'left']

/** Qué manos suenan en el reproductor (E3-04): las dos, solo la derecha o solo la izquierda. */
export type HandChoice = 'both' | 'right' | 'left'

export const HAND_CHOICES: readonly HandChoice[] = ['both', 'right', 'left']

const ONLY_RIGHT: readonly Hand[] = ['right']
const ONLY_LEFT: readonly Hand[] = ['left']

/** Las manos que suenan y se iluminan con esa elección. */
export function handsFor(choice: HandChoice): readonly Hand[] {
  return choice === 'right' ? ONLY_RIGHT : choice === 'left' ? ONLY_LEFT : BOTH_HANDS
}

/** Clave de un pentagrama, lo que importa para saber la mano. */
export type StaffClef = 'G' | 'F' | 'other' | null

/**
 * La mano de un pentagrama.
 * - Instrumento (parte) con dos o más pentagramas: el de arriba (índice 0) es la derecha y los
 *   demás la izquierda.
 * - Con un solo pentagrama, por la clave: fa = izquierda; sol, otras o sin clave = derecha.
 */
export function handForStaff(staffIndex: number, staffCount: number, clef: StaffClef): Hand {
  if (staffCount >= 2) return staffIndex === 0 ? 'right' : 'left'
  return clef === 'F' ? 'left' : 'right'
}

/** Una nota con altura, mano y largo (lo mínimo para juntar repetidas), y su dedo si lo tiene. */
type HandNote = { midi: number; hand: Hand; length: number; finger?: number }

/**
 * Agrega una nota a las de un paso. Si la misma altura ya está en la misma mano (dos voces),
 * queda una sola con el largo mayor; si está en la otra mano, quedan las dos.
 */
export function addNote<T extends HandNote>(notes: T[], note: T) {
  const same = notes.find((n) => n.midi === note.midi && n.hand === note.hand)
  if (same) {
    same.length = Math.max(same.length, note.length)
    // Si una de las dos voces tiene dedo, queda ese.
    if (same.finger === undefined && note.finger !== undefined) same.finger = note.finger
  } else notes.push(note)
}

// ---------- Store ----------

const keyOf = (midi: number, hand: Hand) => `${midi}:${hand}`

// Cuántas veces está apretada cada tecla (una nota puede volver a empezar antes de que termine
// la anterior de la misma altura y mano: queda prendida hasta que terminen todas).
const counts = new Map<string, number>()
// Número del último ataque de cada tecla (sube con cada `pressKeys`, nunca se repite).
const attacks = new Map<string, number>()
// Dedo del último ataque de cada tecla (si la nota lo tiene; E5-05).
const fingers = new Map<string, number>()
let attackSeq = 0
let snapshot: readonly SoundingKey[] = []
// Sube con cada `clearActiveKeys()`: los encendidos y apagados ya programados quedan sin efecto.
let generation = 0
const listeners = new Set<(keys: readonly SoundingKey[]) => void>()

function publish() {
  const keys: SoundingKey[] = []
  for (const [key, n] of counts) {
    if (n <= 0) continue
    const [midi, hand] = key.split(':')
    const finger = fingers.get(key)
    const sounding: SoundingKey = { midi: Number(midi), hand: hand as Hand, attack: attacks.get(key) ?? 0 }
    if (finger !== undefined) sounding.finger = finger
    keys.push(sounding)
  }
  keys.sort((a, b) => a.midi - b.midi || (a.hand === b.hand ? 0 : a.hand === 'left' ? -1 : 1))
  snapshot = keys
  for (const l of listeners) l(snapshot)
}

/** Las teclas que suenan ahora (el mismo arreglo mientras no cambie). */
export function getActiveKeys(): readonly SoundingKey[] {
  return snapshot
}

/** Avisa cada vez que cambian las teclas que suenan. Devuelve la función para dejar de escuchar. */
export function subscribeActiveKeys(listener: (keys: readonly SoundingKey[]) => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** Hook de React: las teclas que suenan ahora, ordenadas por altura (izquierda antes que derecha). */
export function useActiveKeys(): readonly SoundingKey[] {
  return useSyncExternalStore(subscribeActiveKeys, getActiveKeys, getActiveKeys)
}

/**
 * Para la programación: la "vuelta" actual. Se toma cuando el Transport dispara un paso y se
 * pasa a `pressKeys` / `releaseKeys`; si en el medio se pausó, detuvo o saltó, no hacen nada.
 */
export function keysGeneration(): number {
  return generation
}

/** Prende estas teclas (llamar desde `Draw.schedule`, cuando empiezan a sonar). */
export function pressKeys(keys: readonly ActiveKey[], gen: number) {
  if (gen !== generation || keys.length === 0) return
  for (const k of keys) {
    const id = keyOf(k.midi, k.hand)
    counts.set(id, (counts.get(id) ?? 0) + 1)
    attacks.set(id, ++attackSeq)
    if (k.finger !== undefined) fingers.set(id, k.finger)
    else fingers.delete(id)
  }
  publish()
}

/** Apaga estas teclas (llamar desde `Draw.schedule`, cuando terminan de sonar). */
export function releaseKeys(keys: readonly ActiveKey[], gen: number) {
  if (gen !== generation || keys.length === 0) return
  for (const k of keys) {
    const id = keyOf(k.midi, k.hand)
    const n = (counts.get(id) ?? 0) - 1
    if (n > 0) counts.set(id, n)
    else {
      counts.delete(id)
      attacks.delete(id)
      fingers.delete(id)
    }
  }
  publish()
}

/** Apaga todo y anula lo ya programado (pausa, detener, saltar, salir de la pantalla). */
export function clearActiveKeys() {
  generation++
  const had = counts.size > 0
  counts.clear()
  attacks.clear()
  fingers.clear()
  if (had || snapshot.length > 0) publish()
}
