// Pruebas de src/lib/cover.ts (D-06): portadas generadas. Correr con `npm test`.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { COVER_INKS, coverSpec, coverTitle, hashString, wrapTitle } from '../src/lib/cover.ts'

test('coverSpec: la misma pieza da siempre la misma tapa', () => {
  const a = coverSpec('Para Elisa, WoO 59', 'Ludwig van Beethoven')
  assert.deepEqual(a, coverSpec('Para Elisa, WoO 59', 'Ludwig van Beethoven'))
  assert.ok((COVER_INKS as readonly string[]).includes(a.ink))
  assert.equal(a.steps.length, 7)
  for (const s of a.steps) assert.ok(s >= -1 && s <= 9)
  assert.equal(a.initial, 'P')
})

test('coverSpec: la versión fácil usa la tapa de su original; piezas distintas, tapas distintas', () => {
  assert.deepEqual(coverSpec('Minueto (versión fácil 2)', 'Petzold'), coverSpec('Minueto', 'Petzold'))
  assert.equal(coverTitle('Minueto (versión fácil 2)'), 'Minueto')
  const titles = ['Oda a la alegría', 'Minueto en sol mayor', 'Gymnopédie n.º 3', 'Para Elisa', 'Canon', 'Vals']
  const looks = new Set(titles.map((t) => JSON.stringify(coverSpec(t, ''))))
  assert.equal(looks.size, titles.length)
  assert.notEqual(hashString('a'), hashString('b'))
})

test('coverSpec: título vacío o con signos', () => {
  assert.equal(coverSpec('', '').initial, 'P')
  assert.equal(coverSpec('¿Quién?', '').initial, 'Q')
})

test('wrapTitle: renglones sin cortar palabras y con … si sobra', () => {
  assert.deepEqual(wrapTitle('Oda a la alegría', 12, 3), ['Oda a la', 'alegría'])
  assert.deepEqual(wrapTitle('Sueño de amor n.º 3 (Liebesträume, S. 541)', 12, 2), ['Sueño de', 'amor n.º 3…'])
  assert.deepEqual(wrapTitle('Supercalifragilístico', 8, 2), ['Superca…'])
  assert.deepEqual(wrapTitle('', 8, 2), [])
})
