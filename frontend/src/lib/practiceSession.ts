/**
 * Lo común de las dos sesiones de práctica (`WaitPractice` y `TempoPractice`): el estado que lee
 * la pantalla (`getState` / `subscribe`, para `useSyncExternalStore`), mover el cursor de OSMD y
 * retomar el AudioContext al volver a empezar.
 */
import type { OpenSheetMusicDisplay } from 'opensheetmusicdisplay'
import { ensureRunning, type ToneModule } from './piano.ts'
import { moveCursorToStep } from './playback.ts'

/** Estado del audio de la sesión: `'ok'`, `'waking'` (retomándolo) o `'blocked'` (no arrancó: la pantalla puede avisar). */
export type PracticeAudio = 'ok' | 'waking' | 'blocked'

export abstract class PracticeSession<S> {
  protected readonly osmd: OpenSheetMusicDisplay
  protected current: S
  /** Dónde está el cursor de OSMD (paso), o `null` si no se movió todavía. */
  protected cursorStep: number | null = null
  protected disposed = false
  private readonly listeners = new Set<() => void>()
  private readonly tag: string
  private audio: PracticeAudio = 'ok'
  /** Sube con cada pedido de retomar el audio: solo cuenta la respuesta del último. */
  private audioRun = 0

  protected constructor(osmd: OpenSheetMusicDisplay, initial: S, tag: string) {
    this.osmd = osmd
    this.current = initial
    this.tag = tag
  }

  /** El estado de ahora (el mismo objeto mientras no cambie; sirve para `useSyncExternalStore`). */
  getState = (): S => this.current

  /** Si el audio anda (ver `PracticeAudio`). Cambia avisando por `subscribe`. */
  getAudio = (): PracticeAudio => this.audio

  /** Avisa cada vez que cambia el estado (o el del audio). Devuelve "dejar de escuchar". */
  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn)
    return () => {
      this.listeners.delete(fn)
    }
  }

  protected notify() {
    for (const fn of this.listeners) {
      try {
        fn()
      } catch (err) {
        console.error(`[${this.tag}] error en un oyente`, err)
      }
    }
  }

  protected clearListeners() {
    this.listeners.clear()
  }

  /** El cursor va derecho al paso (hacia adelante con `next()`, si no desde el principio). */
  protected moveCursor(step: number) {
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
   * Si el AudioContext no está andando (el celular se bloqueó, se cambió de app), lo retoma.
   * Sale bien si lo llama un toque (sin `await` antes). Si no arranca, `getAudio()` queda en
   * `'blocked'` (la pantalla puede avisar); el reloj sigue donde quedó y arranca cuando se retome.
   */
  protected wakeAudio(tone: ToneModule | null) {
    if (!tone) return
    let state: string
    try {
      state = String(tone.getContext().state)
    } catch {
      return // sin contexto (pruebas)
    }
    const run = ++this.audioRun
    if (state === 'running') {
      this.setAudio('ok')
      return
    }
    this.setAudio('waking')
    let waking: Promise<void>
    try {
      waking = ensureRunning(tone)
    } catch {
      waking = Promise.reject(new Error('sin resume'))
    }
    waking.then(
      () => {
        if (run === this.audioRun && !this.disposed) this.setAudio('ok')
      },
      (err: unknown) => {
        if (run !== this.audioRun || this.disposed) return
        console.warn(`[${this.tag}] el audio no arrancó`, err)
        this.setAudio('blocked')
      },
    )
  }

  private setAudio(next: PracticeAudio) {
    if (this.audio === next) return
    this.audio = next
    this.notify()
  }
}
