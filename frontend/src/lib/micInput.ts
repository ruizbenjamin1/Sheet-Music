/**
 * Micrófono como entrada de notas (E4-06). Escucha lo que suena, detecta la altura con
 * `micPitch.ts` (una nota por vez) y la manda por `noteInput` con la fuente `'mic'`.
 *
 * - `getUserMedia` sin cancelación de eco, sin supresión de ruido y sin control automático de
 *   ganancia (los tres arruinan las notas de un piano).
 * - El audio llega con un **AudioWorklet** chico (cargado desde un Blob, sin archivo aparte) que
 *   solo junta pedazos de 512 muestras y los pasa al hilo principal con su número de muestra; el
 *   análisis (FFT) se hace en el hilo principal, así no compite con el audio del acompañamiento.
 *   Se usa el mismo AudioContext que Tone (el reloj de la práctica con tempo).
 * - El momento de cada nota es el del **ataque** (no el de cuando se confirmó), pasado a la escala
 *   de `performance.now()` y restando la latencia de entrada que informa el navegador.
 * - **No hace sonar nada**: la pantalla de práctica no hace sonar las notas de `'mic'` (sonarían
 *   por el parlante y el micrófono las volvería a escuchar).
 *
 * Ver `docs/audio.md`, "Micrófono (E4-06)".
 */
import { useSyncExternalStore } from 'react'
import { createMicDetector, type DetectorOptions, type MicDetector, type MicNoteEvent } from './micPitch.ts'
import { pressNote, releaseAllNotes, releaseNote } from './noteInput.ts'
import { appleAudioUnlocked } from './audioUnlock.ts'
import { loadTone, nativeAudioContext } from './piano.ts'

// ---------------------------------------------------------------------------------------------
// Estado y mensajes
// ---------------------------------------------------------------------------------------------

export type MicStatus = 'idle' | 'unsupported' | 'insecure' | 'asking' | 'denied' | 'no-device' | 'busy' | 'error' | 'lost' | 'ready'

export type MicState = {
  status: MicStatus
  /** Nombre del micrófono (si el navegador lo da). */
  label: string | null
  /** Mensaje para mostrar (o `null` si todo está bien). */
  message: string | null
}

const DEV = Boolean((import.meta as { env?: { DEV?: boolean } }).env?.DEV)

export const MIC_MESSAGES: Readonly<Record<MicStatus, string | null>> = {
  idle: null,
  unsupported: 'Este navegador no puede usar el micrófono para practicar. Probá con Chrome, Edge o Safari actualizados.',
  insecure:
    'Para usar el micrófono la página tiene que estar abierta con HTTPS o desde localhost. Abierta por la IP de la red (http://192.168…) el navegador no lo permite' +
    (DEV ? ': usá la dirección https de «npm run dev:https».' : ': abrí la app con la dirección que empieza con https://.'),
  asking: 'Aceptá el permiso que pide el navegador para usar el micrófono.',
  denied:
    'No hay permiso para usar el micrófono. Tocá el candado al lado de la dirección, permití el micrófono y probá de nuevo (en el iPhone: Ajustes › Safari › Micrófono).',
  'no-device': 'No encontré ningún micrófono. Enchufá uno (o revisá que esté prendido) y probá de nuevo.',
  busy: 'No pude abrir el micrófono: puede que otra app lo esté usando. Cerrala y probá de nuevo.',
  error: 'No pude abrir el micrófono. Probá de nuevo.',
  lost: 'Se cortó el micrófono (¿se desenchufó?). Tocá «Probar de nuevo».',
  ready: null,
}

const IDLE: MicState = { status: 'idle', label: null, message: null }

let micState: MicState = IDLE
const stateListeners = new Set<() => void>()

function setMicState(status: MicStatus, label: string | null = null) {
  micState = { status, label, message: MIC_MESSAGES[status] }
  for (const l of stateListeners) l()
}

export function getMicState(): MicState {
  return micState
}

export function subscribeMicState(listener: () => void): () => void {
  stateListeners.add(listener)
  return () => {
    stateListeners.delete(listener)
  }
}

