// Partituras guardadas en el dispositivo (IndexedDB, sin cuentas). E2-05.
//
// Una base `partituras` con un solo almacén `scores` (clave `id`). Cada registro guarda el
// MusicXML que devolvió la lectura (`originalXml`), el corregido actual (`musicxml`) y los
// compases dudosos que todavía no se revisaron. Sin librerías: IndexedDB a mano con promesas.

/** Un compás que la lectura marcó como dudoso (ver `doubtful_measures` en docs/arquitectura.md). */
export type Doubtful = {
  /** Número de compás en el MusicXML, desde 1 (= posición del `<measure>` en la parte + 1). */
  measure: number
  /** Motivo, en español, para mostrar. */
  reason: string
}

export type SavedScore = {
  id: string
  title: string
  composer: string
  /** Nombre del archivo original (o "Oda a la alegría" para el ejemplo). */
  filename: string
  /** Fechas en milisegundos (Date.now()). */
  createdAt: number
  updatedAt: number
  /** El MusicXML tal como se leyó (sin correcciones). */
  originalXml: string
  /** El MusicXML con las correcciones. */
  musicxml: string
  /** Compases dudosos que faltan revisar. */
  doubtful: Doubtful[]
  /** Avisos de la lectura. */
  warnings: string[]
}

/** Lo que muestra la lista "Tus partituras" (sin los MusicXML). */
export type ScoreSummary = Pick<SavedScore, 'id' | 'title' | 'composer' | 'createdAt' | 'updatedAt'> & {
  doubtfulCount: number
}

const DB_NAME = 'partituras'
const DB_VERSION = 1
const STORE = 'scores'

let dbPromise: Promise<IDBDatabase> | null = null

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise
  const promise = new Promise<IDBDatabase>((resolve, reject) => {
    const idb = globalThis.indexedDB
    if (!idb) {
      reject(new Error('Este navegador no permite guardar partituras.'))
      return
    }
    const req = idb.open(DB_NAME, DB_VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'id' })
    }
    req.onsuccess = () => {
      const db = req.result
      // Si otra pestaña necesita una versión nueva de la base, cerrar esta conexión.
      db.onversionchange = () => {
        db.close()
        dbPromise = null
      }
      resolve(db)
    }
    req.onerror = () => reject(req.error)
    req.onblocked = () => reject(new Error('La base está en uso en otra pestaña. Cerrala y probá de nuevo.'))
  })
  dbPromise = promise
  // Si falla (por ejemplo, modo privado), dejar probar de nuevo la próxima vez.
  promise.catch(() => {
    if (dbPromise === promise) dbPromise = null
  })
  return promise
}

async function withStore<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb()
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(STORE, mode)
    const req = run(tx.objectStore(STORE))
    let result: T
    req.onsuccess = () => {
      result = req.result
    }
    // Se resuelve cuando la transacción quedó escrita, no solo cuando terminó el pedido.
    tx.oncomplete = () => resolve(result)
    tx.onerror = () => reject(tx.error ?? req.error)
    tx.onabort = () => reject(tx.error ?? new Error('Se cortó el guardado.'))
  })
}

/** Un id nuevo. `crypto.randomUUID` solo existe en https / localhost: si no está, uno armado a mano. */
export function newScoreId(): string {
  const c = globalThis.crypto
  if (c && typeof c.randomUUID === 'function') return c.randomUUID()
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

/** Guarda (o reemplaza) una partitura. */
export async function saveScore(score: SavedScore): Promise<void> {
  await withStore('readwrite', (store) => store.put(score))
}

export async function getScore(id: string): Promise<SavedScore | null> {
  const found = await withStore('readonly', (store) => store.get(id) as IDBRequest<SavedScore | undefined>)
  return found ?? null
}

/** Las guardadas, la más reciente (última modificación) primero. */
export async function listScores(): Promise<ScoreSummary[]> {
  const all = await withStore('readonly', (store) => store.getAll() as IDBRequest<SavedScore[]>)
  return all
    .map((s) => ({
      id: s.id,
      title: s.title,
      composer: s.composer ?? '',
      createdAt: s.createdAt,
      updatedAt: s.updatedAt,
      doubtfulCount: s.doubtful?.length ?? 0,
    }))
    .sort((a, b) => b.updatedAt - a.updatedAt)
}

export async function deleteScore(id: string): Promise<void> {
  await withStore('readwrite', (store) => store.delete(id))
}

/** Para las pruebas: cierra la conexión abierta (así se puede borrar la base). */
export function closeLibrary(): void {
  dbPromise?.then((db) => db.close()).catch(() => {})
  dbPromise = null
}

/** Nombre de archivo para descargar: el título sin caracteres que Windows / iPhone no aceptan. */
export function musicXmlFilename(title: string): string {
  const clean = title
    // oxlint-disable-next-line no-control-regex
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+|\.+$/g, '')
    .slice(0, 80)
    .trim()
  return `${clean || 'partitura'}.musicxml`
}

/** Deja solo los compases dudosos válidos (número entero ≥ 1, sin repetir, en orden). */
export function cleanDoubtful(list: unknown): Doubtful[] {
  if (!Array.isArray(list)) return []
  const byMeasure = new Map<number, string>()
  for (const item of list) {
    const measure = (item as { measure?: unknown })?.measure
    const reason = (item as { reason?: unknown })?.reason
    if (typeof measure !== 'number' || !Number.isInteger(measure) || measure < 1) continue
    if (byMeasure.has(measure)) continue
    byMeasure.set(measure, typeof reason === 'string' ? reason : '')
  }
  return [...byMeasure].sort((a, b) => a[0] - b[0]).map(([measure, reason]) => ({ measure, reason }))
}
