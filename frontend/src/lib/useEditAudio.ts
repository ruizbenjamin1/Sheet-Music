import type { OpenSheetMusicDisplay } from 'opensheetmusicdisplay'
import { useEffect, useRef, useState } from 'react'
import { unlockAppleAudio } from './audioUnlock'
import {
  ensureRunning,
  getSamplesState,
  loadPiano,
  loadTone,
  onSamplesState,
  playNotesNow,
  stopAudio,
  toneIfLoaded,
  type SamplesState,
} from './piano'
import type { Hand } from './activeKeys'
import { endStepOfMeasure, extractScore, firstStepOfMeasure, moveCursorToStep, schedulePlayback } from './playback'

/** Cuánto suena una nota al elegirla o cambiarla en el editor. */
const PREVIEW_SECONDS = 0.6
const STORAGE_KEY = 'partituras.sonidoAlCorregir'

export type EditPlayState = 'idle' | 'loading' | 'playing'

/** Opciones de `playFrom` (E5-04, "Escuchar esta parte" de Entender). */
export type PlayFromOptions = {
  /** Último compás que suena (0 = el primero); sin esto, hasta el final. */
  to?: number
  /** Velocidad en % (por defecto 100). */
  speed?: number
  /** Manos que suenan (por defecto las dos). */
  hands?: readonly Hand[]
}

function readEnabled(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) !== '0'
  } catch {
    return true
  }
}

/**
 * Sonido mientras se corrige: la nota (o el acorde) que se elige o se cambia suena corta,
 * y "Tocar desde acá" reproduce desde un compás con el cursor de OSMD.
 * `osmd`: la instancia dibujada mientras se corrige (`null` fuera de Corregir o mientras se
 * vuelve a dibujar): cuando cambia o se va, se frena todo.
 */
