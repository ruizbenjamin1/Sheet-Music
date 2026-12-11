/**
 * Lógica pura de las secciones (D-06): "Mis partituras" (agrupar versiones fáciles, ordenar,
 * buscar), "Seguí donde dejaste" (las últimas abiertas) y las colecciones de Descubrir.
 * Sin DOM; se prueba en tests/shelf.test.ts.
 */
import type { CatalogLevel, CatalogPiece } from './catalog.ts'
import type { PieceRef } from './progress.ts'

/** Minúsculas y sin tildes, para buscar sin importar cómo se escribió (como el backend). */
export function fold(text: string): string {
  return text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
}

// ---------- Mis partituras ----------

/** Lo mínimo de una partitura guardada para la lista. */
export type ShelfItem = {
  id: string
  title: string
  composer: string
  updatedAt: number
  originalId?: string
  easyLevel?: number
  easyTranspose?: boolean
}

export type ShelfGroup<T extends ShelfItem> = {
  item: T
  /** Sus versiones fáciles guardadas, por nivel. */
  versions: T[]
}

export type ShelfSort = 'recientes' | 'titulo'

/**
 * Agrupa cada versión fácil bajo su original. Si la original ya no está (se borró), la versión
 * queda sola, como una partitura más. El grupo cuenta como modificado cuando cambió cualquiera.
 */
export function groupShelf<T extends ShelfItem>(list: readonly T[], sort: ShelfSort = 'recientes'): ShelfGroup<T>[] {
  const ids = new Set(list.map((s) => s.id))
  const groups = new Map<string, ShelfGroup<T>>()
  for (const s of list) {
    if (s.originalId && ids.has(s.originalId)) continue
    groups.set(s.id, { item: s, versions: [] })
  }
  for (const s of list) {
    if (!s.originalId || !ids.has(s.originalId)) continue
    groups.get(s.originalId)?.versions.push(s)
  }
  const out = [...groups.values()]
  for (const g of out) g.versions.sort((a, b) => (a.easyLevel ?? 0) - (b.easyLevel ?? 0) || a.updatedAt - b.updatedAt)
  const touched = (g: ShelfGroup<T>) => Math.max(g.item.updatedAt, ...g.versions.map((v) => v.updatedAt))
  if (sort === 'titulo') {
    const collator = new Intl.Collator('es', { sensitivity: 'base', numeric: true })
    out.sort((a, b) => collator.compare(a.item.title, b.item.title) || touched(b) - touched(a))
  } else {
    out.sort((a, b) => touched(b) - touched(a))
  }
  return out
}

/** Los grupos cuyo título o compositor (o el de una versión) tiene todas las palabras buscadas. */
export function filterShelf<T extends ShelfItem>(groups: readonly ShelfGroup<T>[], query: string): ShelfGroup<T>[] {
  const words = fold(query).split(/\s+/).filter(Boolean)
  if (words.length === 0) return [...groups]
  return groups.filter((g) => {
    const text = fold([g.item.title, g.item.composer].join(' '))
    return words.every((w) => text.includes(w))
  })
}

// ---------- Últimas abiertas ----------

/** Una partitura abierta hace poco (para "Seguí donde dejaste"). */
export type RecentEntry = {
  /** `scoreKey` del original: la misma pieza aunque se corrija o se guarde con otro id. */
  key: string
  ref: PieceRef
  title: string
  composer: string
  at: number
}

export const MAX_RECENTS = 8

/** Lee la lista guardada (JSON); lo mal formado se descarta. */
export function parseRecents(raw: string | null): RecentEntry[] {
  if (!raw) return []
  let data: unknown
  try {
    data = JSON.parse(raw)
  } catch {
    return []
  }
  if (!Array.isArray(data)) return []
  return data
    .filter(
      (r): r is RecentEntry =>
        !!r &&
        typeof r.key === 'string' &&
        typeof r.title === 'string' &&
        typeof r.at === 'number' &&
        isRef(r.ref),
    )
    .map((r) => ({ ...r, composer: typeof r.composer === 'string' ? r.composer : '' }))
    .slice(0, MAX_RECENTS)
}

function isRef(ref: unknown): ref is PieceRef {
  const r = ref as { kind?: unknown; id?: unknown } | null
  if (!r) return false
  if (r.kind === 'sample') return true
  return (r.kind === 'saved' || r.kind === 'catalog') && typeof r.id === 'string' && r.id.length > 0
}

/** Pone `entry` primera (reemplaza la de la misma pieza) y deja `MAX_RECENTS`. */
export function withRecent(list: readonly RecentEntry[], entry: RecentEntry): RecentEntry[] {
  return [entry, ...list.filter((r) => r.key !== entry.key)].slice(0, MAX_RECENTS)
}

