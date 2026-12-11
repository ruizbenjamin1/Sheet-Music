import { useDeferredValue, useMemo, useState } from 'react'
import { LEVELS, safeUrl, type CatalogLevel, type CatalogPiece } from '../lib/catalog'
import { collections, composersOf, filterCatalog } from '../lib/shelf'
import { plural } from '../lib/progress'
import { CatalogCard, MoreButton, Rail, RailItem, RailSkeleton, SectionHead } from './cards'
import { CloseIcon, SearchIcon } from './icons'

type Props = {
  catalog: CatalogPiece[] | null
  error: string | null
  onRetry: () => void
  onOpen: (piece: CatalogPiece) => void
  onEasy: (piece: CatalogPiece) => void
  opening: string | null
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

/**
 * Descubrir (D-06): el catálogo de partituras libres. Sin filtros, colecciones armadas con los
 * datos del catálogo (para empezar, cortas, por nivel) y los compositores; con búsqueda, nivel o
 * compositor, la grilla de resultados. Filtra en el dispositivo: el catálogo ya está entero en
 * memoria (`loadCatalog`), así responde al toque.
 */
export default function Discover({ catalog, error, onRetry, onOpen, onEasy, opening }: Props) {
  const [text, setText] = useState('')
  const [level, setLevel] = useState<CatalogLevel | null>(null)
  const [composer, setComposer] = useState<string | null>(null)
  const query = useDeferredValue(text)
  const filtering = query.trim() !== '' || level !== null || composer !== null
  const results = useMemo(
    () => (catalog && filtering ? filterCatalog(catalog, query, level, composer) : []),
    [catalog, filtering, query, level, composer],
  )
  const cols = useMemo(() => (catalog ? collections(catalog) : []), [catalog])
  const composers = useMemo(() => (catalog ? composersOf(catalog) : []), [catalog])

  function clear() {
    setText('')
    setLevel(null)
    setComposer(null)
  }

  const card = (p: CatalogPiece) => (
    <CatalogCard piece={p} onOpen={onOpen} onEasy={onEasy} busy={opening === p.id} disabled={opening !== null} />
  )

  return (
    <div className="tab tab-discover">
      <header className="tab-head">
        <h1>Descubrir</h1>
        <p>
          {catalog ? `${catalog.length} partituras libres para tocar` : 'Partituras libres para tocar'}, de dominio
          público, con su crédito y su licencia.
        </p>
      </header>

      <div className="discover-tools">
        <label className="search">
          <SearchIcon />
          <input
            type="search"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Buscar por título o compositor"
            aria-label="Buscar en el catálogo"
            autoComplete="off"
            enterKeyHint="search"
          />
        </label>
        <div className="chips" role="group" aria-label="Nivel">
          <button type="button" className="chip" aria-pressed={level === null} onClick={() => setLevel(null)}>
            Todos los niveles
          </button>
          {LEVELS.map((l) => (
            <button
              key={l.value}
              type="button"
              className="chip"
              aria-pressed={level === l.value}
              onClick={() => setLevel(level === l.value ? null : l.value)}
            >
              {l.label}
            </button>
          ))}
        </div>
        {composer && (
          <div className="chips">
            <button type="button" className="chip chip-remove" aria-pressed="true" onClick={() => setComposer(null)}>
              {composer}
              <CloseIcon />
              <span className="visually-hidden">(sacar el filtro)</span>
            </button>
          </div>
        )}
      </div>

      {error && (
        <div className="alert alert-warn discover-error" role="status">
          <p>{error}</p>
          <button type="button" className="btn btn-secondary" onClick={onRetry}>
            Probar de nuevo
          </button>
        </div>
      )}
      {!error && !catalog && <RailSkeleton />}

      {catalog && filtering && (
        <section className="discover-results" aria-labelledby="results-title">
          <SectionHead
            id="results-title"
            title={results.length === 0 ? 'Sin resultados' : plural(results.length, 'pieza', 'piezas')}
            lead={results.length === 0 ? 'No encontré piezas con eso. Probá con otra palabra o sacá un filtro.' : undefined}
            action={<MoreButton onClick={clear}>Ver todo</MoreButton>}
          />
          {results.length > 0 && (
            <ul className="card-grid" aria-live="polite">
              {results.map((p) => (
                <li key={p.id}>{card(p)}</li>
              ))}
            </ul>
          )}
        </section>
      )}

      {catalog && !filtering && (
        <>
          {cols.map((c) => (
            <section key={c.id} className="home-section" aria-labelledby={`col-${c.id}`}>
              <SectionHead id={`col-${c.id}`} title={c.title} lead={`${c.lead} ${plural(c.pieces.length, 'pieza', 'piezas')}.`} />
              <Rail label={c.title}>
                {c.pieces.map((p) => (
                  <RailItem key={p.id}>{card(p)}</RailItem>
                ))}
              </Rail>
            </section>
          ))}
          {composers.length > 0 && (
            <section className="home-section" aria-labelledby="composers-title">
              <SectionHead id="composers-title" title="Por compositor" lead="Los que tienen más de una pieza en el catálogo." />
              <ul className="composer-grid">
                {composers.map((c) => (
                  <li key={c.name}>
                    <button type="button" className="composer-card" onClick={() => setComposer(c.name)}>
                      <span className="composer-mono" aria-hidden="true">
                        {c.short.charAt(0)}
                      </span>
                      <span className="composer-text">
                        <strong>{c.short}</strong>
                        <small>{plural(c.count, 'pieza', 'piezas')}</small>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <p className="tab-foot">Al abrir una pieza ves su licencia y de dónde salió.</p>
        </>
      )}
    </div>
  )
}
