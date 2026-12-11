import { useEffect, useRef, useState } from 'react'

/*
 * Pieza visual del inicio (D-02): una partitura sobre el atril que "suena" sola. Una línea
 * bermellón la recorre y cada nota se prende al pasar (con una onda) y aprieta su tecla en un
 * teclado chico. En la lectura (`reading`) no hay teclado: una franja de luz recorre el papel y las
 * notas aparecen a su paso, como si se fueran leyendo.
 *
 * Todo es SVG + animaciones CSS (casi todo transform y opacity, baratos para el celular): 0 KB de
 * librerías. Melodía y dibujo propios. Quieta (con una nota prendida) si el sistema pide reducir
 * movimiento, en equipos muy chicos (≤ 2 núcleos o "ahorro de datos") y mientras no se ve.
 */

/** Duración de una vuelta, en segundos (el recorrido ocupa el 80 %; el resto es silencio). */
const LOOP = 6.4
const SWEEP = 0.8

// Pentagrama: líneas cada 10 (Mi4 abajo, en y = 76). Un paso (línea o espacio) = 5.
const LINES = [36, 46, 56, 66, 76]
const STEP_Y: Record<string, number> = { C4: 86, D4: 81, E4: 76, F4: 71, G4: 66, A4: 61, B4: 56, C5: 51 }
const KEY_OF: Record<string, number> = { C4: 0, D4: 1, E4: 2, F4: 3, G4: 4, A4: 5, B4: 6, C5: 7 }

/** Melodía propia: Do Mi Sol Mi | Fa La Sol Do. */
const NOTES = [
  { p: 'C4', x: 80 },
  { p: 'E4', x: 106 },
  { p: 'G4', x: 132 },
  { p: 'E4', x: 158 },
  { p: 'F4', x: 196 },
  { p: 'A4', x: 222 },
  { p: 'G4', x: 248 },
  { p: 'C5', x: 270 },
]
const HEAD_START = 62
const HEAD_END = 292

/** Cuándo pasa la línea por cada nota (segundos desde el arranque de la vuelta). */
const hitTime = (x: number) => ((x - HEAD_START) / (HEAD_END - HEAD_START)) * SWEEP * LOOP

// Teclado: 8 blancas (Do4 a Do5) y 5 negras.
const KB_X = 24
const KB_W = 272
const WHITE_W = KB_W / 8
const BLACKS = [0, 1, 3, 4, 5] // negra a la derecha de estas blancas

/** Nota que queda prendida en la versión quieta. */
const STILL = 2

function useStill(): boolean {
  const [still, setStill] = useState(() => {
    if (typeof window === 'undefined') return true
    const nav = navigator as Navigator & { connection?: { saveData?: boolean } }
    const weak = (nav.hardwareConcurrency ?? 4) <= 2 || nav.connection?.saveData === true
    return weak || window.matchMedia('(prefers-reduced-motion: reduce)').matches
  })
  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)')
    const onChange = () => {
      if (mq.matches) setStill(true)
    }
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])
  return still
}

