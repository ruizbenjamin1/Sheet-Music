/**
 * Cuentas del teclado animado (E3-02): qué teclas mostrar y dónde va cada una.
 * Sin React ni DOM: se prueba con `node --test` (tests/keyboard.test.ts).
 */

/** Teclas del piano de 88: La0 (21) a Do8 (108). */
export const LOWEST_KEY = 21
export const HIGHEST_KEY = 108

/** Clases de altura de las teclas negras (0 = do). */
const BLACK = new Set([1, 3, 6, 8, 10])

export function isBlack(midi: number): boolean {
  return BLACK.has(((midi % 12) + 12) % 12)
}

export type KeyRange = { low: number; high: number }

export type RangeOptions = {
  /** Teclas blancas de aire a cada lado de la nota más grave y la más aguda. */
  air?: number
  /** Teclas blancas mínimas a mostrar (una pieza de pocas notas no queda con un teclado de juguete). */
  minWhite?: number
}

/** Rango si la pieza no tiene notas: Do3 a Do6. */
const DEFAULT_RANGE: KeyRange = { low: 48, high: 84 }

/**
 * Las teclas a mostrar para una pieza: de la nota más grave a la más aguda, con `air` teclas
 * blancas de más a cada lado, al menos `minWhite` blancas (agregando parejo a los dos lados) y
 * dentro del piano de 88. Empieza y termina siempre en tecla blanca.
 */
export function keyboardRange(midis: Iterable<number>, { air = 2, minWhite = 15 }: RangeOptions = {}): KeyRange {
  let lo = Infinity
  let hi = -Infinity
  for (const m of midis) {
    if (!Number.isFinite(m)) continue
    lo = Math.min(lo, m)
    hi = Math.max(hi, m)
  }
  if (!Number.isFinite(lo)) return { ...DEFAULT_RANGE }
  lo = Math.max(LOWEST_KEY, Math.min(HIGHEST_KEY, Math.round(lo)))
  hi = Math.max(LOWEST_KEY, Math.min(HIGHEST_KEY, Math.round(hi)))

  // Arrancar en blanca: una negra en el borde queda con su blanca de abajo (o de arriba).
  let low = isBlack(lo) ? lo - 1 : lo
  let high = isBlack(hi) ? hi + 1 : hi
  for (let i = 0; i < air; i++) {
    if (low > LOWEST_KEY) low = prevWhite(low)
    if (high < HIGHEST_KEY) high = nextWhite(high)
  }
  // Ensanchar parejo hasta el mínimo de blancas (primero abajo, después arriba).
  let grow = 0
  while (whiteCount(low, high) < minWhite && (low > LOWEST_KEY || high < HIGHEST_KEY)) {
    if ((grow++ % 2 === 0 || high >= HIGHEST_KEY) && low > LOWEST_KEY) low = prevWhite(low)
    else if (high < HIGHEST_KEY) high = nextWhite(high)
  }
  return { low, high }
}

function prevWhite(midi: number): number {
  let m = midi - 1
  while (isBlack(m)) m--
  return Math.max(LOWEST_KEY, m)
}

function nextWhite(midi: number): number {
  let m = midi + 1
  while (isBlack(m)) m++
  return Math.min(HIGHEST_KEY, m)
}

/** Cuántas teclas blancas hay de `low` a `high` (las dos incluidas). */
export function whiteCount(low: number, high: number): number {
  let n = 0
  for (let m = low; m <= high; m++) if (!isBlack(m)) n++
  return n
}

/** Ancho de una tecla negra, en anchos de tecla blanca. */
export const BLACK_WIDTH = 0.6

export type KeyBox = {
  midi: number
  black: boolean
  /** Borde izquierdo, en anchos de tecla blanca desde el borde izquierdo del teclado. */
  x: number
  /** Ancho, en anchos de tecla blanca. */
  width: number
}

/**
 * Dónde va cada tecla. Las blancas una al lado de la otra; cada negra centrada sobre la unión
 * de las dos blancas que la rodean. Primero todas las blancas y después las negras (las negras
 * se dibujan encima).
 */
export function keyLayout({ low, high }: KeyRange): KeyBox[] {
  const whites: KeyBox[] = []
  const blacks: KeyBox[] = []
  let white = 0
  for (let m = low; m <= high; m++) {
    if (isBlack(m)) blacks.push({ midi: m, black: true, x: white - BLACK_WIDTH / 2, width: BLACK_WIDTH })
    else whites.push({ midi: m, black: false, x: white++, width: 1 })
  }
  return [...whites, ...blacks]
}

/** Límites del ancho de una tecla blanca, en px. */
export const MIN_WHITE_PX = 28
export const MAX_WHITE_PX = 46

/**
 * Ancho de cada tecla blanca para que el teclado ocupe `available` px. Nunca menos de
 * `MIN_WHITE_PX` (más angosto no se ve ni se puede seguir con el ojo: en ese caso hay scroll)
 * ni más de `MAX_WHITE_PX` (en la compu no hace falta un teclado gigante).
 */
export function whiteKeyWidth(available: number, whites: number): number {
  if (whites <= 0 || !(available > 0)) return MIN_WHITE_PX
  return Math.min(MAX_WHITE_PX, Math.max(MIN_WHITE_PX, Math.floor((available / whites) * 10) / 10))
}

/**
 * Cuánto mover el scroll del teclado para que se vean las teclas de `left` a `right` (px desde el
 * borde del teclado). Si ya se ven, no se mueve; si no, se centran (sin pasarse de los bordes).
 * Devuelve el nuevo `scrollLeft`.
 */
export function followScroll(left: number, right: number, scrollLeft: number, viewWidth: number, total: number): number {
  const margin = 8
  if (left >= scrollLeft + margin && right <= scrollLeft + viewWidth - margin) return scrollLeft
  const max = Math.max(0, total - viewWidth)
  const target = (left + right) / 2 - viewWidth / 2
  return Math.round(Math.min(max, Math.max(0, target)))
}
