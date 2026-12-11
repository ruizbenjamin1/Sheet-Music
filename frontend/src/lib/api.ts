// Cliente del backend de lectura (OMR). En desarrollo, Vite redirige /api al
// servidor de Python (ver vite.config.ts). En producción se puede apuntar a
// otro dominio con la variable VITE_API_URL.
// Con extensión para que las pruebas (`node --test`) puedan importar este archivo.
import { cleanDoubtful, type Doubtful } from './library.ts'

// `?.`: en las pruebas (node --test) no hay `import.meta.env`.
const API = (import.meta.env?.VITE_API_URL ?? '').replace(/\/$/, '')

export type JobStatus = {
  id: string
  filename: string
  status: 'queued' | 'running' | 'done' | 'error' | 'cancelled'
  message: string
  page: number
  pages: number
  warnings: string[]
  /** Compases que conviene revisar (E2-06). Vacía hasta que termina. */
  doubtful_measures?: Doubtful[]
  /** Se leyó como escritura a mano (E8-01). */
  handwritten?: boolean
  error: string | null
  has_result: boolean
}

async function errorDetail(res: Response): Promise<string | null> {
  try {
    const body = await res.json()
    if (typeof body?.detail === 'string') return body.detail
  } catch {
    /* sin cuerpo JSON */
  }
  return null
}

function abortError(): DOMException {
  return new DOMException('Cancelado', 'AbortError')
}

/** Espera `ms` milisegundos; corta antes si se cancela la señal. */
function wait(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(abortError())
    const done = () => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }
    const onAbort = () => {
      clearTimeout(timer)
      reject(abortError())
    }
    const timer = setTimeout(done, ms)
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

const NO_CONNECTION = 'No me pude conectar con el servidor de lectura. ¿Está corriendo el backend?'

async function request(path: string, init?: RequestInit): Promise<Response> {
  let res: Response
  try {
    res = await fetch(`${API}${path}`, init)
  } catch (e) {
    // Si se canceló a propósito, que el error siga siendo un AbortError.
    if (init?.signal?.aborted) throw abortError()
    if (e instanceof DOMException && e.name === 'AbortError') throw e
    throw new Error(NO_CONNECTION)
  }
  if (!res.ok) {
    // Si el backend mandó un mensaje propio (por ejemplo 503 "cola llena"), mostrar ese.
    const detail = await errorDetail(res)
    if (detail) throw new Error(detail)
    // Con el backend apagado, el proxy de Vite (o uno de producción) responde 502/503/504 sin mensaje.
    if ([502, 503, 504].includes(res.status)) throw new Error(NO_CONNECTION)
    throw new Error(`El servidor respondió ${res.status}.`)
  }
  return res
}

export async function getHealth(): Promise<{ ok: boolean; engine: string }> {
  const res = await request('/api/health')
  return res.json()
}

export async function uploadScore(file: File, signal?: AbortSignal, handwritten = false): Promise<JobStatus> {
  const form = new FormData()
  form.append('file', file)
  if (handwritten) form.append('handwritten', 'true')
  const res = await request('/api/jobs', { method: 'POST', body: form, signal })
  return res.json()
}

export async function getJob(id: string, signal?: AbortSignal): Promise<JobStatus> {
  const res = await request(`/api/jobs/${id}`, { signal })
  return res.json()
}

export async function getMusicXml(id: string, signal?: AbortSignal): Promise<string> {
  const res = await request(`/api/jobs/${id}/musicxml`, { signal })
  return res.text()
}

/**
 * Le pide al backend que corte la lectura (DELETE /api/jobs/{id}). No espera la
 * respuesta ni falla si no anda: si no llega, el trabajo vence solo.
 */
export function cancelJob(id: string): void {
  fetch(`${API}/api/jobs/${id}`, { method: 'DELETE', keepalive: true }).catch(() => {
    /* sin conexión: no hay nada más que hacer */
  })
}

/**
 * Sube el archivo y espera a que el OMR termine, avisando el progreso.
 * Si se cancela `signal`, corta la subida o la espera, le pide al backend que
 * corte la lectura (`cancelJob`) y rechaza con un DOMException de nombre 'AbortError'.
 */
export async function readScore(
  file: File,
  onProgress: (job: JobStatus) => void,
  signal?: AbortSignal,
  handwritten = false,
): Promise<{ musicxml: string; warnings: string[]; doubtful: Doubtful[] }> {
  let job = await uploadScore(file, signal, handwritten)
  try {
    onProgress(job)
    while (job.status === 'queued' || job.status === 'running') {
      await wait(1500, signal)
      job = await getJob(job.id, signal)
      onProgress(job)
    }
  } catch (e) {
    if (signal?.aborted) cancelJob(job.id)
    throw e
  }
  if (job.status === 'cancelled') throw new Error(job.message)
  if (job.status === 'error') throw new Error(job.error ?? 'No se pudo leer la partitura.')
  return {
    musicxml: await getMusicXml(job.id, signal),
    warnings: job.warnings,
    doubtful: cleanDoubtful(job.doubtful_measures),
  }
}

// ---------- Explicación de la pieza (E5-02 en el backend, E5-04 en la app) ----------

