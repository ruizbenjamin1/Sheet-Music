// Pruebas del modo Con tempo (E4-04): la lógica pura de src/lib/tempo.ts.
// Correr con `npm test` (node --test, sin navegador).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Hand } from '../src/lib/activeKeys.ts'
import type { PlayScore, PlayStep } from '../src/lib/playback.ts'
import {
  createTempoSession,
  gradeOf,
  measuredTempo,
  roundPlan,
  tempoNoteEvent,
  tempoTick,
  tempoTiming,
  resolveTempoOptions,
  type TempoState,
} from '../src/lib/tempo.ts'
import { resultPercent } from '../src/lib/practiceResult.ts'

const R: Hand = 'right'
const L: Hand = 'left'

function step(time: number, measure: number, notes: [number, Hand, number?][]): PlayStep {
  return { time, measure, notes: notes.map(([midi, hand, length = 1 / 4]) => ({ midi, hand, length })) }
}

/** 60 bpm: negra = 1 s, redonda = 4 s. */
function scoreOf(steps: PlayStep[], totalLength?: number): PlayScore {
  const last = steps[steps.length - 1]
  return { steps, totalLength: totalLength ?? (last ? last.time + 1 / 4 : 0), bpm: 60 }
}

/** Do Re Mi Fa | Sol La Si Do en negras, mano derecha (dos compases de 4/4). */
const scale = () =>
  scoreOf([60, 62, 64, 65, 67, 69, 71, 72].map((midi, i) => step(i / 4, Math.floor(i / 4), [[midi, R]])))

function on(s: TempoState, midi: number, time: number, source = 'midi') {
  return tempoNoteEvent(s, { type: 'on', midi, time, source })
}
function off(s: TempoState, midi: number, time: number, source = 'midi') {
  return tempoNoteEvent(s, { type: 'off', midi, time, source })
}

test('ventanas: mínimo 120 / 250 ms y se agrandan a velocidades lentas', () => {
  const o = resolveTempoOptions({})
  const t100 = tempoTiming(100, o, 1)
  assert.equal(t100.onTime, 0.12)
  assert.equal(t100.window, 0.25)
  const slow = tempoTiming(100, resolveTempoOptions({ speed: 25 }), 1)
  assert.ok(Math.abs(slow.quarter - 2.4) < 1e-9)
  assert.ok(Math.abs(slow.onTime - 0.288) < 1e-9)
  assert.ok(Math.abs(slow.window - 0.72) < 1e-9)
  assert.equal(resolveTempoOptions({ speed: 5 }).speed, 25)
  assert.equal(resolveTempoOptions({ speed: 500 }).speed, 150)
  assert.equal(resolveTempoOptions({ latencyMs: 900 }).latencyMs, 300)
  assert.equal(resolveTempoOptions({ latencyMs: -3 }).latencyMs, 0)
  assert.equal(gradeOf(0.1, t100), 'on-time')
  assert.equal(gradeOf(-0.2, t100), 'early')
  assert.equal(gradeOf(0.2, t100), 'late')
})

test('cuenta de entrada de un compás: 4, 3, 2, 1 y después el cursor avanza con el reloj', () => {
  let s = createTempoSession(scale())
  assert.equal(s.phase, 'count-in')
  assert.equal(s.countdown, 4)
  assert.equal(s.step, 0)
  assert.deepEqual(s.expected, [{ midi: 60, hand: R }])
  assert.equal(s.timing.countIn, 4)
  s = tempoTick(s, 1)
  assert.equal(s.countdown, 3)
  s = tempoTick(s, 3.5)
  assert.equal(s.countdown, 1)
  s = tempoTick(s, 4)
  assert.equal(s.phase, 'playing')
  assert.equal(s.countdown, null)
  assert.equal(s.step, 0)
  s = tempoTick(s, 6.2)
  assert.equal(s.step, 2)
  assert.equal(s.position, 2)
  assert.equal(s.measure, 0)
  s = tempoTick(s, 8)
  assert.equal(s.measure, 1)
  // con 3/4 cuenta 3
  const w = createTempoSession(scale(), { meter: { beats: 3, beatLength: 1 / 4 } })
  assert.equal(w.countdown, 3)
  assert.equal(w.timing.countIn, 3)
})

