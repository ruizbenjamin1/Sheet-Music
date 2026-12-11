import type { OpenSheetMusicDisplay } from 'opensheetmusicdisplay'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { type HandChoice } from '../lib/activeKeys'
import { isAppleMobile, unlockAppleAudio } from '../lib/audioUnlock'
import {
  connectMidi,
  pressScreenNote,
  releaseAllNotes,
  releaseScreenNote,
  selectMidiInput,
  startComputerKeyboard,
  stopMidi,
  useComputerBaseNote,
  useMidiState,
} from '../lib/noteInput'
import { connectMic, stopMic, useMicLevel, useMicState } from '../lib/micInput'
import { noteName, pieceSpellings, spellMidi, type NameStyle, type WrittenNote } from '../lib/noteNames'
import { ensureRunning, loadPiano, loadTone, stopAudio, toneIfLoaded } from '../lib/piano'
import { extractScore, firstStepOfMeasure, moveCursorToStep, type PlayScore } from '../lib/playback'
import { startUserNoteSound } from '../lib/practiceSound'
import {
  bestFrom,
  bestSlot,
  bestText,
  compareBest,
  coversWholePiece,
  measureHeat,
  measureList,
  parseBestStore,
  practiceRange,
  rangeText,
  resultBreakdown,
  resultPercent,
  sessionSpan,
  tempoResultText,
  withBest,
  worstMeasures,
  type BestOutcome,
} from '../lib/practiceResult'
import {
  chordModeFor,
  emptyText,
  gradeMs,
  gradeText,
  INPUT_OPTIONS,
  LATENCY_HELP,
  MIC_CHORD_HELP,
  MIC_HEADPHONES_HELP,
  practiceMidis,
  PRACTICE_MODES,
  progressOf,
  tempoMistakes,
  tempoText,
  type PracticeInput,
  type PracticeMode,
  type PracticeState,
} from '../lib/practiceView'
import {
  ACCOMPANIMENT_MIC_PREF,
  ACCOMPANIMENT_PREF,
  BEST_RESULTS_PREF,
  LATENCY_PREF,
  METRONOME_PREF,
  PRACTICE_INPUT_PREF,
  readPref,
  setPref,
  useFlagPref,
  useNumberPref,
  usePref,
} from '../lib/prefs'
import { clampSpeed, MAX_SPEED, MIN_SPEED, nudgeSpeed, realTempo } from '../lib/scorePrefs'
import { MAX_LATENCY_MS } from '../lib/tempo'
import type { PracticeAudio } from '../lib/practiceSession'
import type { PracticeOutcome } from '../lib/progress'
import { meterAt, usePracticeState, TempoPractice } from '../lib/tempoPractice'
import { WaitPractice } from '../lib/waitPractice'
import HandPicker from './HandPicker'
import type { ErrorMeasure } from './ScoreView'
import Keyboard from './Keyboard'

type Props = {
  osmd: OpenSheetMusicDisplay | null
  /** Notas de la pieza (nombres de las teclas) y armadura del principio. */
  notes: readonly WrittenNote[]
  fifths: number
  nameStyle: NameStyle
  /** Mano con la que se empieza (la del reproductor). */
  initialHands: HandChoice
  /** Velocidad del reproductor en %: con tempo, la práctica empieza en esa (y se puede cambiar). */
  speed: number
  /** Compás desde el que se practica (0 = el primero). Tocar un compás de la partitura lo cambia. */
  fromMeasure: number
  onFromMeasureChange: (measure: number) => void
  /** Compases con errores (desde 1, con intensidad), para marcarlos en la partitura. */
  onErrorMeasures: (measures: readonly ErrorMeasure[]) => void
  /** Clave de la partitura (`scoreKey` de su original) para guardar el mejor resultado; `null` = no se guarda. */
  scoreKey: string | null
  /** Pantalla táctil (sin la ayuda del teclado de la compu). */
  touch: boolean
  /** "Listo" / "Salir": volver al reproductor. */
  onDone: () => void
  /** Al terminar una práctica con algo para contar (una vez por final): para guardarla en Progreso (D-06). */
  onResult?: (outcome: PracticeOutcome) => void
  /** Mostrar el dedo en las próximas teclas y en las que suenan, si la nota lo tiene (E5-05). */
  fingers?: boolean
}

/** Entradas que se pueden elegir. */
const INPUT_CHOICES = INPUT_OPTIONS.map((o) => o.value)
/** Rango del teclado al practicar: una blanca de aire y al menos una octava. */
const RANGE_OPTIONS = { air: 1, minWhite: 8 }

const START_FAILED = isAppleMobile()
  ? 'No pude activar el sonido. Si tenés el iPhone en silencio, sacalo y tocá «Empezar» otra vez. Igual podés practicar sin sonido.'
  : 'No pude activar el sonido. Revisá que el volumen esté alto y tocá «Empezar» otra vez. Igual podés practicar sin sonido.'
const PIANO_FAILED =
  'No pude cargar el sonido del piano: practicás sin sonido. Revisá tu conexión y tocá «Empezar» otra vez.'
const TEMPO_NEEDS_SOUND = isAppleMobile()
  ? 'Para practicar con tempo hace falta el sonido (la cuenta y el metrónomo). Si tenés el iPhone en silencio, sacalo y tocá «Empezar» otra vez.'
  : 'Para practicar con tempo hace falta el sonido (la cuenta y el metrónomo). Revisá que el volumen esté alto y tocá «Empezar» otra vez.'