/** Hook de React: estado del micrófono. */
export function useMicState(): MicState {
  return useSyncExternalStore(subscribeMicState, getMicState, getMicState)
}

// ---------- Nivel y nota que escucha (para el medidor) ----------

export type MicLevel = {
  /** Volumen 0–1 (−60 a 0 dBFS), de a 0,05. */
  level: number
  /** La nota que se está tocando (la que se mandó), o `null`. */
  note: number | null
}

const SILENT_LEVEL: MicLevel = { level: 0, note: null }
let micLevel: MicLevel = SILENT_LEVEL
const levelListeners = new Set<() => void>()

function setMicLevel(next: MicLevel) {
  if (next.level === micLevel.level && next.note === micLevel.note) return
  micLevel = next
  for (const l of levelListeners) l()
}

export function getMicLevel(): MicLevel {
  return micLevel
}

export function subscribeMicLevel(listener: () => void): () => void {
  levelListeners.add(listener)
  return () => {
    levelListeners.delete(listener)
  }
}

/** Hook de React: nivel del micrófono y nota que escucha (se actualiza unas 15 veces por segundo). */
export function useMicLevel(): MicLevel {
  return useSyncExternalStore(subscribeMicLevel, getMicLevel, getMicLevel)
}

/** dBFS → 0–1 para el medidor (−60 dB = 0, 0 dB = 1), de a 0,05. */
export function levelFromDb(db: number): number {
  const v = Math.max(0, Math.min(1, (db + 60) / 60))
  return Math.round(v * 20) / 20
}

// ---------------------------------------------------------------------------------------------
// Del audio a las notas (sin Web Audio: se prueba con node --test)
// ---------------------------------------------------------------------------------------------

/** Cada cuántos ms como mucho se actualiza el medidor. */
const LEVEL_EVERY_MS = 66

export type MicAnalyzerOptions = {
  detector?: DetectorOptions
  /** Dónde mandar las notas (de fábrica, `pressNote` / `releaseNote` con la fuente 'mic'). */
  emit?: (e: MicNoteEvent & { time: number }) => void
  /** Medidor (de fábrica, el store de `useMicLevel`). */
  onLevel?: (level: MicLevel) => void
}

/**
 * Recibe el audio del micrófono de a pedazos y manda las notas. `offsetMs` pasa el tiempo del
 * AudioContext (s) a la escala de `performance.now()` (ms): `perf = t × 1000 + offsetMs`.
 */
export class MicAnalyzer {
  readonly detector: MicDetector
  private readonly emit: (e: MicNoteEvent) => void
  private readonly onLevel: (level: MicLevel) => void
  private lastLevelAt = -Infinity
  private lastNote: number | null = null
  private offsetMs = 0

  constructor(sampleRate: number, options: MicAnalyzerOptions = {}) {
    this.detector = createMicDetector(sampleRate, options.detector)
    this.emit = options.emit ?? emitToNoteInput
    this.onLevel = options.onLevel ?? setMicLevel
  }

  /** Audio cuyo último valor sonó en `endTime` (s del AudioContext). */
  push(samples: ArrayLike<number>, endTime: number, offsetMs: number) {
    this.offsetMs = offsetMs
    for (const e of this.detector.process(samples, endTime)) this.send(e)
    const now = endTime * 1000
    const reading = this.detector.reading()
    // La nota cambia enseguida; el nivel, unas 15 veces por segundo.
    if (now - this.lastLevelAt >= LEVEL_EVERY_MS || reading.note !== this.lastNote) {
      this.lastLevelAt = now
      this.lastNote = reading.note
      this.onLevel({ level: levelFromDb(reading.db), note: reading.note })
    }
  }

  /** Olvida la nota que sonaba sin avisar (al dejar de escuchar, `releaseAllNotes('mic')` la suelta). */
  reset() {
    this.detector.flush(0)
    this.lastNote = null
    this.onLevel(SILENT_LEVEL)
  }

  private send(e: MicNoteEvent) {
    this.emit({ ...e, time: e.time * 1000 + this.offsetMs })
  }
}

