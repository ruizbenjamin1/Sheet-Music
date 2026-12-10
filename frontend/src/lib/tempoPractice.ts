/**
 * Capa del modo Con tempo (E4-04): conecta la sesión pura (`tempo.ts`) con el reloj de Tone, el
 * cursor de OSMD, la entrada de notas, el metrónomo y el acompañamiento.
 *
 *   const practice = new TempoPractice(osmd, score, { hands: 'right', speed: 75, latencyMs: 20, meter, metronome: true })
 *   practice.start()                          // cuenta de entrada y arranca (el AudioContext tiene que estar andando)
 *   const state = usePracticeState(practice)  // en React
 *   practice.dispose()                        // al salir
 *
 * **Un solo reloj.** Todo lo que suena y se ve se programa en el Transport de Tone en segundos de
 * la sesión (0 = primer clic de la cuenta de entrada = `transport.start(t0)`): los clics, el
 * acompañamiento y los "ticks" que avanzan la sesión pura (cursor, cuenta, notas que faltaron). Los
 * ticks y las teclas se aplican con `Tone.getDraw()` en el mismo `time` en que suena (como el
 * reproductor), así cursor, metrónomo y teclas van juntos.
 *
 * **Eventos de entrada.** Llegan con `time` en la escala de `performance.now()` (los del MIDI, con
 * el `timeStamp` del mensaje). Se pasan a tiempo del AudioContext con
 * `AudioContext.getOutputTimestamp()` (par contexto ↔ performance de lo que está saliendo por el
 * parlante **ahora**: ya incluye la latencia de salida), pedido en el momento de cada evento (no se
 * acumula deriva entre los dos relojes). Si el navegador no lo tiene o todavía da ceros, se usa
 * `currentTime − (baseLatency + outputLatency)` con `performance.now()` del momento. La latencia de
 * entrada (teclado, adaptador, pantalla) la compensa la sesión con `latencyMs`.
 */
import { useSyncExternalStore } from 'react'
import type { OpenSheetMusicDisplay } from 'opensheetmusicdisplay'
import type { MembraneSynth, Sampler } from 'tone'
import { clearActiveKeys, keysGeneration, pressKeys, releaseKeys, type ActiveKey } from './activeKeys.ts'
import { subscribeNoteInput, type NoteEvent } from './noteInput.ts'
import { loadedSampler, toneIfLoaded, type ToneModule } from './piano.ts'
import { moveCursorToStep, stopTransport, type PlayScore } from './playback.ts'
import { createTempoSession, roundPlan, tempoNoteEvent, tempoTick, type Meter, type TempoOptions, type TempoState } from './tempo.ts'

export type TempoPracticeOptions = TempoOptions & {
  /** Hacer sonar la mano que no se practica (por defecto no). */
  accompaniment?: boolean
  /** Metrónomo mientras se toca (la cuenta de entrada suena siempre). Por defecto sí. */
  metronome?: boolean
}

/** Lo que hace sonar un clic (un `MembraneSynth` de Tone o uno de mentira en las pruebas). */
export type Clicker = { triggerAttackRelease(note: string, duration: number, time: number, velocity?: number): unknown; dispose(): unknown }

export type TempoPracticeDeps = {
  getTone?: () => ToneModule | null
  getSampler?: () => Sampler | null
  subscribe?: (fn: (e: NoteEvent) => void) => () => void
  /** Pasa un momento de `performance.now()` (ms) a tiempo del AudioContext (s). */
  toContextTime?: (perfMs: number) => number
  /** Arma el sonido del clic (por defecto un `MembraneSynth` corto). */
  makeClicker?: (tone: ToneModule) => Clicker
}

/** Cuánto después de "ahora" arranca la cuenta (margen para programar). */
const START_DELAY = 0.1

export class TempoPractice {
  private readonly osmd: OpenSheetMusicDisplay
  private readonly score: PlayScore
  private options: TempoPracticeOptions
  private readonly deps: Required<TempoPracticeDeps>
  private current: TempoState
  private readonly listeners = new Set<() => void>()
  private unsubscribe: (() => void) | null = null
  private cursorStep: number | null = null
  /** Sube al reprogramar o liberar: lo programado con otro número no hace nada. */
  private generation = 0
  private disposed = false
  private running = false
  /** Tiempo del AudioContext del 0 de la sesión. */
  private t0 = 0
  /** Vueltas ya programadas. */
  private scheduledRounds = new Set<number>()
  private clicker: Clicker | null = null

  constructor(osmd: OpenSheetMusicDisplay, score: PlayScore, options: TempoPracticeOptions = {}, deps: TempoPracticeDeps = {}) {
    this.osmd = osmd
    this.score = score
    this.options = { ...options }
    this.deps = {
      getTone: deps.getTone ?? toneIfLoaded,
      getSampler: deps.getSampler ?? loadedSampler,
      subscribe: deps.subscribe ?? subscribeNoteInput,
      toContextTime: deps.toContextTime ?? ((ms) => defaultContextTime(this.deps.getTone(), ms)),
      makeClicker: deps.makeClicker ?? makeClick,
    }
    this.current = createTempoSession(score, this.options)
  }