/** Saca las que apuntan a una partitura guardada que ya no está. */
export function liveRecents(list: readonly RecentEntry[], savedIds: ReadonlySet<string>): RecentEntry[] {
  return list.filter((r) => r.ref.kind !== 'saved' || savedIds.has(r.ref.id))
}

// ---------- Descubrir ----------

/** Hasta cuántos compases cuenta como "pieza corta". */
export const SHORT_MEASURES = 26

export type Collection = {
  id: string
  title: string
  lead: string
  pieces: CatalogPiece[]
}

/** Nombre corto para mostrar: "Johann Sebastian Bach" → "Bach"; "Anónimo (Cuaderno…)" → "Anónimo". */
export function composerShort(composer: string): string {
  const clean = composer.replace(/\s*\(.*\)\s*$/, '').trim()
  const parts = clean.split(/\s+/)
  return parts[parts.length - 1] || clean
}

/** Compositores con al menos `min` piezas, el que más tiene primero (a igualdad, por apellido). */
export function composersOf(pieces: readonly CatalogPiece[], min = 2): { name: string; short: string; count: number }[] {
  const counts = new Map<string, number>()
  for (const p of pieces) if (p.composer) counts.set(p.composer, (counts.get(p.composer) ?? 0) + 1)
  const collator = new Intl.Collator('es', { sensitivity: 'base' })
  return [...counts]
    .filter(([, count]) => count >= min)
    .map(([name, count]) => ({ name, short: composerShort(name), count }))
    .sort((a, b) => b.count - a.count || collator.compare(a.short, b.short))
}

/** Las colecciones de Descubrir, armadas con los datos del catálogo (nada a mano). Sin las vacías. */
export function collections(pieces: readonly CatalogPiece[]): Collection[] {
  const byScore = [...pieces].sort((a, b) => a.difficulty.score - b.difficulty.score || a.measures - b.measures)
  const list: Collection[] = [
    {
      id: 'empezar',
      title: 'Para empezar',
      lead: 'Las más fáciles del catálogo.',
      pieces: byScore.filter((p) => p.difficulty.level === 'fácil'),
    },
    {
      id: 'cortas',
      title: 'Piezas cortas',
      lead: `De ${SHORT_MEASURES} compases o menos.`,
      pieces: byScore.filter((p) => p.measures > 0 && p.measures <= SHORT_MEASURES),
    },
    {
      id: 'paso',
      title: 'Un paso más',
      lead: 'Nivel intermedio.',
      pieces: byScore.filter((p) => p.difficulty.level === 'intermedia'),
    },
    {
      id: 'desafios',
      title: 'Desafíos',
      lead: 'Las más difíciles.',
      pieces: byScore.filter((p) => p.difficulty.level === 'difícil').reverse(),
    },
  ]
  return list.filter((c) => c.pieces.length > 0)
}

/**
 * Recomendadas para el nivel elegido: las de ese nivel que todavía no abrió (por título), de la
 * más fácil a la más difícil. Si ya abrió todas, las de ese nivel igual.
 */
export function recommend(
  pieces: readonly CatalogPiece[],
  level: CatalogLevel,
  seenTitles: readonly string[],
  count = 6,
): CatalogPiece[] {
  const seen = new Set(seenTitles.map(fold))
  const ofLevel = [...pieces]
    .filter((p) => p.difficulty.level === level)
    .sort((a, b) => a.difficulty.score - b.difficulty.score || a.measures - b.measures)
  const fresh = ofLevel.filter((p) => !seen.has(fold(p.title)))
  return (fresh.length > 0 ? fresh : ofLevel).slice(0, count)
}

/**
 * Filtra el catálogo en el dispositivo (ya está entero en memoria): todas las palabras en el título
 * o el compositor, el nivel y el compositor exacto. Mismo criterio que el buscador del backend.
 */
export function filterCatalog(
  pieces: readonly CatalogPiece[],
  query: string,
  level: CatalogLevel | null,
  composer: string | null,
): CatalogPiece[] {
  const words = fold(query).split(/\s+/).filter(Boolean)
  return pieces
    .filter((p) => !level || p.difficulty.level === level)
    .filter((p) => !composer || p.composer === composer)
    .filter((p) => {
      if (words.length === 0) return true
      const text = fold(`${p.title} ${p.composer}`)
      return words.every((w) => text.includes(w))
    })
    .sort((a, b) => a.difficulty.score - b.difficulty.score || fold(a.title).localeCompare(fold(b.title)))
}
