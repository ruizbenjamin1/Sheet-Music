import { useMemo } from 'react'
import type { CatalogLevel, CatalogPiece } from '../lib/catalog'
import { LEVELS } from '../lib/catalog'
import { formatDay, formatSavedDate, greeting, weekdayInitial } from '../lib/format'
import { plural, type PieceProgress, type ProgressSummary } from '../lib/progress'
import { recommend, type RecentEntry } from '../lib/shelf'
import type { TabName } from '../lib/router'
import { CatalogCard, MoreButton, Rail, RailItem, RailSkeleton, SectionHead } from './cards'
import Cover from './Cover'
import HeroScore from './HeroScore'
import { FlameIcon, PlayIcon } from './icons'
import OpenPanel, { OpenQuick, type OpenActions } from './OpenPanel'

type Props = {
  open: OpenActions
  /** Abre la hoja "Abrir una partitura" (el tablero en el celular solo muestra una fila compacta). */
  onOpenSheet: () => void
  /** Las últimas abiertas que todavía se pueden abrir, la más reciente primero. */
  recents: RecentEntry[]
  onContinue: (entry: RecentEntry) => void
  progress: ProgressSummary
  catalog: CatalogPiece[] | null
  catalogError: string | null
  level: CatalogLevel
  onLevelChange: (level: CatalogLevel) => void
  onOpenPiece: (piece: CatalogPiece) => void
  opening: string | null
  onNavigate: (tab: TabName) => void
  /**
   * Hay algo guardado, abierto o practicado: el inicio pasa de presentación a tablero. `null`
   * mientras se lee la base (unos milisegundos): así no aparece la presentación y salta al tablero.
   */
  hasHistory: boolean | null
  /** Títulos de lo guardado (no se recomiendan otra vez). */
  savedTitles: string[]
}

/**
 * Inicio (D-06). La primera vez, una presentación: la pieza animada, qué hace la app y cómo abrir
 * una partitura. Después, un tablero: seguir donde dejaste, abrir otra, cómo vas esta semana y
 * recomendadas para tu nivel.
 */
export default function HomeTab(props: Props) {
  const { open, recents, onContinue, progress, hasHistory, onNavigate } = props
  const last = recents[0] ?? null
  const lastProgress = last ? (progress.pieces.find((p) => p.key === last.key) ?? null) : null

  if (hasHistory === null) return <div className="tab tab-home" aria-busy="true" />

  if (!hasHistory) {
    return (
      <div className="tab tab-home is-first">
        <header className="home-brand">
          <img src="/favicon.svg" alt="" width={32} height={32} />
          <span>Pauta</span>
        </header>
        <section className="home-intro" aria-labelledby="home-title">
          <div className="home-stage">
            <HeroScore />
          </div>
          <div className="home-hero">
            <h1 id="home-title">
              Sacale una foto a la partitura y{' '}
              <span className="pencil">
                escuchala
                <svg className="pencil-line" viewBox="0 0 120 12" preserveAspectRatio="none" aria-hidden="true">
                  <path pathLength={1} d="M2 8.5C22 4.5 46 3.2 70 4.6c16 .9 31 2.6 48 1.2" />
                </svg>
              </span>
            </h1>
            <p>La leemos, te la mostramos, la tocamos con sonido de piano y te ayudamos a practicarla.</p>
          </div>
          <OpenPanel {...open} />
        </section>
        <Recommended {...props} first />
      </div>
    )
  }

  return (
    <div className="tab tab-home">
      <header className="tab-head home-head">
        <div className="home-brand home-brand-inline">
          <img src="/favicon.svg" alt="" width={28} height={28} />
          <span>Pauta</span>
        </div>
        <h1>{greeting()}</h1>
        <p>{headline(progress)}</p>
      </header>

      <div className="home-grid">
        {last ? (
          <ContinueCard entry={last} progress={lastProgress} onContinue={() => onContinue(last)} />
        ) : (
          <WeekCard progress={progress} onNavigate={onNavigate} standalone />
        )}
        {/* En el celular, una fila compacta que abre la hoja; desde 900 px, el panel entero. */}
        <OpenQuick {...open} onOpenSheet={props.onOpenSheet} className="home-open-quick" />
        <OpenPanel {...open} className="home-open-full" />
        {last && progress.sessions > 0 && <WeekCard progress={progress} onNavigate={onNavigate} />}
      </div>

      {recents.length > 1 && (
        <section className="home-section" aria-labelledby="recents-title">
          <SectionHead
            id="recents-title"
            title="Abiertas hace poco"
            action={<MoreButton onClick={() => onNavigate('mis-partituras')}>Mis partituras</MoreButton>}
          />
          <Rail label="Abiertas hace poco">
            {recents.slice(1, 7).map((r) => (
              <RailItem key={r.key}>
                <button type="button" className="recent-card" onClick={() => onContinue(r)}>
                  <Cover title={r.title} composer={r.composer} />
                  <span className="piece-title">{r.title}</span>
                  <span className="piece-meta">{formatDay(r.at)}</span>
                </button>
              </RailItem>
            ))}
          </Rail>
        </section>
      )}

      <Recommended {...props} />
    </div>
  )
}

