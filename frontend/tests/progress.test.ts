// Pruebas de src/lib/progress.ts (D-06): racha, días, mejor resultado por pieza. Correr con `npm test`.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  cleanRecords,
  dayKey,
  lastDays,
  piecesProgress,
  sessionLabel,
  streak,
  summarize,
  timingPercent,
  type PracticeRecord,
} from '../src/lib/progress.ts'

/** Mediodía local del día `d` de diciembre de 2026. */
const day = (d: number, h = 12) => new Date(2026, 11, d, h).getTime()

function rec(at: number, extra: Partial<PracticeRecord> = {}): PracticeRecord {
  return {
    at,
    key: 'oda',
    title: 'Oda a la alegría',
    composer: 'Beethoven',
    ref: { kind: 'sample' },
    mode: 'wait',
    hands: 'both',
    percent: 80,
    correct: 8,
    wrong: 2,
    whole: true,
    first: 1,
    last: 8,
    ...extra,
  }
}

test('timingPercent: solo con tempo, a tiempo sobre las tocadas', () => {
  assert.equal(timingPercent({ mode: 'wait' }), null)
  assert.equal(timingPercent({ mode: 'tempo', onTime: 0, early: 0, late: 0 }), null)
  assert.equal(timingPercent({ mode: 'tempo', onTime: 6, early: 2, late: 1 }), 66)
})

test('streak: días seguidos hasta hoy, o hasta ayer si hoy no practicó', () => {
  const now = day(11, 20)
  assert.deepEqual(streak([], now), { days: 0, today: false })
  assert.deepEqual(streak([rec(day(11, 8)), rec(day(10)), rec(day(9)), rec(day(7))], now), { days: 3, today: true })
  assert.deepEqual(streak([rec(day(10)), rec(day(9))], now), { days: 2, today: false })
  assert.deepEqual(streak([rec(day(9))], now), { days: 0, today: false })
  // Dos prácticas el mismo día cuentan uno.
  assert.deepEqual(streak([rec(day(11, 9)), rec(day(11, 21))], now), { days: 1, today: true })
})

test('streak: cruza el cambio de mes', () => {
  const now = new Date(2026, 11, 1, 10).getTime()
  const recs = [rec(now), rec(new Date(2026, 10, 30, 22).getTime()), rec(new Date(2026, 10, 29, 7).getTime())]
  assert.equal(streak(recs, now).days, 3)
})

test('lastDays: cuenta prácticas por día, del más viejo a hoy', () => {
  const out = lastDays([rec(day(11)), rec(day(11, 18)), rec(day(9))], 3, day(11))
  assert.deepEqual(
    out.map((d) => [d.key, d.sessions]),
    [
      ['2026-12-09', 1],
      ['2026-12-10', 0],
      ['2026-12-11', 2],
    ],
  )
  assert.equal(dayKey(day(11)), '2026-12-11')
})

test('piecesProgress: mejor resultado, sesiones y la más reciente primero', () => {
  const list = piecesProgress([
    rec(day(1), { percent: 60 }),
    rec(day(3), { percent: 90, mode: 'tempo', onTime: 5, early: 5, late: 0, whole: false }),
    rec(day(2), { key: 'minueto', title: 'Minueto', percent: 70, ref: null }),
    rec(day(4), { percent: 75, mode: 'tempo', onTime: 9, early: 1, late: 0 }),
  ])
  assert.deepEqual(
    list.map((p) => [p.key, p.sessions, p.best, p.bestTiming]),
    [
      ['oda', 3, 90, 90],
      ['minueto', 1, 70, null],
    ],
  )
  assert.equal(list[0].whole, true)
  assert.equal(list[0].last, day(4))
})

test('summarize: totales reales y últimas sesiones', () => {
  const s = summarize([rec(day(10)), rec(day(11)), rec(day(11, 15), { key: 'x' })], day(11, 20), 2)
  assert.equal(s.sessions, 3)
  assert.equal(s.daysPracticed, 2)
  assert.equal(s.streak.days, 2)
  assert.equal(s.pieces.length, 2)
  assert.deepEqual(
    s.recent.map((r) => r.at),
    [day(11, 15), day(11)],
  )
})

test('cleanRecords: descarta lo mal formado', () => {
  assert.deepEqual(cleanRecords(null), [])
  const ok = rec(day(1))
  assert.deepEqual(cleanRecords([ok, { at: 'ayer' }, null, { ...ok, mode: 'otro' }]), [ok])
})

test('sessionLabel', () => {
  assert.equal(sessionLabel({ mode: 'wait', hands: 'both' }), 'Esperar · las dos manos')
  assert.equal(sessionLabel({ mode: 'tempo', hands: 'right', speed: 75 }), 'Con tempo al 75 % · mano derecha')
  assert.equal(sessionLabel({ mode: 'tempo', hands: 'left', speed: 100 }), 'Con tempo · mano izquierda')
})

test('summarize: semana y calendario terminan hoy', () => {
  const s = summarize([rec(day(11)), rec(day(5))], day(11, 20))
  assert.equal(s.week.length, 7)
  assert.equal(s.week[6].key, '2026-12-11')
  assert.equal(s.week[6].sessions, 1)
  assert.equal(s.week[0].sessions, 1)
  assert.equal(s.calendar.length, 84)
  assert.equal(s.calendar.filter((d) => d.sessions > 0).length, 2)
})
