/**
 * Capa delgada del modo Esperar (E4-02): conecta la sesión pura (`practice.ts`) con la entrada de
 * notas (`noteInput.ts`), el cursor de OSMD y el acompañamiento con el piano compartido.
 *
 *   const practice = new WaitPractice(osmd, extractScore(osmd), { hands: 'right', accompaniment: true })
 *   practice.start()                       // escucha notas y lleva el cursor al primer paso
 *   const state = useWaitPractice(practice) // en React: paso, notas esperadas, contadores…
 *   practice.dispose()                     // al salir de la pantalla
 *
 * No hace sonar las notas que toca el usuario (eso lo decide la pantalla según la fuente: ver
 * "Entrada de notas" en `docs/audio.md`). Solo toca el acompañamiento (la mano que no se
 * practica), programado con el Transport de Tone, y prende sus teclas en `activeKeys` con el
 * reloj de dibujo, al mismo tiempo que suenan.
 */
import { useSyncExternalStore } from 'react'
import type { OpenSheetMusicDisplay } from 'opensheetmusicdisplay'
import type { Sampler } from 'tone'
import { clearActiveKeys, keysGeneration, pressKeys, releaseKeys, type ActiveKey } from './activeKeys.ts'
import { subscribeNoteInput, type NoteEvent } from './noteInput.ts'
import { loadedSampler, toneIfLoaded, type ToneModule } from './piano.ts'
import { moveCursorToStep, stopTransport, type PlayScore } from './playback.ts'
import { createWaitSession, waitNoteEvent, type AccompanimentNote, type WaitOptions, type WaitState } from './practice.ts'

export type WaitPracticeOptions = WaitOptions & {
  /** Hacer sonar la mano que no se practica (por defecto no). Con "Las dos" no hay nada que acompañar. */
  accompaniment?: boolean
  /** Velocidad del acompañamiento en % (100 = el tempo de la partitura). */
  speed?: number
}

/** Para las pruebas: de dónde sacar Tone, el sampler y las notas. Por defecto, el piano compartido y `noteInput`. */
export type WaitPracticeDeps = {
  getTone?: () => ToneModule | null
  getSampler?: () => Sampler | null
  subscribe?: (fn: (e: NoteEvent) => void) => () => void
}

export class WaitPractice {
  private readonly osmd: OpenSheetMusicDisplay
  private readonly score: PlayScore
  private options: WaitPracticeOptions
  private readonly deps: Required<WaitPracticeDeps>
  private current: WaitState
  private readonly listeners = new Set<() => void>()
  private unsubscribe: (() => void) | null = null
  /** Dónde está el cursor de OSMD (paso), o `null` si no se movió todavía. */
  private cursorStep: number | null = null
  /** Sube al reprogramar o liberar: lo ya programado con otro número no suena. */
  private generation = 0
  private disposed = false
  /** Si hay acompañamiento programado en el Transport (para no tocar el Transport si no hace falta). */
  private scheduled = false

  constructor(osmd: OpenSheetMusicDisplay, score: PlayScore, options: WaitPracticeOptions = {}, deps: WaitPracticeDeps = {}) {
    this.osmd = osmd
    this.score = score
    this.options = { ...options }
    this.deps = {
      getTone: deps.getTone ?? toneIfLoaded,
      getSampler: deps.getSampler ?? loadedSampler,
      subscribe: deps.subscribe ?? subscribeNoteInput,
    }
    this.current = createWaitSession(score, this.options)
  }

  /** El estado de ahora (el mismo objeto mientras no cambie; sirve para `useSyncExternalStore`). */
  getState = (): WaitState => this.current