  getState = (): TempoState => this.current

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn)
    return () => {
      this.listeners.delete(fn)
    }
  }

  /** Escucha las notas, lleva el cursor al principio del rango y arranca la cuenta de entrada. */
  start() {
    if (this.disposed || this.unsubscribe) return
    this.unsubscribe = this.deps.subscribe((e) => this.handle(e))
    this.launch()
  }

  /** Vuelve a empezar (con cuenta de entrada) con estas opciones sumadas a las de antes. Contadores a cero. */
  restart(options: Partial<TempoPracticeOptions> = {}) {
    if (this.disposed) return
    this.options = { ...this.options, ...options }
    this.halt(true)
    this.current = createTempoSession(this.score, this.options)
    this.cursorStep = null
    if (this.unsubscribe) this.launch()
    else this.notify()
  }

  /** Prender o apagar el metrónomo (vale desde el próximo clic; la cuenta de entrada suena siempre). */
  setMetronome(on: boolean) {
    this.options = { ...this.options, metronome: on }
  }

  /** Prender o apagar el acompañamiento (vale desde la próxima nota). */
  setAccompaniment(on: boolean) {
    this.options = { ...this.options, accompaniment: on }
  }

  dispose() {
    if (this.disposed) return
    this.disposed = true
    this.unsubscribe?.()
    this.unsubscribe = null
    this.halt(true)
    try {
      this.clicker?.dispose()
    } catch {
      /* ya liberado */
    }
    this.clicker = null
    this.listeners.clear()
  }

  /** Arranca el reloj: cursor al principio, Transport desde 0 en `t0`, y programa la vuelta 1 (y la 2 con Repetir). */
  private launch() {
    this.apply(this.current)
    if (this.current.finished) return
    const tone = this.deps.getTone()
    if (!tone) {
      console.warn('[tempo] sin Tone.js: no se puede practicar con tempo')
      return
    }
    const transport = tone.getTransport()
    const draw = tone.getDraw()
    draw.expiration = 3600
    stopTransport(transport)
    transport.cancel()
    transport.position = 0
    transport.bpm.value = this.current.timing.bpm
    if (!this.clicker) {
      try {
        this.clicker = this.deps.makeClicker(tone)
      } catch (e) {
        console.warn('[tempo] no pude armar el metrónomo', e)
      }
    }
    this.t0 = tone.now() + START_DELAY
    this.scheduledRounds.clear()
    this.scheduleRound(1)
    if (this.current.options.loop) this.scheduleRound(2)
    transport.start(this.t0)
    this.running = true
  }

  /** Programa clics, acompañamiento y ticks de la vuelta N (en segundos del Transport = de la sesión). */
  private scheduleRound(round: number) {
    if (this.scheduledRounds.has(round)) return
    const tone = this.deps.getTone()
    if (!tone) return
    this.scheduledRounds.add(round)
    const plan = roundPlan(this.current, round)
    const transport = tone.getTransport()
    const draw = tone.getDraw()
    const gen = this.generation
    // Tone 15 a veces dispara dos veces el mismo evento: cada uno corre una sola vez.
    const once = (at: number, fn: (time: number) => void) => {
      let fired = false
      transport.schedule((time) => {
        if (fired || gen !== this.generation) return
        fired = true
        fn(time)
      }, Math.max(0, at))
    }

    for (const c of plan.clicks) {
      once(c.at, (time) => {
        if (!c.countIn && this.options.metronome === false) return
        this.clicker?.triggerAttackRelease(c.accent ? 'G5' : 'C5', 0.05, time, c.accent ? 1 : 0.6)
      })
    }

    const sampler = this.deps.getSampler()
    if (plan.accompaniment.length > 0) {
      const byTime = new Map<number, typeof plan.accompaniment>()
      for (const n of plan.accompaniment) byTime.set(n.at, [...(byTime.get(n.at) ?? []), n])
      for (const [at, group] of byTime) {
        once(at, (time) => {
          if (!this.options.accompaniment || !sampler) return
          const keysGen = keysGeneration()
          for (const n of group) {
            sampler.triggerAttackRelease(tone.Frequency(n.midi, 'midi').toNote(), n.seconds, time)
            const key: ActiveKey[] = [{ midi: n.midi, hand: n.hand }]
            draw.schedule(() => pressKeys(key, keysGen), time)
            draw.schedule(() => releaseKeys(key, keysGen), time + n.seconds)
          }
        })
      }
    }

    for (const at of plan.ticks) {
      once(at, (time) => {
        draw.schedule(() => {
          if (gen === this.generation) this.tick(at)
        }, time)
      })
    }
  }

  private tick(at: number) {
    if (this.disposed) return
    const next = tempoTick(this.current, at)
    if (next === this.current) return
    const newRound = next.round !== this.current.round
    this.apply(next)
    if (newRound && next.options.loop) this.scheduleRound(next.round + 1)
    if (next.finished) this.halt(false)
  }

  private handle(e: NoteEvent) {
    if (this.disposed) return
    // Antes de arrancar (o ya frenado) solo importa qué está apretado.
    const time = this.running ? this.deps.toContextTime(e.time) - this.t0 : Number.NEGATIVE_INFINITY
    const next = tempoNoteEvent(this.current, { type: e.type, midi: e.midi, source: e.source, time })
    if (next === this.current) return
    this.apply(next)
  }

  private apply(next: TempoState) {
    const prevStep = this.cursorStep
    this.current = next
    if (next.step !== null && next.step !== prevStep) this.moveCursor(next.step)
    this.notify()
  }

  private notify() {
    for (const fn of this.listeners) {
      try {
        fn()
      } catch (err) {
        console.error('[tempo] error en un oyente', err)
      }
    }
  }

  private moveCursor(step: number) {
    const cursor = this.osmd.cursor
    try {
      if (this.cursorStep !== null && step >= this.cursorStep) {
        for (let i = this.cursorStep; i < step && !cursor.Iterator.EndReached; i++) cursor.next()
        cursor.show()
      } else {
        moveCursorToStep(this.osmd, step)
      }
      this.cursorStep = step
    } catch {
      /* la partitura ya se liberó */
    }
  }

  /**
   * Frena el reloj y descarta lo programado. `hard`: además corta lo que suena (al salir, volver a
   * empezar); al terminar la pieza no (lo último del acompañamiento termina solo y su tecla se apaga).
   */
  private halt(hard: boolean) {
    this.generation++
    this.running = false
    this.scheduledRounds.clear()
    const tone = this.deps.getTone()
    if (!tone) return
    const transport = tone.getTransport()
    // Nunca `stop()` sobre un Transport ya frenado (E3-11).
    stopTransport(transport)
    transport.cancel()
    if (hard) {
      tone.getDraw().cancel()
      this.deps.getSampler()?.releaseAll()
      clearActiveKeys()
    }
  }
}

