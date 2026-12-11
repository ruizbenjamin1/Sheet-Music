import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { explainScore } from '../lib/api'
import {
  cleanExplanation,
  contentKey,
  measuresBetween,
  measuresText,
  partsAt,
  rangeText,
  type ExplainDifficulty,
  type Explanation,
  type SavedExplanation,
} from '../lib/explain'
import { getExplanation, saveExplanation } from '../lib/library'
import { checkMusicXml } from '../lib/scoreEdit'
import type { EditPlayState } from '../lib/useEditAudio'
import type { ExplainMarks } from './ScoreView'

/** Un compás tocado en la partitura (0 = el primero). `seq` cambia con cada toque. */
export type MeasureTap = { measure: number; seq: number }

type Props = {
  /** `scoreKey` del MusicXML original: con esta clave se guarda la explicación en el dispositivo. */
  storageKey: string
  /** La partitura actual (con correcciones): la que se manda a explicar. */
  musicxml: string
  /** Se tocó un compás de la partitura. */
  tap: MeasureTap | null
  /** Compases a resaltar en la partitura (o `null`). */
  onMarks: (marks: ExplainMarks | null) => void
  /** "Escuchar esta parte" (reproduce con el piano compartido, ver `useEditAudio`). */
  audio: {
    state: EditPlayState
    error: string | null
    /** Compases desde 0, `from` a `to` inclusive. */
    onPlay: (from: number, to: number) => void
    onStop: () => void
  }
  onClose: () => void
}

type Phase =
  | { name: 'opening' }
  | { name: 'asking'; message: string }
  | { name: 'error'; message: string }
  | { name: 'cancelled' }
  | { name: 'ready' }

/** Lo elegido: una sección, una dificultad o un compás tocado en la partitura (compases desde 1). */
type Selection =
  | { kind: 'section'; index: number }
  | { kind: 'difficulty'; index: number }
  | { kind: 'measure'; measure: number }

const MIN_PANEL_DESKTOP = '(min-width: 900px)'

/**
 * Pantalla "Entender" (E5-04): resumen, secciones, dificultades y consejos de la pieza. Tocar una
 * sección, una dificultad o un compás de la partitura muestra su explicación, lo resalta en la
 * partitura y se puede escuchar esa parte. En el celular es una hoja que sube desde abajo; en la
 * compu, un panel a la derecha. La explicación se guarda por partitura en el dispositivo.
 */