function emitToNoteInput(e: MicNoteEvent) {
  if (e.type === 'on') pressNote(e.midi, 'mic', e.velocity, e.time)
  else releaseNote(e.midi, 'mic', 0, e.time)
}

/**
 * Relación entre el reloj del AudioContext y `performance.now()`, medida en cada pedazo que
 * llega. `currentTime` avanza de a saltos (un bloque de audio del sistema), así que se queda con
 * la diferencia más chica de las últimas (la del momento justo después de un salto).
 */
export class ClockOffset {
  private readonly recent: number[] = []
  private readonly size: number
  constructor(size = 64) {
    this.size = size
  }
  update(perfNowMs: number, contextNow: number): number {
    this.recent.push(perfNowMs - contextNow * 1000)
    if (this.recent.length > this.size) this.recent.shift()
    return Math.min(...this.recent)
  }
}

// ---------------------------------------------------------------------------------------------
// Micrófono de verdad (getUserMedia + AudioWorklet)
// ---------------------------------------------------------------------------------------------

/** Muestras por pedazo que manda el worklet. */
const CHUNK = 512

/** El AudioWorklet: junta pedazos de `CHUNK` muestras (primer canal) y los manda con el número de la última. */
const WORKLET_SOURCE = `
class PartiturasMic extends AudioWorkletProcessor {
  constructor(options) {
    super()
    this.size = (options.processorOptions && options.processorOptions.chunk) || ${CHUNK}
    this.buf = new Float32Array(this.size)
    this.n = 0
    this.alive = true
    this.port.onmessage = (e) => { if (e.data === 'stop') this.alive = false }
  }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0]
    if (ch) {
      for (let i = 0; i < ch.length; i++) {
        this.buf[this.n++] = ch[i]
        if (this.n === this.size) {
          this.port.postMessage({ samples: this.buf, last: currentFrame + i }, [this.buf.buffer])
          this.buf = new Float32Array(this.size)
          this.n = 0
        }
      }
    }
    return this.alive
  }
}
registerProcessor('partituras-mic', PartiturasMic)
`

const WORKLET_NAME = 'partituras-mic'
const workletLoaded = new WeakMap<BaseAudioContext, Promise<void>>()

/** Lo mínimo de un MediaStream que se usa (para las pruebas). */
export type StreamLike = {
  getAudioTracks(): {
    label?: string
    stop(): void
    getSettings?(): MediaTrackSettings & { latency?: number }
    addEventListener(type: 'ended', fn: () => void): void
    removeEventListener(type: 'ended', fn: () => void): void
  }[]
}

/** Un "enganche" del micrófono a un AudioContext: manda pedazos hasta `stop()`. */
export type MicGraph = { sampleRate: number; stop(): void }

export type MicDeps = {
  getUserMedia: (constraints: MediaStreamConstraints) => Promise<StreamLike>
  /** El AudioContext de la app (el de Tone). */
  getContext: () => Promise<AudioContext>
  /** Conecta el stream al contexto y llama `onChunk` con cada pedazo. */
  attach: (
    context: AudioContext,
    stream: StreamLike,
    onChunk: (samples: Float32Array, endTime: number) => void,
  ) => Promise<MicGraph>
  now?: () => number
}

/** Lo que se le pide al micrófono: el sonido tal cual. */
export const MIC_CONSTRAINTS: MediaStreamConstraints = {
  audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
  video: false,
}

/** ¿Se puede usar el micrófono acá? Sin contexto seguro no hay `mediaDevices`: se mira primero. */
export function micSupport(): 'ok' | 'insecure' | 'unsupported' {
  const g = globalThis as {
    isSecureContext?: boolean
    navigator?: { mediaDevices?: { getUserMedia?: unknown } }
    AudioWorkletNode?: unknown
  }
  if (g.isSecureContext === false) return 'insecure'
  if (typeof g.navigator?.mediaDevices?.getUserMedia !== 'function') return 'unsupported'
  if (typeof g.AudioWorkletNode !== 'function') return 'unsupported'
  return 'ok'
}