/** El clic del metrónomo: un `MembraneSynth` corto y agudo (suena a taco de madera). Sin archivos. */
function makeClick(tone: ToneModule): MembraneSynth {
  return new tone.MembraneSynth({
    pitchDecay: 0.008,
    octaves: 2,
    envelope: { attack: 0.001, decay: 0.06, sustain: 0, release: 0.01 },
    volume: -6,
  }).toDestination()
}

/** `performance.now()` (ms) → tiempo del AudioContext (s) de lo que se oía en ese momento. */
export function defaultContextTime(tone: ToneModule | null, perfMs: number): number {
  if (!tone) return perfMs / 1000
  const raw = tone.getContext().rawContext as unknown as {
    currentTime: number
    baseLatency?: number
    outputLatency?: number
    getOutputTimestamp?: () => AudioTimestamp
    _nativeAudioContext?: AudioContext
  }
  // `rawContext` es el de standardized-audio-context, que no expone `getOutputTimestamp` ni
  // `outputLatency`: se usan los del AudioContext del navegador que tiene adentro, si está.
  const native = raw._nativeAudioContext ?? raw
  try {
    const ts = native.getOutputTimestamp?.()
    if (ts && ts.contextTime && ts.performanceTime) return ts.contextTime + (perfMs - ts.performanceTime) / 1000
  } catch {
    /* sin getOutputTimestamp */
  }
  const latency = (native.baseLatency ?? 0) + ((native as { outputLatency?: number }).outputLatency ?? 0)
  return raw.currentTime - latency + (perfMs - performance.now()) / 1000
}

/** Lo que necesita la pantalla de cualquier sesión (Esperar o Con tempo). */
export type PracticeSource<S> = { subscribe: (fn: () => void) => () => void; getState: () => S }

/** Hook de React: el estado de una sesión de práctica (`null` si no hay). */
export function usePracticeState<S>(practice: PracticeSource<S> | null): S | null {
  return useSyncExternalStore(
    practice ? practice.subscribe : noopSubscribe,
    practice ? practice.getState : nullState,
    practice ? practice.getState : nullState,
  )
}

const noopSubscribe = () => () => {}
const nullState = () => null

/** El compás (cuenta de entrada y metrónomo) del compás pedido de la partitura (desde 0), o 4/4. */
export function meterAt(osmd: OpenSheetMusicDisplay, measure: number): Meter {
  try {
    const measures = osmd.Sheet?.SourceMeasures ?? []
    const m = measures[Math.min(Math.max(0, measure), measures.length - 1)]
    const sig = m?.ActiveTimeSignature
    if (sig && sig.Numerator > 0 && sig.Denominator > 0) return { beats: sig.Numerator, beatLength: 1 / sig.Denominator }
  } catch {
    /* sin datos */
  }
  return { beats: 4, beatLength: 1 / 4 }
}
