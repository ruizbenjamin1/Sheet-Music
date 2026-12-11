/**
 * Rutas de la app (D-06) con el hash de la URL (`#/descubrir`), sin librerías. Así el botón
 * "atrás" del celular vuelve a la sección anterior, y funciona igual en `vite preview`, en el
 * servidor de desarrollo y en cualquier hosting estático (no hace falta configurar nada).
 *
 * Las cuatro secciones tienen la barra de navegación; la partitura abierta y la lectura son
 * pantallas de herramienta, a pantalla completa (ver docs/diseno.md, "Arquitectura").
 *
 * La parte pura (`parseRoute`, `routeHref`) se prueba en tests/router.test.ts.
 */

export type TabName = 'inicio' | 'descubrir' | 'mis-partituras' | 'progreso'
/**
 * `partitura` lleva el id si la abierta está guardada (`#/partitura/<id>`): así se vuelve a abrir al
 * recargar. Las que no están guardadas (ejemplo, catálogo sin corregir) van sin id.
 */
export type Route = { name: TabName } | { name: 'partitura'; id?: string } | { name: 'leyendo' }

/** Ids de partituras guardadas (`crypto.randomUUID` o el armado a mano de `newScoreId`). */
const SCORE_ID = /^[A-Za-z0-9-]{1,80}$/

export const TABS: readonly TabName[] = ['inicio', 'descubrir', 'mis-partituras', 'progreso']

/** Lo que va después de `#/` para cada ruta (el inicio es `#/`). */
const PATHS: Record<Route['name'], string> = {
  inicio: '',
  descubrir: 'descubrir',
  'mis-partituras': 'mis-partituras',
  progreso: 'progreso',
  partitura: 'partitura',
  leyendo: 'leyendo',
}

/** La ruta de un hash (`#/progreso`, `#progreso`, `''`…). Lo desconocido va al inicio. */
export function parseRoute(hash: string): Route {
  let raw = hash.replace(/^#\/?/, '')
  try {
    raw = decodeURIComponent(raw)
  } catch {
    return { name: 'inicio' }
  }
  const clean = raw.replace(/[?#].*$/, '').replace(/\/+$/, '')
  const withId = /^partitura\/(.+)$/i.exec(clean)
  if (withId) {
    // El id respeta mayúsculas; si no tiene la forma de un id, la partitura sin id (va al inicio).
    return SCORE_ID.test(withId[1]) ? { name: 'partitura', id: withId[1] } : { name: 'partitura' }
  }
  const path = clean.toLowerCase()
  for (const [name, p] of Object.entries(PATHS) as [Route['name'], string][]) {
    if (p === path) return { name } as Route
  }
  return { name: 'inicio' }
}

export function routeHref(route: Route): string {
  if (route.name === 'partitura' && route.id) return `#/partitura/${encodeURIComponent(route.id)}`
  return `#/${PATHS[route.name]}`
}

/** Si dos rutas son la misma (nombre e id). */
export function sameRoute(a: Route, b: Route): boolean {
  return routeHref(a) === routeHref(b)
}

export function isTab(route: Route): route is { name: TabName } {
  return (TABS as readonly string[]).includes(route.name)
}

// ---------- En el navegador ----------

const listeners = new Set<() => void>()
let current: Route = typeof location === 'undefined' ? { name: 'inicio' } : parseRoute(location.hash)

function update() {
  const next = parseRoute(location.hash)
  if (sameRoute(next, current)) return
  current = next
  for (const l of listeners) l()
}

if (typeof window !== 'undefined') {
  // El botón atrás / adelante (y escribir la URL a mano). Pueden llegar los dos eventos juntos:
  // solo cuenta el primero que cambia algo.
  const onHistory = () => {
    if (!sameRoute(parseRoute(location.hash), current)) withTransition(update)
  }
  window.addEventListener('popstate', onHistory)
  window.addEventListener('hashchange', onHistory)
}

export function subscribeRoute(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function getRoute(): Route {
  return current
}

/** Si la última navegación la hizo la app (así "volver" puede usar el historial). */
const PUSHED = 'pauta'

/**
 * Va a una ruta. `replace`: sin dejar la anterior en el historial (por ejemplo, de "leyendo" a la
 * partitura, para que atrás no vuelva a una lectura que ya terminó).
 */
export function navigate(route: Route, { replace = false, transition = true } = {}) {
  const href = routeHref(route)
  const go = () => {
    if (replace) history.replaceState(history.state, '', href)
    else history.pushState({ [PUSHED]: true }, '', href)
    update()
  }
  if (transition) withTransition(go)
  else go()
}

/** Atrás si la app dejó algo en el historial; si no (se entró directo a la URL), a `fallback`. */
export function goBack(fallback: Route) {
  if ((history.state as Record<string, unknown> | null)?.[PUSHED]) history.back()
  else navigate(fallback, { replace: true })
}

// ---------- Transición entre secciones ----------

type Transition = { ready?: Promise<unknown>; finished?: Promise<unknown>; updateCallbackDone?: Promise<unknown> }
type ViewTransitionDoc = Document & { startViewTransition?: (cb: () => void) => Transition }
let flush: (fn: () => void) => void = (fn) => fn()

/** React pasa acá su `flushSync`, así la transición fotografía la pantalla nueva ya dibujada. */
export function setRouteFlush(fn: (fn: () => void) => void) {
  flush = fn
}

/**
 * Corre `change` adentro de una View Transition (fundido corto entre secciones, ver index.css) si el
 * navegador la tiene y no se pidió reducir movimiento. Si no, la cambia directo.
 */
function withTransition(change: () => void) {
  const doc = document as ViewTransitionDoc
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  if (!doc.startViewTransition || reduced || document.visibilityState !== 'visible') {
    change()
    return
  }
  try {
    const t = doc.startViewTransition(() => flush(change))
    // Si llega otra navegación antes de que termine, el navegador la saltea (rechaza estas promesas):
    // no es un error, el cambio igual se hace.
    for (const p of [t?.ready, t?.finished, t?.updateCallbackDone]) p?.catch(() => {})
  } catch {
    change()
  }
}
