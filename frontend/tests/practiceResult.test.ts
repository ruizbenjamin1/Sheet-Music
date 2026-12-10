// Pruebas de src/lib/practiceResult.ts (resultado al terminar de practicar, E4-05). `npm test`.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { PlayScore } from '../src/lib/playback.ts'
import { createWaitSession, waitNoteEvent } from '../src/lib/practice.ts'
import {
  bestFrom,
  bestSlot,
  bestText,
  compareBest,
  coversWholePiece,
  MAX_PRACTICE_SPAN,
  measureHeat,
  measureList,
  parseBestStore,
  pieceSpan,
  practiceRange,
  rangeText,
  resultBreakdown,
  resultPercent,
  tempoResultText,
  withBest,
  worstMeasures,
} from '../src/lib/practiceResult.ts'
import { createTempoSession, tempoNoteEvent, tempoTick } from '../src/lib/tempo.ts'

/** Tres compases: derecha Mi Fa | Sol | La; izquierda Do solo en el compás 1. */
const score: PlayScore = {
  bpm: 60,
  totalLength: 1.5,
  steps: [
    { time: 0, measure: 0, notes: [{ midi: 64, length: 0.25, hand: 'right' }, { midi: 48, length: 0.5, hand: 'left' }] },
    { time: 0.25, measure: 0, notes: [{ midi: 65, length: 0.25, hand: 'right' }] },
    { time: 0.5, measure: 1, notes: [{ midi: 67, length: 0.5, hand: 'right' }] },
    { time: 1, measure: 2, notes: [{ midi: 69, length: 0.5, hand: 'right' }] },
  ],
}

function tap(s: ReturnType<typeof createWaitSession>, midi: number) {
  s = waitNoteEvent(s, { type: 'on', midi, source: 'screen' })
  return waitNoteEvent(s, { type: 'off', midi, source: 'screen' })
}

const m = (measure: number, wrong: number, missed = 0) => ({ measure, correct: 1, wrong, missed })

test('porcentaje con Esperar: bien / (bien + equivocadas), entero hacia abajo', () => {
  let s = createWaitSession(score, { hands: 'right' })
  s = tap(s, 64)
  s = tap(s, 70) // equivocada
  s = tap(s, 65)
  s = tap(s, 67)
  s = tap(s, 69)
  assert.equal(s.finished, true)
  assert.equal(resultPercent(s), 80) // 4 / 5
  assert.equal(resultPercent({ correct: 2, wrong: 1, measures: [] }), 66, 'hacia abajo: 66,7 → 66')
  assert.equal(resultPercent({ correct: 199, wrong: 1, measures: [] }), 99, '100 % solo sin errores')
  assert.equal(resultPercent({ correct: 0, wrong: 0, measures: [] }), null)
  assert.deepEqual(resultBreakdown(s), [
    { count: 4, label: 'bien', tone: 'ok' },
    { count: 1, label: 'equivocada', tone: 'bad' },
  ])
})

test('porcentaje con tempo: (a tiempo + temprano + tarde) / (esperadas + equivocadas)', () => {
  // derecha a 60 bpm: cuenta de 4 s; notas a los 4, 5, 6 y 8 s
  let s = createTempoSession(score, { hands: 'right' })
  s = tempoNoteEvent(s, { type: 'on', midi: 64, time: 4, source: 'midi' }) // a tiempo
  s = tempoNoteEvent(s, { type: 'on', midi: 65, time: 5.2, source: 'midi' }) // tarde
  s = tempoNoteEvent(s, { type: 'on', midi: 61, time: 6, source: 'midi' }) // equivocada
  s = tempoTick(s, 30) // faltaron el Sol y el La
  assert.equal(s.finished, true)
  assert.equal(s.correct, 2)
  assert.equal(s.missed, 2)
  assert.equal(s.wrong, 1)
  assert.equal(resultPercent(s), 40) // 2 / (4 + 1)
  assert.deepEqual(
    resultBreakdown(s).map((i) => `${i.count} ${i.label}`),
    ['1 a tiempo', '0 temprano', '1 tarde', '2 faltaron', '1 equivocada'],
  )
  assert.equal(tempoResultText(96, 100), 'Tocaste a ♩ = 96 (pedido: 100).')
  assert.match(tempoResultText(null, 100), /No alcanzaron las notas/)
})

test('intensidad de los compases con errores y los peores', () => {
  const heat = measureHeat([m(0, 0), m(1, 1), m(2, 0, 2), m(3, 5), m(4, 1, 1)])
  assert.deepEqual(heat, [
    { measure: 2, errors: 1, level: 1 },
    { measure: 3, errors: 2, level: 2 },
    { measure: 4, errors: 5, level: 3 },
    { measure: 5, errors: 2, level: 2 },
  ])
  assert.deepEqual(worstMeasures(heat), [4, 3, 5], 'más errores primero; a igual cantidad, el primero')
  assert.equal(measureList([4, 3, 5]), 'compases 4, 3 y 5')
  assert.equal(measureList([7]), 'compás 7')
  assert.equal(measureList([2, 9]), 'compases 2 y 9')
})

test('"Practicar estos compases": del primero al último si están cerca', () => {
  assert.equal(practiceRange([m(0, 0), m(1, 0)]), null)
  assert.deepEqual(practiceRange([m(2, 1), m(3, 0), m(5, 0, 1)]), { from: 2, to: 5 })
  assert.deepEqual(practiceRange([m(4, 2)]), { from: 4, to: 4 })
  // justo MAX_PRACTICE_SPAN compases: entra entero
  assert.deepEqual(practiceRange([m(0, 1), m(MAX_PRACTICE_SPAN - 1, 1)]), { from: 0, to: MAX_PRACTICE_SPAN - 1 })
})