function headline(progress: ProgressSummary): string {
  const { streak } = progress
  if (streak.days >= 2 && streak.today) return `Llevás ${streak.days} días seguidos practicando.`
  if (streak.days >= 1 && !streak.today) return 'Practicá hoy para no cortar la racha.'
  if (streak.today) return 'Hoy ya practicaste. ¿Otra vuelta?'
  return '¿Qué tocamos hoy?'
}

function ContinueCard({
  entry,
  progress,
  onContinue,
}: {
  entry: RecentEntry
  progress: PieceProgress | null
  onContinue: () => void
}) {
  return (
    <section className="continue" aria-labelledby="continue-title">
      <div className="continue-cover">
        <Cover title={entry.title} composer={entry.composer} />
      </div>
      <div className="continue-body">
        <p className="eyebrow">Seguí donde dejaste</p>
        <h2 id="continue-title">{entry.title}</h2>
        <p className="continue-meta">
          {[entry.composer, `abierta ${formatSavedDate(entry.at)}`].filter(Boolean).join(' · ')}
        </p>
        {progress ? (
          <div className="continue-progress">
            <div className="meter" role="img" aria-label={`Mejor resultado: ${progress.best} %`}>
              <span style={{ width: `${progress.best}%` }} />
            </div>
            <p>
              <strong>Mejor: {progress.best} %</strong> · {plural(progress.sessions, 'práctica', 'prácticas')}
            </p>
          </div>
        ) : (
          <p className="continue-hint">Todavía no la practicaste.</p>
        )}
        <button type="button" className="btn btn-primary continue-btn" onClick={onContinue}>
          <PlayIcon />
          Seguir
        </button>
      </div>
    </section>
  )
}

/** "Tu semana": los últimos 7 días con práctica, la racha y un atajo a Progreso. */
function WeekCard({
  progress,
  onNavigate,
  standalone = false,
}: {
  progress: ProgressSummary
  onNavigate: (tab: TabName) => void
  standalone?: boolean
}) {
  const days = progress.week
  const practiced = days.filter((d) => d.sessions > 0).length
  return (
    <section className={`week${standalone ? ' is-standalone' : ''}`} aria-labelledby="week-title">
      <div className="week-text">
        <h2 id="week-title">Tu semana</h2>
        <p>
          {progress.sessions === 0
            ? 'Cuando practiques una pieza, vas a ver acá tus días.'
            : `${plural(practiced, 'día', 'días')} con práctica en los últimos 7.`}
        </p>
      </div>
      <ol className="week-days" aria-label="Últimos 7 días">
        {days.map((d, i) => (
          <li
            key={d.key}
            className={`${d.sessions > 0 ? 'is-on' : ''}${i === days.length - 1 ? ' is-today' : ''}`}
            aria-label={`${i === days.length - 1 ? 'Hoy' : formatDay(d.at)}: ${d.sessions > 0 ? plural(d.sessions, 'práctica', 'prácticas') : 'sin práctica'}`}
          >
            <span aria-hidden="true">{weekdayInitial(d.at)}</span>
          </li>
        ))}
      </ol>
      {progress.streak.days > 0 && (
        <p className="week-streak">
          <FlameIcon />
          Racha de {plural(progress.streak.days, 'día', 'días')}
        </p>
      )}
      <MoreButton onClick={() => onNavigate('progreso')}>Ver progreso</MoreButton>
    </section>
  )
}

function Recommended({
  catalog,
  catalogError,
  level,
  onLevelChange,
  onOpenPiece,
  opening,
  recents,
  savedTitles,
  onNavigate,
  first = false,
}: Props & { first?: boolean }) {
  const picks = useMemo(
    () => (catalog ? recommend(catalog, level, [...recents.map((r) => r.title), ...savedTitles]) : []),
    [catalog, level, recents, savedTitles],
  )
  return (
    <section className="home-section" aria-labelledby="rec-title">
      <SectionHead
        id="rec-title"
        title={first ? 'Para empezar a tocar' : 'Recomendadas para vos'}
        lead="Partituras libres del catálogo, según tu nivel."
        action={<MoreButton onClick={() => onNavigate('descubrir')}>Descubrir</MoreButton>}
      />
      <div className="chips" role="group" aria-label="Tu nivel">
        {LEVELS.map((l) => (
          <button key={l.value} type="button" className="chip" aria-pressed={level === l.value} onClick={() => onLevelChange(l.value)}>
            {l.label}
          </button>
        ))}
      </div>
      {catalogError && (
        <p className="alert alert-warn" role="status">
          {catalogError}
        </p>
      )}
      {!catalogError && !catalog && <RailSkeleton />}
      {catalog && picks.length > 0 && (
        <Rail label="Recomendadas">
          {picks.map((p) => (
            <RailItem key={p.id}>
              <CatalogCard piece={p} onOpen={onOpenPiece} busy={opening === p.id} disabled={opening !== null} />
            </RailItem>
          ))}
        </Rail>
      )}
    </section>
  )
}
