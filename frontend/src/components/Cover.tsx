import { memo } from 'react'
import { coverSpec, coverTitle, wrapTitle } from '../lib/cover'
import { composerShort } from '../lib/shelf'

type Props = {
  title: string
  composer: string
  /** `mini`: sin textos, con la inicial grande (para miniaturas de menos de ~80 px). */
  variant?: 'full' | 'mini'
  className?: string
}

/** Arriba de la línea de abajo del pentagrama, cada paso es media distancia entre líneas. */
const STAFF_BOTTOM = 130
const STEP = 2.6
const NOTE_X = [30, 41, 52, 63, 74, 85, 96]

/**
 * Tapa generada de una pieza (D-06): como una edición de partituras, con el color, el compositor,
 * el título y una melodía corta propios de esa pieza (ver `lib/cover.ts`). SVG liviano, sin OSMD.
 * Decorativa: el título va en texto al lado.
 */
function Cover({ title, composer, variant = 'full', className = '' }: Props) {
  const spec = coverSpec(title, composer)
  const mini = variant === 'mini'
  const lines = mini ? [] : wrapTitle(coverTitle(title) || 'Partitura sin título', 11, 3)
  const who = composer ? composerShort(composer).toUpperCase() : ''
  const y = (step: number) => STAFF_BOTTOM - step * STEP
  return (
    <svg
      className={`cover ${mini ? 'cover-mini' : ''} ${className}`.trim()}
      viewBox="0 0 120 160"
      aria-hidden="true"
      focusable="false"
      style={{ background: spec.ink }}
    >
      <defs>
        <linearGradient id="cover-sheen" x1="0" y1="0" x2="0.4" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity="0.14" />
          <stop offset="0.55" stopColor="#fff" stopOpacity="0" />
          <stop offset="1" stopColor="#000" stopOpacity="0.22" />
        </linearGradient>
      </defs>
      <rect width="120" height="160" fill={spec.ink} />
      <rect width="120" height="160" fill="url(#cover-sheen)" />
      {/* Marco fino, como el de una tapa impresa. */}
      <rect x="8" y="8" width="104" height="144" rx="2" fill="none" stroke="#f6f1e7" strokeOpacity="0.32" strokeWidth="0.8" />
      {mini ? (
        <text className="cover-initial" x="60" y="80" textAnchor="middle" fill="#f6f1e7">
          {spec.initial}
        </text>
      ) : (
        <>
          {who && (
            <text className="cover-composer" x="16" y="27" fill="#f6f1e7" fillOpacity="0.78">
              {who.length > 16 ? `${who.slice(0, 15)}…` : who}
            </text>
          )}
          <text className="cover-title" x="16" y={who ? 48 : 36} fill="#f6f1e7">
            {lines.map((line, i) => (
              <tspan key={i} x="16" dy={i === 0 ? 0 : 16}>
                {line}
              </tspan>
            ))}
          </text>
        </>
      )}
      <g transform={`rotate(${spec.tilt} 60 ${STAFF_BOTTOM - 10})`}>
        {[0, 1, 2, 3, 4].map((i) => (
          <line
            key={i}
            x1="16"
            x2="104"
            y1={STAFF_BOTTOM - i * STEP * 2}
            y2={STAFF_BOTTOM - i * STEP * 2}
            stroke="#f6f1e7"
            strokeOpacity="0.45"
            strokeWidth="0.7"
          />
        ))}
        <line x1="104" x2="104" y1={STAFF_BOTTOM - 8 * STEP} y2={STAFF_BOTTOM} stroke="#f6f1e7" strokeOpacity="0.6" strokeWidth="1.4" />
        {spec.steps.map((step, i) => {
          const x = NOTE_X[i]
          const cy = y(step)
          const up = step < 4
          const color = i === spec.accent ? '#ff6a45' : '#f6f1e7'
          return (
            <g key={i}>
              <ellipse cx={x} cy={cy} rx="3.3" ry="2.4" transform={`rotate(-22 ${x} ${cy})`} fill={color} />
              <line
                x1={up ? x + 3 : x - 3}
                x2={up ? x + 3 : x - 3}
                y1={cy + (up ? -0.6 : 0.6)}
                y2={cy + (up ? -15 : 15)}
                stroke={color}
                strokeWidth="1"
              />
            </g>
          )
        })}
      </g>
    </svg>
  )
}

export default memo(Cover)