const MIC_NEEDS_SOUND = isAppleMobile()
  ? 'Para escuchar el micrófono hace falta activar el audio. Si tenés el iPhone en silencio, sacalo y tocá «Empezar» otra vez.'
  : 'Para escuchar el micrófono hace falta activar el audio. Tocá «Empezar» otra vez.'

const TEMPO_HELP = 'Cuenta de un compás y el cursor avanza solo: cada nota sale a tiempo, temprano, tarde o faltó.'

type Session = WaitPractice | TempoPractice

/** Sin sesión: el audio "anda" (no hay nada que avisar). */
const noSubscribe = () => () => {}
const audioOk = (): PracticeAudio => 'ok'

/** El AudioContext se frenó y no volvió (celular bloqueado, otra app): retomarlo necesita un toque. */
const AUDIO_BLOCKED = 'El sonido se frenó (¿se bloqueó el celular o cambiaste de app?).'

/**
 * Barra de práctica (E4-03), fija abajo en lugar del reproductor. Primero las opciones (con qué
 * tocás, mano, modo, acompañamiento, repetir, desde qué compás) y "Empezar"; después el progreso,
 * el teclado (próximas teclas, lo que apretás en verde o rojo, y tocable con el dedo si se eligió
 * "En pantalla") y "Listo". Usa el modo Esperar (`lib/waitPractice.ts`) o Con tempo (`lib/tempoPractice.ts`, E4-04:
 * velocidad propia, metrónomo, latencia y cuenta de entrada).
 */
