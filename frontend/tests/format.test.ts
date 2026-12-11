// Pruebas de src/lib/format.ts (D-06). Correr con `npm test`.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { daysAgo, formatDay, formatSavedDate, greeting, weekdayInitial } from '../src/lib/format.ts'

const at = (d: number, h = 12, m = 0) => new Date(2026, 11, d, h, m).getTime()

test('daysAgo y formatDay', () => {
  const now = at(11, 9)
  assert.equal(daysAgo(at(11, 23), now), 0)
  assert.equal(daysAgo(at(10, 23), now), 1)
  assert.equal(formatDay(at(11), now), 'hoy')
  assert.equal(formatDay(at(10), now), 'ayer')
  assert.equal(formatDay(at(8), now), 'hace 3 días')
  assert.match(formatDay(at(1), now), /^1 dic/)
})

test('formatSavedDate', () => {
  const now = at(11, 20)
  assert.equal(formatSavedDate(at(11, 14, 32), now), 'hoy, 14:32')
  assert.match(formatSavedDate(at(10, 9, 5), now), /^ayer, 0?9:05$/)
})

test('greeting según la hora', () => {
  assert.equal(greeting(at(11, 8)), 'Buen día')
  assert.equal(greeting(at(11, 15)), 'Buenas tardes')
  assert.equal(greeting(at(11, 23)), 'Buenas noches')
  assert.equal(greeting(at(11, 3)), 'Buenas noches')
})

test('weekdayInitial', () => {
  // 11 de diciembre de 2026 es viernes.
  assert.equal(weekdayInitial(at(11)), 'V')
  assert.equal(weekdayInitial(at(13)), 'D')
})
