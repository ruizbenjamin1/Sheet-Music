import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent } from 'react'
import { useActiveKeys, type Hand } from '../lib/activeKeys'
import {
  followScroll,
  keyboardRange,
  keyLayout,
  MIN_WHITE_PX,
  PLAY_MIN_WHITE_PX,
  PointerKeys,
  whiteCount,
  whiteKeyWidth,
  type RangeOptions,
} from '../lib/keyboard'
import { noteName, pieceSpellings, spellMidi, type NameStyle, type WrittenNote } from '../lib/noteNames'
import type { ExpectedNote, PressedKey } from '../lib/practice'

/** Lo que muestra el teclado mientras se practica (E4-03). */
export type KeyboardPractice = {
  /** Próximas teclas a tocar, con su mano (marca con borde y punto, no relleno). */
  expected: readonly ExpectedNote[]
  /** Teclas apretadas: verde si estuvo bien, rojo si no. */
  pressed: readonly PressedKey[]
  /** La última equivocada: con cada una nueva (`seq`) la tecla roja vuelve a animarse. */
  lastWrong: { midi: number; seq: number } | null
}

type Props = {
  /** Notas de la pieza: su rango (con aire a los costados) y cómo escribe cada altura (Fa♯ o Sol♭). */
  notes: readonly WrittenNote[]
  /** Armadura del principio (`<fifths>`), para nombrar negras que la pieza no usa. */
  fifths?: number
  /** Do Re Mi o C D E (E3-03). */
  nameStyle: NameStyle
  /** Alturas que dan el rango, en lugar de las de `notes` (práctica: las de la mano elegida). */
  rangeMidis?: readonly number[]
  rangeOptions?: RangeOptions
  practice?: KeyboardPractice
  /**
   * Teclado tocable con el dedo o el mouse (E4-03): se llama al apoyar y al levantar (también al
   * deslizar a otra tecla, salir del teclado o un toque cancelado). Sin estos, es solo un dibujo.
   */
  onKeyDown?: (midi: number) => void
  onKeyUp?: (midi: number) => void
  /** Mostrar el dedo (1–5) en las teclas que suenan y en las próximas, si la nota lo tiene (E5-05). */
  fingers?: boolean
}

const REDUCED_MOTION = '(prefers-reduced-motion: reduce)'
const NO_KEYS: readonly never[] = []

/**
 * Teclado animado (E3-02): las teclas que suenan se iluminan, azul la mano derecha y naranja la
 * izquierda (si suena en las dos, mitad y mitad). Muestra solo el rango de la pieza; si no entra
 * con teclas de un ancho usable, se puede deslizar y sigue solo a las notas que suenan.
 *
 * Practicando (E4-03) muestra además las próximas teclas (borde y punto del color de la mano) y
 * las apretadas (verde bien, rojo mal), y con `onKeyDown` / `onKeyUp` se toca con el dedo.
 */