export default function HeroScore({ reading = false }: { reading?: boolean }) {
  const still = useStill()
  const ref = useRef<SVGSVGElement>(null)
  const [visible, setVisible] = useState(true)

  // Fuera de la pantalla, se pausa (no gasta batería).
  useEffect(() => {
    const el = ref.current
    if (!el || still || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting))
    io.observe(el)
    return () => io.disconnect()
  }, [still])

  const cls = ['hero-score', reading ? 'is-reading' : '', still ? 'is-still' : '', visible ? '' : 'is-paused']
    .filter(Boolean)
    .join(' ')
  const delay = (x: number) => ({ animationDelay: `${(reading ? (x - HEAD_START) / (HEAD_END - HEAD_START) * 0.5 * LOOP : hitTime(x)).toFixed(3)}s` })

  return (
    <svg
      ref={ref}
      className={cls}
      viewBox={reading ? '0 0 320 122' : '0 0 320 212'}
      style={{ ['--hero-loop' as string]: `${LOOP}s` }}
      aria-hidden="true"
      focusable="false"
    >
      {/* Papel sobre el atril, apenas girado. */}
      <g className="hero-sheet">
        <rect className="hero-paper-shadow" x="22" y="12" width="280" height="104" rx="10" />
        <rect className="hero-paper" x="18" y="6" width="284" height="104" rx="10" />
        <g className="hero-staff">
          {LINES.map((y) => (
            <line key={y} x1="34" x2="288" y1={y} y2={y} />
          ))}
          <line x1="34" x2="34" y1="36" y2="76" />
          <line x1="180" x2="180" y1="36" y2="76" />
          <line x1="284" x2="284" y1="36" y2="76" />
          <rect x="286" y="36" width="3" height="40" />
          <text className="hero-time" x="48" y="55">
            4
          </text>
          <text className="hero-time" x="48" y="75">
            4
          </text>
        </g>
        {NOTES.map(({ p, x }, i) => {
          const y = STEP_Y[p]
          const up = y > 56
          return (
            <g key={i} className={`hero-note${i === STILL ? ' is-now' : ''}`}>
              {p === 'C4' && <line className="hero-ledger" x1={x - 9} x2={x + 9} y1={86} y2={86} />}
              <g className="hero-ink" style={reading ? delay(x) : undefined}>
                <ellipse cx={x} cy={y} rx="5.6" ry="4.1" transform={`rotate(-20 ${x} ${y})`} />
                <rect x={up ? x + 4.3 : x - 5.7} y={up ? y - 32 : y + 1} width="1.4" height="31" />
              </g>
              <g className="hero-lit" style={delay(x)}>
                <ellipse cx={x} cy={y} rx="5.6" ry="4.1" transform={`rotate(-20 ${x} ${y})`} />
                <rect x={up ? x + 4.3 : x - 5.7} y={up ? y - 32 : y + 1} width="1.4" height="31" />
              </g>
              {!reading && <circle className="hero-ripple" cx={x} cy={y} r="9" style={delay(x)} />}
            </g>
          )
        })}
        {reading ? (
          <rect className="hero-scan" x={HEAD_START - 12} y="8" width="24" height="100" rx="12" />
        ) : (
          <g className="hero-head">
            <line x1={HEAD_START} x2={HEAD_START} y1="26" y2="96" />
          </g>
        )}
      </g>

      {!reading && (
        <g className="hero-keys">
          {Array.from({ length: 8 }, (_, k) => {
            const hits = NOTES.map((n, i) => ({ ...n, i })).filter((n) => KEY_OF[n.p] === k)
            return (
              <g key={k} className="hero-key">
                <rect className="hero-key-lip" x={KB_X + k * WHITE_W + 0.6} y="186" width={WHITE_W - 1.2} height="8" rx="2" />
                <rect className="hero-key-top" x={KB_X + k * WHITE_W + 0.6} y="132" width={WHITE_W - 1.2} height="58" rx="2.5" />
                {hits.map((n) => (
                  <rect
                    key={n.i}
                    className={`hero-key-lit${n.i === STILL ? ' is-now' : ''}`}
                    x={KB_X + k * WHITE_W + 0.6}
                    y="132"
                    width={WHITE_W - 1.2}
                    height="58"
                    rx="2.5"
                    style={delay(n.x)}
                  />
                ))}
              </g>
            )
          })}
          {BLACKS.map((b) => (
            <rect
              key={b}
              className="hero-key-black"
              x={KB_X + (b + 1) * WHITE_W - 10}
              y="132"
              width="20"
              height="36"
              rx="2.5"
            />
          ))}
          <rect className="hero-key-felt" x={KB_X - 4} y="128" width={KB_W + 8} height="5" rx="2" />
        </g>
      )}
    </svg>
  )
}