  /** Avisa cada vez que cambia el estado. Devuelve "dejar de escuchar". */
  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn)
    return () => {
      this.listeners.delete(fn)
    }
  }

  /** Empieza a escuchar las notas, lleva el cursor al paso actual y toca la introducción (si hay acompañamiento). */
  start() {
    if (this.disposed || this.unsubscribe) return
    this.unsubscribe = this.deps.subscribe((e) => this.handle(e))
    this.apply(this.current, true)
  }

  /**
   * Vuelve a empezar con estas opciones (se suman a las de antes): otra mano, otro rango de
   * compases, repetir o no. Los contadores vuelven a cero. Sigue escuchando si ya estaba.
   */
  restart(options: Partial<WaitPracticeOptions> = {}) {
    if (this.disposed) return
    this.options = { ...this.options, ...options }
    this.cancelAccompaniment()
    this.current = createWaitSession(this.score, this.options)
    this.cursorStep = null
    if (this.unsubscribe) this.apply(this.current, true)
    else this.notify()
  }

  /** Prender o apagar el acompañamiento (vale desde el próximo avance; apagarlo corta lo programado). */
  setAccompaniment(on: boolean) {
    this.options = { ...this.options, accompaniment: on }
    if (!on) this.cancelAccompaniment()
  }

  /** Velocidad del acompañamiento en % (vale desde el próximo avance). */
  setSpeed(speed: number) {
    this.options = { ...this.options, speed }
  }

  /** Al salir de la pantalla: deja de escuchar, frena el acompañamiento y apaga sus teclas. */
  dispose() {
    if (this.disposed) return
    this.disposed = true
    this.unsubscribe?.()
    this.unsubscribe = null
    this.cancelAccompaniment()
    const tone = this.deps.getTone()
    tone?.getDraw().cancel()
    this.deps.getSampler()?.releaseAll()
    clearActiveKeys()
    this.listeners.clear()
  }

  private handle(e: NoteEvent) {
    if (this.disposed) return
    const next = waitNoteEvent(this.current, e)
    if (next === this.current) return
    this.apply(next, next.moves !== this.current.moves)
  }

  private apply(next: WaitState, moved: boolean) {
    this.current = next
    if (moved) {
      if (next.step !== null) this.moveCursor(next.step)
      this.playAccompaniment(next.accompaniment)
    }
    this.notify()
  }

  private notify() {
    for (const fn of this.listeners) {
      try {
        fn()
      } catch (err) {
        console.error('[practice] error en un oyente', err)
      }
    }
  }

  /** El cursor va derecho al paso que hay que tocar (hacia adelante con `next()`, si no desde el principio). */
  private moveCursor(step: number) {
    const cursor = this.osmd.cursor
    if (this.cursorStep !== null && step >= this.cursorStep) {
      for (let i = this.cursorStep; i < step && !cursor.Iterator.EndReached; i++) cursor.next()
      cursor.show()
    } else {
      moveCursorToStep(this.osmd, step)
    }
    this.cursorStep = step
  }

  /**
   * Toca las notas de la otra mano con el Transport, desde ahora, al tempo de la partitura × velocidad.
   * Lo que quedaba programado del avance anterior y todavía no sonó se descarta (el que avanza es el que toca);
   * lo que ya está sonando termina solo y su tecla se apaga cuando termina.
   */
  private playAccompaniment(notes: readonly AccompanimentNote[]) {
    // Avanzar descarta lo que quedaba del avance anterior, aunque ahora no haya nada para tocar.
    this.cancelAccompaniment()
    if (!this.options.accompaniment || notes.length === 0) return
    const tone = this.deps.getTone()
    const sampler = this.deps.getSampler()
    if (!tone || !sampler) {
      if (import.meta.env?.DEV) console.debug('[practice] sin acompañamiento: el piano no cargó todavía')
      return
    }
    const gen = this.generation
    const transport = tone.getTransport()
    const draw = tone.getDraw()
    draw.expiration = 3600
    transport.position = 0
    transport.bpm.value = this.score.bpm * ((this.options.speed ?? 100) / 100)
    const ticksPerWhole = transport.PPQ * 4

    const byTime = new Map<number, AccompanimentNote[]>()
    for (const n of notes) byTime.set(n.at, [...(byTime.get(n.at) ?? []), n])
    for (const [at, group] of byTime) {
      // Tone 15 a veces dispara dos veces el mismo evento: cada grupo suena una sola vez.
      let fired = false
      transport.schedule((time) => {
        if (fired || gen !== this.generation) return
        fired = true
        const secondsPerWhole = 240 / transport.bpm.value
        const keysGen = keysGeneration()
        for (const n of group) {
          const seconds = n.length * secondsPerWhole
          sampler.triggerAttackRelease(tone.Frequency(n.midi, 'midi').toNote(), seconds, time)
          const key: ActiveKey[] = [{ midi: n.midi, hand: n.hand }]
          draw.schedule(() => pressKeys(key, keysGen), time)
          draw.schedule(() => releaseKeys(key, keysGen), time + seconds)
        }
      }, `${Math.max(0, Math.round(at * ticksPerWhole))}i`)
    }
    transport.start()
    this.scheduled = true
  }

  /** Descarta el acompañamiento programado que todavía no sonó (sin cortar lo que suena). */
  private cancelAccompaniment() {
    this.generation++
    if (!this.scheduled) return
    this.scheduled = false
    const tone = this.deps.getTone()
    if (!tone) return
    const transport = tone.getTransport()
    // Nunca `stop()` sobre un Transport ya frenado (E3-11).
    stopTransport(transport)
    transport.cancel()
  }
}

/** Hook de React: el estado de la práctica (`null` si no hay). */
export function useWaitPractice(practice: WaitPractice | null): WaitState | null {
  return useSyncExternalStore(
    practice ? practice.subscribe : noopSubscribe,
    practice ? practice.getState : nullState,
    practice ? practice.getState : nullState,
  )
}

const noopSubscribe = () => () => {}
const nullState = () => null