export default function Keyboard({
  notes,
  fifths = 0,
  nameStyle,
  rangeMidis,
  rangeOptions,
  practice,
  onKeyDown,
  onKeyUp,
  fingers = false,
}: Props) {
  const keys = useActiveKeys()
  const playable = onKeyDown !== undefined
  const range = useMemo(
    () => keyboardRange(rangeMidis ?? notes.flatMap((n) => (n.midi === null ? [] : [n.midi])), rangeOptions),
    [notes, rangeMidis, rangeOptions],
  )
  const spellings = useMemo(() => pieceSpellings(notes), [notes])
  const layout = useMemo(() => keyLayout(range), [range])
  const whites = whiteCount(range.low, range.high)

  const scrollRef = useRef<HTMLDivElement>(null)
  const [available, setAvailable] = useState(0)
  // Tocable: se achican un poco antes que esconder teclas (no se pueden deslizar con el dedo).
  const width = whiteKeyWidth(available, whites, playable ? PLAY_MIN_WHITE_PX : MIN_WHITE_PX)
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

  const expected = practice?.expected ?? NO_KEYS
  const pressed = practice?.pressed ?? NO_KEYS
  const next = useMemo(() => {
    const map = new Map<number, Set<Hand>>()
    for (const n of expected) map.set(n.midi, (map.get(n.midi) ?? new Set<Hand>()).add(n.hand))
    return map
  }, [expected])
  const down = useMemo(() => new Map(pressed.map((p) => [p.midi, p.ok])), [pressed])
  // Dedo de cada tecla: el de la próxima a tocar (practicando) o el de la que suena (E5-05).
  const fingerOf = useMemo(() => {
    const map = new Map<number, { finger: number; hand: Hand }>()
    if (!fingers) return map
    for (const k of keys) if (k.finger !== undefined) map.set(k.midi, { finger: k.finger, hand: k.hand })
    for (const n of expected) if (n.finger !== undefined) map.set(n.midi, { finger: n.finger, hand: n.hand })
    return map
  }, [fingers, keys, expected])

  // Seguir a las notas cuando el teclado no entra entero: practicando, a las próximas a tocar;
  // si no, a las que suenan.
  useEffect(() => {
    const el = scrollRef.current
    if (!el || total <= el.clientWidth) return
    const follow = expected.length > 0 ? expected : keys
    if (follow.length === 0) return
    const span = (midis: Set<number>) => {
      const boxes = layout.filter((b) => midis.has(b.midi))
      return boxes.length === 0
        ? null
        : [Math.min(...boxes.map((b) => b.x)) * width, Math.max(...boxes.map((b) => b.x + b.width)) * width]
    }
    let range = span(new Set(follow.map((k) => k.midi)))
    if (!range) return
    // Si todo no entra (las dos manos lejos), se sigue la mano derecha (casi siempre la melodía).
    if (range[1] - range[0] > el.clientWidth - 16) {
      range = span(new Set(follow.filter((k) => k.hand === 'right').map((k) => k.midi))) ?? range
    }
    const [left, right] = range
    const target = followScroll(left, right, el.scrollLeft, el.clientWidth, total)
    if (target === el.scrollLeft) return
    const smooth = !window.matchMedia(REDUCED_MOTION).matches
    el.scrollTo({ left: target, behavior: smooth ? 'smooth' : 'auto' })
  }, [keys, expected, layout, width, total])

  // Dedos y mouse sobre las teclas (cada puntero aprieta una tecla).
  const callbacks = useRef({ onKeyDown, onKeyUp })
  useEffect(() => {
    callbacks.current = { onKeyDown, onKeyUp }
  })
  const pointersRef = useRef<PointerKeys | null>(null)
  function pointers(): PointerKeys {
    pointersRef.current ??= new PointerKeys(
      (midi) => callbacks.current.onKeyDown?.(midi),
      (midi) => callbacks.current.onKeyUp?.(midi),
    )
    return pointersRef.current
  }
  // Al desmontar (salir de practicar, cambiar de entrada), soltar lo que quedó apretado.
  // eslint-disable-next-line react-hooks/exhaustive-deps -- no es un nodo: se quiere el de ahora
  useEffect(() => () => pointersRef.current?.releaseAll(), [])

  function keyAt(target: EventTarget | null): number | null {
    const el = target instanceof Element ? target.closest('[data-midi]') : null
    return el ? Number(el.getAttribute('data-midi')) : null
  }

  function handlePointerDown(e: PointerEvent<HTMLDivElement>) {
    const midi = keyAt(e.target)
    if (midi === null || (e.pointerType === 'mouse' && e.button !== 0)) return
    // Sin seleccionar texto ni hacer foco; con el dedo, que deslizar pase por las otras teclas
    // (si no, el toque queda "capturado" en la primera y no se entera de que salió).
    e.preventDefault()
    const el = e.target as Element
    if (el.hasPointerCapture?.(e.pointerId)) el.releasePointerCapture(e.pointerId)
    pointers().down(e.pointerId, midi)
  }

  function handlePointerOver(e: PointerEvent<HTMLDivElement>) {
    const p = pointers()
    if (p.isDown(e.pointerId)) p.move(e.pointerId, keyAt(e.target))
  }

  function handlePointerEnd(e: PointerEvent<HTMLDivElement>) {
    pointers().up(e.pointerId)
  }

  const label = playable
    ? 'Teclado del piano para tocar con el dedo o el mouse: las próximas teclas tienen borde y punto (azul la mano derecha, naranja la izquierda); lo que apretás se pone verde si está bien y rojo si no'
    : practice
      ? 'Teclado del piano: las próximas teclas tienen borde y punto (azul la mano derecha, naranja la izquierda); lo que apretás se pone verde si está bien y rojo si no'
      : 'Teclado del piano: se iluminan las teclas que suenan (azul la mano derecha, naranja la izquierda)'

  return (
    <div className={`kb${playable ? ' is-playable' : ''}`}>
      <div className="kb-scroll" ref={scrollRef}>
        <div
          className="kb-keys"
          style={{ width: `${total}px` }}
          role={playable ? 'group' : 'img'}
          aria-label={label}
          onPointerDown={playable ? handlePointerDown : undefined}
          onPointerOver={playable ? handlePointerOver : undefined}
          onPointerUp={playable ? handlePointerEnd : undefined}
          onPointerCancel={playable ? handlePointerEnd : undefined}
          onPointerLeave={playable ? handlePointerEnd : undefined}
          onContextMenu={playable ? (e) => e.preventDefault() : undefined}
        >
          {layout.map((box) => {
            const hands = lit.get(box.midi)
            const nextHands = next.get(box.midi)
            const ok = down.get(box.midi)
            const style: CSSProperties = { left: `${box.x * width}px`, width: `${box.width * width}px` }
            // Nombre en las que suenan, las apretadas y las próximas (como lo escribe la pieza: Fa♯
            // o Sol♭); los Do siempre, con la octava, como referencia (E3-03).
            const on = hands !== undefined || nextHands !== undefined || ok !== undefined
            let name: string | null = null
            if (on) {
              const sp = spellMidi(box.midi, spellings, fifths)
              name = noteName(sp, nameStyle, sp.step === 'C' && sp.alter === 0 ? sp.octave : undefined)
            } else if (box.midi % 12 === 0) {
              name = noteName({ step: 'C', alter: 0 }, nameStyle, box.midi / 12 - 1)
            }
            const finger = fingerOf.get(box.midi)
            const wrongKey =
              ok === false && practice?.lastWrong?.midi === box.midi ? `w${practice.lastWrong.seq}` : 'p'
            return (
              <div
                key={box.midi}
                className={`kb-key ${box.black ? 'is-black' : 'is-white'}`}
                style={style}
                data-midi={playable ? box.midi : undefined}
              >
                {hands && <LitLayers right={hands.right} left={hands.left} />}
                {ok !== undefined && <span key={wrongKey} className={`kb-press ${ok ? 'is-ok' : 'is-bad'}`} />}
                {nextHands && <NextMarks hands={nextHands} dot={!finger} />}
                {finger && (
                  <span className={`kb-finger is-${finger.hand}`} aria-hidden="true">
                    {finger.finger}
                  </span>
                )}
                {name && <span className={`kb-name${on ? ' is-on' : ''}`}>{name}</span>}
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

/**
 * Marca de "próxima tecla": borde y punto del color de la mano (las dos manos: mitad y mitad). Con
 * dedo, el número va en lugar del punto (`dot` en `false`).
 */
function NextMarks({ hands, dot = true }: { hands: Set<Hand>; dot?: boolean }) {
  const both = hands.size > 1
  const extra = `${both ? ' half' : ''}${dot ? '' : ' no-dot'}`
  return (
    <>
      {hands.has('left') && <span className={`kb-next is-left${extra}`} />}
      {hands.has('right') && <span className={`kb-next is-right${extra}`} />}
    </>
  )
}
