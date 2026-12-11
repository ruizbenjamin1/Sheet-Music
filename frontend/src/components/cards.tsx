// Piezas compartidas entre secciones (D-06): encabezados, fichas del catálogo, filas que se deslizan.
import type { ReactNode } from 'react'
import { levelRank, type CatalogPiece } from '../lib/catalog'
import Cover from './Cover'
import { ArrowRightIcon } from './icons'

/** Encabezado de una sección dentro de una pestaña: título, bajada y una acción opcional a la derecha. */
export function SectionHead({
  id,
  title,
  lead,
  action,
}: {
  id: string
  title: string
  lead?: ReactNode
  action?: ReactNode
}) {
  return (
    <div className="section-head">
      <div>
        <h2 id={id}>{title}</h2>
        {lead && <p>{lead}</p>}
      </div>
      {action}
    </div>
  )
}

/** "Ver todas →" al lado de un título de sección. */
export function MoreButton({ children, onClick, label }: { children: ReactNode; onClick: () => void; label?: string }) {
  return (
    <button type="button" className="link-btn more-btn" onClick={onClick} aria-label={label}>
      {children}
      <ArrowRightIcon />
    </button>
  )
}

/** Nivel con puntitos (● ○ ○ fácil, ● ● ○ intermedia, ● ● ● difícil) y la palabra. */
export function LevelTag({ level }: { level: string }) {
  const rank = levelRank(level)
  return (
    <span className="level-tag" data-rank={rank}>
      <span className="level-dots" aria-hidden="true">
        {[1, 2, 3].map((i) => (
          <i key={i} className={i <= rank ? 'on' : undefined} />
        ))}
      </span>
      {level}
    </span>
  )
}

/** Ficha de una pieza del catálogo: tapa, título, compositor, nivel y largo. */
export function CatalogCard({
  piece,
  onOpen,
  busy,
  disabled,
  onEasy,
}: {
  piece: CatalogPiece
  onOpen: (piece: CatalogPiece) => void
  busy: boolean
  disabled: boolean
  /** "Versión fácil" (solo intermedias y difíciles). */
  onEasy?: (piece: CatalogPiece) => void
}) {
  const easy = onEasy && (piece.difficulty.level === 'intermedia' || piece.difficulty.level === 'difícil')
  return (
    <article className={`piece-card${busy ? ' is-busy' : ''}`}>
      <button type="button" className="piece-open" onClick={() => onOpen(piece)} disabled={disabled}>
        <span className="piece-cover">
          <Cover title={piece.title} composer={piece.composer} />
          {busy && (
            <span className="piece-busy" role="status">
              <span className="spinner" aria-hidden="true" />
              <span className="visually-hidden">Abriendo {piece.title}…</span>
            </span>
          )}
        </span>
        <span className="piece-title">{piece.title}</span>
        <span className="piece-meta">{piece.composer}</span>
        <span className="piece-foot">
          <LevelTag level={piece.difficulty.level} />
          {piece.measures > 0 && <span className="piece-measures">{piece.measures} compases</span>}
        </span>
      </button>
      {easy && (
        <button type="button" className="link-btn piece-easy" onClick={() => onEasy(piece)} disabled={disabled}>
          Versión fácil
        </button>
      )}
    </article>
  )
}

/** Una fila de fichas que se desliza de costado (en el celular) con encastre suave. */
export function Rail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="rail" role="list" aria-label={label}>
      {children}
    </div>
  )
}

export function RailItem({ children }: { children: ReactNode }) {
  return (
    <div className="rail-item" role="listitem">
      {children}
    </div>
  )
}

/** Lugar de las fichas mientras carga el catálogo. */
export function RailSkeleton() {
  return (
    <div className="rail" aria-hidden="true">
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="rail-item">
          <div className="skeleton-card" />
        </div>
      ))}
    </div>
  )
}