test('"Practicar estos compases": si están separados, el bloque con más errores', () => {
  // 1 error en el compás 1; 2 + 3 en los compases 20 y 22; 1 en el 30
  assert.deepEqual(practiceRange([m(0, 1), m(19, 2), m(21, 3), m(29, 1)]), { from: 19, to: 21 })
  // empate de errores: el más corto
  assert.deepEqual(practiceRange([m(0, 1), m(6, 1), m(20, 2)]), { from: 20, to: 20 })
  // empate en todo: el primero
  assert.deepEqual(practiceRange([m(0, 2), m(20, 2)]), { from: 0, to: 0 })
})

test('pieza entera o una parte', () => {
  assert.deepEqual(pieceSpan(score, 'left'), { first: 0, last: 0 })
  assert.deepEqual(pieceSpan(score, 'right'), { first: 0, last: 2 })
  const whole = createWaitSession(score, { hands: 'right' })
  assert.equal(coversWholePiece(whole.measures, score, 'right'), true)
  const part = createWaitSession(score, { hands: 'right', fromMeasure: 1 })
  assert.equal(coversWholePiece(part.measures, score, 'right'), false)
  const upTo = createWaitSession(score, { hands: 'right', toMeasure: 1 })
  assert.equal(coversWholePiece(upTo.measures, score, 'right'), false)
  // la izquierda solo tiene notas en el compás 1: empezar ahí es la pieza entera para esa mano
  const left = createWaitSession(score, { hands: 'left', toMeasure: 0 })
  assert.equal(coversWholePiece(left.measures, score, 'left'), true)
  assert.equal(rangeText({ first: 2, last: 4 }), '(compases 3 a 5)')
  assert.equal(rangeText({ first: 3, last: 3 }), '(compás 4)')
})

test('mejor resultado: se guarda solo si es mejor, por modo y mano', () => {
  const slot = bestSlot('tempo', 'right')
  assert.equal(slot, 'tempo.right')
  let store = withBest({}, 'k', slot, { p: 70, d: 1, s: 100 }, 1)
  assert.deepEqual(bestFrom(store, 'k', slot), { p: 70, d: 1, s: 100 })
  assert.equal(bestFrom(store, 'k', 'wait.right'), null, 'otro modo es otro mejor')
  assert.equal(bestFrom(store, null, slot), null)
  const same = withBest(store, 'k', slot, { p: 60, d: 2 }, 2)
  assert.equal(same, store, 'peor: no cambia nada')
  assert.equal(withBest(store, 'k', slot, { p: 70, d: 2 }, 2), store, 'igual: se queda el de antes')
  store = withBest(store, 'k', slot, { p: 85, d: 3, s: 75 }, 3)
  assert.equal(bestFrom(store, 'k', slot)?.p, 85)
  store = withBest(store, 'k', 'wait.both', { p: 50, d: 4 }, 4)
  assert.equal(bestFrom(store, 'k', slot)?.p, 85, 'guardar otro modo no borra este')
})

test('mejor resultado: se olvidan las partituras más viejas', () => {
  let store = {}
  for (let i = 0; i < 5; i++) store = withBest(store, `p${i}`, 'wait.both', { p: 50, d: i }, i, 3)
  assert.deepEqual(Object.keys(store).sort(), ['p2', 'p3', 'p4'])
})

test('mejor resultado: lee lo guardado y descarta lo roto', () => {
  assert.deepEqual(parseBestStore(null), {})
  assert.deepEqual(parseBestStore('{roto'), {})
  assert.deepEqual(parseBestStore('[1]'), {})
  const raw = JSON.stringify({
    a: { t: 5, r: { 'wait.both': { p: 91.7, d: 3 }, 'tempo.left': { p: 'x' }, 'tempo.right': { p: 140 } } },
    b: { t: 1, r: {} },
    c: 'nada',
  })
  assert.deepEqual(parseBestStore(raw), { a: { t: 5, r: { 'wait.both': { p: 91, d: 3 } } } })
})

test('qué decir del mejor resultado', () => {
  const prev = { p: 80, d: 1, s: 75 }
  assert.deepEqual(compareBest(90, null, true), { kind: 'best', previous: null })
  assert.equal(bestText(compareBest(90, null, true)), '¡Tu mejor resultado!')
  assert.equal(bestText(compareBest(90, prev, true), 100), '¡Tu mejor resultado! Antes: 80 % (al 75 %).')
  assert.equal(bestText(compareBest(90, prev, true), 75), '¡Tu mejor resultado! Antes: 80 %.')
  assert.equal(bestText(compareBest(80, prev, true), 75), 'Igualaste tu mejor resultado.')
  assert.equal(bestText(compareBest(60, { p: 80, d: 1 }, true)), 'Tu mejor: 80 %.')
  assert.equal(compareBest(99, prev, false).kind, 'partial', 'una parte no cuenta aunque sea más')
  assert.equal(bestText(compareBest(99, prev, false)), 'Para tu mejor resultado (80 %) cuenta la pieza entera.')
  assert.equal(bestText(compareBest(99, null, false)), 'Para tu mejor resultado cuenta la pieza entera.')
})
