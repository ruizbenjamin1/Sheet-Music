// Fechas y números para mostrar (es-AR). Sin DOM: se prueba en tests/format.test.ts.

function startOfDay(x: Date): number {
  return new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime()
}

/** Días de calendario entre `ms` y `now` (0 = hoy, 1 = ayer). */
export function daysAgo(ms: number, now = Date.now()): number {
  return Math.round((startOfDay(new Date(now)) - startOfDay(new Date(ms))) / 86_400_000)
}

/** "hoy, 14:32", "ayer, 9:05", "12 nov." o "12 nov. 2025". */
export function formatSavedDate(ms: number, now = Date.now()): string {
  const d = new Date(ms)
  const days = daysAgo(ms, now)
  const time = d.toLocaleTimeString('es-AR', { hour: 'numeric', minute: '2-digit', hourCycle: 'h23' })
  if (days === 0) return `hoy, ${time}`
  if (days === 1) return `ayer, ${time}`
  return d.toLocaleDateString('es-AR', {
    day: 'numeric',
    month: 'short',
    year: d.getFullYear() === new Date(now).getFullYear() ? undefined : 'numeric',
  })
}

/** "hoy", "ayer", "hace 3 días", "12 nov." (para listas cortas). */
export function formatDay(ms: number, now = Date.now()): string {
  const days = daysAgo(ms, now)
  if (days === 0) return 'hoy'
  if (days === 1) return 'ayer'
  if (days > 1 && days < 7) return `hace ${days} días`
  const d = new Date(ms)
  return d.toLocaleDateString('es-AR', {
    day: 'numeric',
    month: 'short',
    year: d.getFullYear() === new Date(now).getFullYear() ? undefined : 'numeric',
  })
}

/** Saludo según la hora: "Buen día" (5 a 12), "Buenas tardes" (12 a 20), "Buenas noches". */
export function greeting(now = Date.now()): string {
  const h = new Date(now).getHours()
  if (h >= 5 && h < 12) return 'Buen día'
  if (h >= 12 && h < 20) return 'Buenas tardes'
  return 'Buenas noches'
}

/** Inicial del día de la semana en castellano (L M M J V S D). */
export function weekdayInitial(ms: number): string {
  return ['D', 'L', 'M', 'M', 'J', 'V', 'S'][new Date(ms).getDay()]
}
