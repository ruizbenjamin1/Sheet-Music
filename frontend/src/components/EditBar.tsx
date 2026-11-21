import { useEffect, useRef, type ReactNode } from 'react'
import { availableOps, describeNote, type EditOp, type NoteInfo, type NoteType } from '../lib/scoreEdit'

type Props = {
  /** La nota elegida, o `null` si no hay ninguna. */
  note: NoteInfo | null
  /** Todas las notas (para saber qué se puede hacer con la elegida). */
  notes: NoteInfo[]
  /** Si la partitura se puede corregir (MusicXML `score-partwise`). */
  editable: boolean
  /** Cuántas notas hay en el mismo lugar que la elegida (dos voces en la misma cabeza). */
  overlapping: number
  /** Aviso para mostrar (por ejemplo, una edición que no se pudo hacer). */
  message: string | null
  canUndo: boolean
  canRedo: boolean
  onEdit: (op: EditOp) => void
  onUndo: () => void
  onRedo: () => void
  onDone: () => void
  /** Algo para mostrar arriba de la barra (por ejemplo, el aviso de compases dudosos). */
  top?: ReactNode
  /** Sonido al corregir y "Tocar desde acá" (E2-04). */
  sound?: SoundProps
}

export type SoundProps = {
  /** Sonido al elegir o cambiar una nota. */
  enabled: boolean
  onToggle: () => void
  state: 'idle' | 'loading' | 'playing'
  /** Compás (desde 1) desde el que toca "Tocar desde acá". */
  measure: number
  onPlay: () => void
  onStop: () => void
  /** Aviso chico (cargando el piano, error). */
  status: string | null
}

const FIGURES: { type: NoteType; label: string }[] = [
  { type: 'whole', label: 'Redonda' },
  { type: 'half', label: 'Blanca' },
  { type: 'quarter', label: 'Negra' },
  { type: 'eighth', label: 'Corchea' },
  { type: '16th', label: 'Semicorchea' },
]

