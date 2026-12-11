import { useEffect, useRef, useState } from 'react'

export type EasyLevel = 1 | 2 | 3

const LEVELS: { value: EasyLevel; text: string }[] = [
  { value: 1, text: 'Sin acordes ni adornos: una nota por mano.' },
  { value: 2, text: 'Además, un bajo simple y ritmos más simples.' },
  { value: 3, text: 'Solo la melodía y un bajo por compás.' },
]

type Props = {
  /** Título de la pieza. */
  title: string
  /** Arma la versión (tira un Error con el mensaje en español si falla; se corta con `signal`). */
  onRun: (level: EasyLevel, transpose: boolean, signal: AbortSignal) => Promise<void>
  onClose: () => void
}

/** Diálogo "Versión fácil" (E7-02): nivel, tonalidad fácil y el botón que la arma. */
export default function EasyDialog({ title, onRun, onClose }: Props) {
  const [level, setLevel] = useState<EasyLevel>(1)
  const [transpose, setTranspose] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const abortRef = useRef<AbortController | null>(null)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      abortRef.current?.abort()
      onClose()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])
  useEffect(() => () => abortRef.current?.abort(), [])

  async function run() {
    const controller = new AbortController()
    abortRef.current = controller
    setBusy(true)
    setError(null)
    try {
      await onRun(level, transpose, controller.signal)
    } catch (e) {
      if (controller.signal.aborted) return
      setError(e instanceof Error ? e.message : 'No pude armar la versión fácil. Probá de nuevo.')
      setBusy(false)
    }
  }

  return (
    <div className="easy-backdrop" onPointerDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div className="easy-dialog" role="dialog" aria-modal="true" aria-labelledby="easy-title">
        <h2 id="easy-title">Versión fácil</h2>
        <p className="easy-piece">{title}</p>
        <div className="easy-levels" role="radiogroup" aria-label="Nivel">
          {LEVELS.map((l) => (
            <button
              key={l.value}
              type="button"
              role="radio"
              aria-checked={level === l.value}
              className="easy-level"
              disabled={busy}
              onClick={() => setLevel(l.value)}
            >
              <strong>Nivel {l.value}</strong>
              <span>{l.text}</span>
            </button>
          ))}
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={transpose}
          className="easy-switch"
          disabled={busy}
          onClick={() => setTranspose(!transpose)}
        >
          <span className="easy-track" aria-hidden="true">
            <span className="easy-thumb" />
          </span>
          Pasar a una tonalidad fácil
        </button>
        {error && (
          <p className="alert alert-error" role="alert">
            {error}
          </p>
        )}
        {busy && (
          <p className="easy-wait" role="status">
            Armando la versión fácil…
          </p>
        )}
        <div className="easy-actions">
          <button
            type="button"
            className="btn btn-quiet"
            onClick={() => {
              abortRef.current?.abort()
              onClose()
            }}
          >
            Cancelar
          </button>
          <button type="button" className="btn btn-primary" onClick={run} disabled={busy}>
            Armar versión fácil
          </button>
        </div>
      </div>
    </div>
  )
}
