import type { OpenSheetMusicDisplay } from 'opensheetmusicdisplay'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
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
import { noteName, type NameStyle, type WrittenNote } from '../lib/noteNames'
import { ensureRunning, loadPiano, loadTone, stopAudio, toneIfLoaded } from '../lib/piano'
import { extractScore, firstStepOfMeasure, moveCursorToStep, type PlayScore } from '../lib/playback'
import { startUserNoteSound } from '../lib/practiceSound'
import {
  emptyText,
  finishedText,
  INPUT_OPTIONS,
  practiceMidis,
  PRACTICE_MODES,
  progressOf,
  wrongMeasures,
  type PracticeInput,
  type PracticeMode,
} from '../lib/practiceView'
import { ACCOMPANIMENT_PREF, PRACTICE_INPUT_PREF, readPref, useFlagPref, usePref } from '../lib/prefs'
import { useWaitPractice, WaitPractice } from '../lib/waitPractice'
import HandPicker from './HandPicker'
import Keyboard from './Keyboard'

type Props = {
  osmd: OpenSheetMusicDisplay | null
  /** Notas de la pieza (nombres de las teclas) y armadura del principio. */
  notes: readonly WrittenNote[]
  fifths: number
  nameStyle: NameStyle
  /** Mano con la que se empieza (la del reproductor). */
  initialHands: HandChoice
  /** Velocidad del acompañamiento en % (la del reproductor). */
  speed: number
  /** Compás desde el que se practica (0 = el primero). Tocar un compás de la partitura lo cambia. */
  fromMeasure: number
  onFromMeasureChange: (measure: number) => void
  /** Compases con notas equivocadas (desde 1), para marcarlos en la partitura. */
  onErrorMeasures: (measures: number[]) => void
  /** Pantalla táctil (sin la ayuda del teclado de la compu). */
  touch: boolean
  /** "Listo" / "Salir": volver al reproductor. */
  onDone: () => void
}

/** Entradas que se pueden elegir hoy (el micrófono llega en E4-06). */
const INPUT_CHOICES = INPUT_OPTIONS.filter((o) => !o.hidden).map((o) => o.value) as Exclude<PracticeInput, 'mic'>[]
/** Rango del teclado al practicar: una blanca de aire y al menos una octava. */
const RANGE_OPTIONS = { air: 1, minWhite: 8 }

const START_FAILED = isAppleMobile()
  ? 'No pude activar el sonido. Si tenés el iPhone en silencio, sacalo y tocá «Empezar» otra vez. Igual podés practicar sin sonido.'
  : 'No pude activar el sonido. Revisá que el volumen esté alto y tocá «Empezar» otra vez. Igual podés practicar sin sonido.'
const PIANO_FAILED =
  'No pude cargar el sonido del piano: practicás sin sonido. Revisá tu conexión y tocá «Empezar» otra vez.'