test('calificaciones: a tiempo, temprano, tarde, faltó y equivocada', () => {
  let s = createTempoSession(scale())
  // notas ideales a los 4, 5, 6, 7, 8… s
  s = on(s, 60, 4.05) // a tiempo
  assert.equal(s.lastGrade?.grade, 'on-time')
  assert.equal(s.lastGrade?.offsetMs, 50)
  s = off(s, 60, 4.3)
  s = on(s, 62, 4.8) // 200 ms antes: temprano
  assert.equal(s.lastGrade?.grade, 'early')
  s = off(s, 62, 5)
  s = tempoTick(s, 6.0)
  s = on(s, 64, 6.2) // tarde
  assert.equal(s.lastGrade?.grade, 'late')
  s = off(s, 64, 6.4)
  // Fa (7 s) no se toca: ventana ± 300 ms (30 % de una negra de 1 s): a los 7,3 todavía no faltó
  s = tempoTick(s, 7.3)
  assert.equal(s.missed, 0)
  assert.deepEqual(s.expected, [{ midi: 65, hand: R }])
  s = tempoTick(s, 7.31)
  assert.equal(s.missed, 1)
  assert.deepEqual(s.expected, [{ midi: 67, hand: R }])
  // equivocada en el medio de la pieza
  s = on(s, 61, 7.5)
  assert.equal(s.wrong, 1)
  assert.deepEqual(s.pressed, [{ midi: 61, ok: false }])
  assert.equal(s.lastWrong?.measure, 0, 'en el compás de la nota más cercana (Fa, 7 s)')
  s = off(s, 61, 7.6)
  // fuera de la ventana de su nota: Sol (8 s) tocado a los 8,4 no es Sol, es equivocada
  s = on(s, 67, 8.4)
  assert.equal(s.wrong, 2)
  assert.equal(s.correct, 3)
  assert.equal(s.onTime, 1)
  assert.equal(s.early, 1)
  assert.equal(s.late, 1)
  const m0 = s.measures.find((m) => m.measure === 0)
  assert.deepEqual(m0, { measure: 0, correct: 3, wrong: 1, onTime: 1, early: 1, late: 1, missed: 1 })
})

test('la misma altura dos veces se aparea con la más cercana sin tocar', () => {
  const sc = scoreOf([step(0, 0, [[64, R]]), step(0.125, 0, [[64, R]]), step(0.25, 0, [[64, R]])])
  let s = createTempoSession(sc) // a los 4, 4,5 y 5 s
  s = on(s, 64, 4.3) // más cerca de 4,5
  assert.equal(s.notes.find((n) => n.grade !== null)?.at, 4.5)
  s = off(s, 64, 4.35)
  s = on(s, 64, 4.4) // 4,5 ya está: va a la de los 4 s? queda a 0,4 (fuera); a la de 5 s, 0,6 (fuera) → equivocada
  assert.equal(s.wrong, 1)
})

test('durante la cuenta de entrada lo que no es la primera nota no cuenta', () => {
  let s = createTempoSession(scale())
  s = on(s, 50, 1)
  s = off(s, 50, 1.1)
  assert.equal(s.wrong, 0)
  assert.deepEqual(s.pressed, [])
  s = on(s, 60, 3.8) // 200 ms antes de la primera: temprano
  assert.equal(s.early, 1)
})

test('latencia: se resta al momento de cada ataque y corre el "faltó"', () => {
  let s = createTempoSession(scale(), { latencyMs: 200 })
  s = on(s, 60, 4.2) // llega 200 ms tarde por el adaptador: a tiempo
  assert.equal(s.lastGrade?.grade, 'on-time')
  assert.equal(s.lastGrade?.offsetMs, 0)
  // Re (5 s): con 200 ms de latencia, recién después de los 5,5 se da por faltante
  s = tempoTick(s, 5.5)
  assert.equal(s.missed, 0)
  s = tempoTick(s, 5.51)
  assert.equal(s.missed, 1)
  // si el evento llega tarde pero cae en la ventana, la nota deja de faltar
  s = on(s, 62, 5.49)
  assert.equal(s.missed, 0)
  assert.equal(s.late, 1)
})

test('tempo medido: regresión de lo tocado contra lo ideal', () => {
  let s = createTempoSession(scale())
  assert.equal(s.targetTempo, 60)
  // tocando un 5 % más rápido: cada negra dura 0,95 s
  const ideal = [4, 5, 6, 7, 8, 9]
  ideal.forEach((_, i) => {
    const t = 4 + i * 0.95
    s = on(s, [60, 62, 64, 65, 67, 69][i], t)
    s = off(s, [60, 62, 64, 65, 67, 69][i], t + 0.1)
  })
  assert.equal(s.correct, 6)
  assert.equal(s.tempo, 63)
  // con pocas notas no se estima
  let t = createTempoSession(scale())
  t = on(t, 60, 4)
  t = on(t, 62, 5)
  assert.equal(t.tempo, null)
  assert.equal(measuredTempo([], { bpm: 60, quarter: 1 }), null)
})

