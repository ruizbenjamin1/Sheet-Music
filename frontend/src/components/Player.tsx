import type { OpenSheetMusicDisplay } from 'opensheetmusicdisplay'
import type { Sampler } from 'tone'
import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react'
import { handsFor, type HandChoice } from '../lib/activeKeys'
import { audioSessionType, isAppleMobile, unlockAppleAudio } from '../lib/audioUnlock'
import {
  ensureRunning,
  getSamplesState,
  loadedSampler,
  loadPiano,
  loadTone,
  LOAD_ERROR,
  onSamplesState,
  pauseAudio,
  START_ERROR,
  stopAudio,
  type SamplesState,
  type ToneModule,
} from '../lib/piano'
import {
  extractScore,
  firstStepOfMeasure,
  moveCursorToStep,
  schedulePlayback,
  sheetBpm,
  type PlayScore,
} from '../lib/playback'
import { clampSpeed, MAX_SPEED, MIN_SPEED, nudgeSpeed, realTempo } from '../lib/scorePrefs'

type Phase = 'stopped' | 'loading' | 'playing' | 'paused'

/** Pedido de empezar desde un compás (0 = el primero). `seq` cambia en cada toque, aunque sea el mismo compás. */
export type StartRequest = { measure: number; seq: number }

type Props = {
  osmd: OpenSheetMusicDisplay | null
  /** Se tocó un compás de la partitura: el cursor va ahí y "Reproducir" empieza desde ese compás. */
  startAt?: StartRequest | null
  /** Qué mano suena y se ilumina (E3-04). Se puede cambiar mientras suena: vale desde la nota siguiente. */
  hands?: HandChoice
  /** Velocidad en % (25 a 150; 100 = el tempo de la partitura). La recuerda `App` por partitura (E3-05). */
  speed?: number
  onSpeedChange?: (speed: number) => void
  /** Avisa desde qué compás empieza ahora "Reproducir" (0 = el primero; `null` = desde el principio). */
  onStartChange?: (measure: number | null) => void
}