/**
 * Barra de práctica (E4-03), fija abajo en lugar del reproductor. Primero las opciones (con qué
 * tocás, mano, modo, acompañamiento, repetir, desde qué compás) y "Empezar"; después el progreso,
 * el teclado (próximas teclas, lo que apretás en verde o rojo, y tocable con el dedo si se eligió
 * "En pantalla") y "Listo". Usa el modo Esperar de `lib/waitPractice.ts`.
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
  touch,
  onDone,
}: Props) {
  const [input, setInput] = usePref(PRACTICE_INPUT_PREF, INPUT_CHOICES)
  const [hands, setHands] = useState<HandChoice>(initialHands)
  const [mode, setMode] = useState<PracticeMode>('wait')
  const [accompaniment, setAccompaniment] = useFlagPref(ACCOMPANIMENT_PREF, true)
  const [loop, setLoop] = useState(false)
  const [practice, setPractice] = useState<WaitPractice | null>(null)
  const [loading, setLoading] = useState(false)
  const [audioMessage, setAudioMessage] = useState<string | null>(null)
  const state = useWaitPractice(practice)
  const midi = useMidiState()
  const baseNote = useComputerBaseNote()

  const practiceRef = useRef<WaitPractice | null>(null)
  // Sube con cada "Empezar" y al cambiar la partitura: una carga vieja del piano no arranca nada.
  const runRef = useRef(0)
  const mountedRef = useRef(true)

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
    if (readPref(PRACTICE_INPUT_PREF) === 'midi') void connectMidi()
    return () => {
      mountedRef.current = false
      stopKeys()
      releaseAllNotes('screen')
      stopSound()
      stopMidi()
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
  useEffect(() => {
    const p = practiceRef.current
    if (p) {
      p.restart({ fromMeasure })
      return
    }
    if (osmd && score && score.steps.length > 0) moveCursorToStep(osmd, firstStepOfMeasure(score, fromMeasure))
    // eslint-disable-next-line react-hooks/exhaustive-deps -- solo cuando cambia el compás o la partitura
  }, [fromMeasure, score])

  // Compases con errores → la partitura.
  const errors = useMemo(() => wrongMeasures(state), [state])
  const errorsKey = errors.join(',')
  const onErrorsRef = useRef(onErrorMeasures)
  useEffect(() => {
    onErrorsRef.current = onErrorMeasures
  })
  useEffect(() => {
    onErrorsRef.current(errors)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- alcanza con la lista de números
  }, [errorsKey])

  function chooseInput(value: Exclude<PracticeInput, 'mic'>) {
    setInput(value)
    // El aviso de permiso del navegador aparece cuando se espera: en este clic.
    if (value === 'midi') void connectMidi()
  }

  /** Arranca la sesión con las opciones elegidas. */
  function begin() {
    if (!osmd || !score || !mountedRef.current) return
    practiceRef.current?.dispose()
    // El acompañamiento usa el Transport: que no quede nada del reproductor.
    const tone = toneIfLoaded()
    if (tone) stopAudio(tone)
    const p = new WaitPractice(osmd, score, {
      hands,
      fromMeasure,
      loop,
      accompaniment: withAccompaniment,
      speed,
    })
    p.start()
    practiceRef.current = p
    setPractice(p)
  }

  /**
   * "Empezar" (en el clic): prepara el audio como el reproductor (iPhone: sesión de audio y
   * `Tone.start()` sin esperas antes) y baja el piano. Si hace falta el piano para empezar (el
   * acompañamiento toca la introducción, o se toca en pantalla), se espera a que cargue.
   */
  function handleStart() {
    if (input === 'midi') void connectMidi()
    setAudioMessage(null)
    const run = ++runRef.current
    const tone = toneIfLoaded()
    if (!tone) {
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
    const ready = ensureRunning(tone).then(
      () =>
        loadPiano(tone).then(
          () => null,
          (e: unknown) => {
            console.warn('[practica] no cargó el piano', e)
            return PIANO_FAILED
          },
        ),
      (e: unknown) => {
        console.warn('[practica] no arrancó el audio', e)
        return START_FAILED
      },
    )
    const needsPiano = input === 'screen' || withAccompaniment
    if (!needsPiano) begin()
    else setLoading(true)
    void ready.then((problem) => {
      if (!mountedRef.current || run !== runRef.current) return
      setLoading(false)
      setAudioMessage(problem)
      if (needsPiano) begin()
    })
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
        <>
          <p className="practice-status practice-wide practice-done" role="status">
            {finishedText(state.correct, state.wrong)}
          </p>
          <div className="practice-actions">
            <button type="button" className="btn btn-quiet practice-btn" onClick={openOptions}>
              Opciones
            </button>
            <button type="button" className="btn btn-secondary practice-btn" onClick={() => practice.restart()}>
              Otra vez
            </button>
            <button type="button" className="btn btn-primary practice-btn" onClick={onDone}>
              Listo
            </button>
          </div>
        </>
      )
    } else {
      head = (
        <>
          <div className="practice-status">
            <p className="practice-where">
              Compás {progress.measure} · <span className="practice-count">{progress.position}</span> de{' '}
              {progress.total}
              {loop && progress.round > 1 && <> · vuelta {progress.round}</>}
            </p>
            <p className="practice-score">
              <span className="practice-ok">{state.correct} bien</span> ·{' '}
              <span className={state.wrong > 0 ? 'practice-bad' : undefined}>{state.wrong} mal</span>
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
    return (
      <div className="practice">
        <div className={`practice-head${state.finished ? ' is-finished' : ''}`}>{head}</div>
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
        {(midiMessage || audioMessage) && (
          <p className="practice-msg" role="status">
            {midiMessage ?? audioMessage}
          </p>
        )}
        <Keyboard
          notes={notes}
          fifths={fifths}
          nameStyle={nameStyle}
          rangeMidis={rangeMidis}
          rangeOptions={RANGE_OPTIONS}
          practice={{ expected: state.expected, pressed: state.pressed, lastWrong: state.lastWrong }}
          onKeyDown={input === 'screen' ? handleKeyDown : undefined}
          onKeyUp={input === 'screen' ? releaseScreenNote : undefined}
        />
        {keysHint}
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
          {INPUT_OPTIONS.filter((o) => !o.hidden).map((o) => (
            <button
              key={o.value}
              type="button"
              aria-pressed={input === o.value}
              onClick={() => chooseInput(o.value as Exclude<PracticeInput, 'mic'>)}
            >
              {o.label}
            </button>
          ))}
        </div>

        {input === 'midi' && <MidiStatus />}

        <span className="practice-label">Mano</span>
        <HandPicker value={hands} onChange={setHands} purpose="practice" />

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
                disabled={o.soon}
                title={o.soon ? 'Llega pronto' : undefined}
                onClick={() => setMode(o.value)}
              >
                {o.label}
                {o.soon && <span className="practice-soon"> (pronto)</span>}
              </button>
            ))}
          </div>
        </div>

        <div className="practice-toggles">
          <button
            type="button"
            className="practice-toggle"
            aria-pressed={withAccompaniment}
            disabled={hands === 'both'}
            title={hands === 'both' ? 'Con las dos manos no hay acompañamiento' : 'La otra mano suena sola'}
            onClick={() => setAccompaniment(!accompaniment)}
          >
            <span className="practice-check" aria-hidden="true">
              <CheckIcon />
            </span>
            Acompañamiento
          </button>
          <button type="button" className="practice-toggle" aria-pressed={loop} onClick={() => setLoop(!loop)}>
            <span className="practice-check" aria-hidden="true">
              <CheckIcon />
            </span>
            Repetir
          </button>
        </div>
      </div>

      <p className="practice-from">
        {fromMeasure > 0 ? (
          <>
            Desde el compás {fromMeasure + 1} ·{' '}
            <button type="button" className="link-btn" onClick={() => onFromMeasureChange(0)}>
              Desde el principio
            </button>
          </>
        ) : (
          'Desde el compás 1 · tocá otro en la partitura.'
        )}
      </p>
      {mode === 'wait' && <p className="practice-help">La partitura espera a que toques las notas justas.</p>}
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
          {loading ? 'Cargando el piano…' : 'Empezar'}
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
