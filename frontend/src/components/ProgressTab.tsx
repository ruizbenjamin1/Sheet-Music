import { formatDay, formatSavedDate } from '../lib/format'
import { plural, sessionLabel, timingPercent, type PieceProgress, type PieceRef, type ProgressSummary } from '../lib/progress'
import type { TabName } from '../lib/router'
import { SectionHead } from './cards'
import Cover from './Cover'
import { FlameIcon, PlayIcon } from './icons'

type Props = {
  progress: ProgressSummary
  loaded: boolean
  /** No se pudieron leer las prácticas de la base. */
  error?: boolean
  /** Si se puede abrir (las guardadas que se borraron, no). */
  canOpen: (ref: PieceRef | null) => boolean
  onOpen: (ref: PieceRef) => void
  onNavigate: (tab: TabName) => void
}

const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']

/**
 * Progreso (D-06): números reales de las prácticas guardadas en el dispositivo. Racha, días,
 * prácticas, un calendario de 12 semanas, cada pieza con su mejor resultado y las últimas sesiones.
 * Sin prácticas, un estado vacío que invita a practicar.
 */
export default function ProgressTab({ progress, loaded, error = false, canOpen, onOpen, onNavigate }: Props) {
  const { streak, sessions, daysPracticed, pieces, recent, calendar } = progress
  return (
    <div className="tab tab-progress">
      <header className="tab-head">
        <h1>Progreso</h1>
        <p>Lo que practicaste en este dispositivo.</p>
      </header>

      {loaded && error && (
        <p className="alert alert-error" role="alert">
          No pude leer tus prácticas en este dispositivo (puede que el navegador no deje guardar datos, por ejemplo en modo
          privado). Recargá la página para probar otra vez.
        </p>
      )}

      {loaded && !error && sessions === 0 && (
        <div className="empty">
          <EmptyProgress />
          <h2>Todavía no hay prácticas</h2>
          <p>
            Abrí una partitura y tocá <strong>Practicar</strong>. Cada vez que termines, anotamos cómo te fue: acá vas a ver tus
            días, tu racha y tu mejor resultado en cada pieza.
          </p>
          <div className="empty-actions">
            <button type="button" className="btn btn-primary btn-lg" onClick={() => onNavigate('descubrir')}>
              Elegir algo para practicar
            </button>
          </div>
        </div>
      )}

      {sessions > 0 && (
        <>
          <section className="stats" aria-label="Resumen">
            <div className={`stat stat-streak${streak.days > 0 ? ' is-live' : ''}`}>
              <span className="stat-icon" aria-hidden="true">
                <FlameIcon />
              </span>
              <strong>{streak.days}</strong>
              <span>{streak.days === 1 ? 'día de racha' : 'días de racha'}</span>
              <small>
                {streak.today ? 'Hoy ya practicaste.' : streak.days > 0 ? 'Practicá hoy para seguirla.' : 'Empieza la próxima vez que practiques.'}
              </small>
            </div>
            <div className="stat">
              <strong>{daysPracticed}</strong>
              <span>{daysPracticed === 1 ? 'día practicado' : 'días practicados'}</span>
            </div>
            <div className="stat">
              <strong>{sessions}</strong>
              <span>{sessions === 1 ? 'práctica' : 'prácticas'}</span>
            </div>
            <div className="stat">
              <strong>{pieces.length}</strong>
              <span>{pieces.length === 1 ? 'pieza' : 'piezas'}</span>
            </div>
          </section>

          <section className="home-section" aria-labelledby="cal-title">
            <SectionHead id="cal-title" title="Últimas 12 semanas" lead="Cada cuadrito es un día; más oscuro, más prácticas." />
            <Calendar days={calendar} />
          </section>

          <section className="home-section" aria-labelledby="pieces-title">
            <SectionHead id="pieces-title" title="Tus piezas" lead="Tu mejor resultado en cada una." />
            <ul className="progress-pieces">
              {pieces.map((p) => (
                <PieceRow key={p.key} piece={p} canOpen={canOpen(p.ref)} onOpen={onOpen} />
              ))}
            </ul>
          </section>

          <section className="home-section" aria-labelledby="sessions-title">
            <SectionHead id="sessions-title" title="Últimas prácticas" />
            <ol className="sessions">
              {recent.map((r) => {
                const timing = timingPercent(r)
                return (
                  <li key={`${r.id ?? r.at}`} className="session">
                    <span className="session-score" data-tone={tone(r.percent)}>
                      {r.percent}
                      <small>%</small>
                    </span>
                    <span className="session-body">
                      <strong>{r.title}</strong>
                      <span>
                        {sessionLabel(r)} · {r.whole ? 'pieza entera' : r.first === r.last ? `compás ${r.first}` : `compases ${r.first} a ${r.last}`}
                      </span>
                      <span className="session-detail">
                        {formatSavedDate(r.at)} · {r.correct} bien, {r.wrong} {r.wrong === 1 ? 'equivocada' : 'equivocadas'}
                        {r.mode === 'tempo' && (r.missed ?? 0) > 0 ? `, ${r.missed} ${r.missed === 1 ? 'faltó' : 'faltaron'}` : ''}
                        {timing !== null ? ` · ${timing} % a tiempo` : ''}
                      </span>
                    </span>
                  </li>
                )
              })}
            </ol>
          </section>
        </>
      )}
    </div>
  )
}

