// Pruebas de src/lib/keyboard.ts (rango y disposición del teclado animado). `npm test`.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  followScroll,
  HIGHEST_KEY,
  isBlack,
  keyboardRange,
  keyLayout,
  LOWEST_KEY,
  MAX_WHITE_PX,
  MIN_WHITE_PX,
  whiteCount,
  whiteKeyWidth,
} from '../src/lib/keyboard.ts'

test('isBlack', () => {
  assert.deepEqual(
    [60, 61, 62, 63, 64, 65, 66, 67, 68, 69, 70, 71].map(isBlack),
    [false, true, false, true, false, false, true, false, true, false, true, false],
  )
  assert.equal(isBlack(21), false) // La0
  assert.equal(isBlack(22), true) // La♯0
})

test('keyboardRange: rango de la pieza con dos blancas de aire', () => {
  // Do3 a Sol4 (Oda a la alegría con las dos manos, más o menos): 12 blancas + 4 de aire = 16.
  const r = keyboardRange([48, 55, 64, 67])
  assert.deepEqual(r, { low: 45, high: 71 }) // La2 a Si4
  assert.equal(whiteCount(r.low, r.high), 16)
})

test('keyboardRange: una negra en el borde arranca en su blanca vecina', () => {
  // Fa♯3 a Do♯5, sin aire ni mínimo.
  const r = keyboardRange([54, 73], { air: 0, minWhite: 0 })
  assert.deepEqual(r, { low: 53, high: 74 }) // Fa3 a Re5
})

test('keyboardRange: una pieza chica llega al mínimo de blancas, parejo a los dos lados', () => {
  const r = keyboardRange([60, 64], { air: 0, minWhite: 15 })
  assert.equal(whiteCount(r.low, r.high), 15)
  assert.ok(!isBlack(r.low) && !isBlack(r.high))
  assert.ok(r.low < 60 && r.high > 64)
  // Más o menos parejo: la diferencia de blancas agregadas a cada lado es a lo sumo 1.
  const below = whiteCount(r.low, 59)
  const above = whiteCount(65, r.high)
  assert.ok(Math.abs(below - above) <= 1, `${below} abajo, ${above} arriba`)
})

test('keyboardRange: no se pasa del piano de 88', () => {
  const r = keyboardRange([21, 108])
  assert.deepEqual(r, { low: LOWEST_KEY, high: HIGHEST_KEY })
  const bajo = keyboardRange([21, 23])
  assert.equal(bajo.low, LOWEST_KEY)
  assert.equal(whiteCount(bajo.low, bajo.high), 15)
  // Alturas imposibles se recortan.
  assert.deepEqual(keyboardRange([5, 130], { air: 0, minWhite: 0 }), { low: LOWEST_KEY, high: HIGHEST_KEY })
})

test('keyboardRange: sin notas, Do3 a Do6', () => {
  assert.deepEqual(keyboardRange([]), { low: 48, high: 84 })
  assert.deepEqual(keyboardRange([Number.NaN]), { low: 48, high: 84 })
})

test('keyLayout: blancas seguidas y negras sobre la unión', () => {
  const keys = keyLayout({ low: 60, high: 64 }) // Do Do♯ Re Re♯ Mi
  assert.deepEqual(
    keys.map((k) => [k.midi, k.black, k.x]),
    [
      [60, false, 0],
      [62, false, 1],
      [64, false, 2],
      [61, true, 0.7],
      [63, true, 1.7],
    ],
  )
  assert.ok(keys.filter((k) => k.black).every((k) => k.width === 0.6))
})

test('whiteKeyWidth: entre el mínimo y el máximo', () => {
  assert.equal(whiteKeyWidth(336, 16), MIN_WHITE_PX) // 21 px no: queda en el mínimo (con scroll)
  assert.equal(whiteKeyWidth(336, 10), 33.6)
  assert.equal(whiteKeyWidth(1200, 16), MAX_WHITE_PX)
  assert.equal(whiteKeyWidth(0, 16), MIN_WHITE_PX)
})

test('followScroll: no se mueve si ya se ve; si no, centra sin pasarse', () => {
  // Vista de 300 px sobre un teclado de 900.
  assert.equal(followScroll(100, 140, 0, 300, 900), 0)
  assert.equal(followScroll(500, 540, 0, 300, 900), 370)
  assert.equal(followScroll(860, 900, 0, 300, 900), 600)
  assert.equal(followScroll(0, 30, 400, 300, 900), 0)
})
