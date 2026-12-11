// Partituras guardadas en el dispositivo (IndexedDB, sin cuentas). E2-05.
//
// Una base `partituras` con el almacén `scores` (clave `id`). Cada registro guarda el
// MusicXML que devolvió la lectura (`originalXml`), el corregido actual (`musicxml`) y los
// compases dudosos que todavía no se revisaron. Desde la versión 2 (E5-04) también el almacén
// `explanations` (clave `key`): la explicación de cada partitura. Desde la versión 3 (D-06), el
// almacén `practice` (clave numérica automática, índice `at`): cada práctica terminada, para la
// sección Progreso. Subir de versión solo agrega almacenes: lo guardado antes queda igual.
// Sin librerías: IndexedDB a mano con promesas.
import type { SavedExplanation } from './explain.ts'
import { cleanRecords, type PracticeRecord } from './progress.ts'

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
  /** Crédito y licencia si viene del catálogo (E6-03; se guarda desde E7-02). */
  credit?: SavedCredit
  /** Versión fácil (E7-02): id de la partitura original, nivel (1 a 3) y si se pasó a una tonalidad fácil. */
  originalId?: string
  easyLevel?: number
  easyTranspose?: boolean
}

/** Crédito de una pieza del catálogo. */
export type SavedCredit = { composer: string; license: string; license_url: string; source: string; source_url: string }

/** Lo que muestra "Mis partituras" (sin los MusicXML). */
export type ScoreSummary = Pick<
  SavedScore,
  'id' | 'title' | 'composer' | 'createdAt' | 'updatedAt' | 'originalId' | 'easyLevel' | 'easyTranspose'
> & {
  doubtfulCount: number
  /** Si viene del catálogo. */
  fromCatalog: boolean
}

const DB_NAME = 'partituras'
const DB_VERSION = 3
const STORE = 'scores'
/** Explicaciones de la pieza (E5-04), una por partitura (clave = `scoreKey` del MusicXML original). */
const EXPLAIN_STORE = 'explanations'
/** Prácticas terminadas (D-06), para Progreso. */
const PRACTICE_STORE = 'practice'
/** Cuántas prácticas se guardan como mucho (las más viejas se borran). */
export const MAX_PRACTICES = 2000

let dbPromise: Promise<IDBDatabase> | null = null
/** Conexiones que se cerraron solas (Safari las pierde, por ejemplo al volver de segundo plano). */
const closedDbs = new WeakSet<IDBDatabase>()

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
      if (!db.objectStoreNames.contains(EXPLAIN_STORE)) db.createObjectStore(EXPLAIN_STORE, { keyPath: 'key' })
      if (!db.objectStoreNames.contains(PRACTICE_STORE)) {
        const practice = db.createObjectStore(PRACTICE_STORE, { keyPath: 'id', autoIncrement: true })
        practice.createIndex('at', 'at')
      }
    }
    req.onsuccess = () => {
      const db = req.result
      // Al perder la conexión, la próxima operación abre una nueva.
      const forget = () => {
        closedDbs.add(db)
        if (dbPromise === promise) dbPromise = null
      }
      // Si otra pestaña necesita una versión nueva de la base, cerrar esta conexión.
      db.onversionchange = () => {
        db.close()
        forget()
      }
      // El navegador la cerró solo (Safari, poco espacio, base borrada desde los ajustes…).
      db.onclose = forget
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

/**
 * Corre una operación en el almacén. Si la conexión se había cerrado sola, la reabre y
 * prueba una vez más (las operaciones son guardar, leer o borrar: repetirlas no hace daño).
 */
async function withStore<T>(
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<T>,
  storeName = STORE,
): Promise<T> {
  const db = await openDb()
  try {
    return await runInStore(db, mode, run, storeName)
  } catch (err) {
    const lost = closedDbs.has(db) || (err as { name?: unknown } | null)?.name === 'InvalidStateError'
    if (!lost) throw err
    closedDbs.add(db)
    if (dbPromise && (await dbPromise.catch(() => null)) === db) dbPromise = null
    return runInStore(await openDb(), mode, run, storeName)
  }
}

function runInStore<T>(
  db: IDBDatabase,
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<T>,
  storeName: string,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    // Con la conexión cerrada, `transaction` tira InvalidStateError (lo agarra `withStore`).
    const tx = db.transaction(storeName, mode)
    const req = run(tx.objectStore(storeName))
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
      originalId: s.originalId,
      easyLevel: s.easyLevel,
      easyTranspose: s.easyTranspose,
      fromCatalog: !!s.credit,
    }))
    .sort((a, b) => b.updatedAt - a.updatedAt)
}

export async function deleteScore(id: string): Promise<void> {
  await withStore('readwrite', (store) => store.delete(id))
}

