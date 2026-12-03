import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { useActiveKeys, type Hand } from '../lib/activeKeys'
import { followScroll, keyboardRange, keyLayout, whiteCount, whiteKeyWidth } from '../lib/keyboard'
import { noteName, pieceSpellings, spellMidi, type NameStyle, type WrittenNote } from '../lib/noteNames'

type Props = {
  /** Notas de la pieza: su rango (con aire a los costados) y cómo escribe cada altura (Fa♯ o Sol♭). */
  notes: readonly WrittenNote[]
  /** Armadura del principio (`<fifths>`), para nombrar negras que la pieza no usa. */
  fifths?: number
  /** Do Re Mi o C D E (E3-03). */
  nameStyle: NameStyle
}

const REDUCED_MOTION = '(prefers-reduced-motion: reduce)'

/**
 * Teclado animado (E3-02): las teclas que suenan se iluminan, azul la mano derecha y naranja la
 * izquierda (si suena en las dos, mitad y mitad). Muestra solo el rango de la pieza; si no entra
 * con teclas de un ancho usable, se puede deslizar y sigue solo a las notas que suenan.
 */
export default function Keyboard({ notes, fifths = 0, nameStyle }: Props) {
  const keys = useActiveKeys()
  const range = useMemo(() => keyboardRange(notes.flatMap((n) => (n.midi === null ? [] : [n.midi]))), [notes])
  const spellings = useMemo(() => pieceSpellings(notes), [notes])
  const layout = useMemo(() => keyLayout(range), [range])
  const whites = whiteCount(range.low, range.high)

  const scrollRef = useRef<HTMLDivElement>(null)
  const [available, setAvailable] = useState(0)
  const width = whiteKeyWidth(available, whites)
  const total = width * whites

  // Ancho disponible (girar el celular, achicar la ventana).
  useLayoutEffect(() => {
    const el = scrollRef.current
    if (!el) return
    setAvailable(el.clientWidth)
    const observer = new ResizeObserver(() => setAvailable(el.clientWidth))
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  // Si no entra: al aparecer (o cambiar de tamaño), centrado.
  useLayoutEffect(() => {
    const el = scrollRef.current
    if (!el || total <= el.clientWidth) return
    el.scrollLeft = (total - el.clientWidth) / 2
  }, [total])

  // Teclas prendidas por altura: el ataque de cada mano.
  const lit = useMemo(() => {
    const map = new Map<number, Partial<Record<Hand, number>>>()
    for (const k of keys) {
      const entry = map.get(k.midi) ?? {}
      entry[k.hand] = k.attack
      map.set(k.midi, entry)
    }
    return map
  }, [keys])

  // Seguir a las notas que suenan cuando el teclado no entra entero.
  useEffect(() => {
    const el = scrollRef.current
    if (!el || keys.length === 0 || total <= el.clientWidth) return
    const span = (midis: Set<number>) => {
      const boxes = layout.filter((b) => midis.has(b.midi))
      return boxes.length === 0
        ? null
        : [Math.min(...boxes.map((b) => b.x)) * width, Math.max(...boxes.map((b) => b.x + b.width)) * width]
    }
    let range = span(new Set(lit.keys()))
    if (!range) return
    // Si todo lo que suena no entra (las dos manos lejos), se sigue la mano derecha (casi siempre
    // la melodía).
    if (range[1] - range[0] > el.clientWidth - 16) {
      range = span(new Set(keys.filter((k) => k.hand === 'right').map((k) => k.midi))) ?? range
    }
    const [left, right] = range
    const next = followScroll(left, right, el.scrollLeft, el.clientWidth, total)
    if (next === el.scrollLeft) return
    const smooth = !window.matchMedia(REDUCED_MOTION).matches
    el.scrollTo({ left: next, behavior: smooth ? 'smooth' : 'auto' })
  }, [keys, layout, lit, width, total])

  return (
    <div className="kb">
      <div className="kb-scroll" ref={scrollRef}>
        <div
          className="kb-keys"
          style={{ width: `${total}px` }}
          role="img"
          aria-label="Teclado del piano: se iluminan las teclas que suenan (azul la mano derecha, naranja la izquierda)"
        >
          {layout.map((box) => {
            const hands = lit.get(box.midi)
            const style: CSSProperties = { left: `${box.x * width}px`, width: `${box.width * width}px` }
            // Nombre en las que suenan (como lo escribe la pieza: Fa♯ o Sol♭); los Do siempre, con la
            // octava, como referencia (E3-03).
            let name: string | null = null
            if (hands) {
              const sp = spellMidi(box.midi, spellings, fifths)
              name = noteName(sp, nameStyle, sp.step === 'C' && sp.alter === 0 ? sp.octave : undefined)
            } else if (box.midi % 12 === 0) {
              name = noteName({ step: 'C', alter: 0 }, nameStyle, box.midi / 12 - 1)
            }
            return (
              <div key={box.midi} className={`kb-key ${box.black ? 'is-black' : 'is-white'}`} style={style}>
                {hands && <LitLayers right={hands.right} left={hands.left} />}
                {name && <span className={`kb-name${hands ? ' is-on' : ''}`}>{name}</span>}
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}

/**
 * La parte iluminada de una tecla. Cada capa se vuelve a montar con cada ataque (`key`), así la
 * animación arranca de nuevo y una nota repetida se ve como dos toques.
 */
function LitLayers({ right, left }: { right?: number; left?: number }) {
  const both = right !== undefined && left !== undefined
  return (
    <>
      {left !== undefined && <span key={`l${left}`} className={`kb-lit is-left${both ? ' half' : ''}`} />}
      {right !== undefined && <span key={`r${right}`} className={`kb-lit is-right${both ? ' half' : ''}`} />}
    </>
  )
}

/** Leyenda corta de los colores (para no depender solo del color). */
export function KeyLegend() {
  return (
    <p className="kb-legend">
      <span className="kb-swatch is-right" aria-hidden="true" />
      Derecha
      <span className="kb-swatch is-left" aria-hidden="true" />
      Izquierda
    </p>
  )
}