test('al final del rango termina (después de la ventana de la última nota)', () => {
  let s = createTempoSession(scale())
  for (let i = 0; i < 8; i++) {
    const midi = [60, 62, 64, 65, 67, 69, 71, 72][i]
    s = on(s, midi, 4 + i)
    s = off(s, midi, 4.5 + i)
  }
  s = tempoTick(s, 11.5)
  assert.equal(s.finished, false)
  s = tempoTick(s, 12)
  assert.equal(s.finished, true)
  assert.equal(s.phase, 'finished')
  assert.equal(s.step, null)
  assert.equal(s.onTime, 8)
  assert.equal(s.tempo, 60)
  // después de terminar no cuenta nada
  s = on(s, 61, 12.5)
  assert.equal(s.wrong, 0)
})

test('sin tocar nada: todas faltan y termina', () => {
  let s = createTempoSession(scale())
  s = tempoTick(s, 100)
  assert.equal(s.finished, true)
  assert.equal(s.missed, 8)
  assert.equal(s.correct, 0)
})

test('Repetir: vuelve a empezar con cuenta de entrada y los contadores siguen sumando', () => {
  let s = createTempoSession(scale(), { loop: true })
  assert.equal(s.timing.period, 12) // 4 de cuenta + 8 de rango
  s = on(s, 60, 4)
  s = tempoTick(s, 12.1)
  assert.equal(s.round, 2)
  assert.equal(s.phase, 'count-in')
  assert.equal(s.countdown, 4)
  assert.equal(s.step, 0)
  assert.equal(s.finished, false)
  // la última nota de la vuelta 1 (11 s) se puede tocar todavía (hasta 11,3)
  s = on(s, 72, 11.2)
  assert.equal(s.late, 1)
  s = tempoTick(s, 16)
  assert.equal(s.phase, 'playing')
  s = on(s, 60, 16)
  assert.equal(s.onTime, 2)
  assert.equal(s.missed, 6)
  assert.ok(s.notes.every((n) => n.round >= 1))
  s = tempoTick(s, 40)
  assert.equal(s.round, 4)
  assert.ok(s.notes.every((n) => n.round >= 3), 'se descartan las vueltas viejas')
})

test('mano derecha: la izquierda va al acompañamiento, no se espera, y tocarla es equivocada', () => {
  const sc = scoreOf([step(0, 0, [[48, L]]), step(0.25, 0, [[64, R], [52, L]]), step(0.5, 0, [[65, R]])])
  let s = createTempoSession(sc, { hands: 'right' })
  assert.deepEqual(s.practiceSteps, [1, 2])
  const plan = roundPlan(s, 1)
  assert.deepEqual(
    plan.accompaniment.map((n) => [n.midi, n.at, n.seconds]),
    [
      [48, 4, 1],
      [52, 5, 1],
    ],
  )
  s = on(s, 52, 5)
  assert.equal(s.wrong, 1)
  s = on(s, 64, 5.05)
  assert.equal(s.onTime, 1)
})

test('acordes con "any" (micrófono): una nota por momento, las otras no son error ni faltan', () => {
  // 60 bpm, cuenta de 4 s: acorde Do-Mi-Sol + Do3 (izq.) a los 4 s, Re a los 5 s, Mi a los 6 s.
  const sc = scoreOf([step(0, 0, [[60, R], [64, R], [67, R], [48, L]]), step(0.25, 0, [[62, R]]), step(0.5, 0, [[64, R]])])
  let s = createTempoSession(sc, { chordMode: 'any' })
  assert.deepEqual(s.expected.map((n) => n.midi), [48, 60, 64, 67])
  s = on(s, 60, 4.02)
  s = on(s, 67, 4.05) // otra del mismo acorde: no es error
  assert.deepEqual([s.correct, s.onTime, s.wrong], [1, 1, 0])
  assert.deepEqual(s.expected.map((n) => n.midi), [62])
  s = on(s, 74, 5.0) // la octava de una del paso que viene: equivocada
  assert.equal(s.wrong, 1)
  // Sin tocar el Re: falta uno solo. El Mi se toca tarde.
  s = on(s, 64, 6.2)
  s = tempoTick(s, 20)
  assert.equal(s.finished, true)
  assert.deepEqual([s.correct, s.onTime, s.late, s.missed, s.wrong], [2, 1, 1, 1, 1])

  // Un acorde sin tocar: falta una (no cuatro).
  let miss = createTempoSession(sc, { chordMode: 'any' })
  miss = on(miss, 62, 5)
  miss = on(miss, 64, 6)
  miss = tempoTick(miss, 20)
  assert.deepEqual([miss.correct, miss.missed], [2, 1])
  // El porcentaje cuenta momentos: 2 de 3 (no 2 de 6 notas).
  assert.equal(resultPercent(miss), 66)

  // Con 'all' (MIDI) cada nota del acorde se espera y falta aparte.
  let all = createTempoSession(sc, { hands: 'right' })
  assert.equal(all.expected.length, 3)
  all = on(all, 64, 4)
  assert.deepEqual(all.expected, [
    { midi: 60, hand: R },
    { midi: 67, hand: R },
  ])
  all = tempoTick(all, 20)
  assert.equal(all.missed, 4)
})

