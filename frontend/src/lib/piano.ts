/**
 * El piano compartido de la pantalla de la partitura: Tone.js (cargado a demanda) y un único
 * `Sampler` con los samples Salamander Grand. Lo usan el reproductor (`Player`) y el sonido
 * del editor (`useEditAudio`), así los samples se bajan una sola vez aunque se entre y salga
 * de Corregir. `disposePiano()` lo libera al salir de la pantalla.
 */
import type { Sampler } from 'tone'
import { clearActiveKeys } from './activeKeys.ts'
import { isAppleMobile } from './audioUnlock.ts'
import { SALAMANDER_BASE_URL, salamanderUrls, stopTransport } from './playback.ts'

export type ToneModule = typeof import('tone')
export type SamplesState = 'sin pedir' | 'cargando' | 'cargados' | 'error'

/** Si el AudioContext no arranca en este tiempo, se avisa (iOS a veces deja el resume() colgado). */
const START_TIMEOUT_MS = 3000

export const LOAD_ERROR =
  'No pude cargar el sonido del piano. Revisá tu conexión a internet y tocá "Reproducir" de nuevo.'
export const START_ERROR = isAppleMobile()
  ? 'No pude activar el sonido. Si tenés el iPhone en silencio, sacalo y probá de nuevo.'
  : 'No pude activar el sonido. Revisá que el volumen esté alto y tocá "Reproducir" de nuevo.'

// ---------- Tone.js ----------

let tonePromise: Promise<ToneModule> | null = null
let toneModule: ToneModule | null = null

/** Baja Tone.js (una vez). Se llama al entrar a la partitura, para tenerlo listo en el primer toque. */
export function loadTone(): Promise<ToneModule> {
  tonePromise ??= import('tone').then(
    (t) => {
      toneModule = t
      return t
    },
    (e: unknown) => {
      tonePromise = null // para poder reintentar
      throw e
    },
  )
  return tonePromise
}

/** Tone.js si ya terminó de bajar (para usarlo dentro de un toque, sin esperar). */
export function toneIfLoaded(): ToneModule | null {
  return toneModule
}

/**
 * El AudioContext del navegador que usa Tone: su `rawContext` es de standardized-audio-context, que
 * envuelve al nativo (`_nativeAudioContext`, no expone `getOutputTimestamp` ni `outputLatency`).
 * Si no está (otra versión de Tone), el mismo `rawContext`.
 */
export function nativeAudioContext<T extends object>(raw: T): T | AudioContext {
  return (raw as { _nativeAudioContext?: AudioContext })._nativeAudioContext ?? raw
}

/**
 * Arranca (o retoma) el AudioContext. Hay que llamarla dentro del toque, sin `await` antes:
 * el `resume()` sale en el momento. Sirve también para "interrupted" (iOS después de bloquear
 * la pantalla o cambiar de app). Falla si no queda en "running" a los pocos segundos.
 */
export function ensureRunning(tone: ToneModule): Promise<void> {
  const context = tone.getContext()
  if (context.state === 'running') return Promise.resolve()
  const resumed = tone.start()
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`el AudioContext quedó en "${String(context.state)}"`))
    }, START_TIMEOUT_MS)
    resumed.then(
      () => {
        clearTimeout(timer)
        if (context.state === 'running') resolve()
        else reject(new Error(`el AudioContext quedó en "${String(context.state)}"`))
      },
      (e: unknown) => {
        clearTimeout(timer)
        reject(e instanceof Error ? e : new Error(String(e)))
      },
    )
  })
}

// ---------- Samples ----------

let sampler: Sampler | null = null
let samplerPromise: Promise<Sampler> | null = null
let samplesState: SamplesState = 'sin pedir'
// Sube con cada `disposePiano()`: una carga vieja que termina después no queda colgada.
let generation = 0
const listeners = new Set<(state: SamplesState) => void>()

function setSamplesState(state: SamplesState) {
  samplesState = state
  for (const l of listeners) l(state)
}

export function getSamplesState(): SamplesState {
  return samplesState
}

/** Avisa cada vez que cambia el estado de los samples. Devuelve la función para dejar de escuchar. */
export function onSamplesState(listener: (state: SamplesState) => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** El sampler si ya está cargado (para tocar algo en el momento, sin esperar). */
export function loadedSampler(): Sampler | null {
  return sampler?.loaded ? sampler : null
}

/** Baja los samples (una sola vez; si ya hay una carga en curso, espera esa). */
export function loadPiano(tone: ToneModule): Promise<Sampler> {
  if (sampler?.loaded) return Promise.resolve(sampler)
  if (samplerPromise) return samplerPromise
  const gen = generation
  setSamplesState('cargando')
  const promise = new Promise<Sampler>((resolve, reject) => {
    let failed = false
    const s: Sampler = new tone.Sampler({
      urls: salamanderUrls(),
      baseUrl: SALAMANDER_BASE_URL,
      release: 1,
      onload: () => resolve(s),
      // Se llama una vez por cada archivo que falla.
      onerror: (e) => {
        if (failed) return
        failed = true
        s.dispose()
        reject(e)
      },
    }).toDestination()
  }).then(
    (s) => {
      if (gen !== generation) {
        // Se salió de la pantalla mientras cargaba.
        s.dispose()
        throw new Error('el piano se liberó mientras cargaba')
      }
      sampler = s
      samplerPromise = null
      setSamplesState('cargados')
      return s
    },
    (e: unknown) => {
      if (gen === generation) {
        samplerPromise = null
        setSamplesState('error')
      }
      throw e
    },
  )
  samplerPromise = promise
  return promise
}

// ---------- Transport ----------

/** Frena el Transport, borra lo programado, corta las notas que suenan y apaga las teclas. */
export function stopAudio(tone: ToneModule, s: Sampler | null = sampler) {
  const transport = tone.getTransport()
  // Un `stop()` sobre el Transport ya frenado borra el stop anterior en Tone 15 (ver `stopTransport`).
  stopTransport(transport)
  transport.cancel()
  tone.getDraw().cancel()
  s?.releaseAll()
  clearActiveKeys()
}

/** Pausa el Transport (se puede seguir), corta las notas que suenan y apaga las teclas. */
export function pauseAudio(tone: ToneModule) {
  tone.getTransport().pause()
  loadedSampler()?.releaseAll()
  clearActiveKeys()
}

/** Toca unas notas cortas ya (vista previa del editor). `false` si el piano todavía no cargó. */
export function playNotesNow(tone: ToneModule, midis: number[], seconds: number): boolean {
  const s = loadedSampler()
  if (!s || midis.length === 0) return false
  const names = [...new Set(midis)].map((m) => tone.Frequency(m, 'midi').toNote())
  s.triggerAttackRelease(names, seconds, tone.now())
  return true
}

/** Al salir de la pantalla de la partitura: frena todo y libera los samples. */
export function disposePiano() {
  generation++
  if (toneModule) stopAudio(toneModule, sampler)
  clearActiveKeys()
  sampler?.dispose()
  sampler = null
  samplerPromise = null
  setSamplesState('sin pedir')
}
