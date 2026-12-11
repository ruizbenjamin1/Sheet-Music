// Catálogo de partituras libres (E6-03): pedidos al backend y lógica pura de la lista.
// Con extensión para que las pruebas (`node --test`) puedan importar este archivo.
const API = (import.meta.env?.VITE_API_URL ?? '').replace(/\/$/, '')

export type CatalogLevel = 'fácil' | 'intermedia' | 'difícil'

export type CatalogPiece = {
  id: string
  title: string
  composer: string
  years: string
  license: string
  license_url: string
  source: string
  source_url: string
  key: string
  time_signature: string
  measures: number
  difficulty: { score: number; level: string }
}

/** Crédito que se muestra con la partitura abierta. */
export type CatalogCredit = Pick<CatalogPiece, 'composer' | 'license' | 'license_url' | 'source' | 'source_url'>

export const LEVELS: { value: CatalogLevel; label: string }[] = [
  { value: 'fácil', label: 'Fácil' },
  { value: 'intermedia', label: 'Intermedia' },
  { value: 'difícil', label: 'Difícil' },
]

export const CATALOG_DOWN = 'No pude cargar el catálogo. Revisá tu conexión y probá de nuevo en un rato.'

/** Los parámetros del pedido; lo vacío no se manda. */
export function catalogQuery(q: string, level: CatalogLevel | null, composer = ''): string {
  const params = new URLSearchParams()
  if (q.trim()) params.set('q', q.trim())
  if (level) params.set('level', level)
  if (composer.trim()) params.set('composer', composer.trim())
  const text = params.toString()
  return `/api/catalog${text ? `?${text}` : ''}`
}

/** Solo deja http(s): el enlace viene del servidor y no se confía en esquemas raros. */
export function safeUrl(url: unknown): string | null {
  if (typeof url !== 'string') return null
  try {
    const u = new URL(url)
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : null
  } catch {
    return null
  }
}

/** "Do mayor · 4/4 · 34 compases · fácil" */
export function pieceDetails(p: CatalogPiece): string {
  return [p.key, p.time_signature, `${p.measures} compases`].filter(Boolean).join(' · ')
}

/** Descarta lo que no tiene la forma esperada (el backend podría ser de otra versión). */
export function parsePieces(body: unknown): CatalogPiece[] {
  const list = (body as { pieces?: unknown } | null)?.pieces
  if (!Array.isArray(list)) throw new Error(CATALOG_DOWN)
  return list.filter(
    (p): p is CatalogPiece =>
      !!p && typeof p.id === 'string' && typeof p.title === 'string' && typeof p.difficulty?.level === 'string',
  )
}

export async function searchCatalog(
  q: string,
  level: CatalogLevel | null,
  signal?: AbortSignal,
  composer = '',
): Promise<CatalogPiece[]> {
  let res: Response
  try {
    res = await fetch(`${API}${catalogQuery(q, level, composer)}`, { signal })
  } catch (e) {
    if (signal?.aborted || (e instanceof DOMException && e.name === 'AbortError')) {
      throw new DOMException('Cancelado', 'AbortError')
    }
    throw new Error(CATALOG_DOWN)
  }
  if (!res.ok) throw new Error(CATALOG_DOWN)
  try {
    return parsePieces(await res.json())
  } catch {
    throw new Error(CATALOG_DOWN)
  }
}

let allPieces: Promise<CatalogPiece[]> | null = null

/**
 * El catálogo entero (para las colecciones de Descubrir y las recomendadas del inicio). Se pide una
 * vez y se comparte entre secciones; si falla, la próxima vez se vuelve a pedir.
 */
export function loadCatalog(): Promise<CatalogPiece[]> {
  if (!allPieces) {
    const promise = searchCatalog('', null)
    allPieces = promise
    promise.catch(() => {
      if (allPieces === promise) allPieces = null
    })
  }
  return allPieces
}

/** 1, 2 o 3 según el nivel (para los puntitos). */
export function levelRank(level: string): 1 | 2 | 3 {
  return level === 'difícil' ? 3 : level === 'intermedia' ? 2 : 1
}

export async function getCatalogXml(id: string, signal?: AbortSignal): Promise<string> {
  let res: Response
  try {
    res = await fetch(`${API}/api/catalog/${encodeURIComponent(id)}`, { signal })
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') throw e
    throw new Error('No pude abrir esa pieza. Revisá tu conexión y probá de nuevo.')
  }
  if (!res.ok) throw new Error('No pude abrir esa pieza. Probá de nuevo o elegí otra.')
  return res.text()
}
