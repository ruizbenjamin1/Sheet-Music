// Pruebas de src/lib/practiceView.ts (textos y cuentas de la pantalla de práctica, E4-03). `npm test`.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { PlayScore } from '../src/lib/playback.ts'
import { createWaitSession, waitNoteEvent } from '../src/lib/practice.ts'
import {
  emptyText,
  finishedText,
  handLabel,
  INPUT_OPTIONS,
  practiceMidis,
  PRACTICE_MODES,
  progressOf,
  wrongMeasures,
} from '../src/lib/practiceView.ts'

/** Dos compases: derecha Mi Fa | Sol, izquierda Do en el primer paso de cada compás. */
const score: PlayScore = {
  bpm: 60,
  totalLength: 1,
  steps: [
    { time: 0, measure: 0, notes: [{ midi: 64, length: 0.25, hand: 'right' }, { midi: 48, length: 0.5, hand: 'left' }] },
    { time: 0.25, measure: 0, notes: [{ midi: 65, length: 0.25, hand: 'right' }] },
    { time: 0.5, measure: 1, notes: [{ midi: 67, length: 0.5, hand: 'right' }, { midi: 43, length: 0.5, hand: 'left' }] },
  ],
}

test('practiceMidis: las alturas de la mano que se practica (o todas si no tiene)', () => {
  assert.deepEqual(practiceMidis(score, 'right'), [64, 65, 67])
  assert.deepEqual(practiceMidis(score, 'left'), [48, 43])
  assert.deepEqual(practiceMidis(score, 'both'), [64, 48, 65, 67, 43])
  const onlyRight: PlayScore = { ...score, steps: [score.steps[1]] }
  assert.deepEqual(practiceMidis(onlyRight, 'left'), [65])
  assert.deepEqual(practiceMidis(null, 'both'), [])
})

test('progreso, compases con errores y vuelta', () => {
  let s = createWaitSession(score, { hands: 'right', loop: true })
  assert.deepEqual(progressOf(s), { position: 1, total: 3, measure: 1, round: 1, percent: 0 })
  s = waitNoteEvent(s, { type: 'on', midi: 64, source: 'screen' })
  s = waitNoteEvent(s, { type: 'off', midi: 64, source: 'screen' })
  s = waitNoteEvent(s, { type: 'on', midi: 70, source: 'screen' }) // equivocada en el compás 1
  s = waitNoteEvent(s, { type: 'off', midi: 70, source: 'screen' })
  assert.deepEqual(wrongMeasures(s), [1])
  assert.deepEqual(progressOf(s), { position: 2, total: 3, measure: 1, round: 1, percent: 33 })
  for (const m of [65, 67]) {
    s = waitNoteEvent(s, { type: 'on', midi: m, source: 'screen' })
    s = waitNoteEvent(s, { type: 'off', midi: m, source: 'screen' })
  }
  assert.equal(progressOf(s).round, 2)
  assert.equal(progressOf(s).position, 1)
  assert.deepEqual(wrongMeasures(null), [])
})

test('progreso al terminar: todo hecho', () => {
  let s = createWaitSession(score, { hands: 'right', fromMeasure: 1 })
  s = waitNoteEvent(s, { type: 'on', midi: 67, source: 'midi' })
  assert.equal(s.finished, true)
  assert.deepEqual(progressOf(s), { position: 1, total: 1, measure: null, round: 1, percent: 100 })
})

test('textos', () => {
  assert.equal(finishedText(38, 2), '¡Terminaste! 38 de 40 notas bien.')
  assert.equal(finishedText(1, 0), '¡Terminaste! 1 de 1 nota bien.')
  assert.equal(finishedText(0, 0), '¡Terminaste!')
  assert.equal(
    emptyText('left', 4),
    'No hay notas de la mano izquierda desde el compás 5. Elegí otra mano o empezá desde otro compás.',
  )
  assert.match(emptyText('right', 0), /en esta partitura/)
  assert.equal(handLabel('both'), 'Las dos manos')
})

test('opciones: "Con tempo" y el micrófono todavía no', () => {
  assert.deepEqual(
    PRACTICE_MODES.map((m) => [m.value, Boolean(m.soon)]),
    [
      ['wait', false],
      ['tempo', true],
    ],
  )
  assert.deepEqual(
    INPUT_OPTIONS.filter((o) => !o.hidden).map((o) => o.value),
    ['screen', 'midi'],
  )
})