test('"Las dos" con "any": la izquierda sola alcanza para el momento', () => {
  const sc = scoreOf([step(0, 0, [[64, R], [48, L]]), step(0.25, 0, [[62, R]])])
  let s = createTempoSession(sc, { chordMode: 'any' })
  s = on(s, 48, 4)
  s = on(s, 62, 5)
  s = tempoTick(s, 20)
  assert.deepEqual([s.correct, s.missed, s.wrong], [2, 0, 0])
})

test('plan de una vuelta: clics de la cuenta y del metrónomo, y acento con anacrusa', () => {
  const s = createTempoSession(scale())
  const plan = roundPlan(s, 1)
  const countIn = plan.clicks.filter((c) => c.countIn)
  assert.deepEqual(
    countIn.map((c) => [c.at, c.accent]),
    [
      [0, true],
      [1, false],
      [2, false],
      [3, false],
    ],
  )
  const body = plan.clicks.filter((c) => !c.countIn)
  assert.equal(body.length, 8)
  assert.deepEqual(
    body.filter((c) => c.accent).map((c) => c.at),
    [4, 8],
  )
  assert.ok(plan.ticks.includes(4) && plan.ticks.includes(11) && plan.ticks.includes(12))
  // vuelta 2: todo corrido un período
  assert.equal(roundPlan(s, 2).clicks[0].at, 12)

  // anacrusa de una negra en 4/4: el acento cae en el compás siguiente
  const pickup = scoreOf([step(0, 0, [[60, R]]), step(0.25, 1, [[62, R]]), step(0.5, 1, [[64, R]])], 1.25)
  const p = createTempoSession(pickup)
  assert.equal(p.accentShift, 3)
  assert.deepEqual(
    roundPlan(p, 1)
      .clicks.filter((c) => !c.countIn && c.accent)
      .map((c) => c.at),
    [5],
  )
})

test('sin notas de esa mano: termina enseguida y no programa nada', () => {
  const s = createTempoSession(scale(), { hands: 'left' })
  assert.equal(s.finished, true)
  assert.deepEqual(s.practiceSteps, [])
  assert.deepEqual(roundPlan(s, 1).clicks, [])
})

test('a mitad de velocidad todo dura el doble', () => {
  let s = createTempoSession(scale(), { speed: 50 })
  assert.equal(s.targetTempo, 30)
  assert.equal(s.timing.countIn, 8)
  s = on(s, 60, 8.1)
  assert.equal(s.lastGrade?.grade, 'on-time')
  s = tempoTick(s, 10)
  assert.equal(s.step, 1)
})

test('"Las dos": la misma altura en las dos manos (unísono) es una sola nota esperada (E4-12)', () => {
  const score = scoreOf([step(0, 0, [[60, R], [60, L]]), step(1 / 4, 0, [[62, R]]), step(2 / 4, 0, [[64, R]]), step(3 / 4, 0, [[65, R]])])
  let s = createTempoSession(score, { hands: 'both' })
  assert.equal(s.notes.filter((n) => n.round === 1).length, 4)
  s = on(s, 60, 4)
  s = on(s, 62, 5)
  s = on(s, 64, 6)
  s = on(s, 65, 7)
  for (const t of [7.5, 8, 9]) s = tempoTick(s, t)
  assert.equal(s.finished, true)
  assert.equal(s.correct, 4)
  assert.equal(s.missed, 0)
  assert.equal(s.wrong, 0)
  assert.equal(resultPercent(s), 100)
})
