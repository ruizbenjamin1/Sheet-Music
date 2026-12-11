// Pruebas del modo Esperar (E4-02): la lógica pura de src/lib/practice.ts.
// Correr con `npm test` (node --test, sin navegador).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Hand } from '../src/lib/activeKeys.ts'
import type { PlayScore, PlayStep } from '../src/lib/playback.ts'
import { createWaitSession, waitNoteEvent, type WaitInput, type WaitState } from '../src/lib/practice.ts'
import { resultPercent } from '../src/lib/practiceResult.ts'

const R: Hand = 'right'
const L: Hand = 'left'

/** Un paso: `notes` = [midi, mano, largo en redondas]. */
function step(time: number, measure: number, notes: [number, Hand, number?][]): PlayStep {
  return { time, measure, notes: notes.map(([midi, hand, length = 1 / 4]) => ({ midi, hand, length })) }
}

function scoreOf(steps: PlayStep[], totalLength?: number): PlayScore {
  const last = steps[steps.length - 1]
  return { steps, totalLength: totalLength ?? (last ? last.time + 1 / 4 : 0), bpm: 60 }
}

/** Aplica eventos: 'on:60', 'off:60', con fuente opcional 'on:60:screen'. */
function play(s: WaitState, ...events: string[]): WaitState {
  for (const ev of events) {
    const [type, midi, source] = ev.split(':')
    const input: WaitInput = { type: type as 'on' | 'off', midi: Number(midi), source: source ?? 'midi' }
    s = waitNoteEvent(s, input)
  }
  return s
}

/** Do Re Mi Fa en negras, mano derecha; compás 0 y 1. */
const scale = () =>
  scoreOf([step(0, 0, [[60, R]]), step(0.25, 0, [[62, R]]), step(0.5, 1, [[64, R]]), step(0.75, 1, [[65, R]])])

test('notas sueltas: avanza con la correcta, la equivocada se cuenta y no frena', () => {
  let s = createWaitSession(scale())
  assert.equal(s.step, 0)
  assert.deepEqual(s.expected, [{ midi: 60, hand: R }])
  assert.equal(s.finished, false)

  s = play(s, 'on:61')
  assert.equal(s.step, 0, 'una equivocada no avanza')
  assert.equal(s.wrong, 1)
  assert.deepEqual(s.lastWrong, { midi: 61, step: 0, measure: 0, seq: 1 })
  assert.deepEqual(s.pressed, [{ midi: 61, ok: false }])

  s = play(s, 'off:61', 'on:60')
  assert.equal(s.step, 1)
  assert.deepEqual(s.expected, [{ midi: 62, hand: R }])
  assert.deepEqual(s.pressed, [{ midi: 60, ok: true }])
  s = play(s, 'off:60', 'on:62', 'off:62', 'on:64', 'on:66', 'off:66', 'off:64', 'on:65')
  assert.equal(s.finished, true)
  assert.equal(s.step, null)
  assert.deepEqual(s.expected, [])
  assert.equal(s.correct, 4)
  assert.equal(s.wrong, 2)
  assert.deepEqual(s.measures, [
    { measure: 0, correct: 2, wrong: 1 },
    { measure: 1, correct: 2, wrong: 1 },
  ])
  assert.equal(resultPercent(s), 66, 'el porcentaje de la pantalla: 4 de 6, para abajo')
  // Después de terminar no se cuenta nada más.
  s = play(s, 'off:65', 'on:30')
  assert.equal(s.wrong, 2)
})

test('una equivocada se cuenta una vez por ataque (dejarla apretada no suma)', () => {
  let s = createWaitSession(scale())
  s = play(s, 'on:50', 'on:51')
  assert.equal(s.wrong, 2)
  s = play(s, 'off:50', 'off:51', 'on:50')
  assert.equal(s.wrong, 3)
  assert.equal(s.lastWrong?.seq, 3)
  // Un 'off' de algo que no estaba apretado no hace nada.
  const before = s
  s = play(s, 'off:99')
  assert.equal(s, before)
})

