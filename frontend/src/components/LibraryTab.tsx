import { useDeferredValue, useMemo, useState } from 'react'
import { formatSavedDate } from '../lib/format'
import type { ScoreSummary } from '../lib/library'
import { plural } from '../lib/progress'
import { filterShelf, groupShelf, type ShelfGroup, type ShelfSort } from '../lib/shelf'
import Cover from './Cover'
import { PlusIcon, SearchIcon, TrashIcon } from './icons'
import Menu from './Menu'

type Props = {
  library: ScoreSummary[]
  /** Si ya se leyó la base (antes de eso no se muestra el estado vacío). */
  loaded: boolean
  onOpen: (id: string) => void
  onEasy: (item: ScoreSummary) => void
  onDelete: (item: ScoreSummary, versions: number) => void
  onNew: () => void
  onDiscover: () => void
}

/**
 * Mis partituras (D-06): las guardadas en el dispositivo, en una grilla con su tapa. Buscar,
 * ordenar (recientes o título) y las versiones fáciles agrupadas bajo su original. Cada ficha tiene
 * su menú ⋯ con abrir, versión fácil y borrar.
 */
export default function LibraryTab({ library, loaded, onOpen, onEasy, onDelete, onNew, onDiscover }: Props) {
  const [text, setText] = useState('')
  const [sort, setSort] = useState<ShelfSort>('recientes')
  const query = useDeferredValue(text)
  const groups = useMemo(() => groupShelf(library, sort), [library, sort])
  const shown = useMemo(() => filterShelf(groups, query), [groups, query])
  const [menuFor, setMenuFor] = useState<string | null>(null)

  return (
    <div className="tab tab-library">
      <header className="tab-head tab-head-row">
        <div>
          <h1>Mis partituras</h1>
          <p>
            {library.length > 0
              ? `${plural(groups.length, 'partitura guardada', 'partituras guardadas')} en este dispositivo.`
              : 'Las que leas o corrijas se guardan solas acá.'}
          </p>
        </div>
        <button type="button" className="btn btn-primary tab-head-action" onClick={onNew}>
          <PlusIcon />
          Abrir
        </button>
      </header>

      {loaded && library.length === 0 && (
        <div className="empty">
          <EmptyShelf />
          <h2>Todavía no hay nada guardado</h2>
          <p>
            Cuando leas una partitura de una foto o un PDF, o corrijas una del catálogo, queda guardada acá para abrirla
            cuando quieras, también sin conexión.
          </p>
          <div className="empty-actions">
            <button type="button" className="btn btn-primary btn-lg" onClick={onNew}>
              Abrir una partitura
            </button>
            <button type="button" className="btn btn-secondary btn-lg" onClick={onDiscover}>
              Ver el catálogo
            </button>
          </div>
        </div>
      )}

      {library.length > 0 && (
        <>
          <div className="library-tools">
            <label className="search">
              <SearchIcon />
              <input
                type="search"
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder="Buscar en tus partituras"
                aria-label="Buscar en tus partituras"
                autoComplete="off"
                enterKeyHint="search"
              />
            </label>
            <div className="segmented" role="group" aria-label="Ordenar">
              <button type="button" aria-pressed={sort === 'recientes'} onClick={() => setSort('recientes')}>
                Recientes
              </button>
              <button type="button" aria-pressed={sort === 'titulo'} onClick={() => setSort('titulo')}>
                Título
              </button>
            </div>
          </div>

          {shown.length === 0 ? (
            <p className="tab-note">No hay partituras con «{query.trim()}». Probá con otra palabra.</p>
          ) : (
            <ul className="card-grid shelf-grid">
              {shown.map((g) => (
                <li key={g.item.id}>
                  <ShelfCard
                    group={g}
                    menuOpen={menuFor === g.item.id}
                    onMenu={(open) => setMenuFor(open ? g.item.id : null)}
                    onOpen={onOpen}
                    onEasy={onEasy}
                    onDelete={onDelete}
                  />
                </li>
              ))}
            </ul>
          )}
          <p className="tab-foot">Se guardan solo en este dispositivo y navegador.</p>
        </>
      )}
    </div>
  )
}

function ShelfCard({
  group,
  menuOpen,
  onMenu,
  onOpen,
  onEasy,
  onDelete,
}: {
  group: ShelfGroup<ScoreSummary>
  menuOpen: boolean
  onMenu: (open: boolean) => void
  onOpen: (id: string) => void
  onEasy: (item: ScoreSummary) => void
  onDelete: (item: ScoreSummary, versions: number) => void
}) {
  const { item, versions } = group
  const close = (fn: () => void) => () => {
    onMenu(false)
    fn()
  }
  return (
    <article className="piece-card shelf-card">
      <button type="button" className="piece-open" onClick={() => onOpen(item.id)}>
        <span className="piece-cover">
          <Cover title={item.title} composer={item.composer} />
          {item.easyLevel && <span className="cover-badge">Fácil {item.easyLevel}</span>}
        </span>
        <span className="piece-title">{item.title}</span>
        <span className="piece-meta">{[item.composer, formatSavedDate(item.updatedAt)].filter(Boolean).join(' · ')}</span>
        {item.doubtfulCount > 0 && (
          <span className="piece-doubt">
            {item.doubtfulCount === 1 ? '1 compás para revisar' : `${item.doubtfulCount} compases para revisar`}
          </span>
        )}
      </button>
      {versions.length > 0 && (
        <div className="shelf-versions" role="group" aria-label={`Versiones fáciles de ${item.title}`}>
          {versions.map((v) => (
            <button
              key={v.id}
              type="button"
              className="chip chip-sm"
              onClick={() => onOpen(v.id)}
            >
              Fácil {v.easyLevel}
              {v.easyTranspose ? ' · otro tono' : ''}
            </button>
          ))}
        </div>
      )}
      <Menu open={menuOpen} onOpenChange={onMenu} label={`Opciones de ${item.title}`} className="card-menu">
        <button type="button" className="menu-item" role="menuitem" onClick={close(() => onOpen(item.id))}>
          Abrir
        </button>
        <button type="button" className="menu-item" role="menuitem" onClick={close(() => onEasy(item))}>
          Versión fácil…
        </button>
        {versions.map((v) => (
          <button key={v.id} type="button" className="menu-item menu-danger" role="menuitem" onClick={close(() => onDelete(v, 0))}>
            <TrashIcon />
            Borrar la versión fácil {v.easyLevel}
          </button>
        ))}
        <button type="button" className="menu-item menu-danger" role="menuitem" onClick={close(() => onDelete(item, versions.length))}>
          <TrashIcon />
          Borrar
        </button>
      </Menu>
    </article>
  )
}

/** Dibujo del estado vacío: un atril con una hoja en blanco (pentagrama sin notas). */
function EmptyShelf() {
  return (
    <svg className="empty-art" viewBox="0 0 160 110" aria-hidden="true">
      <rect x="30" y="8" width="100" height="72" rx="4" className="empty-paper" />
      {[0, 1, 2, 3, 4].map((i) => (
        <line key={i} x1="42" x2="118" y1={30 + i * 7} y2={30 + i * 7} className="empty-line" />
      ))}
      <path d="M20 86h120" className="empty-stand" />
      <path d="M80 86v20M60 106h40" className="empty-stand" />
      <ellipse cx="96" cy="44" rx="5" ry="3.6" transform="rotate(-22 96 44)" className="empty-note" />
      <path d="M100.5 43V24" className="empty-note-stem" />
    </svg>
  )
}