function tone(percent: number): 'ok' | 'mid' | 'low' {
  return percent >= 90 ? 'ok' : percent >= 70 ? 'mid' : 'low'
}

function PieceRow({ piece, canOpen, onOpen }: { piece: PieceProgress; canOpen: boolean; onOpen: (ref: PieceRef) => void }) {
  return (
    <li className="progress-piece">
      <span className="progress-cover">
        <Cover title={piece.title} composer={piece.composer} variant="mini" />
      </span>
      <span className="progress-body">
        <strong>{piece.title}</strong>
        <span className="progress-line">
          <span className="meter" role="img" aria-label={`Mejor resultado: ${piece.best} %`}>
            <span style={{ width: `${piece.best}%` }} />
          </span>
          <b>{piece.best} %</b>
        </span>
        <span className="progress-meta">
          {plural(piece.sessions, 'práctica', 'prácticas')} · última {formatDay(piece.last)}
          {piece.bestTiming !== null ? ` · ${piece.bestTiming} % a tiempo` : ''}
        </span>
      </span>
      {canOpen && piece.ref ? (
        <button
          type="button"
          className="icon-btn progress-play"
          onClick={() => onOpen(piece.ref as PieceRef)}
          aria-label={`Practicar ${piece.title}`}
        >
          <PlayIcon />
        </button>
      ) : (
        <span className="progress-gone">No está guardada</span>
      )}
    </li>
  )
}

/** Calendario de 12 semanas: columnas = semanas (de lunes a domingo), como un pentagrama de días. */
function Calendar({ days }: { days: ProgressSummary['calendar'] }) {
  // Que la primera columna empiece en lunes: se rellena con días vacíos antes.
  const first = new Date(days[0]?.at ?? 0)
  const todayKey = days[days.length - 1]?.key
  const pad = (first.getDay() + 6) % 7
  const cells: (ProgressSummary['calendar'][number] | null)[] = [...Array(pad).fill(null), ...days]
  const weeks: (typeof cells)[] = []
  // Y que la última semana tenga sus 7 lugares (los días que faltan, vacíos).
  while (cells.length % 7 !== 0) cells.push(null)
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7))
  const practiced = days.filter((d) => d.sessions > 0).length
  return (
    <figure className="calendar">
      <div
        className="calendar-grid"
        style={{ gridTemplateColumns: `14px repeat(${weeks.length}, minmax(0, 1fr))` }}
        role="img" aria-label={`${plural(practiced, 'día', 'días')} con práctica en las últimas 12 semanas.`}>
        <div className="calendar-days" aria-hidden="true">
          {['', 'L', '', 'M', '', 'V', '', 'D'].map((d, i) => (
            <span key={i}>{d}</span>
          ))}
        </div>
        {weeks.map((w, i) => {
          const firstDay = w.find(Boolean)
          const label = firstDay && new Date(firstDay.at).getDate() <= 7 ? MONTHS[new Date(firstDay.at).getMonth()] : ''
          return (
            <div key={i} className="calendar-week" aria-hidden="true">
              <span className="calendar-month">{label}</span>
              {w.map((d, j) =>
                d ? (
                  <span
                    key={j}
                    className="calendar-cell"
                    data-level={Math.min(d.sessions, 3)}
                    data-today={d.key === todayKey ? '' : undefined}
                    title={`${formatSavedDate(d.at).replace(/,.*$/, '')}: ${d.sessions ? plural(d.sessions, 'práctica', 'prácticas') : 'sin práctica'}`}
                  />
                ) : (
                  <span key={j} className="calendar-cell is-pad" />
                ),
              )}
            </div>
          )
        })}
      </div>
      <figcaption className="calendar-legend" aria-hidden="true">
        Menos
        <span className="calendar-cell" data-level="0" />
        <span className="calendar-cell" data-level="1" />
        <span className="calendar-cell" data-level="2" />
        <span className="calendar-cell" data-level="3" />
        Más
      </figcaption>
    </figure>
  )
}

function EmptyProgress() {
  return (
    <svg className="empty-art" viewBox="0 0 160 110" aria-hidden="true">
      {[0, 1, 2, 3, 4].map((i) => (
        <line key={i} x1="14" x2="146" y1={34 + i * 9} y2={34 + i * 9} className="empty-line" />
      ))}
      {[44, 78, 112].map((x) => (
        <line key={x} x1={x} x2={x} y1="34" y2="70" className="empty-line" />
      ))}
      <ellipse cx="28" cy="61" rx="6" ry="4.4" transform="rotate(-22 28 61)" className="empty-note" />
      <path d="M33.5 60V36" className="empty-note-stem" />
      <path d="M14 92h132" className="empty-stand" />
    </svg>
  )
}