export function useEditAudio(osmd: OpenSheetMusicDisplay | null) {
  const [enabled, setEnabledState] = useState(readEnabled)
  const [playState, setPlayState] = useState<EditPlayState>('idle')
  const [playMeasure, setPlayMeasure] = useState<number | null>(null)
  const [samples, setSamples] = useState<SamplesState>(getSamplesState)
  const [error, setError] = useState<string | null>(null)
  const osmdRef = useRef(osmd)
  const enabledRef = useRef(enabled)
  // Sube con cada "Tocar desde acá" y con cada "Detener": una carga vieja no arranca tarde.
  const runRef = useRef(0)

  useEffect(() => {
    enabledRef.current = enabled
  }, [enabled])

  useEffect(() => onSamplesState(setSamples), [])

  // Tone.js listo para el primer toque (Tone.start() tiene que ir directo en el gesto).
  const active = osmd !== null
  useEffect(() => {
    if (active) loadTone().catch(() => {})
  }, [active])

  // Si cambia la partitura (una corrección la redibuja) o se sale de Corregir, frenar todo.
  useEffect(() => {
    osmdRef.current = osmd
    return () => {
      osmdRef.current = null
      // Es un contador (no un nodo): se quiere el valor de ahora, para cortar una carga en curso.
      // eslint-disable-next-line react-hooks/exhaustive-deps
      runRef.current++
      const tone = toneIfLoaded()
      if (tone) stopAudio(tone)
      try {
        osmd?.cursor?.hide()
      } catch {
        /* la instancia ya se liberó */
      }
      setPlayState('idle')
      setPlayMeasure(null)
    }
  }, [osmd])

  // Si iOS corta el audio mientras suena (bloqueo de pantalla, llamada), se frena.
  useEffect(() => {
    if (playState !== 'playing') return
    const tone = toneIfLoaded()
    if (!tone) return
    const context = tone.getContext()
    const onState = () => {
      if (context.state !== 'running') stop()
    }
    context.on('statechange', onState)
    return () => {
      context.off('statechange', onState)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- stop no depende del render
  }, [playState])

  function setEnabled(on: boolean) {
    setEnabledState(on)
    try {
      localStorage.setItem(STORAGE_KEY, on ? '1' : '0')
    } catch {
      /* sin localStorage (modo privado): vale para esta vez */
    }
    if (on) prime()
  }

  /**
   * Llamar dentro del toque (elegir una nota, un botón de la barra): arranca el audio
   * (iPhone: sesión "playback" y `Tone.start()` sin esperas antes) y empieza a bajar los samples.
   */
  function prime() {
    if (!enabledRef.current) return
    const tone = toneIfLoaded()
    if (!tone) {
      // Sin Tone.js no se puede arrancar el audio en este toque: el próximo ya va a estar.
      loadTone().catch(() => {})
      return
    }
    unlockAppleAudio()
    ensureRunning(tone)
      .then(() => loadPiano(tone))
      .then(
        () => setError(null),
        (e: unknown) => {
          console.warn('Sin sonido al corregir', e)
          setError('No pude cargar el sonido del piano. Revisá tu conexión.')
        },
      )
  }

  /** Hace sonar estas notas cortas. Si el piano todavía no cargó, no suena (suena la próxima). */
  function preview(midis: number[]) {
    if (!enabledRef.current || midis.length === 0) return
    const tone = toneIfLoaded()
    if (!tone) return
    if (playState !== 'idle') stop()
    if (!playNotesNow(tone, midis, PREVIEW_SECONDS)) {
      if (import.meta.env.DEV) console.debug('[editor] sin sonar (el piano no cargó todavía)', midis)
      return
    }
    if (import.meta.env.DEV) console.debug('[editor] suena', midis)
  }

  /**
   * "Tocar desde acá": desde el compás pedido (0 = el primero) hasta el final (o hasta `to`) o
   * "Detener". Dentro del toque.
   */
  function playFrom(measure: number, options: PlayFromOptions = {}) {
    const current = osmdRef.current
    if (!current) return
    const tone = toneIfLoaded()
    if (!tone) {
      loadTone().catch(() => {})
      setError('Cargando el sonido… Tocá de nuevo en un momento.')
      return
    }
    setError(null)
    unlockAppleAudio()
    const running = ensureRunning(tone)
    const run = ++runRef.current
    setPlayState('loading')
    setPlayMeasure(measure)
    running
      .then(() => loadPiano(tone))
      .then(
        (sampler) => {
          if (run !== runRef.current || osmdRef.current !== current) return
          const score = extractScore(current)
          if (score.steps.every((s) => s.notes.length === 0)) {
            setError('Esta partitura no tiene notas para tocar.')
            setPlayState('idle')
            return
          }
          const step = firstStepOfMeasure(score, measure)
          moveCursorToStep(current, step)
          setPlayMeasure(score.steps[step].measure)
          schedulePlayback(tone, sampler, score, current, {
            fromStep: step,
            toStep: options.to === undefined ? undefined : endStepOfMeasure(score, step, options.to),
            speed: options.speed ?? 100,
            hands: options.hands,
            isCurrent: () => osmdRef.current === current && run === runRef.current,
            onEnd: () => stop(),
            logTag: '[editor]',
          })
          setPlayState('playing')
        },
        (e: unknown) => {
          if (run !== runRef.current) return
          console.warn('No se pudo tocar desde el compás', e)
          setError('No pude tocar: revisá tu conexión y que el volumen esté alto.')
          setPlayState('idle')
        },
      )
  }

  /** Frena "Tocar desde acá" y esconde el cursor (en Corregir no se ve). */
  function stop() {
    runRef.current++
    const tone = toneIfLoaded()
    if (tone) stopAudio(tone)
    const current = osmdRef.current
    if (current) {
      current.cursor.hide()
      current.cursor.reset()
    }
    setPlayState('idle')
    setPlayMeasure(null)
  }

  return {
    enabled,
    setEnabled,
    playState,
    /** Compás (0 = el primero) desde el que está tocando. */
    playMeasure,
    loadingPiano: samples === 'cargando',
    error,
    prime,
    preview,
    playFrom,
    stop,
  }
}
