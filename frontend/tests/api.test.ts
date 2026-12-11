// Pruebas de src/lib/api.ts: cancelar la explicación (E5-09). Correr con `npm test` (node --test,
// con un `fetch` de mentira).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { explainScore, requestSimplify } from '../src/lib/api.ts'

type Call = { url: string; method: string }

/** Un fetch de mentira: el POST tarda `postDelay` ms y devuelve el trabajo `e1`. */
function fakeFetch(calls: Call[], postDelay: number) {
  return async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    calls.push({ url: String(url), method })
    if (method === 'POST') await new Promise((r) => setTimeout(r, postDelay))
    const job = { id: 'e1', status: method === 'DELETE' ? 'cancelled' : 'running', message: 'Armando', warnings: [], error: null, result: null }
    return new Response(JSON.stringify(job), { status: method === 'POST' ? 202 : 200, headers: { 'Content-Type': 'application/json' } })
  }
}

test('cancelar mientras sale el POST: igual se pide cortar el trabajo (DELETE)', async (t) => {
  const calls: Call[] = []
  t.mock.method(globalThis, 'fetch', fakeFetch(calls, 30))
  const controller = new AbortController()
  const pending = explainScore('<score-partwise/>', () => {}, controller.signal)
  setTimeout(() => controller.abort(), 5)
  await assert.rejects(pending, (e: unknown) => e instanceof DOMException && e.name === 'AbortError')
  await new Promise((r) => setTimeout(r, 0))
  assert.deepEqual(
    calls.map((c) => `${c.method} ${c.url}`),
    ['POST /api/explain', 'DELETE /api/explain/e1'],
  )
})

test('cancelar mientras espera: también corta el trabajo', async (t) => {
  const calls: Call[] = []
  t.mock.method(globalThis, 'fetch', fakeFetch(calls, 0))
  const controller = new AbortController()
  const pending = explainScore('<score-partwise/>', () => controller.abort(), controller.signal)
  await assert.rejects(pending, (e: unknown) => e instanceof DOMException && e.name === 'AbortError')
  assert.deepEqual(
    calls.map((c) => c.method),
    ['POST', 'DELETE'],
  )
})

test('ya cancelado antes de empezar: no manda nada', async (t) => {
  const calls: Call[] = []
  t.mock.method(globalThis, 'fetch', fakeFetch(calls, 0))
  const controller = new AbortController()
  controller.abort()
  await assert.rejects(explainScore('<score-partwise/>', () => {}, controller.signal))
  assert.equal(calls.length, 0)
})

test('requestSimplify: manda el pedido y devuelve el MusicXML; el error del servidor sale en español', async (t) => {
  let sent = ''
  t.mock.method(globalThis, 'fetch', async (_url: string, init?: RequestInit) => {
    sent = String(init?.body)
    return new Response(JSON.stringify({ musicxml: '<score-partwise/>' }), { status: 200 })
  })
  assert.equal(await requestSimplify('<x/>', 2, true), '<score-partwise/>')
  assert.deepEqual(JSON.parse(sent), { musicxml: '<x/>', level: 2, transpose: true })
  t.mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify({ detail: 'La partitura pesa mucho.' }), { status: 413 }))
  await assert.rejects(requestSimplify('<x/>', 1, false), /pesa mucho/)
})

test('subir con handwritten manda el campo; sin él no lo manda (E8-02)', async (t) => {
  const bodies: FormData[] = []
  t.mock.method(globalThis, 'fetch', async (_u: string, init?: RequestInit) => {
    bodies.push(init?.body as FormData)
    return new Response(JSON.stringify({ id: 'j1', status: 'queued' }), { status: 202 })
  })
  const { uploadScore } = await import('../src/lib/api.ts')
  const file = new File(['x'], 'a.png', { type: 'image/png' })
  await uploadScore(file, undefined, true)
  await uploadScore(file)
  assert.equal(bodies[0].get('handwritten'), 'true')
  assert.equal(bodies[1].get('handwritten'), null)
})

test('sin IA: el 503 muestra el mensaje del servidor (E8-02)', async (t) => {
  t.mock.method(globalThis, 'fetch', async () =>
    new Response(JSON.stringify({ detail: 'Para leer partituras escritas a mano hace falta el lector con IA, que no está prendido.' }), {
      status: 503,
      headers: { 'Content-Type': 'application/json' },
    }),
  )
  const { uploadScore } = await import('../src/lib/api.ts')
  await assert.rejects(uploadScore(new File(['x'], 'a.png'), undefined, true), /lector con IA/)
})