test('acorde: todas apretadas a la vez, en cualquier orden', () => {
  const sc = scoreOf([step(0, 0, [[60, R], [64, R], [67, R]]), step(0.25, 0, [[62, R]])])
  let s = createWaitSession(sc)
  s = play(s, 'on:67', 'on:60')
  assert.equal(s.step, 0)
  assert.deepEqual(s.hit, [60, 67])
  // Soltar una antes de completar: ya no está apretada a la vez.
  s = play(s, 'off:60', 'on:64')
  assert.equal(s.step, 0)
  assert.deepEqual(s.hit, [64, 67])
  s = play(s, 'on:60')
  assert.equal(s.step, 1)
  assert.equal(s.correct, 3)
  assert.equal(s.wrong, 0)
  assert.deepEqual(s.hit, [])
})

test('nota repetida: la que sigue apretada no vale para el paso siguiente; hay que volver a tocarla', () => {
  const sc = scoreOf([step(0, 0, [[64, R]]), step(0.25, 0, [[64, R]]), step(0.5, 0, [[60, R], [64, R]])])
  let s = createWaitSession(sc)
  s = play(s, 'on:64')
  assert.equal(s.step, 1)
  assert.deepEqual(s.hit, [], 'sigue apretada, no es un ataque nuevo')
  s = play(s, 'off:64', 'on:64')
  assert.equal(s.step, 2)
  // Acorde con la misma altura del paso anterior: la apretada no cuenta, la nueva sí.
  s = play(s, 'on:60')
  assert.equal(s.step, 2)
  s = play(s, 'off:64', 'on:64')
  assert.equal(s.finished, true)
  assert.equal(s.wrong, 0)
})

test('ligadura: extractScore ya la une, la nota se mantiene y no se vuelve a pedir', () => {
  // Do blanca ligada: en el paso 1 no empieza ninguna nota de la derecha; el Re sí.
  const sc = scoreOf([step(0, 0, [[60, R, 0.75]]), step(0.25, 0, []), step(0.5, 0, [[62, R]])])
  let s = createWaitSession(sc)
  s = play(s, 'on:60')
  assert.equal(s.step, 2, 'el paso sin notas se salta solo')
  s = play(s, 'on:62')
  assert.equal(s.finished, true)
  assert.equal(s.wrong, 0)
})

test('legato: tocar la siguiente sin soltar la anterior vale', () => {
  let s = createWaitSession(scale())
  s = play(s, 'on:60', 'on:62', 'on:64', 'on:65')
  assert.equal(s.finished, true)
  assert.equal(s.correct, 4)
})

/** Derecha en negras (compás 0), izquierda con una entrada antes y corcheas. */
const twoHands = () =>
  scoreOf([
    step(0, 0, [[48, L]]), // solo izquierda (introducción)
    step(0.25, 0, [[72, R], [52, L]]),
    step(0.375, 0, [[55, L, 1 / 8]]), // solo izquierda
    step(0.5, 0, [[74, R], [72, L]]),
    step(0.75, 0, []), // silencio
  ], 1)

test('mano derecha: salta los pasos sin notas de la derecha y avisa el acompañamiento de la izquierda', () => {
  let s = createWaitSession(twoHands(), { hands: 'right' })
  assert.deepEqual(s.practiceSteps, [1, 3])
  assert.equal(s.step, 1)
  // Introducción: lo de antes del primer paso, desde el principio del rango.
  assert.deepEqual(s.accompaniment, [{ midi: 48, hand: L, length: 0.25, at: 0, step: 0 }])

  s = play(s, 'on:52')
  assert.equal(s.wrong, 1, 'una nota de la otra mano es equivocada')
  assert.deepEqual(s.accompaniment, [])
  s = play(s, 'off:52', 'on:72')
  assert.equal(s.step, 3)
  // La izquierda del paso que se tocó (ya) y la del paso salteado (una corchea después).
  assert.deepEqual(s.accompaniment, [
    { midi: 52, hand: L, length: 0.25, at: 0, step: 1 },
    { midi: 55, hand: L, length: 1 / 8, at: 1 / 8, step: 2 },
  ])
  s = play(s, 'on:74')
  assert.equal(s.finished, true)
  assert.deepEqual(s.accompaniment, [{ midi: 72, hand: L, length: 0.25, at: 0, step: 3 }])
})

