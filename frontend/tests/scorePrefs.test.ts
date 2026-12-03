// Pruebas de src/lib/scorePrefs.ts (velocidad y mano recordadas por partitura, E3-05).
// Correr con `npm test` (node --test, sin navegador).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  clampSpeed,
  DEFAULT_SCORE_PREFS,
  nudgeSpeed,
  parseStore,
  prefsFrom,
  realTempo,
  scoreKey,
  withPrefs,
} from '../src/lib/scorePrefs.ts'

test('clampSpeed: entre 25 y 150, entera; si no es número, 100', () => {
  assert.equal(clampSpeed(10), 25)
  assert.equal(clampSpeed(25), 25)
  assert.equal(clampSpeed(200), 150)
  assert.equal(clampSpeed(72.6), 73)
  assert.equal(clampSpeed(Number.NaN), 100)
})

test('nudgeSpeed: de a 5 hasta 50 %, después de a 10, sin pasarse', () => {
  assert.equal(nudgeSpeed(100, -1), 90)
  assert.equal(nudgeSpeed(50, -1), 45)
  assert.equal(nudgeSpeed(30, -1), 25)
  assert.equal(nudgeSpeed(25, -1), 25)
  assert.equal(nudgeSpeed(45, 1), 50)
  assert.equal(nudgeSpeed(50, 1), 60)
  assert.equal(nudgeSpeed(150, 1), 150)
  // Entre dos paradas (el slider va de a 5): a la siguiente o la anterior.
  assert.equal(nudgeSpeed(65, 1), 70)
  assert.equal(nudgeSpeed(65, -1), 60)
})

test('realTempo: tempo de la partitura × velocidad, redondeado', () => {
  assert.equal(realTempo(100, 100), 100)
  assert.equal(realTempo(120, 25), 30)
  assert.equal(realTempo(100, 25), 25)
  assert.equal(realTempo(90, 55), 50) // 49,5
  assert.equal(realTempo(76, 150), 114)
})

test('scoreKey: igual para el mismo texto, distinta si cambia algo', () => {
  const xml = '<score-partwise><part id="P1"><measure number="1"/></part></score-partwise>'
  assert.equal(scoreKey(xml), scoreKey(String(xml)))
  assert.notEqual(scoreKey(xml), scoreKey(xml.replace('P1', 'P2')))
  assert.notEqual(scoreKey(xml), scoreKey(xml + ' '))
  assert.match(scoreKey(xml), /^[0-9a-z]+\.[0-9a-z]+$/)
})

test('parseStore: JSON roto o raro = vacío; entradas raras se limpian', () => {
  assert.deepEqual(parseStore(null), {})
  assert.deepEqual(parseStore('{roto'), {})
  assert.deepEqual(parseStore('[1,2]'), {})
  assert.deepEqual(parseStore('"hola"'), {})
  const store = parseStore(JSON.stringify({ a: { s: 50, h: 'left', t: 3 }, b: 7, c: { s: 'x', h: 2 } }))
  assert.deepEqual(store.a, { s: 50, h: 'left', t: 3 })
  assert.equal(store.b, undefined)
  assert.deepEqual(store.c, { s: undefined, h: undefined, t: 0 })
})

test('prefsFrom: lo guardado, y de fábrica lo que falta o está mal', () => {
  const store = parseStore(JSON.stringify({ a: { s: 50, h: 'left', t: 1 }, b: { s: 999, h: 'pie', t: 1 } }))
  assert.deepEqual(prefsFrom(store, 'a'), { speed: 50, hands: 'left' })
  assert.deepEqual(prefsFrom(store, 'b'), { speed: 150, hands: 'both' })
  assert.deepEqual(prefsFrom(store, 'otra'), DEFAULT_SCORE_PREFS)
  assert.deepEqual(prefsFrom(store, null), DEFAULT_SCORE_PREFS)
})

test('withPrefs: guarda por partitura, borra si vuelve a lo de fábrica y no toca las otras', () => {
  let store = withPrefs({}, 'a', { speed: 25, hands: 'both' }, 10)
  store = withPrefs(store, 'b', { speed: 100, hands: 'right' }, 11)
  assert.deepEqual(prefsFrom(store, 'a'), { speed: 25, hands: 'both' })
  assert.deepEqual(prefsFrom(store, 'b'), { speed: 100, hands: 'right' })
  store = withPrefs(store, 'a', DEFAULT_SCORE_PREFS, 12)
  assert.equal(store.a, undefined)
  assert.deepEqual(prefsFrom(store, 'b'), { speed: 100, hands: 'right' })
  // Lo que se guarda también se limpia.
  assert.equal(withPrefs({}, 'c', { speed: 12, hands: 'left' }, 1).c.s, 25)
})

test('withPrefs: con más del límite se olvidan las que hace más que no se tocan', () => {
  let store = {}
  for (let i = 0; i < 5; i++) store = withPrefs(store, `p${i}`, { speed: 50, hands: 'both' }, i)
  // Se vuelve a tocar la p0: pasa a ser la más nueva.
  store = withPrefs(store, 'p0', { speed: 60, hands: 'both' }, 10)
  store = withPrefs(store, 'p5', { speed: 50, hands: 'both' }, 11, 4)
  assert.deepEqual(Object.keys(store).sort(), ['p0', 'p3', 'p4', 'p5'])
})