async function defaultContext(): Promise<AudioContext> {
  const tone = await loadTone()
  // El de standardized-audio-context envuelve al del navegador: se usa el de adentro.
  return nativeAudioContext(tone.getContext().rawContext as unknown as AudioContext) as AudioContext
}

async function defaultAttach(
  context: AudioContext,
  stream: StreamLike,
  onChunk: (samples: Float32Array, endTime: number) => void,
): Promise<MicGraph> {
  if (!context.audioWorklet) throw Object.assign(new Error('sin AudioWorklet'), { name: 'NotSupportedError' })
  let loaded = workletLoaded.get(context)
  if (!loaded) {
    const url = URL.createObjectURL(new Blob([WORKLET_SOURCE], { type: 'application/javascript' }))
    loaded = context.audioWorklet.addModule(url).finally(() => URL.revokeObjectURL(url))
    workletLoaded.set(context, loaded)
    loaded.catch(() => workletLoaded.delete(context))
  }
  await loaded
  const source = context.createMediaStreamSource(stream as unknown as MediaStream)
  // Sin salidas: el worklet solo escucha (no suena nada) y el navegador igual lo hace andar.
  const node = new AudioWorkletNode(context, WORKLET_NAME, {
    numberOfInputs: 1,
    numberOfOutputs: 0,
    channelCount: 1,
    channelCountMode: 'explicit',
    processorOptions: { chunk: CHUNK },
  })
  const rate = context.sampleRate
  node.port.onmessage = (e: MessageEvent<{ samples: Float32Array; last: number }>) => {
    onChunk(e.data.samples, e.data.last / rate)
  }
  source.connect(node)
  return {
    sampleRate: rate,
    stop() {
      node.port.onmessage = null
      node.port.postMessage('stop')
      try {
        source.disconnect()
      } catch {
        /* ya estaba desconectado */
      }
    },
  }
}

function defaultDeps(): MicDeps {
  return {
    getUserMedia: (c) => navigator.mediaDevices.getUserMedia(c),
    getContext: defaultContext,
    attach: defaultAttach,
  }
}

type AudioSessionNavigator = { audioSession?: { type: string } }

/** iPhone (Safari 17+): para grabar y reproducir a la vez la sesión de audio tiene que ser "play-and-record". */
function setAudioSession(type: string | null): string | null {
  const session = (globalThis.navigator as unknown as AudioSessionNavigator | undefined)?.audioSession
  if (!session || type === null) return null
  const before = session.type
  try {
    session.type = type
  } catch {
    /* no se pudo: sigue como estaba */
  }
  return before
}

/** Si el micrófono tiene la sesión de audio en "play-and-record" y cuál había antes (para volver). */
let sessionClaimed = false
let sessionBefore: string | null = null

/** Pasa a "play-and-record" guardando la de antes **una sola vez** (varios pedidos seguidos no se pisan). */
function claimAudioSession() {
  if (sessionClaimed) return
  sessionClaimed = true
  sessionBefore = setAudioSession('play-and-record')
}

/**
 * Vuelve a la sesión de antes del micrófono. Si mientras se escuchaba se desbloqueó el audio del
 * iPhone (`unlockAppleAudio`, que no pisa "play-and-record"), vuelve a "playback".
 */
function releaseAudioSession() {
  if (!sessionClaimed) return
  sessionClaimed = false
  const before = sessionBefore
  sessionBefore = null
  if (before !== null) setAudioSession(appleAudioUnlocked() ? 'playback' : before)
}

type Running = { stream: StreamLike; graph: MicGraph; analyzer: MicAnalyzer; onEnded: () => void }

let running: Running | null = null
let pending: Promise<MicState> | null = null
/** Sube con cada `connectMic` / `stopMic`: un permiso que llega tarde no arranca nada. */
let micRun = 0