/** Controles para tocar la partitura con piano, con el cursor de OSMD siguiendo lo que suena. */
export default function Player({
  osmd,
  startAt = null,
  hands = 'both',
  speed = 100,
  onSpeedChange,
  onStartChange,
}: Props) {
  const [phase, setPhase] = useState<Phase>('stopped')
  const [error, setError] = useState<string | null>(null)
  // Control de velocidad desplegado (en el celular no entra siempre a la vista).
  const [speedOpen, setSpeedOpen] = useState(false)
  const [toneReady, setToneReady] = useState(false)
  // Se tocó "Reproducir" antes de que Tone.js terminara de bajar: hay que pedir otro toque.
  const [waitingTone, setWaitingTone] = useState(false)
  // Compás elegido para empezar (0 = el primero), o `null` = desde el principio.
  const [startMeasure, setStartMeasure] = useState<number | null>(null)
  // Para el diagnóstico de desarrollo.
  const [contextState, setContextState] = useState('sin crear')
  const [samplesState, setSamplesState] = useState<SamplesState>(getSamplesState)
  const [lastError, setLastError] = useState<string | null>(null)

  const toneRef = useRef<ToneModule | null>(null)
  const scoreRef = useRef<{ osmd: OpenSheetMusicDisplay; score: PlayScore } | null>(null)
  // La instancia actual: los eventos ya programados no tocan un cursor viejo.
  const osmdRef = useRef(osmd)
  const speedRef = useRef(speed)
  // La mano elegida: cada paso la consulta en el momento de tocar (ver `schedulePlayback`).
  const handsRef = useRef(handsFor(hands))
  const phaseRef = useRef(phase)
  // Paso desde donde empieza "Reproducir" (el primero del compás elegido).
  const startStepRef = useRef(0)
  const mountedRef = useRef(true)

  useEffect(() => {
    speedRef.current = speed
  }, [speed])
  useEffect(() => {
    phaseRef.current = phase
  }, [phase])
  useEffect(() => {
    handsRef.current = handsFor(hands)
  }, [hands])
  // La práctica (E4-03) arranca desde el compás elegido para el reproductor.
  const onStartChangeRef = useRef(onStartChange)
  useEffect(() => {
    onStartChangeRef.current = onStartChange
  })
  useEffect(() => {
    onStartChangeRef.current?.(startMeasure)
  }, [startMeasure])

  // Precarga Tone.js para que Tone.start() pueda llamarse directo en el clic.
  // Los samples son del piano compartido (lib/piano): se liberan al salir de la pantalla, no acá.
  useEffect(() => {
    mountedRef.current = true
    loadTone()
      .then((tone) => {
        toneRef.current = tone
        if (mountedRef.current) setToneReady(true)
      })
      .catch(() => {
        /* se reintenta al tocar "Reproducir" */
      })
    const unsubscribe = onSamplesState((st) => {
      if (mountedRef.current) setSamplesState(st)
    })
    return () => {
      mountedRef.current = false
      unsubscribe()
      const tone = toneRef.current
      if (tone) stopAudio(tone)
    }
  }, [])

  // Si cambia o se va la partitura, frenar todo. El cursor viejo ya no sirve (OSMD lo libera).
  useEffect(() => {
    osmdRef.current = osmd
    return () => {
      osmdRef.current = null
      scoreRef.current = null
      startStepRef.current = 0
      const tone = toneRef.current
      if (tone) stopAudio(tone)
      setPhase('stopped')
      setStartMeasure(null)
    }
  }, [osmd])

  // Sigue el estado del AudioContext. Si iOS lo corta mientras suena (bloqueo de pantalla,
  // llamada, cambio de app), queda en pausa para que "Seguir" lo retome con un toque.
  useEffect(() => {
    if (!toneReady || !toneRef.current) return
    const tone = toneRef.current
    const context = tone.getContext()
    const onStateChange = () => {
      const state = String(context.state)
      setContextState(state)
      const transport = tone.getTransport()
      if (state !== 'running' && transport.state === 'started') {
        pauseAudio(tone)
        setPhase('paused')
      }
    }
    onStateChange()
    context.on('statechange', onStateChange)
    return () => {
      context.off('statechange', onStateChange)
    }
  }, [toneReady])

  // Se tocó un compás de la partitura (fuera de Corregir): empezar desde ahí.
  useEffect(() => {
    if (startAt) jumpToMeasure(startAt.measure)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- solo cuando llega un pedido nuevo
  }, [startAt])

  function fail(message: string, e: unknown) {
    console.error(message, e)
    setLastError(e instanceof Error ? `${e.name}: ${e.message}` : String(e))
  }

  /** Los pasos de la partitura actual (se calculan una vez por dibujo). */
  function scoreFor(current: OpenSheetMusicDisplay): PlayScore {
    if (scoreRef.current?.osmd !== current) {
      scoreRef.current = { osmd: current, score: extractScore(current) }
    }
    return scoreRef.current.score
  }

  function jumpToMeasure(measure: number) {
    const current = osmdRef.current
    if (!current) return
    const now = phaseRef.current
    // Recorrer la partitura mueve el cursor: mientras suena, ya está calculada.
    const score = scoreFor(current)
    if (score.steps.length === 0) return
    const step = firstStepOfMeasure(score, measure)
    startStepRef.current = step
    setStartMeasure(step > 0 ? score.steps[step].measure : null)
    setError(null)
    const tone = toneRef.current
    const sampler = loadedSampler()
    if (now === 'playing' && tone && sampler) {
      // Sonando: salta y sigue desde ahí (el audio ya está andando).
      moveCursorToStep(current, step)
      start(tone, sampler, current, score, step)
      return
    }
    if (now === 'paused' && tone) {
      stopAudio(tone)
      setPhase('stopped')
    }
    // Si está cargando, el paso queda guardado y se empieza desde ahí al terminar.
    if (now !== 'loading') moveCursorToStep(current, step)
  }

  function clearStart() {
    startStepRef.current = 0
    setStartMeasure(null)
    const current = osmdRef.current
    if (current) current.cursor.reset()
  }

  function handlePlay() {
    if (!osmd) return
    setError(null)

    const tone = toneRef.current
    if (!tone) {
      // Sin Tone.js no se puede arrancar el audio dentro de este toque: se baja y se pide otro.
      setWaitingTone(true)
      loadTone()
        .then((t) => {
          toneRef.current = t
          if (mountedRef.current) setToneReady(true)
        })
        .catch((e: unknown) => {
          if (!mountedRef.current) return
          fail('No se pudo cargar Tone.js', e)
          setWaitingTone(false)
          setError(LOAD_ERROR)
        })
      return
    }
    setWaitingTone(false)

    // Todo esto tiene que pasar en el toque, antes de cualquier espera.
    unlockAppleAudio()
    const running = ensureRunning(tone)

    if (phase === 'paused') {
      setPhase('loading')
      running.then(
        () => {
          if (!mountedRef.current) return
          tone.getTransport().start()
          setPhase('playing')
        },
        (e: unknown) => {
          if (!mountedRef.current) return
          fail('No arrancó el audio', e)
          setError(START_ERROR)
          setPhase('paused')
        },
      )
      return
    }

    setPhase('loading')
    void prepareAndPlay(tone, osmd, running)
  }

  async function prepareAndPlay(tone: ToneModule, current: OpenSheetMusicDisplay, running: Promise<void>) {
    try {
      await running
    } catch (e) {
      if (!mountedRef.current) return
      fail('No arrancó el audio', e)
      setError(START_ERROR)
      setPhase('stopped')
      return
    }
    let sampler: Sampler
    try {
      sampler = await loadPiano(tone)
    } catch (e) {
      if (!mountedRef.current) return
      fail('No se pudieron cargar los samples del piano', e)
      setError(LOAD_ERROR)
      setPhase('stopped')
      return
    }
    // Mientras cargaba, pudo haber cambiado la partitura o haberse ido de la pantalla.
    if (!mountedRef.current || osmdRef.current !== current) return

    const score = scoreFor(current)
    if (score.steps.every((s) => s.notes.length === 0)) {
      setError('Esta partitura no tiene notas para tocar.')
      setPhase('stopped')
      return
    }

    const step = Math.min(startStepRef.current, score.steps.length - 1)
    moveCursorToStep(current, step)
    start(tone, sampler, current, score, step)
  }

  function start(tone: ToneModule, sampler: Sampler, current: OpenSheetMusicDisplay, score: PlayScore, step: number) {
    schedulePlayback(tone, sampler, score, current, {
      fromStep: step,
      speed: speedRef.current,
      hands: () => handsRef.current,
      isCurrent: () => osmdRef.current === current,
      // Al terminar, volver al principio.
      onEnd: () => {
        stopAudio(tone, null)
        startStepRef.current = 0
        current.cursor.reset()
        if (mountedRef.current) {
          setStartMeasure(null)
          setPhase('stopped')
        }
      },
    })
    phaseRef.current = 'playing'
    setPhase('playing')
  }

  function handlePause() {
    const tone = toneRef.current
    if (!tone) return
    pauseAudio(tone)
    setPhase('paused')
  }

  function handleStop() {
    const tone = toneRef.current
    if (tone) stopAudio(tone)
    startStepRef.current = 0
    setStartMeasure(null)
    if (osmd && osmdRef.current === osmd) osmd.cursor.reset()
    setPhase('stopped')
  }

  function changeSpeed(value: number) {
    const clamped = clampSpeed(value)
    speedRef.current = clamped
    onSpeedChange?.(clamped)
    const tone = toneRef.current
    const score = scoreRef.current?.score
    if (tone && score && phase !== 'stopped') tone.getTransport().bpm.value = score.bpm * (clamped / 100)
  }

  function handleSpeed(e: ChangeEvent<HTMLInputElement>) {
    changeSpeed(Number(e.target.value))
  }

  // Tempo que suena de verdad ("♩ = 60"): el de la partitura × la velocidad.
  const baseBpm = useMemo(() => (osmd ? sheetBpm(osmd) : null), [osmd])
  const tempo = baseBpm === null ? null : realTempo(baseBpm, speed)

  const ready = osmd !== null
  const busy = phase === 'loading'
  const playing = phase === 'playing'

  const status = !ready
    ? 'Preparando la partitura…'
    : busy
      ? 'Cargando el piano…'
      : waitingTone
        ? toneReady
          ? 'Listo. Tocá "Reproducir" otra vez.'
          : 'Cargando… En un momento tocá "Reproducir" otra vez.'
        : ''

  return (
    <div className="player">
      {speedOpen && (
        <div className="player-speed" id="player-speed">
          <p className="player-speed-info">
            Velocidad <strong>{speed} %</strong>
            {tempo !== null && baseBpm !== null && (
              <>
                {' '}
                · ♩ = {tempo}
                {speed !== 100 && <span className="player-speed-base"> (original: ♩ = {Math.round(baseBpm)})</span>}
              </>
            )}
          </p>
          <button
            type="button"
            className="icon-btn"
            onClick={() => changeSpeed(nudgeSpeed(speed, -1))}
            disabled={speed <= MIN_SPEED}
            aria-label="Más lento"
          >
            <MinusIcon />
          </button>
          <input
            type="range"
            min={MIN_SPEED}
            max={MAX_SPEED}
            step={5}
            value={speed}
            onChange={handleSpeed}
            aria-label="Velocidad"
            aria-valuetext={tempo === null ? `${speed} %` : `${speed} %, negra = ${tempo}`}
          />
          <button
            type="button"
            className="icon-btn"
            onClick={() => changeSpeed(nudgeSpeed(speed, 1))}
            disabled={speed >= MAX_SPEED}
            aria-label="Más rápido"
          >
            <PlusIcon />
          </button>
          <button
            type="button"
            className="btn btn-quiet player-speed-reset"
            onClick={() => changeSpeed(100)}
            disabled={speed === 100}
          >
            Normal
          </button>
        </div>
      )}

      {status ? (
        <p className="player-status" role="status" aria-live="polite">
          {status}
        </p>
      ) : (
        startMeasure !== null &&
        phase === 'stopped' && (
          <p className="player-status player-start" role="status" aria-live="polite">
            Empieza en el compás {startMeasure + 1} ·{' '}
            <button type="button" className="link-btn" onClick={clearStart}>
              Desde el principio
            </button>
          </p>
        )
      )}
      {error && (
        <p className="player-error" role="alert">
          {error}
        </p>
      )}

      <div className="player-controls">
        <button
          type="button"
          className="icon-btn player-stop"
          onClick={handleStop}
          disabled={phase !== 'playing' && phase !== 'paused'}
          aria-label="Detener"
          title="Detener"
        >
          <StopIcon />
        </button>

        {playing ? (
          <button type="button" className="btn btn-primary player-main" onClick={handlePause}>
            <PauseIcon />
            Pausa
          </button>
        ) : (
          <button type="button" className="btn btn-primary player-main" onClick={handlePlay} disabled={!ready || busy}>
            {busy ? <span className="spinner" aria-hidden="true" /> : <PlayIcon />}
            {busy ? 'Cargando…' : phase === 'paused' ? 'Seguir' : 'Reproducir'}
          </button>
        )}

        <button
          type="button"
          className={`btn btn-quiet player-speed-toggle${speed !== 100 ? ' is-changed' : ''}`}
          onClick={() => setSpeedOpen((open) => !open)}
          aria-expanded={speedOpen}
          aria-controls="player-speed"
          title="Velocidad"
          aria-label={tempo === null ? `Velocidad: ${speed} %` : `Velocidad: ${speed} %, negra = ${tempo}`}
        >
          {/* Arriba el tempo que suena (con el de la partitura × la velocidad); abajo el %. */}
          <span className="player-speed-label">{tempo === null ? 'Velocidad' : `♩ = ${tempo}`}</span>
          <span className="player-speed-value">{speed} %</span>
        </button>
      </div>

      {import.meta.env.DEV && (
        <details className="player-debug">
          <summary>dev</summary>
          <p>
            Tone: {toneReady ? 'cargado' : 'sin cargar'} · contexto: {contextState} · samples: {samplesState} · sesión
            iOS: {audioSessionType() ?? 'no hay'} · iPhone/iPad: {isAppleMobile() ? 'sí' : 'no'}
            {lastError && <> · último error: {lastError}</>}
          </p>
        </details>
      )}
    </div>
  )
}

/** Créditos de los samples del piano (CC BY 3.0: es obligatorio mostrarlos donde suena). */
export function PianoCredits() {
  return (
    <p className="credits">
      Sonido de piano: Salamander Grand Piano, de Alexander Holm (
      <a href="https://creativecommons.org/licenses/by/3.0/deed.es" target="_blank" rel="noreferrer">
        CC BY 3.0
      </a>
      ).
    </p>
  )
}

function PlayIcon() {
  return (
    <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.4-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5Z" fill="currentColor" />
    </svg>
  )
}

function PauseIcon() {
  return (
    <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">
      <rect x="6" y="5" width="4.5" height="14" rx="1.2" fill="currentColor" />
      <rect x="13.5" y="5" width="4.5" height="14" rx="1.2" fill="currentColor" />
    </svg>
  )
}

function StopIcon() {
  return (
    <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">
      <rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" />
    </svg>
  )
}

function MinusIcon() {
  return (
    <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M5 12h14" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
    </svg>
  )
}

function PlusIcon() {
  return (
    <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 5v14M5 12h14" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
    </svg>
  )
}