export default function ExplainPanel({ storageKey, musicxml, tap, onMarks, audio, onClose }: Props) {
  const [phase, setPhase] = useState<Phase>({ name: 'opening' })
  const [saved, setSaved] = useState<SavedExplanation | null>(null)
  const [saveFailed, setSaveFailed] = useState(false)
  const [selection, setSelection] = useState<Selection | null>(null)
  const abortRef = useRef<AbortController | null>(null)
  const sheetRef = useRef<HTMLElement>(null)
  const bodyRef = useRef<HTMLDivElement>(null)
  const markSeqRef = useRef(0)

  const current = useMemo(() => contentKey(musicxml), [musicxml])
  const measureCount = useMemo(() => {
    const check = checkMusicXml(musicxml)
    return check.ok ? check.measures : Infinity
  }, [musicxml])
  const musicxmlRef = useRef(musicxml)
  useEffect(() => {
    musicxmlRef.current = musicxml
  })
  const onMarksRef = useRef(onMarks)
  useEffect(() => {
    onMarksRef.current = onMarks
  })

  /** Pide la explicación al backend (la guardada, si hay, se sigue viendo hasta que llegue la nueva). */
  function ask() {
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    const xml = musicxmlRef.current
    const sentKey = contentKey(xml)
    setPhase({ name: 'asking', message: 'Mandando la partitura…' })
    explainScore(
      xml,
      (job) => {
        if (!controller.signal.aborted) setPhase({ name: 'asking', message: job.message || 'Armando la explicación…' })
      },
      controller.signal,
    ).then(
      (job) => {
        if (controller.signal.aborted) return
        const explanation = cleanExplanation(job.result, measureCount)
        if (!explanation) {
          setPhase({ name: 'error', message: 'La explicación llegó vacía o incompleta. Probá pedirla de nuevo.' })
          return
        }
        const record: SavedExplanation = {
          key: storageKey,
          contentKey: sentKey,
          explanation,
          warnings: Array.isArray(job.warnings) ? job.warnings.filter((w) => typeof w === 'string') : [],
          savedAt: Date.now(),
        }
        setSaved(record)
        setSelection(null)
        setPhase({ name: 'ready' })
        saveExplanation(record).then(
          () => setSaveFailed(false),
          (err: unknown) => {
            console.warn('No se pudo guardar la explicación', err)
            setSaveFailed(true)
          },
        )
      },
      (err: unknown) => {
        if (abortRef.current === controller) abortRef.current = null
        if (err instanceof DOMException && err.name === 'AbortError') return
        setPhase({
          name: 'error',
          message: err instanceof Error ? err.message : 'No pude pedir la explicación. Probá de nuevo.',
        })
      },
    )
  }

  function cancel() {
    abortRef.current?.abort()
    abortRef.current = null
    setPhase(saved ? { name: 'ready' } : { name: 'cancelled' })
  }

  // Al abrir: la guardada; si no hay, se pide sola.
  useEffect(() => {
    let alive = true
    getExplanation(storageKey)
      .catch((err: unknown) => {
        console.warn('No se pudo leer la explicación guardada', err)
        return null
      })
      .then((found) => {
        if (!alive) return
        const explanation = found ? cleanExplanation(found.explanation, measureCount) : null
        if (found && explanation) {
          setSaved({ ...found, explanation, warnings: Array.isArray(found.warnings) ? found.warnings : [] })
          setPhase({ name: 'ready' })
        } else {
          ask()
        }
      })
    return () => {
      alive = false
      abortRef.current?.abort()
      abortRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- una vez por partitura
  }, [storageKey])

  const explanation = saved?.explanation ?? null

  // Un compás tocado en la partitura muestra lo que explica ese compás.
  useEffect(() => {
    if (tap) setSelection({ kind: 'measure', measure: tap.measure + 1 })
  }, [tap])

  // Lo que se muestra y se resalta según lo elegido.
  const detail = useMemo(() => (explanation && selection ? detailOf(explanation, selection) : null), [explanation, selection])

  // Resaltar en la partitura (y llevarlo a la vista si se eligió desde el panel).
  useEffect(() => {
    if (!detail) {
      onMarksRef.current(null)
      return
    }
    markSeqRef.current++
    onMarksRef.current({ measures: detail.marks, seq: markSeqRef.current, scroll: selection?.kind !== 'measure' })
    // Lo elegido va arriba del panel: que se vea.
    bodyRef.current?.scrollTo({ top: 0, behavior: 'auto' })
  }, [detail, selection])

  // Al cerrar, sin marcas.
  useEffect(() => () => onMarksRef.current(null), [])

  // Alto de la hoja en `--bar-h` (la partitura deja ese lugar abajo); en la compu es un panel al costado.
  useLayoutEffect(() => {
    const el = sheetRef.current
    if (!el) return
    const root = document.documentElement
    const wide = window.matchMedia(MIN_PANEL_DESKTOP)
    const update = () => {
      root.style.setProperty('--bar-h', wide.matches ? '0px' : `${Math.ceil(el.getBoundingClientRect().height)}px`)
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(el)
    wide.addEventListener('change', update)
    return () => {
      observer.disconnect()
      wide.removeEventListener('change', update)
      root.style.removeProperty('--bar-h')
    }
  }, [])

  const stale = saved !== null && saved.contentKey !== current
  const asking = phase.name === 'asking'
  const playing = audio.state !== 'idle'

  return (
    <section className="explain-sheet" aria-label="Entender la pieza" ref={sheetRef}>
      <div className="explain-head">
        <h2>Entender</h2>
        {explanation && !asking && (
          <button type="button" className="btn btn-quiet explain-again" onClick={ask}>
            <RefreshIcon />
            Volver a pedir
          </button>
        )}
        <button type="button" className="btn btn-secondary explain-done" onClick={onClose}>
          Listo
        </button>
      </div>

      <div className="explain-body" ref={bodyRef}>
        {phase.name === 'opening' && (
          <p className="explain-status" role="status">
            <span className="spinner" aria-hidden="true" />
            Abriendo…
          </p>
        )}

        {asking && (
          <div className="explain-asking" role="status" aria-live="polite">
            <p className="explain-status">
              <span className="spinner" aria-hidden="true" />
              {phase.message}
            </p>
            <p className="explain-fine">Con IA puede tardar un par de minutos. Podés seguir mirando la partitura.</p>
            <button type="button" className="btn btn-secondary explain-cancel" onClick={cancel}>
              Cancelar
            </button>
          </div>
        )}

        {phase.name === 'error' && (
          <div className="alert alert-error explain-error" role="alert">
            <p>{phase.message}</p>
            <button type="button" className="btn btn-secondary" onClick={ask}>
              Probar de nuevo
            </button>
          </div>
        )}

        {phase.name === 'cancelled' && !explanation && (
          <div className="explain-asking" role="status">
            <p>Cancelaste la explicación.</p>
            <button type="button" className="btn btn-primary" onClick={ask}>
              Pedir la explicación
            </button>
          </div>
        )}

        {explanation && (
          <>
            {stale && !asking && (
              <div className="alert alert-warn explain-stale" role="status">
                <p>La partitura cambió desde esta explicación.</p>
                <button type="button" className="btn btn-secondary" onClick={ask}>
                  Volver a pedir
                </button>
              </div>
            )}
            {saveFailed && (
              <p className="explain-fine">No pude guardarla en este dispositivo: la próxima vez hay que pedirla de nuevo.</p>
            )}

            {detail && (
              <article className="explain-detail" aria-live="polite">
                <div className="explain-detail-head">
                  <p className="explain-range">{detail.heading}</p>
                  <button
                    type="button"
                    className="icon-btn explain-close-detail"
                    onClick={() => setSelection(null)}
                    aria-label="Dejar de mirar esta parte"
                  >
                    <CloseIcon />
                  </button>
                </div>
                {detail.blocks.length === 0 && <p>La explicación no dice nada de este compás en particular.</p>}
                {detail.blocks.map((b, i) => (
                  <div key={i} className="explain-block">
                    {b.title && <h3>{b.title}</h3>}
                    <p>{b.text}</p>
                  </div>
                ))}
                <button
                  type="button"
                  className={`btn ${playing ? 'btn-secondary' : 'btn-primary'} explain-play`}
                  onClick={() => (playing ? audio.onStop() : audio.onPlay(detail.play[0] - 1, detail.play[1] - 1))}
                >
                  {audio.state === 'loading' ? (
                    <span className="spinner" aria-hidden="true" />
                  ) : playing ? (
                    <StopIcon />
                  ) : (
                    <PlayIcon />
                  )}
                  {audio.state === 'loading'
                    ? 'Cargando el piano…'
                    : playing
                      ? 'Parar'
                      : `Escuchar ${detail.play[0] === detail.play[1] ? 'este compás' : 'esta parte'}`}
                </button>
                {audio.error && (
                  <p className="explain-audio-error" role="alert">
                    {audio.error}
                  </p>
                )}
              </article>
            )}

            <p className="explain-summary">{explanation.summary}</p>
            {explanation.source === 'simple' && (
              <p className="explain-fine">Explicación básica, armada con el análisis de la partitura (sin IA).</p>
            )}
            {saved && saved.warnings.length > 0 && (
              <ul className="explain-warnings">
                {saved.warnings.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            )}

            {explanation.sections.length > 0 && (
              <>
                <h3 className="explain-h">Partes</h3>
                <ul className="explain-list">
                  {explanation.sections.map((s, i) => (
                    <li key={i}>
                      <button
                        type="button"
                        className="explain-item"
                        aria-pressed={selection?.kind === 'section' && selection.index === i}
                        onClick={() => setSelection({ kind: 'section', index: i })}
                      >
                        {s.label && <span className="explain-label">{s.label}</span>}
                        <span className="explain-item-text">
                          <strong>{s.title || rangeText(s.start, s.end)}</strong>
                          <span className="explain-item-sub">{rangeText(s.start, s.end)}</span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
                <p className="explain-fine">Tocá una parte o un compás de la partitura para ver qué pasa ahí.</p>
              </>
            )}

            {explanation.key_points.length > 0 && (
              <>
                <h3 className="explain-h">Lo importante</h3>
                <ul className="explain-bullets">
                  {explanation.key_points.map((k, i) => (
                    <li key={i}>{k}</li>
                  ))}
                </ul>
              </>
            )}

            {explanation.difficulties.length > 0 && (
              <>
                <h3 className="explain-h">Lo difícil</h3>
                <ul className="explain-list">
                  {explanation.difficulties.map((d, i) =>
                    d.measures.length > 0 ? (
                      <li key={i}>
                        <button
                          type="button"
                          className="explain-item"
                          aria-pressed={selection?.kind === 'difficulty' && selection.index === i}
                          onClick={() => setSelection({ kind: 'difficulty', index: i })}
                        >
                          <span className="explain-item-text">
                            <strong>{measuresText(d.measures)}</strong>
                            <span className="explain-item-sub">{d.text}</span>
                          </span>
                        </button>
                      </li>
                    ) : (
                      <li key={i} className="explain-general">
                        {d.text}
                      </li>
                    ),
                  )}
                </ul>
              </>
            )}

            {explanation.practice_tips.length > 0 && (
              <>
                <h3 className="explain-h">Cómo practicarla</h3>
                <ul className="explain-bullets">
                  {explanation.practice_tips.map((t, i) => (
                    <li key={i}>{t}</li>
                  ))}
                </ul>
              </>
            )}
          </>
        )}
      </div>
    </section>
  )
}

type Detail = {
  heading: string
  blocks: { title: string; text: string }[]
  /** Compases a resaltar (desde 1). */
  marks: number[]
  /** Qué se escucha: del compás a al b (desde 1). */
  play: [number, number]
}

function difficultyBlock(d: ExplainDifficulty) {
  return { title: 'Lo difícil', text: d.text }
}

/** Qué mostrar, resaltar y tocar para lo elegido. */
function detailOf(explanation: Explanation, selection: Selection): Detail | null {
  if (selection.kind === 'section') {
    const s = explanation.sections[selection.index]
    if (!s) return null
    const phrases = explanation.phrases.filter((p) => p.start >= s.start && p.end <= s.end && p.text !== s.text)
    return {
      heading: `${s.label ? `${s.label} · ` : ''}${rangeText(s.start, s.end)}`,
      blocks: [
        { title: s.title, text: s.text },
        ...phrases.map((p) => ({ title: `Frase: ${rangeText(p.start, p.end).toLowerCase()}`, text: p.text })),
      ].filter((b) => b.text),
      marks: measuresBetween(s.start, s.end),
      play: [s.start, s.end],
    }
  }
  if (selection.kind === 'difficulty') {
    const d = explanation.difficulties[selection.index]
    if (!d || d.measures.length === 0) return null
    return {
      heading: measuresText(d.measures),
      blocks: [difficultyBlock(d)],
      marks: d.measures,
      play: [d.measures[0], d.measures[d.measures.length - 1]],
    }
  }
  const m = selection.measure
  const { section, phrase, difficulties } = partsAt(explanation, m)
  const blocks: Detail['blocks'] = []
  if (section) blocks.push({ title: `${section.label ? `${section.label} · ` : ''}${section.title || 'Esta parte'}`, text: section.text })
  if (phrase && phrase.text !== section?.text) blocks.push({ title: `Frase: ${rangeText(phrase.start, phrase.end).toLowerCase()}`, text: phrase.text })
  blocks.push(...difficulties.map(difficultyBlock))
  // Se escucha (y se resalta) la frase que lo tiene; si no hay, la sección; si no, el compás.
  const part = phrase ?? section
  return {
    heading: part ? `Compás ${m} · ${rangeText(part.start, part.end).toLowerCase()}` : `Compás ${m}`,
    blocks: blocks.filter((b) => b.text),
    marks: part ? measuresBetween(part.start, part.end) : [m],
    play: part ? [part.start, part.end] : [m, m],
  }
}

function PlayIcon() {
  return (
    <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.4-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5Z" fill="currentColor" />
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

function CloseIcon() {
  return (
    <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M6 6l12 12M18 6 6 18" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" fill="none" />
    </svg>
  )
}

function RefreshIcon() {
  return (
    <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="M19 8a8 8 0 1 0 1 6M19 3v5h-5"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
    </svg>
  )
}