export default function PracticeBar({
  osmd,
  notes,
  fifths,
  nameStyle,
  initialHands,
  speed,
  fromMeasure,
  onFromMeasureChange,
  onErrorMeasures,
  scoreKey,
  touch,
  onDone,
  onResult,
  fingers = false,
}: Props) {
  const [input, setInput] = usePref(PRACTICE_INPUT_PREF, INPUT_CHOICES)
  const [hands, setHands] = useState<HandChoice>(initialHands)
  const [mode, setMode] = useState<PracticeMode>('wait')
  const [accompanimentKeys, setAccompanimentKeys] = useFlagPref(ACCOMPANIMENT_PREF, true)
  // Con el micrófono, aparte y apagado de fábrica: sin auriculares, el micrófono lo escucharía.
  const [accompanimentMic, setAccompanimentMic] = useFlagPref(ACCOMPANIMENT_MIC_PREF, false)
  const accompaniment = input === 'mic' ? accompanimentMic : accompanimentKeys
  const setAccompaniment = input === 'mic' ? setAccompanimentMic : setAccompanimentKeys
  const [loop, setLoop] = useState(false)
  // Con tempo: la velocidad empieza en la del reproductor; metrónomo y latencia se recuerdan.
  const [tempoSpeed, setTempoSpeed] = useState(() => clampSpeed(speed))
  const [metronome, setMetronome] = useFlagPref(METRONOME_PREF, true)
  const [latency, setLatency] = useNumberPref(LATENCY_PREF, 0, 0, MAX_LATENCY_MS)
  const [practice, setPractice] = useState<Session | null>(null)
  const [loading, setLoading] = useState(false)
  const [audioMessage, setAudioMessage] = useState<string | null>(null)
  // "Practicar estos compases" (E4-05): hasta qué compás (desde 0) se practica; `null` = hasta el final.
  const [range, setRange] = useState<{ from: number; to: number } | null>(null)
  // Con tempo: metrónomo y latencia van plegados en "Ajustes" (para que no tapen la partitura).
  const [moreOpen, setMoreOpen] = useState(false)
  // Resultado al terminar: cómo le fue contra el mejor guardado (se calcula una vez por final).
  const [outcome, setOutcome] = useState<BestOutcome | null>(null)
  const state: PracticeState | null = usePracticeState<PracticeState>(practice)
  // Si el audio de la sesión no pudo retomarse (E4-12): se avisa y se ofrece volver a empezar.
  const audio = useSyncExternalStore(practice?.subscribe ?? noSubscribe, practice?.getAudio ?? audioOk)
  const midi = useMidiState()
  const mic = useMicState()
  const spellings = useMemo(() => pieceSpellings(notes), [notes])
  const nameOf = (m: number) => {
    const sp = spellMidi(m, spellings, fifths)
    return noteName(sp, nameStyle, sp.octave)
  }
  const baseNote = useComputerBaseNote()

  const practiceRef = useRef<Session | null>(null)
  // Sube con cada "Empezar" y al cambiar la partitura: una carga vieja del piano no arranca nada.
  const runRef = useRef(0)
  const mountedRef = useRef(true)
  // El compás de "Practicar estos compases": cuando vuelve como `fromMeasure`, no reinicia la sesión.
  const ownFromRef = useRef<number | null>(null)
  const wasFinishedRef = useRef(false)
  // Desde dónde se empieza, al día: tocar un compás de la partitura mientras carga el piano lo
  // cambia, y "Empezar" arranca cuando termina de cargar (las demás opciones se apagan mientras).
  const startRef = useRef({ fromMeasure, range })
  useEffect(() => {
    startRef.current = { fromMeasure, range }
  })

  // Los pasos de la partitura (deja el cursor escondido y al principio).
  const score: PlayScore | null = useMemo(() => (osmd ? extractScore(osmd) : null), [osmd])
  const withAccompaniment = accompaniment && hands !== 'both'
  // El teclado muestra lo que se practica (más ancho); con acompañamiento, también la otra mano.
  const rangeMidis = useMemo(
    () => practiceMidis(score, withAccompaniment ? 'both' : hands),
    [score, hands, withAccompaniment],
  )

  // Mientras se practica: el teclado de la compu siempre anda, y suenan las notas de la pantalla y
  // de la compu (las del MIDI no: suena el teclado de verdad). Al salir se suelta todo.
  useEffect(() => {
    mountedRef.current = true
    loadTone().catch(() => {
      /* se reintenta en "Empezar" */
    })
    const stopKeys = startComputerKeyboard()
    const stopSound = startUserNoteSound()
    // Con el teclado MIDI recordado, `App` ya lo pidió en el clic de "Practicar"; esto comparte ese
    // pedido (o lo repite si se cortó, como con el doble montaje de StrictMode en desarrollo).
    // Lo mismo con el micrófono (lo pide `App` en el clic de "Practicar").
    const remembered = readPref(PRACTICE_INPUT_PREF)
    if (remembered === 'midi') void connectMidi()
    if (remembered === 'mic') void connectMic()
    return () => {
      mountedRef.current = false
      stopKeys()
      releaseAllNotes('screen')
      stopSound()
      stopMidi()
      // Libera el micrófono (se apaga el aviso de "grabando" del navegador).
      stopMic()
    }
  }, [])

  // Si cambia la partitura o se sale: frenar la sesión y esconder el cursor.
  useEffect(() => {
    return () => {
      // Son contadores y la sesión de ahora (no nodos): se quiere el valor del momento.
      // eslint-disable-next-line react-hooks/exhaustive-deps
      runRef.current++
      practiceRef.current?.dispose()
      practiceRef.current = null
      setPractice(null)
      try {
        osmd?.cursor.hide()
        osmd?.cursor.reset()
      } catch {
        /* la instancia ya se liberó */
      }
    }
  }, [osmd])

  // Desde qué compás: en las opciones, el cursor muestra dónde se empieza; practicando, se vuelve
  // a empezar desde ahí (tocar un compás de la partitura).
  // Tocar un compás deja de practicar solo el rango de "Practicar estos compases".
  useEffect(() => {
    if (ownFromRef.current === fromMeasure) {
      ownFromRef.current = null
      return
    }
    ownFromRef.current = null
    setRange(null)
    const p = practiceRef.current
    if (p) {
      if (p instanceof TempoPractice && osmd) p.restart({ fromMeasure, toMeasure: null, meter: meterAt(osmd, fromMeasure) })
      else p.restart({ fromMeasure, toMeasure: null })
      return
    }
    if (osmd && score && score.steps.length > 0) moveCursorToStep(osmd, firstStepOfMeasure(score, fromMeasure))
    // eslint-disable-next-line react-hooks/exhaustive-deps -- solo cuando cambia el compás o la partitura
  }, [fromMeasure, score])

  // Compases con errores → la partitura (más fuerte cuantos más errores).
  const errors = useMemo(() => measureHeat(state?.measures), [state])
  const errorsKey = errors.map((e) => `${e.measure}:${e.level}`).join(',')
  const onErrorsRef = useRef(onErrorMeasures)
  const onResultRef = useRef(onResult)
  useEffect(() => {
    onErrorsRef.current = onErrorMeasures
    onResultRef.current = onResult
  })
  useEffect(() => {
    onErrorsRef.current(errors)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- alcanza con la lista de números
  }, [errorsKey])

  // Al terminar (una vez por final): el porcentaje contra el mejor guardado de esta partitura con
  // ese modo y mano. Solo una práctica de la pieza entera se guarda como mejor.
  const finished = Boolean(state?.finished && state.practiceSteps.length > 0)
  useLayoutEffect(() => {
    if (!finished) {
      wasFinishedRef.current = false
      setOutcome(null)
      return
    }
    if (wasFinishedRef.current || !practice || !score) return
    wasFinishedRef.current = true
    const s: PracticeState = practice.getState()
    const percent = resultPercent(s)
    const tempo = 'mode' in s && s.mode === 'tempo' ? s : null
    const whole = coversWholePiece(s.measures, score, s.options.hands)
    const span = sessionSpan(s.measures)
    if (percent !== null && span) {
      onResultRef.current?.({
        mode: tempo ? 'tempo' : 'wait',
        hands: s.options.hands,
        percent,
        correct: s.correct,
        wrong: s.wrong,
        ...(tempo ? { onTime: tempo.onTime, early: tempo.early, late: tempo.late, missed: tempo.missed, speed: tempo.options.speed } : {}),
        whole,
        first: span.first + 1,
        last: span.last + 1,
      })
    }
    if (percent === null || !scoreKey) {
      setOutcome(null)
      return
    }
    const slot = bestSlot(tempo ? 'tempo' : 'wait', s.options.hands)
    const store = parseBestStore(readPref(BEST_RESULTS_PREF))
    setOutcome(compareBest(percent, bestFrom(store, scoreKey, slot), whole))
    if (!whole) return
    const now = Date.now()
    const next = withBest(store, scoreKey, slot, tempo ? { p: percent, d: now, s: tempo.options.speed } : { p: percent, d: now }, now)
    // `setPref` aguanta el localStorage lleno o bloqueado (queda en memoria mientras la app está abierta).
    if (next !== store) setPref(BEST_RESULTS_PREF, JSON.stringify(next))
  }, [finished, practice, score, scoreKey])

  function chooseInput(value: PracticeInput) {
    setInput(value)
    // El aviso de permiso del navegador aparece cuando se espera: en este clic. Con otra entrada
    // se deja de escuchar el teclado MIDI (volver a elegirlo lo reconecta).
    if (value === 'midi') void connectMidi()
    else stopMidi()
    if (value === 'mic') listenMic()
    else stopMic()
  }

  /**
   * Micrófono (en un clic): arranca el audio (el micrófono entra por el AudioContext, así se ve el
   * medidor ya en las opciones) y pide el permiso.
   */
  function listenMic() {
    const tone = toneIfLoaded()
    if (tone) {
      unlockAppleAudio()
      ensureRunning(tone).catch(() => {
        /* "Empezar" lo vuelve a intentar y avisa */
      })
    }
    return connectMic()
  }

  /** Arranca la sesión con las opciones elegidas (y el rango de "Practicar estos compases" si hay). */
  function begin() {
    if (!osmd || !score || !mountedRef.current) return
    // El compás y el rango de ahora (pudieron cambiar mientras cargaba).
    const { fromMeasure, range } = startRef.current
    practiceRef.current?.dispose()
    // El acompañamiento usa el Transport: que no quede nada del reproductor.
    const tone = toneIfLoaded()
    if (tone) stopAudio(tone)
    const p: Session =
      mode === 'tempo'
        ? new TempoPractice(osmd, score, {
            hands,
            fromMeasure,
            toMeasure: range?.to ?? null,
            loop,
            accompaniment: withAccompaniment,
            chordMode: chordModeFor(input),
            speed: tempoSpeed,
            latencyMs: latency,
            metronome,
            meter: meterAt(osmd, fromMeasure),
          })
        : new WaitPractice(osmd, score, {
            hands,
            fromMeasure,
            toMeasure: range?.to ?? null,
            loop,
            accompaniment: withAccompaniment,
            chordMode: chordModeFor(input),
            speed,
          })
    p.start()
    practiceRef.current = p
    setPractice(p)
  }

  /**
   * "Empezar" (en el clic): prepara el audio como el reproductor (iPhone: sesión de audio y
   * `Tone.start()` sin esperas antes) y baja el piano. Si hace falta el piano para empezar (el
   * acompañamiento toca la introducción, o se toca en pantalla), se espera a que cargue. Con tempo
   * se espera siempre a que el audio ande (el reloj es el de Tone) y, sin audio, no se empieza.
   */
  function handleStart() {
    if (input === 'midi') void connectMidi()
    setAudioMessage(null)
    const run = ++runRef.current
    const tone = toneIfLoaded()
    if (!tone) {
      if (input === 'mic') void connectMic()
      // Sin Tone.js no se puede arrancar el audio en este toque: se baja y se pide otro.
      setAudioMessage('Cargando el sonido… En un momento tocá «Empezar» otra vez.')
      loadTone().then(
        () => {
          if (mountedRef.current && run === runRef.current) setAudioMessage('Listo. Tocá «Empezar» otra vez.')
        },
        () => {
          if (mountedRef.current && run === runRef.current) setAudioMessage(PIANO_FAILED)
        },
      )
      return
    }
    unlockAppleAudio()
    const running = ensureRunning(tone).then(
      () => true,
      (e: unknown) => {
        console.warn('[practica] no arrancó el audio', e)
        return false
      },
    )
    // El micrófono: se pide en este clic; sin permiso no se empieza (el motivo se ve arriba).
    const micReady: Promise<boolean> =
      input === 'mic' ? connectMic().then((m) => m.status === 'ready') : Promise.resolve(true)
    const ready: Promise<string | null> = running.then((ok) =>
      ok
        ? loadPiano(tone).then(
            () => null,
            (e: unknown) => {
              console.warn('[practica] no cargó el piano', e)
              return PIANO_FAILED
            },
          )
        : START_FAILED,
    )
    const tempo = mode === 'tempo'
    const needsPiano = input === 'screen' || withAccompaniment
    // Con tempo el reloj es el del AudioContext; con el micrófono, el sonido entra por ahí.
    const needsRunning = tempo || input === 'mic'
    const noSound = tempo ? TEMPO_NEEDS_SOUND : MIC_NEEDS_SOUND
    const stale = () => !mountedRef.current || run !== runRef.current
    if (!needsPiano && !needsRunning) begin()
    else setLoading(true)
    if (needsRunning && !needsPiano) {
      // Sin acompañamiento alcanza con que ande el audio; el piano carga atrás.
      void Promise.all([running, micReady]).then(([ok, mic]) => {
        if (stale()) return
        setLoading(false)
        if (!ok) setAudioMessage(noSound)
        else if (mic) begin()
      })
      void ready.then((problem) => {
        if (!stale() && problem === PIANO_FAILED) setAudioMessage(problem)
      })
      return
    }
    void Promise.all([ready, micReady]).then(([problem, mic]) => {
      if (stale()) return
      setLoading(false)
      if (needsRunning && problem === START_FAILED) {
        setAudioMessage(noSound)
        return
      }
      setAudioMessage(problem)
      if (needsPiano && mic) begin()
    })
  }

  /**
   * "Practicar estos compases": la misma sesión (mismo modo y mano) solo en el rango con errores
   * (`practiceRange`) y con Repetir prendido. Las opciones quedan así para el próximo "Empezar".
   */
  function practiceErrors() {
    const p = practiceRef.current
    if (!p || !state || !osmd) return
    const r = practiceRange(state.measures)
    if (!r) return
    setRange(r)
    setLoop(true)
    if (r.from !== fromMeasure) {
      ownFromRef.current = r.from
      onFromMeasureChange(r.from)
    }
    if (p instanceof TempoPractice) p.restart({ fromMeasure: r.from, toMeasure: r.to, loop: true, meter: meterAt(osmd, r.from) })
    else p.restart({ fromMeasure: r.from, toMeasure: r.to, loop: true })
  }

  /** Practicar toda la pieza otra vez (deja el rango de "Practicar estos compases"). */
  function wholePiece() {
    setRange(null)
    if (fromMeasure !== 0) onFromMeasureChange(0)
  }

  /** Volver a las opciones (la sesión se descarta; "Empezar" arma otra). */
  function openOptions() {
    runRef.current++
    practiceRef.current?.dispose()
    practiceRef.current = null
    setPractice(null)
    setLoading(false)
    if (osmd && score && score.steps.length > 0) moveCursorToStep(osmd, firstStepOfMeasure(score, fromMeasure))
  }

  /** Teclado en pantalla: el toque también despierta el audio si el celular lo cortó. */
  function handleKeyDown(midiNote: number) {
    const tone = toneIfLoaded()
    if (tone && tone.getContext().state !== 'running') ensureRunning(tone).catch(() => {})
    pressScreenNote(midiNote)
  }

  const midiMessage = input === 'midi' && midi.status !== 'ready' ? midi.message : null
  const micMessage = input === 'mic' && mic.status !== 'ready' ? mic.message : null
  const keysHint = !touch && (
    <p className="practice-keys-hint">
      Teclado de la compu: <kbd>A</kbd>…<kbd>K</kbd> blancas, <kbd>W</kbd> <kbd>E</kbd> <kbd>T</kbd> <kbd>Y</kbd>{' '}
      <kbd>U</kbd> negras, <kbd>Z</kbd> / <kbd>X</kbd> octava (<kbd>A</kbd> ={' '}
      {noteName({ step: 'C', alter: 0 }, nameStyle, baseNote / 12 - 1)}).
    </p>
  )

  // ---------- Practicando ----------
  if (practice && state) {
    const progress = progressOf(state)
    const empty = state.finished && state.practiceSteps.length === 0
    const tempoState = 'mode' in state && state.mode === 'tempo' ? state : null
    const mistakes = tempoState ? tempoMistakes(tempoState) : state.wrong
    let head: ReactNode
    if (empty) {
      head = (
        <>
          <p className="practice-status practice-wide" role="status">
            {emptyText(hands, fromMeasure)}
          </p>
          <div className="practice-actions">
            <button type="button" className="btn btn-quiet practice-btn" onClick={openOptions}>
              Opciones
            </button>
            <button type="button" className="btn btn-primary practice-btn" onClick={onDone}>
              Listo
            </button>
          </div>
        </>
      )
    } else if (state.finished) {
      head = (
        <ResultCard
          state={state}
          score={score}
          outcome={outcome}
          onPracticeErrors={practiceErrors}
          onOptions={openOptions}
          onAgain={() => practice.restart()}
          onDone={onDone}
        />
      )
    } else {
      head = (
        <>
          <div className="practice-status">
            {tempoState?.phase === 'count-in' ? (
              <p className="practice-where practice-countin">
                {loop && progress.round > 1 ? `Vuelta ${progress.round}: preparate` : 'Preparate'}
                <span
                  key={`${progress.round}-${tempoState.countdown}`}
                  className="practice-countdown"
                  aria-label={`Cuenta: ${tempoState.countdown}`}
                >
                  {tempoState.countdown}
                </span>
              </p>
            ) : tempoState ? (
              <p className="practice-where">
                Compás {progress.measure}
                {loop && progress.round > 1 && <> · vuelta {progress.round}</>}
                {tempoState.lastGrade && (
                  <>
                    {' · '}
                    <span key={tempoState.lastGrade.seq} className={`practice-grade is-${tempoState.lastGrade.grade}`}>
                      {gradeText({ ...tempoState.lastGrade, offsetMs: null })}
                      {/* Los ms solo donde entran (se esconden en el celular). */}
                      <span className="practice-grade-ms">{gradeMs(tempoState.lastGrade)}</span>
                    </span>
                  </>
                )}
              </p>
            ) : (
              <p className="practice-where">
                Compás {progress.measure} · <span className="practice-count">{progress.position}</span> de{' '}
                {progress.total}
                {loop && progress.round > 1 && <> · vuelta {progress.round}</>}
              </p>
            )}
            <p className="practice-score">
              <span className="practice-ok">{state.correct} bien</span> ·{' '}
              <span className={mistakes > 0 ? 'practice-bad' : undefined}>{mistakes} mal</span>
              {tempoState && (
                <>
                  {' · '}
                  <span className="practice-tempo" title={`Pedido: ♩ = ${tempoState.targetTempo}`}>
                    {tempoText(tempoState.tempo)}
                  </span>
                </>
              )}
            </p>
          </div>
          <button
            type="button"
            className="icon-btn practice-options"
            onClick={openOptions}
            aria-label="Cambiar opciones (vuelve a empezar)"
            title="Opciones"
          >
            <SlidersIcon />
          </button>
          <button type="button" className="btn btn-primary practice-btn" onClick={onDone}>
            Listo
          </button>
        </>
      )
    }
    // Al terminar, la tarjeta del resultado reemplaza al teclado (la partitura queda más a la vista).
    const result = state.finished && !empty
    return (
      <div className="practice">
        <div className={`practice-head${state.finished ? ' is-finished' : ''}`}>{head}</div>
        {!result && (
          <div
            className="practice-progress"
            role="progressbar"
            aria-label="Avance de la práctica"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={progress.percent}
          >
            <span style={{ width: `${progress.percent}%` }} />
          </div>
        )}
        {(midiMessage || micMessage || audioMessage) && (
          <p className="practice-msg" role="status">
            {midiMessage ?? micMessage ?? audioMessage}
          </p>
        )}
        {audio === 'blocked' && (
          <div className="practice-msg practice-audio-blocked" role="status">
            <p>
              {AUDIO_BLOCKED}{' '}
              {state.finished ? 'Tocá «Otra vez» para seguir.' : 'Tocá «Seguir» para volver a empezar desde el mismo compás.'}
            </p>
            {!state.finished && (
              // En el toque: `restart()` retoma el AudioContext (vuelve a empezar desde el mismo compás).
              <button type="button" className="btn btn-secondary practice-btn" onClick={() => practice.restart()}>
                Seguir
              </button>
            )}
          </div>
        )}
        {!result && input === 'mic' && mic.status === 'ready' && <MicMeter nameOf={nameOf} compact />}
        {!result && (
          <>
            <Keyboard
              notes={notes}
              fifths={fifths}
              nameStyle={nameStyle}
              rangeMidis={rangeMidis}
              rangeOptions={RANGE_OPTIONS}
              practice={{ expected: state.expected, pressed: state.pressed, lastWrong: state.lastWrong }}
              onKeyDown={input === 'screen' ? handleKeyDown : undefined}
              onKeyUp={input === 'screen' ? releaseScreenNote : undefined}
              fingers={fingers}
            />
            {keysHint}
          </>
        )}
      </div>
    )
  }

  // ---------- Opciones ----------
  return (
    <div className="practice practice-setup">
      <h2 className="visually-hidden">Practicar</h2>
      <div className="practice-opts">
        <span className="practice-label" id="practice-input">
          Tocás con
        </span>
        <div className="segmented" role="group" aria-labelledby="practice-input">
          {INPUT_OPTIONS.map((o) => (
            <button
              key={o.value}
              type="button"
              aria-pressed={input === o.value}
              aria-label={o.short ? o.label : undefined}
              disabled={loading}
              onClick={() => chooseInput(o.value)}
            >
              {o.short ? (
                <>
                  <span className="seg-long">{o.label}</span>
                  <span className="seg-short">{o.short}</span>
                </>
              ) : (
                o.label
              )}
            </button>
          ))}
        </div>

        {input === 'midi' && <MidiStatus />}
        {input === 'mic' && (
          <MicStatus
            nameOf={nameOf}
            onRetry={() => void listenMic()}
            // Auriculares: solo si algo va a sonar (acompañamiento, o la cuenta y el metrónomo).
            sounds={withAccompaniment || mode === 'tempo'}
          />
        )}

        <span className="practice-label">Mano</span>
        <HandPicker value={hands} onChange={setHands} purpose="practice" disabled={loading} />

        <span className="practice-label" id="practice-mode">
          Modo
        </span>
        <div className="practice-mode">
          <div className="segmented" role="group" aria-labelledby="practice-mode">
            {PRACTICE_MODES.map((o) => (
              <button
                key={o.value}
                type="button"
                aria-pressed={mode === o.value}
                disabled={loading}
                onClick={() => setMode(o.value)}
              >
                {o.label}
              </button>
            ))}
          </div>
          {mode === 'tempo' && (
            <button
              type="button"
              className="practice-more"
              aria-expanded={moreOpen}
              aria-controls="practice-more-panel"
              title="Metrónomo y latencia"
              onClick={() => setMoreOpen(!moreOpen)}
            >
              Ajustes
              <ChevronIcon />
            </button>
          )}
        </div>

        {mode === 'tempo' && moreOpen && (
          <div className="practice-more-panel" id="practice-more-panel">
            <p className="practice-help practice-tempo-help-in">{TEMPO_HELP}</p>
            <button
              type="button"
              className="practice-toggle"
              aria-pressed={metronome}
              disabled={loading}
              title="La cuenta de entrada suena siempre"
              onClick={() => setMetronome(!metronome)}
            >
              <span className="practice-check" aria-hidden="true">
                <CheckIcon />
              </span>
              Metrónomo
            </button>
            <div className="practice-latency">
              <label className="practice-label" htmlFor="practice-latency">
                Latencia
              </label>
              <input
                id="practice-latency"
                type="range"
                min={0}
                max={MAX_LATENCY_MS}
                step={10}
                value={latency}
                disabled={loading}
                onChange={(e) => setLatency(Number(e.target.value))}
                aria-describedby="practice-latency-help"
                aria-valuetext={`${latency} milisegundos`}
              />
              <span className="practice-latency-value">{latency} ms</span>
            </div>
            <p className="practice-help practice-latency-help" id="practice-latency-help">
              {LATENCY_HELP}
            </p>
          </div>
        )}

        {mode === 'tempo' && (
          <>
            <span className="practice-label" id="practice-speed">
              Velocidad
            </span>
            <div className="practice-speed" role="group" aria-labelledby="practice-speed">
              <button
                type="button"
                className="icon-btn"
                onClick={() => setTempoSpeed(nudgeSpeed(tempoSpeed, -1))}
                disabled={loading || tempoSpeed <= MIN_SPEED}
                aria-label="Más lento"
              >
                <MinusIcon />
              </button>
              <span className="practice-speed-value" aria-live="polite">
                {tempoSpeed} %{score && <span className="practice-speed-tempo"> · ♩ = {realTempo(score.bpm, tempoSpeed)}</span>}
              </span>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setTempoSpeed(nudgeSpeed(tempoSpeed, 1))}
                disabled={loading || tempoSpeed >= MAX_SPEED}
                aria-label="Más rápido"
              >
                <PlusIcon />
              </button>
            </div>
          </>
        )}

        <div className="practice-toggles">
          <button
            type="button"
            className="practice-toggle"
            aria-pressed={withAccompaniment}
            disabled={hands === 'both' || loading}
            title={hands === 'both' ? 'Con las dos manos no hay acompañamiento' : 'La otra mano suena sola'}
            onClick={() => setAccompaniment(!accompaniment)}
          >
            <span className="practice-check" aria-hidden="true">
              <CheckIcon />
            </span>
            Acompañamiento
          </button>
          <button
            type="button"
            className="practice-toggle"
            aria-pressed={loop}
            disabled={loading}
            onClick={() => setLoop(!loop)}
          >
            <span className="practice-check" aria-hidden="true">
              <CheckIcon />
            </span>
            Repetir
          </button>
        </div>
      </div>

      <p className="practice-from">
        {range ? (
          <>
            {range.from === range.to ? `Solo el compás ${range.from + 1}` : `Compases ${range.from + 1} a ${range.to + 1}`} ·{' '}
            <button type="button" className="link-btn" onClick={wholePiece} disabled={loading}>
              Toda la pieza
            </button>
          </>
        ) : fromMeasure > 0 ? (
          <>
            Desde el compás {fromMeasure + 1} ·{' '}
            <button type="button" className="link-btn" onClick={() => onFromMeasureChange(0)} disabled={loading}>
              Desde el principio
            </button>
          </>
        ) : (
          'Desde el compás 1 · tocá otro en la partitura.'
        )}
      </p>
      {mode === 'wait' && <p className="practice-help">La partitura espera a que toques las notas justas.</p>}
      {/* En el celular va dentro de "Ajustes" (así las opciones no tapan la partitura). */}
      {mode === 'tempo' && <p className="practice-help practice-tempo-help">{TEMPO_HELP}</p>}
      {keysHint}
      {audioMessage && (
        <p className="practice-msg" role="status">
          {audioMessage}
        </p>
      )}
      <div className="practice-go">
        <button type="button" className="btn btn-quiet practice-btn practice-exit" onClick={onDone}>
          Salir
        </button>
        <button
          type="button"
          className="btn btn-primary practice-start"
          onClick={handleStart}
          disabled={!score || loading}
        >
          {loading ? <span className="spinner" aria-hidden="true" /> : <PlayIcon />}
          {loading
            ? input === 'screen' || withAccompaniment
              ? 'Cargando el piano…'
              : input === 'mic'
                ? 'Preparando el micrófono…'
                : 'Preparando el sonido…'
            : 'Empezar'}
        </button>
      </div>
    </div>
  )
}