test('mano izquierda y las dos', () => {
  const left = createWaitSession(twoHands(), { hands: 'left' })
  assert.deepEqual(left.practiceSteps, [0, 1, 2, 3])
  assert.deepEqual(left.accompaniment, [])

  let both = createWaitSession(twoHands(), { hands: 'both' })
  assert.equal(both.step, 0)
  both = play(both, 'on:48', 'off:48')
  assert.deepEqual(both.expected, [
    { midi: 52, hand: L },
    { midi: 72, hand: R },
  ])
  both = play(both, 'on:72')
  assert.equal(both.step, 1, 'faltan las notas de la otra mano')
  both = play(both, 'on:52')
  assert.equal(both.step, 2)
  assert.deepEqual(both.accompaniment, [], 'con las dos manos no hay acompañamiento')
})

test('la misma altura en las dos manos se toca una vez', () => {
  const sc = scoreOf([step(0, 0, [[60, L], [60, R]])])
  let s = createWaitSession(sc)
  assert.deepEqual(s.expected, [
    { midi: 60, hand: L },
    { midi: 60, hand: R },
  ])
  s = play(s, 'on:60')
  assert.equal(s.finished, true)
  assert.equal(s.correct, 1)
})

test("chordMode any (micrófono): cualquier nota del paso alcanza y cuenta un acierto por paso", () => {
  const sc = scoreOf([step(0, 0, [[60, R], [64, R], [67, R], [48, L], [55, L]]), step(0.25, 0, [[62, R]]), step(0.5, 0, [[64, R]])])
  // Una mano: se muestran todas las del acorde; con la del medio alcanza.
  let s = createWaitSession(sc, { hands: 'right', chordMode: 'any' })
  assert.deepEqual(s.expected.map((n) => n.midi), [60, 64, 67])
  s = play(s, 'on:64')
  assert.equal(s.step, 1)
  assert.equal(s.correct, 1)
  // Una nota de la otra mano (no se practica) y la octava de una del paso son equivocadas.
  s = play(s, 'off:64', 'on:48', 'off:48', 'on:74', 'off:74')
  assert.equal(s.wrong, 2)
  assert.equal(s.step, 1)
  s = play(s, 'on:62', 'off:62', 'on:64')
  assert.equal(s.finished, true)
  assert.deepEqual([s.correct, s.wrong], [3, 2])

  // "Las dos": con una sola nota (de cualquier mano) alcanza; ya no se traba.
  let both = createWaitSession(sc, { chordMode: 'any' })
  assert.deepEqual(both.expected.map((n) => n.midi), [48, 55, 60, 64, 67])
  both = play(both, 'on:48')
  assert.equal(both.step, 1)
  assert.equal(both.correct, 1)
  // Con 'all' (MIDI) siguen haciendo falta las cinco.
  let all = createWaitSession(sc)
  all = play(all, 'on:48', 'on:55', 'on:60', 'on:64')
  assert.equal(all.step, 0)
  all = play(all, 'on:67')
  assert.equal(all.correct, 5)
})

test('chordMode any: una nota que sigue sonando del paso anterior no vale; volver a atacarla sí', () => {
  const sc = scoreOf([step(0, 0, [[64, R], [60, L]]), step(0.25, 0, [[64, R], [55, L]])])
  let s = createWaitSession(sc, { chordMode: 'any' })
  s = play(s, 'on:64')
  assert.equal(s.step, 1)
  assert.equal(s.position, 1)
  s = play(s, 'off:64', 'on:64')
  assert.equal(s.finished, true)
  assert.equal(s.correct, 2)
})

