// Pruebas de src/lib/prefs.ts (preferencias en localStorage con respaldo en memoria, E3-09).
// Correr con `npm test` (node --test, sin navegador).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readPref, setPref } from '../src/lib/prefs.ts'

/** Un localStorage de mentira; `full` hace fallar `setItem` como cuando está lleno o bloqueado. */
function fakeStorage(initial: Record<string, string>) {
  const data = new Map(Object.entries(initial))
  const storage = {
    full: false,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => {
      if (storage.full) throw new Error('QuotaExceededError')
      data.set(k, v)
    },
  }
  Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true })
  return storage
}

test('readPref: lee lo guardado en localStorage', () => {
  fakeStorage({ 'prueba.leer': 'en' })
  assert.equal(readPref('prueba.leer'), 'en')
  assert.equal(readPref('prueba.nada'), null)
})

test('setPref: si localStorage falla, el cambio se ve igual (no vuelve el valor viejo)', () => {
  const storage = fakeStorage({ 'prueba.lleno': 'es' })
  storage.full = true
  setPref('prueba.lleno', 'en')
  assert.equal(readPref('prueba.lleno'), 'en')
  assert.equal(storage.getItem('prueba.lleno'), 'es')
})

test('setPref: sin localStorage, vale en memoria', () => {
  Object.defineProperty(globalThis, 'localStorage', {
    get() {
      throw new Error('SecurityError')
    },
    configurable: true,
  })
  assert.equal(readPref('prueba.sin'), null)
  setPref('prueba.sin', '0')
  assert.equal(readPref('prueba.sin'), '0')
})

test('parseNumberPref: entero entre los límites, y lo de fábrica si no es número (E4-04)', async () => {
  const { parseNumberPref } = await import('../src/lib/prefs.ts')
  assert.equal(parseNumberPref(null, 0, 0, 300), 0)
  assert.equal(parseNumberPref('', 0, 0, 300), 0)
  assert.equal(parseNumberPref('abc', 40, 0, 300), 40)
  assert.equal(parseNumberPref('120', 0, 0, 300), 120)
  assert.equal(parseNumberPref('42.6', 0, 0, 300), 43)
  assert.equal(parseNumberPref('900', 0, 0, 300), 300)
  assert.equal(parseNumberPref('-5', 0, 0, 300), 0)
})