/**
 * Tarjeta del resultado al terminar (E4-05): porcentaje grande, desglose, tempo medido, el mejor
 * resultado, los compases con más errores y "Practicar estos compases".
 */
function ResultCard({
  state,
  score,
  outcome,
  onPracticeErrors,
  onOptions,
  onAgain,
  onDone,
}: {
  state: PracticeState
  score: PlayScore | null
  outcome: BestOutcome | null
  onPracticeErrors: () => void
  onOptions: () => void
  onAgain: () => void
  onDone: () => void
}) {
  const tempo = 'mode' in state && state.mode === 'tempo' ? state : null
  const percent = resultPercent(state)
  const heat = measureHeat(state.measures)
  const worst = worstMeasures(heat)
  const target = practiceRange(state.measures)
  const span = sessionSpan(state.measures)
  const partial = score !== null && span !== null && !coversWholePiece(state.measures, score, state.options.hands)
  const best = outcome && bestText(outcome, tempo?.options.speed)
  return (
    <div className="practice-result">
      <div className="practice-result-top" role="status">
        {percent !== null && (
          <p className="practice-percent">
            <strong>{percent} %</strong>
            <span>notas bien</span>
          </p>
        )}
        <div className="practice-result-info">
          <p className="practice-result-title">
            ¡Terminaste!{partial && span && <span className="practice-result-range"> {rangeText(span)}</span>}
          </p>
          {best && <p className={`practice-best${outcome?.kind === 'best' ? ' is-best' : ''}`}>{best}</p>}
        </div>
      </div>
      <ul className="practice-breakdown">
        {resultBreakdown(state).map((item) => (
          <li key={item.label} className={item.count > 0 ? `is-${item.tone}` : 'is-zero'}>
            <strong>{item.count}</strong> {item.label}
          </li>
        ))}
      </ul>
      {tempo && <p className="practice-result-line">{tempoResultText(tempo.tempo, tempo.targetTempo)}</p>}
      <p className="practice-result-line">
        {worst.length > 0 ? `Más errores: ${measureList(worst)}.` : '¡Sin errores!'}
      </p>
      {target && (
        <button type="button" className="btn btn-secondary practice-btn practice-again-range" onClick={onPracticeErrors}>
          <RepeatIcon />
          Practicar estos compases
          <span className="practice-again-which">
            {target.from === target.to ? `(${target.from + 1})` : `(${target.from + 1} a ${target.to + 1})`}
          </span>
        </button>
      )}
      <div className="practice-actions">
        <button type="button" className="btn btn-quiet practice-btn" onClick={onOptions}>
          Opciones
        </button>
        <button type="button" className="btn btn-secondary practice-btn" onClick={onAgain}>
          Otra vez
        </button>
        <button type="button" className="btn btn-primary practice-btn" onClick={onDone}>
          Listo
        </button>
      </div>
    </div>
  )
}

