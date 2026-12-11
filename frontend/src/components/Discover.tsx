import { useEffect, useRef, useState } from 'react'
import {
  LEVELS,
  getCatalogXml,
  pieceDetails,
  safeUrl,
  searchCatalog,
  type CatalogLevel,
  type CatalogPiece,
} from '../lib/catalog'
import EasyDialog, { type EasyLevel } from './EasyDialog'

const DEBOUNCE_MS = 250

type Props = {
  /** Abre la pieza ya descargada (mismo camino que el ejemplo). */
  onOpen: (piece: CatalogPiece, musicxml: string) => void
  /** Se llama si falla abrir una pieza. */
  onOpenError: (message: string) => void
  /** Arma y abre la versión fácil de una pieza ya descargada (E7-02). Tira un Error en español si falla. */
  onEasy: (piece: CatalogPiece, musicxml: string, level: EasyLevel, transpose: boolean, signal: AbortSignal) => Promise<void>
}

export function CreditLinks({ piece }: { piece: Pick<CatalogPiece, 'license' | 'license_url' | 'source' | 'source_url'> }) {
  const licenseUrl = safeUrl(piece.license_url)
  const sourceUrl = safeUrl(piece.source_url)
  const link = (text: string, href: string | null) =>
    href ? (
      <a href={href} target="_blank" rel="noopener noreferrer">
        {text}
      </a>
    ) : (
      text
    )
  return (
    <>
      Licencia: {link(piece.license, licenseUrl)} · Fuente: {link(piece.source, sourceUrl)}
    </>
  )
}

/** "Descubrir": partituras libres del catálogo, con buscador y filtro por nivel. */
export default function Discover({ onOpen, onOpenError, onEasy }: Props) {
  const [text, setText] = useState('')
  const [level, setLevel] = useState<CatalogLevel | null>(null)
  const [pieces, setPieces] = useState<CatalogPiece[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [opening, setOpening] = useState<string | null>(null)
  const [easyFor, setEasyFor] = useState<CatalogPiece | null>(null)
  const openAbort = useRef<AbortController | null>(null)

  // Buscar con espera corta al tipear; el pedido anterior se cancela.
  useEffect(() => {
    const controller = new AbortController()
    const timer = setTimeout(
      () => {
        searchCatalog(text, level, controller.signal).then(
          (list) => {
            setPieces(list)
            setError(null)
          },
          (e: unknown) => {
            if (controller.signal.aborted) return
            setPieces(null)
            setError(e instanceof Error ? e.message : 'No pude cargar el catálogo.')
          },
        )
      },
      pieces === null && text === '' ? 0 : DEBOUNCE_MS,
    )
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
    // `pieces` solo decide la espera de la primera carga.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text, level])

  useEffect(() => () => openAbort.current?.abort(), [])

  async function open(piece: CatalogPiece) {
    if (opening) return
    openAbort.current?.abort()
    const controller = new AbortController()
    openAbort.current = controller
    setOpening(piece.id)
    try {
      const xml = await getCatalogXml(piece.id, controller.signal)
      if (!controller.signal.aborted) onOpen(piece, xml)
    } catch (e) {
      if (!controller.signal.aborted) onOpenError(e instanceof Error ? e.message : 'No pude abrir esa pieza.')
    } finally {
      setOpening(null)
    }
  }

  return (
    <section className="discover" aria-labelledby="discover-title">
      <h2 id="discover-title">Descubrir</h2>
      <p className="discover-lead">Partituras libres para tocar, con crédito y licencia.</p>
      <input
        type="search"
        className="discover-search"
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="Buscar por título o compositor"
        aria-label="Buscar en el catálogo"
        autoComplete="off"
      />
      <div className="discover-levels" role="group" aria-label="Nivel">
        <button type="button" aria-pressed={level === null} onClick={() => setLevel(null)}>
          Todas
        </button>
        {LEVELS.map((l) => (
          <button
            key={l.value}
            type="button"
            aria-pressed={level === l.value}
            onClick={() => setLevel(level === l.value ? null : l.value)}
          >
            {l.label}
          </button>
        ))}
      </div>

      {error && (
        <p className="alert alert-warn" role="status">
          {error}
        </p>
      )}
      {!error && pieces === null && <p className="discover-note">Cargando el catálogo…</p>}
      {pieces && pieces.length === 0 && (
        <p className="discover-note">No encontré piezas con eso. Probá con otra palabra o sacá el filtro.</p>
      )}
      {pieces && pieces.length > 0 && (
        <ul className="discover-list" aria-live="polite">
          {pieces.map((p) => (
            <li key={p.id} className="discover-item">
              <button type="button" className="discover-open" onClick={() => open(p)} disabled={opening !== null}>
                <span className="library-title">{p.title}</span>
                <span className="library-meta">
                  {[p.composer, p.years].filter(Boolean).join(' · ')}
                </span>
                <span className="library-meta">
                  {pieceDetails(p)} · <span className="discover-level" data-level={p.difficulty.level}>{p.difficulty.level}</span>
                  {opening === p.id && ' · abriendo…'}
                </span>
              </button>
              {(p.difficulty.level === 'intermedia' || p.difficulty.level === 'difícil') && (
                <button type="button" className="btn btn-quiet discover-easy" onClick={() => setEasyFor(p)}>
                  Versión fácil
                </button>
              )}
              <p className="discover-credit">
                <CreditLinks piece={p} />
              </p>
            </li>
          ))}
        </ul>
      )}
      {easyFor && (
        <EasyDialog
          title={easyFor.title}
          onClose={() => setEasyFor(null)}
          onRun={async (level, transpose, signal) => {
            const xml = await getCatalogXml(easyFor.id, signal)
            await onEasy(easyFor, xml, level, transpose, signal)
          }}
        />
      )}
    </section>
  )
}