/** Guarda (o reemplaza) la explicación de una partitura (E5-04). */
export async function saveExplanation(saved: SavedExplanation): Promise<void> {
  await withStore('readwrite', (store) => store.put(saved), EXPLAIN_STORE)
}

/** La explicación guardada de una partitura (por `scoreKey` del original), o `null`. */
export async function getExplanation(key: string): Promise<SavedExplanation | null> {
  const found = await withStore('readonly', (store) => store.get(key) as IDBRequest<SavedExplanation | undefined>, EXPLAIN_STORE)
  return found ?? null
}

/**
 * Guarda una práctica terminada (D-06). Si hay más de `max` (de fábrica `MAX_PRACTICES`; las
 * pruebas pasan uno chico), borra las más viejas.
 */
export async function savePractice(record: PracticeRecord, max = MAX_PRACTICES): Promise<void> {
  // Sin `id`: lo pone IndexedDB (autoincremental).
  const rest: PracticeRecord = { ...record }
  delete rest.id
  await withStore('readwrite', (store) => store.add(rest), PRACTICE_STORE)
  const count = await withStore('readonly', (store) => store.count(), PRACTICE_STORE)
  if (count <= max) return
  const keys = await withStore(
    'readonly',
    (store) => store.index('at').getAllKeys(null, count - max) as IDBRequest<IDBValidKey[]>,
    PRACTICE_STORE,
  )
  for (const key of keys) await withStore('readwrite', (store) => store.delete(key), PRACTICE_STORE)
}

/** Todas las prácticas guardadas (sin las mal formadas), de la más vieja a la más nueva. */
export async function listPractice(): Promise<PracticeRecord[]> {
  const all = await withStore('readonly', (store) => store.index('at').getAll() as IDBRequest<unknown[]>, PRACTICE_STORE)
  return cleanRecords(all)
}

/** Las versiones fáciles guardadas de una partitura (por nivel; sin tocar el resto de la base). */
export async function listEasyVersions(originalId: string): Promise<{ id: string; level: number; transpose: boolean }[]> {
  const all = await withStore('readonly', (store) => store.getAll() as IDBRequest<SavedScore[]>)
  return all
    .filter((s) => s.originalId === originalId && typeof s.easyLevel === 'number')
    .sort((a, b) => (a.easyLevel ?? 0) - (b.easyLevel ?? 0) || a.createdAt - b.createdAt)
    .map((s) => ({ id: s.id, level: s.easyLevel as number, transpose: s.easyTranspose === true }))
}

/** Arma el registro de una versión fácil enlazada a `original` (si `original` ya es una versión, enlaza a la de más arriba). */
export function makeEasyVersion(
  original: SavedScore,
  musicxml: string,
  level: number,
  transpose: boolean,
  now = Date.now(),
): SavedScore {
  return {
    id: newScoreId(),
    title: `${original.title.replace(/\s*\(versión fácil \d\)\s*$/, '')} (versión fácil ${level})`,
    composer: original.composer,
    filename: original.filename,
    createdAt: now,
    updatedAt: now,
    originalXml: musicxml,
    musicxml,
    doubtful: [],
    warnings: [],
    credit: original.credit,
    originalId: original.originalId ?? original.id,
    easyLevel: level,
    easyTranspose: transpose,
  }
}

/**
 * Guarda una versión fácil. Si la original todavía no está guardada (ejemplo, catálogo, sin
 * corregir) la guarda primero, para poder enlazarla. Devuelve la versión guardada.
 */
export async function saveEasyVersion(
  original: SavedScore,
  musicxml: string,
  level: number,
  transpose: boolean,
): Promise<SavedScore> {
  const rootId = original.originalId ?? original.id
  if (!(await getScore(rootId)) && !original.originalId) await saveScore(original)
  const version = makeEasyVersion(original, musicxml, level, transpose)
  await saveScore(version)
  return version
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

/**
 * Deja solo los compases dudosos válidos (número entero ≥ 1, sin repetir, en orden).
 * Con `measures` (la cantidad de compases de la partitura), saca también los que no existen.
 */
export function cleanDoubtful(list: unknown, measures = Infinity): Doubtful[] {
  if (!Array.isArray(list)) return []
  const byMeasure = new Map<number, string>()
  for (const item of list) {
    const measure = (item as { measure?: unknown })?.measure
    const reason = (item as { reason?: unknown })?.reason
    if (typeof measure !== 'number' || !Number.isInteger(measure) || measure < 1 || measure > measures) continue
    if (byMeasure.has(measure)) continue
    byMeasure.set(measure, typeof reason === 'string' ? reason : '')
  }
  return [...byMeasure].sort((a, b) => a[0] - b[0]).map(([measure, reason]) => ({ measure, reason }))
}