/** Estado del teclado MIDI: el mensaje si algo falta, "Probar de nuevo" y el selector si hay varios. */
function MidiStatus() {
  const midi = useMidiState()
  const retry = midi.status === 'denied' || midi.status === 'error' || midi.status === 'idle'
  const bad = midi.status !== 'ready' && midi.status !== 'asking' && midi.status !== 'idle'
  const chosen = midi.devices.find((d) => d.id === midi.selectedId)
  return (
    <div className="practice-midi">
      {midi.status === 'ready' && midi.devices.length === 1 && (
        <p className="practice-midi-ok">Conectado: {midi.devices[0].name}</p>
      )}
      {midi.status === 'ready' && midi.devices.length > 1 && (
        <label className="practice-midi-pick">
          <span>Teclado</span>
          <select value={chosen ? chosen.id : ''} onChange={(e) => selectMidiInput(e.target.value || null)}>
            <option value="">Todos ({midi.devices.length})</option>
            {midi.devices.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {midi.message && (
        <p className={bad ? 'practice-msg' : 'practice-midi-wait'} role="status">
          {midi.message}
        </p>
      )}
      {retry && (
        <button type="button" className="btn btn-secondary practice-btn" onClick={() => void connectMidi()}>
          {midi.status === 'idle' ? 'Conectar' : 'Probar de nuevo'}
        </button>
      )}
    </div>
  )
}

/**
 * Micrófono en las opciones (E4-06): el medidor y la nota que escucha, los avisos (una nota por vez,
 * auriculares) y, si algo falta, el mensaje y "Probar de nuevo".
 */
function MicStatus({
  nameOf,
  onRetry,
  sounds,
}: {
  nameOf: (midi: number) => string
  onRetry: () => void
  sounds: boolean
}) {
  const mic = useMicState()
  const retry = mic.status !== 'ready' && mic.status !== 'asking' && mic.status !== 'insecure' && mic.status !== 'unsupported'
  const bad = mic.status !== 'ready' && mic.status !== 'asking' && mic.status !== 'idle'
  return (
    <div className="practice-midi practice-mic">
      {mic.status === 'ready' && <MicMeter nameOf={nameOf} />}
      {mic.message && (
        <p className={bad ? 'practice-msg' : 'practice-midi-wait'} role="status">
          {mic.message}
        </p>
      )}
      {retry && (
        <button type="button" className="btn btn-secondary practice-btn" onClick={onRetry}>
          {mic.status === 'idle' ? 'Activar el micrófono' : 'Probar de nuevo'}
        </button>
      )}
      <p className="practice-help practice-mic-help">
        {MIC_CHORD_HELP}
        {sounds && <> {MIC_HEADPHONES_HELP}</>}
      </p>
    </div>
  )
}

/** Medidor chico del micrófono y la nota que escucha ("Escucho: Mi4"), para saber si anda. */
function MicMeter({ nameOf, compact = false }: { nameOf: (midi: number) => string; compact?: boolean }) {
  const { level, note } = useMicLevel()
  const percent = Math.round(level * 100)
  return (
    <div className={`mic-meter${compact ? ' is-compact' : ''}`}>
      <MicIcon />
      <div className="mic-meter-bar" role="meter" aria-label="Nivel del micrófono" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
        <span style={{ width: `${percent}%` }} />
      </div>
      <span className="mic-meter-note" aria-live="off">
        Escucho: <strong>{note === null ? '–' : nameOf(note)}</strong>
      </span>
    </div>
  )
}

function MicIcon() {
  return (
    <Icon>
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
    </Icon>
  )
}

function Icon({ children }: { children: ReactNode }) {
  return (
    <svg
      className="icon"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  )
}

function SlidersIcon() {
  return (
    <Icon>
      <path d="M4 7h9M17 7h3M4 17h3M11 17h9" />
      <circle cx="15" cy="7" r="2" />
      <circle cx="9" cy="17" r="2" />
    </Icon>
  )
}

function RepeatIcon() {
  return (
    <Icon>
      <path d="M17 2l3 3-3 3" />
      <path d="M4 11V9a4 4 0 0 1 4-4h12" />
      <path d="M7 22l-3-3 3-3" />
      <path d="M20 13v2a4 4 0 0 1-4 4H4" />
    </Icon>
  )
}

function ChevronIcon() {
  return (
    <Icon>
      <path d="M6 9l6 6 6-6" />
    </Icon>
  )
}

function MinusIcon() {
  return (
    <Icon>
      <path d="M5 12h14" />
    </Icon>
  )
}

function PlusIcon() {
  return (
    <Icon>
      <path d="M12 5v14M5 12h14" />
    </Icon>
  )
}

function CheckIcon() {
  return (
    <Icon>
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </Icon>
  )
}

function PlayIcon() {
  return (
    <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.4-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5Z" fill="currentColor" />
    </svg>
  )
}
