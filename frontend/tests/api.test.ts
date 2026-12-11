// Pruebas de src/lib/api.ts: cancelar la explicación (E5-09). Correr con `npm test` (node --test,
// con un `fetch` de mentira).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { explainScore } from '../src/lib/api.ts'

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