/** Barra de corrección: reemplaza al reproductor mientras se corrige. */
export default function EditBar({
  note,
  notes,
  editable,
  overlapping,
  message,
  canUndo,
  canRedo,
  onEdit,
  onUndo,
  onRedo,
  onDone,
  top,
  sound,
}: Props) {
  const ref = useRef<HTMLElement>(null)

  // La partitura deja lugar abajo para la barra (padding y scroll-padding usan --bar-h).
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const root = document.documentElement
    const observer = new ResizeObserver(() => {
      root.style.setProperty('--bar-h', `${Math.ceil(el.getBoundingClientRect().height)}px`)
    })
    observer.observe(el)
    return () => {
      observer.disconnect()
      root.style.removeProperty('--bar-h')
    }
  }, [])

  const ops = note ? availableOps(notes, note) : null
  const off = !ops

  const status = !editable
    ? 'Esta partitura no se puede corregir todavía (el MusicXML está en un formato que no soportamos).'
    : note
      ? describeNote(note)
      : 'Tocá una nota para corregirla.'

  return (
    <section className="edit-bar" aria-label="Corrección" ref={ref}>
      <div className="edit">
        {top}
        <div className="edit-head">
          <div className="edit-status" aria-live="polite">
            <p className={note ? 'edit-note' : 'edit-hint'}>{status}</p>
            {note && overlapping > 1 && <p className="edit-sub">Hay otra nota en el mismo lugar: tocá de nuevo para elegirla.</p>}
          </div>
          <IconButton label="Deshacer" onClick={onUndo} disabled={!canUndo}>
            <path d="M9 14 4 9l5-5" />
            <path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />
          </IconButton>
          <IconButton label="Rehacer" onClick={onRedo} disabled={!canRedo}>
            <path d="m15 14 5-5-5-5" />
            <path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13" />
          </IconButton>
          <button type="button" className="btn btn-primary edit-done" onClick={onDone}>
            Listo
          </button>
        </div>

        {message && (
          <p className="edit-msg" role="alert">
            {message}
          </p>
        )}

        {sound && <SoundRow {...sound} />}

        <div className="edit-row" role="group" aria-label="Altura">
          <ToolButton label="Bajar un grado" caption="grado" onClick={() => onEdit({ kind: 'step', delta: -1 })} disabled={!ops?.stepDown}>
            <path d="M12 5v14M6 13l6 6 6-6" />
          </ToolButton>
          <ToolButton label="Subir un grado" caption="grado" onClick={() => onEdit({ kind: 'step', delta: 1 })} disabled={!ops?.stepUp}>
            <path d="M12 19V5M6 11l6-6 6 6" />
          </ToolButton>
          <ToolButton label="Bajar medio tono" caption="½ tono" onClick={() => onEdit({ kind: 'semitone', delta: -1 })} disabled={!ops?.stepDown}>
            <path d="M8 9l4 4 4-4" />
          </ToolButton>
          <ToolButton label="Subir medio tono" caption="½ tono" onClick={() => onEdit({ kind: 'semitone', delta: 1 })} disabled={!ops?.stepUp}>
            <path d="M8 14l4-4 4 4" />
          </ToolButton>
          <span className="edit-sep" aria-hidden="true" />
          <ToolButton label="Bemol" onClick={() => onEdit({ kind: 'alter', alter: -1 })} disabled={!ops?.pitch} pressed={!!note?.step && note.alter === -1}>
            <FlatGlyph />
          </ToolButton>
          <ToolButton label="Becuadro" onClick={() => onEdit({ kind: 'alter', alter: 0 })} disabled={!ops?.pitch} pressed={!!note?.step && note.alter === 0}>
            <NaturalGlyph />
          </ToolButton>
          <ToolButton label="Sostenido" onClick={() => onEdit({ kind: 'alter', alter: 1 })} disabled={!ops?.pitch} pressed={!!note?.step && note.alter === 1}>
            <SharpGlyph />
          </ToolButton>
        </div>

        <div className="edit-row" role="group" aria-label="Figura">
          {FIGURES.map((f) => (
            <ToolButton
              key={f.type}
              label={f.label}
              onClick={() => onEdit({ kind: 'duration', type: f.type })}
              disabled={off}
              pressed={note?.type === f.type}
            >
              <FigureGlyph type={f.type} />
            </ToolButton>
          ))}
          <ToolButton label="Puntillo" onClick={() => onEdit({ kind: 'dot' })} disabled={off} pressed={!!note && note.dots > 0}>
            <circle cx="12" cy="12" r="3" fill="currentColor" stroke="none" />
          </ToolButton>
        </div>

        <div className="edit-row edit-row-text">
          <button type="button" className="btn btn-quiet edit-text-btn" onClick={() => onEdit({ kind: 'rest' })} disabled={!ops?.rest}>
            {note?.rest ? 'A nota' : 'Silencio'}
          </button>
          <button type="button" className="btn btn-quiet edit-text-btn" onClick={() => onEdit({ kind: 'delete' })} disabled={!ops?.delete}>
            Borrar
          </button>
          <button
            type="button"
            className="btn btn-quiet edit-text-btn"
            onClick={() => onEdit({ kind: 'chordAdd' })}
            disabled={!ops?.chordAdd}
            aria-label="Agregar una nota al acorde"
          >
            + Acorde
          </button>
          <button
            type="button"
            className="btn btn-quiet edit-text-btn"
            onClick={() => onEdit({ kind: 'chordRemove' })}
            disabled={!ops?.chordRemove}
            aria-label="Sacar esta nota del acorde"
          >
            − Acorde
          </button>
        </div>
      </div>
    </section>
  )
}

