/**
 * Portadas generadas (D-06). Cada pieza tiene una tapa propia, como la de una edición de
 * partituras: un color de fondo, un marco fino, el compositor, el título y un pentagrama con una
 * melodía corta. Todo sale del título y el compositor con un generador con semilla: la misma pieza
 * tiene la misma tapa en todas las secciones y en todas las visitas, sin dibujar la partitura (OSMD
 * pesa) ni guardar imágenes. Lo dibuja `components/Cover.tsx`; esto es lo puro (tests/cover.test.ts).
 */

/** Fondos de las tapas: tonos de tela de encuadernación. Fijos (no cambian con el tema). */
export const COVER_INKS = [
  '#2b3bb0', // azul tinta (el de la marca)
  '#7d2430', // bordó, el paño del piano
  '#1f5a45', // verde botella
  '#7a4e0e', // ocre tostado (D-08: más oscuro, el compositor llega a 4,5:1)
  '#34455a', // pizarra
  '#5a2f5e', // ciruela
  '#1a5763', // petróleo (D-08: ídem)
  '#6b4a2e', // sepia
] as const

/** FNV-1a de 32 bits: rápido y estable entre navegadores. */
export function hashString(text: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return h >>> 0
}

/** Generador con semilla (mulberry32): números entre 0 y 1, siempre los mismos para la misma semilla. */
export function seeded(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * Corta un título en renglones de hasta `max` letras (sin cortar palabras, salvo las que no entran
 * solas), con "…" si sobra texto.
 */
export function wrapTitle(title: string, max: number, lines: number): string[] {
  const words = title.trim().split(/\s+/).filter(Boolean)
  const out: string[] = []
  let line = ''
  let i = 0
  for (; i < words.length; i++) {
    const w = words[i].length > max ? `${words[i].slice(0, max - 1)}…` : words[i]
    const next = line ? `${line} ${w}` : w
    if (next.length <= max) {
      line = next
      continue
    }
    out.push(line)
    line = w
    if (out.length === lines) break
  }
  if (out.length < lines && line) {
    out.push(line)
    i = words.length
  }
  if (i < words.length && out.length > 0) {
    const last = out[out.length - 1]
    out[out.length - 1] = `${last.length >= max ? last.slice(0, max - 1) : last}…`
  }
  return out
}

/** Lo que dibuja la tapa. Posiciones de las notas en "pasos" del pentagrama (0 = primera línea de abajo). */
export type CoverSpec = {
  ink: string
  /** Notas de la melodía: paso en el pentagrama (−2 a 10). */
  steps: number[]
  /** Cuál de las notas va en bermellón. */
  accent: number
  /** Inclinación del marco (un toque de mano, en grados). */
  tilt: number
  /** Letra grande para las miniaturas. */
  initial: string
}

/** El texto de la tapa sin "(versión fácil 2)" (la versión fácil usa la tapa de su original). */
export function coverTitle(title: string): string {
  return title.replace(/\s*\(versión fácil \d\)\s*$/i, '').trim()
}

export function coverSpec(title: string, composer: string): CoverSpec {
  const base = coverTitle(title) || 'Partitura'
  const seed = hashString(`${base.toLowerCase()}|${composer.trim().toLowerCase()}`)
  const rnd = seeded(seed)
  const ink = COVER_INKS[seed % COVER_INKS.length]
  // Una melodía con forma: paseo al azar con pasos chicos (como una melodía de verdad) y algún salto.
  const steps: number[] = []
  let s = 2 + Math.floor(rnd() * 5)
  for (let i = 0; i < 7; i++) {
    steps.push(s)
    const r = rnd()
    const move = r < 0.15 ? 0 : r < 0.75 ? (rnd() < 0.5 ? -1 : 1) : rnd() < 0.5 ? -3 : 3
    s = Math.min(9, Math.max(-1, s + move))
  }
  const letter = base.replace(/^[^\p{L}\p{N}]+/u, '').charAt(0).toUpperCase() || '♪'
  return {
    ink,
    steps,
    accent: 2 + Math.floor(rnd() * 4),
    tilt: Math.round((rnd() - 0.5) * 40) / 10,
    initial: letter,
  }
}