/** Cuatro compases de una negra cada uno: Do, Re, Mi, Fa (derecha) con Do2 en la izquierda en el 2. */
const fourMeasures = () =>
  scoreOf([
    step(0, 0, [[60, R]]),
    step(0.25, 1, [[62, R], [36, L]]),
    step(0.5, 2, [[64, R]]),
    step(0.75, 3, [[65, R]]),
  ])

test('desde un compás y rango de compases', () => {
  let s = createWaitSession(fourMeasures(), { hands: 'right', fromMeasure: 1, toMeasure: 2 })
  assert.equal(s.step, 1)
  assert.deepEqual(s.practiceSteps, [1, 2])
  assert.deepEqual(s.measures.map((m) => m.measure), [1, 2])
  s = play(s, 'on:62', 'on:64')
  assert.equal(s.finished, true)

  const fromOnly = createWaitSession(fourMeasures(), { fromMeasure: 2 })
  assert.deepEqual(fromOnly.practiceSteps, [2, 3])
  // Compás que no existe: no hay nada que tocar.
  const beyond = createWaitSession(fourMeasures(), { fromMeasure: 9 })
  assert.equal(beyond.finished, true)
  assert.equal(beyond.step, null)
  assert.deepEqual(beyond.practiceSteps, [])
  // Rango sin notas de la mano elegida.
  const empty = createWaitSession(fourMeasures(), { hands: 'left', fromMeasure: 2, toMeasure: 3 })
  assert.equal(empty.finished, true)
})

test('repetir un rango: vuelve al principio, sube la vuelta y los contadores siguen sumando', () => {
  let s = createWaitSession(fourMeasures(), { hands: 'right', fromMeasure: 1, toMeasure: 2, loop: true })
  s = play(s, 'on:62', 'on:63', 'off:63', 'on:64')
  assert.equal(s.finished, false)
  assert.equal(s.round, 2)
  assert.equal(s.step, 1)
  assert.equal(s.position, 0)
  s = play(s, 'off:62', 'on:62')
  assert.equal(s.step, 2)
  assert.deepEqual(s.measures, [
    { measure: 1, correct: 2, wrong: 0 },
    { measure: 2, correct: 1, wrong: 1 },
  ])
  // Al dar la vuelta se pasa por el compás 1 otra vez: su izquierda suena con el paso que se tocó.
  s = play(s, 'off:64', 'on:64')
  assert.equal(s.round, 3)
  assert.deepEqual(s.accompaniment, [])
  s = play(s, 'off:62', 'on:62')
  assert.deepEqual(s.accompaniment, [{ midi: 36, hand: L, length: 0.25, at: 0, step: 1 }])
})

test('repetir un rango de un solo paso: moves sube aunque el paso sea el mismo', () => {
  let s = createWaitSession(fourMeasures(), { fromMeasure: 0, toMeasure: 0, loop: true })
  s = play(s, 'on:60')
  assert.equal(s.step, 0)
  assert.equal(s.moves, 1)
  assert.deepEqual(s.hit, [], 'sigue apretada: no vale para la vuelta siguiente')
  s = play(s, 'on:61')
  assert.equal(s.moves, 1)
  // Un 'on' nuevo de la misma altura es un ataque nuevo (noteInput lo avisa así aunque siga apretada).
  s = play(s, 'off:61', 'off:60', 'on:60')
  assert.equal(s.moves, 2)
  assert.equal(s.round, 3)
})

test('varias fuentes: la altura sigue apretada hasta que la sueltan todas', () => {
  const sc = scoreOf([step(0, 0, [[60, R], [64, R]])])
  let s = createWaitSession(sc)
  s = play(s, 'on:60:screen', 'on:60:computer', 'off:60:screen')
  assert.deepEqual(s.hit, [60])
  s = play(s, 'on:64:screen')
  assert.equal(s.finished, true)
})

test('el estado anterior no cambia (inmutable)', () => {
  const s0 = createWaitSession(scale())
  const s1 = play(s0, 'on:60')
  assert.equal(s0.step, 0)
  assert.equal(s0.held.size, 0)
  assert.equal(s1.step, 1)
})