/** "Tocar desde el compás N" / "Detener" y el interruptor de sonido al corregir. */
function SoundRow({ enabled, onToggle, state, measure, onPlay, onStop, status }: SoundProps) {
  const playing = state !== 'idle'
  return (
    <div className="edit-sound">
      <div className="edit-row">
        <button
          type="button"
          className={`btn edit-play${playing ? ' is-playing' : ''}`}
          onClick={playing ? onStop : onPlay}
        >
          {state === 'loading' ? (
            <span className="spinner" aria-hidden="true" />
          ) : (
            <Svg>
              {playing ? (
                <rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" stroke="none" />
              ) : (
                <path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.4-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5Z" fill="currentColor" stroke="none" />
              )}
            </Svg>
          )}
          {playing ? 'Detener' : `Tocar desde el compás ${measure}`}
        </button>
        <button
          type="button"
          className="edit-tool edit-sound-toggle has-caption"
          onClick={onToggle}
          aria-pressed={enabled}
          aria-label="Sonido al corregir"
          title={enabled ? 'Sonido al corregir: encendido' : 'Sonido al corregir: apagado'}
        >
          <Svg>
            <path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5Z" />
            {enabled ? <path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11" /> : <path d="m16 9.5 5 5M21 9.5l-5 5" />}
          </Svg>
          <span className="edit-caption">{enabled ? 'sonido' : 'sin sonido'}</span>
        </button>
      </div>
      {status && (
        <p className="edit-sound-status" role="status">
          {status}
        </p>
      )}
    </div>
  )
}

function Svg({ children }: { children: ReactNode }) {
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

function IconButton({
  label,
  onClick,
  disabled,
  children,
}: {
  label: string
  onClick: () => void
  disabled?: boolean
  children: ReactNode
}) {
  return (
    <button type="button" className="icon-btn" onClick={onClick} disabled={disabled} aria-label={label} title={label}>
      <Svg>{children}</Svg>
    </button>
  )
}

function ToolButton({
  label,
  caption,
  onClick,
  disabled,
  pressed,
  children,
}: {
  label: string
  caption?: string
  onClick: () => void
  disabled?: boolean
  pressed?: boolean
  children: ReactNode
}) {
  return (
    <button
      type="button"
      className={`edit-tool${caption ? ' has-caption' : ''}`}
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      aria-pressed={pressed === undefined ? undefined : pressed}
      title={label}
    >
      <Svg>{children}</Svg>
      {caption && <span className="edit-caption">{caption}</span>}
    </button>
  )
}

/** Dibujos propios de las figuras (cabeza, plica y corchetes). */
function FigureGlyph({ type }: { type: NoteType }) {
  const open = type === 'whole' || type === 'half'
  const stem = type !== 'whole'
  const flags = type === 'eighth' ? 1 : type === '16th' ? 2 : 0
  return (
    <>
      <ellipse
        cx={type === 'whole' ? 12 : 10}
        cy="17"
        rx="4.3"
        ry="3.1"
        transform={`rotate(-20 ${type === 'whole' ? 12 : 10} 17)`}
        fill={open ? 'none' : 'currentColor'}
        strokeWidth="1.8"
      />
      {stem && <path d="M14 16.2V3.5" strokeWidth="1.8" />}
      {flags >= 1 && <path d="M14 3.5c.6 2.6 4.4 3.6 3.6 7.6" strokeWidth="1.8" />}
      {flags >= 2 && <path d="M14 7.5c.6 2.6 4.4 3.6 3.6 7.6" strokeWidth="1.8" />}
    </>
  )
}

function SharpGlyph() {
  return (
    <>
      <path d="M10 4v17M14.5 3v17" strokeWidth="1.6" />
      <path d="M7 10.5l10.5-3M7 16.5l10.5-3" strokeWidth="2.6" />
    </>
  )
}

function FlatGlyph() {
  return (
    <>
      <path d="M8.5 3v17" strokeWidth="1.8" />
      <path d="M8.5 20c5-2 8.5-4.6 8.5-7.4 0-2.6-3.5-3.4-8.5-.6" strokeWidth="1.8" />
    </>
  )
}

function NaturalGlyph() {
  return (
    <>
      <path d="M9 3v14.5M15 6.5V21" strokeWidth="1.6" />
      <path d="M9 9.5l6-1.6M9 17.5l6-1.6" strokeWidth="2.6" strokeLinecap="butt" />
    </>
  )
}