function errorStatus(err: unknown): MicStatus {
  const name = (err as { name?: string } | null)?.name
  if (name === 'NotAllowedError' || name === 'SecurityError' || name === 'PermissionDeniedError') return 'denied'
  if (name === 'NotFoundError' || name === 'OverconstrainedError' || name === 'DevicesNotFoundError') return 'no-device'
  if (name === 'NotReadableError' || name === 'TrackStartError' || name === 'AbortError') return 'busy'
  if (name === 'NotSupportedError') return 'unsupported'
  return 'error'
}

function stopTracks(stream: StreamLike) {
  for (const t of stream.getAudioTracks()) {
    try {
      t.stop()
    } catch {
      /* ya estaba frenada */
    }
  }
}

/**
 * Pide permiso para el micrófono y empieza a escuchar. Llamarlo desde un clic (así el aviso de
 * permiso aparece cuando se espera). Si ya está escuchando, no hace nada. Dos llamadas seguidas
 * comparten el mismo pedido. El AudioContext tiene que estar andando para que lleguen pedazos
 * (la pantalla llama `ensureRunning` en el mismo clic).
 */
export function connectMic(deps: MicDeps = defaultDeps()): Promise<MicState> {
  if (running) return Promise.resolve(micState)
  if (pending) return pending
  const support = micSupport()
  if (support !== 'ok') {
    setMicState(support)
    return Promise.resolve(micState)
  }
  const run = ++micRun
  setMicState('asking')
  const now = deps.now ?? (() => performance.now())
  const p = (async (): Promise<MicState> => {
    let stream: StreamLike | null = null
    claimAudioSession()
    try {
      stream = await deps.getUserMedia(MIC_CONSTRAINTS)
      if (run !== micRun) throw new Error('cancelado')
      const track = stream.getAudioTracks()[0]
      if (!track) throw Object.assign(new Error('sin pista de audio'), { name: 'NotFoundError' })
      const context = await deps.getContext()
      if (run !== micRun) throw new Error('cancelado')
      // Latencia de entrada que informa el navegador (Chrome), en s; si no, 0.
      const reported = track.getSettings?.().latency
      const inputLatencyMs = typeof reported === 'number' && reported > 0 && reported < 0.5 ? reported * 1000 : 0
      const clock = new ClockOffset()
      let analyzer: MicAnalyzer | null = null
      const graph = await deps.attach(context, stream, (samples, endTime) => {
        if (!analyzer) return
        const offset = clock.update(now(), context.currentTime) - inputLatencyMs
        analyzer.push(samples, endTime, offset)
      })
      if (run !== micRun) {
        graph.stop()
        throw new Error('cancelado')
      }
      analyzer = new MicAnalyzer(graph.sampleRate)
      const onEnded = () => {
        if (running?.stream !== stream) return
        teardown()
        setMicState('lost')
      }
      track.addEventListener('ended', onEnded)
      running = { stream, graph, analyzer, onEnded }
      setMicState('ready', track.label?.trim() || null)
    } catch (err) {
      if (stream) stopTracks(stream)
      // Cancelado: `stopMic` ya restauró la sesión (y puede haber otro pedido más nuevo usándola).
      if (run !== micRun) return micState
      releaseAudioSession()
      const status = errorStatus(err)
      if (status === 'error') console.error('[micInput] no se pudo abrir el micrófono', err)
      setMicState(status)
    } finally {
      if (run === micRun) pending = null
    }
    return micState
  })()
  pending = p
  return p
}

/** Deja de escuchar, suelta la nota que sonaba y libera el micrófono (se apaga la lucecita). */
function teardown() {
  const r = running
  running = null
  if (!r) return
  r.graph.stop()
  for (const t of r.stream.getAudioTracks()) t.removeEventListener('ended', r.onEnded)
  stopTracks(r.stream)
  r.analyzer.reset()
  releaseAllNotes('mic')
  releaseAudioSession()
}

/** Al salir de la pantalla de práctica o elegir otra entrada. */
export function stopMic() {
  micRun++
  pending = null
  teardown()
  // También si el pedido seguía pendiente (no había nada escuchando).
  releaseAudioSession()
  setMicLevel(SILENT_LEVEL)
  if (micState.status !== 'idle') setMicState('idle')
}