/** Trabajo de explicación (`GET /api/explain/{id}`). `result` llega crudo: limpiarlo con `cleanExplanation`. */
export type ExplainJob = {
  id: string
  status: 'queued' | 'running' | 'done' | 'error' | 'cancelled'
  message: string
  warnings: string[]
  error: string | null
  result: unknown
}

/**
 * Le pide al backend que corte la explicación (DELETE /api/explain/{id}). Como `cancelJob`: no
 * espera la respuesta ni falla si no anda.
 */
export function cancelExplain(id: string): void {
  fetch(`${API}/api/explain/${id}`, { method: 'DELETE', keepalive: true }).catch(() => {
    /* sin conexión: el trabajo vence solo */
  })
}

const EXPLAIN_NO_CONNECTION =
  'No me pude conectar con el servidor para pedir la explicación. Revisá que el backend esté andando y probá de nuevo.'

/** Como `request`, con el mensaje de conexión de la explicación. */
async function explainRequest(path: string, init?: RequestInit): Promise<Response> {
  try {
    return await request(path, init)
  } catch (e) {
    if (e instanceof Error && e.message === NO_CONNECTION) throw new Error(EXPLAIN_NO_CONNECTION)
    throw e
  }
}

/**
 * Pide la explicación de la pieza y espera a que termine, como `readScore`: sondea cada 1,5 s y
 * avisa el progreso. Si se cancela `signal`, corta la espera, le pide al backend que corte
 * (`cancelExplain`) y rechaza con un DOMException 'AbortError'. Devuelve el trabajo terminado.
 */
export async function explainScore(
  musicxml: string,
  onProgress: (job: ExplainJob) => void,
  signal?: AbortSignal,
): Promise<ExplainJob> {
  if (signal?.aborted) throw abortError()
  // El POST va sin la señal: si se cancela mientras sale, el backend igual puede crear el trabajo,
  // y sin su id no se podría cortar. Se espera la respuesta y, si ya se canceló, se corta (E5-09).
  const res = await explainRequest('/api/explain', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ musicxml }),
  })
  let job = (await res.json()) as ExplainJob
  if (signal?.aborted) {
    if (job?.id) cancelExplain(job.id)
    throw abortError()
  }
  try {
    onProgress(job)
    while (job.status === 'queued' || job.status === 'running') {
      await wait(1500, signal)
      job = (await (await explainRequest(`/api/explain/${job.id}`, { signal })).json()) as ExplainJob
      onProgress(job)
    }
  } catch (e) {
    if (signal?.aborted) cancelExplain(job.id)
    throw e
  }
  if (job.status === 'cancelled') throw new Error(job.message || 'Se canceló la explicación.')
  if (job.status === 'error') throw new Error(job.error || 'No pude armar la explicación. Probá de nuevo.')
  return job
}

// ---------- Digitación sugerida (E5-03 en el backend, E5-05 en la app) ----------

export type FingeringHands = 'both' | 'right' | 'left'

/** Un número de cabecera (`X-Fingering-Added`, `X-Fingering-Missing`); 0 si no está o no es número. */
function headerCount(res: Response, name: string): number {
  const n = Number(res.headers.get(name))
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0
}

/**
 * Pide la digitación sugerida (`POST /api/fingering`, sincrónico). Devuelve el MusicXML con los
 * dedos sugeridos agregados (`<technical id="sug-N"><fingering …>`) y cuántas notas quedaron con dedo y sin dedo.
 */
export async function requestFingering(
  musicxml: string,
  hands: FingeringHands = 'both',
  signal?: AbortSignal,
): Promise<{ musicxml: string; added: number; missing: number }> {
  let res: Response
  try {
    res = await request('/api/fingering', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ musicxml, hands }),
      signal,
    })
  } catch (e) {
    if (e instanceof Error && e.message === NO_CONNECTION)
      throw new Error('No me pude conectar con el servidor para pedir la digitación. Revisá que el backend esté andando y probá de nuevo.')
    throw e
  }
  return {
    musicxml: await res.text(),
    added: headerCount(res, 'X-Fingering-Added'),
    missing: headerCount(res, 'X-Fingering-Missing'),
  }
}

// ---------- Versión fácil (E7-01 en el backend, E7-02 en la app) ----------

/** Pide una versión más fácil (`POST /api/simplify`, sincrónico): nivel 1 a 3, y si pasa a una tonalidad fácil. */
export async function requestSimplify(
  musicxml: string,
  level: 1 | 2 | 3,
  transpose: boolean,
  signal?: AbortSignal,
): Promise<string> {
  let res: Response
  try {
    res = await request('/api/simplify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ musicxml, level, transpose }),
      signal,
    })
  } catch (e) {
    if (e instanceof Error && e.message === NO_CONNECTION)
      throw new Error('No me pude conectar con el servidor para armar la versión fácil. Revisá que el backend esté andando y probá de nuevo.')
    throw e
  }
  const body = (await res.json().catch(() => null)) as { musicxml?: unknown } | null
  if (typeof body?.musicxml !== 'string' || !body.musicxml)
    throw new Error('El servidor devolvió una versión fácil vacía. Probá de nuevo con otro nivel.')
  return body.musicxml
}
