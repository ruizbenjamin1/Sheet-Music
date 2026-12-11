// Pruebas de src/lib/shelf.ts (D-06): Mis partituras, últimas abiertas y colecciones. Correr con `npm test`.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  collections,
  composerShort,
  composersOf,
  filterShelf,
  fold,
  groupShelf,
  liveRecents,
  MAX_RECENTS,
  parseRecents,
  recommend,
  withRecent,
  type RecentEntry,
  type ShelfItem,
} from '../src/lib/shelf.ts'
import type { CatalogPiece } from '../src/lib/catalog.ts'

const item = (id: string, title: string, updatedAt: number, extra: Partial<ShelfItem> = {}): ShelfItem => ({
  id,
  title,
  composer: '',
  updatedAt,
  ...extra,
})

test('groupShelf: las versiones fáciles van bajo su original, por nivel', () => {
  const groups = groupShelf([
    item('a', 'Oda', 10),
    item('a2', 'Oda (versión fácil 2)', 20, { originalId: 'a', easyLevel: 2 }),
    item('a1', 'Oda (versión fácil 1)', 30, { originalId: 'a', easyLevel: 1 }),
    item('b', 'Minueto', 15),
  ])
  assert.deepEqual(
    groups.map((g) => [g.item.id, g.versions.map((v) => v.id)]),
    [
      ['a', ['a1', 'a2']],
      ['b', []],
    ],
  )
})

test('groupShelf: una versión sin su original queda sola', () => {
  const groups = groupShelf([item('v', 'X (versión fácil 1)', 5, { originalId: 'borrada', easyLevel: 1 }), item('c', 'C', 1)])
  assert.deepEqual(
    groups.map((g) => g.item.id),
    ['v', 'c'],
  )
})

test('groupShelf: ordenar por título (sin importar tildes ni mayúsculas, números en orden)', () => {
  const groups = groupShelf([item('1', 'vals 10', 1), item('2', 'Ária', 2), item('3', 'Vals 9', 3), item('4', 'Balada', 4)], 'titulo')
  assert.deepEqual(
    groups.map((g) => g.item.title),
    ['Ária', 'Balada', 'Vals 9', 'vals 10'],
  )
})

test('filterShelf: todas las palabras, sin tildes', () => {
  const groups = groupShelf([item('a', 'Oda a la alegría', 1, { composer: 'Beethoven' }), item('b', 'Minueto', 2, { composer: 'Bach' })])
  assert.deepEqual(
    filterShelf(groups, 'ALEGRIA beet').map((g) => g.item.id),
    ['a'],
  )
  assert.equal(filterShelf(groups, '  ').length, 2)
  assert.equal(fold('Händel Fa♯'), 'handel fa♯')
})

const entry = (key: string, at: number, ref: RecentEntry['ref'] = { kind: 'sample' }): RecentEntry => ({
  key,
  ref,
  title: key,
  composer: '',
  at,
})

test('withRecent: la última primero, sin repetir la misma pieza, con tope', () => {
  let list: RecentEntry[] = []
  for (let i = 0; i < MAX_RECENTS + 3; i++) list = withRecent(list, entry(`p${i}`, i))
  assert.equal(list.length, MAX_RECENTS)
  list = withRecent(list, entry('p5', 99, { kind: 'saved', id: 's5' }))
  assert.equal(list[0].key, 'p5')
  assert.deepEqual(list[0].ref, { kind: 'saved', id: 's5' })
  assert.equal(list.filter((r) => r.key === 'p5').length, 1)
})

test('parseRecents y liveRecents', () => {
  assert.deepEqual(parseRecents(null), [])
  assert.deepEqual(parseRecents('{roto'), [])
  const good = entry('a', 1, { kind: 'saved', id: 'x' })
  const raw = JSON.stringify([good, { key: 'b', title: 'B', at: 2, ref: { kind: 'saved' } }, { key: 'c', title: 'C', at: 3, ref: { kind: 'raro' } }])
  assert.deepEqual(parseRecents(raw), [good])
  assert.deepEqual(liveRecents([good, entry('s', 2)], new Set()), [entry('s', 2)])
  assert.deepEqual(liveRecents([good], new Set(['x'])), [good])
})

const piece = (id: string, level: string, score: number, measures: number, composer = 'Anónimo'): CatalogPiece => ({
  id,
  title: id,
  composer,
  years: '',
  license: 'CC0',
  license_url: '',
  source: '',
  source_url: '',
  key: 'Do mayor',
  time_signature: '4/4',
  measures,
  difficulty: { score, level },
})

test('collections: salen del catálogo y sin las vacías', () => {
  const cols = collections([piece('f1', 'fácil', 2, 40), piece('i1', 'intermedia', 4, 20), piece('i2', 'intermedia', 4, 30)])
  assert.deepEqual(
    cols.map((c) => [c.id, c.pieces.map((p) => p.id)]),
    [
      ['empezar', ['f1']],
      ['cortas', ['i1']],
      ['paso', ['i1', 'i2']],
    ],
  )
})

test('composersOf y composerShort', () => {
  const list = composersOf([
    piece('a', 'fácil', 1, 1, 'Johann Sebastian Bach'),
    piece('b', 'fácil', 1, 1, 'Johann Sebastian Bach'),
    piece('c', 'fácil', 1, 1, 'Erik Satie'),
  ])
  assert.deepEqual(list, [{ name: 'Johann Sebastian Bach', short: 'Bach', count: 2 }])
  assert.equal(composerShort('Anónimo (Cuaderno de Anna Magdalena Bach)'), 'Anónimo')
})

test('recommend: del nivel elegido, primero las que no abrió', () => {
  const all = [piece('Uno', 'fácil', 3, 10), piece('Dos', 'fácil', 2, 10), piece('Tres', 'intermedia', 4, 10)]
  assert.deepEqual(
    recommend(all, 'fácil', []).map((p) => p.id),
    ['Dos', 'Uno'],
  )
  assert.deepEqual(
    recommend(all, 'fácil', ['dos']).map((p) => p.id),
    ['Uno'],
  )
  assert.deepEqual(
    recommend(all, 'fácil', ['Uno', 'Dos']).map((p) => p.id),
    ['Dos', 'Uno'],
  )
})

test('filterCatalog: palabras, nivel y compositor', async () => {
  const { filterCatalog } = await import('../src/lib/shelf.ts')
  const all = [
    { ...piece('Minueto en sol', 'fácil', 3, 10, 'Christian Petzold') },
    { ...piece('Vals en si menor', 'intermedia', 4, 10, 'Frédéric Chopin') },
    { ...piece('Nocturno', 'difícil', 5, 10, 'Frédéric Chopin') },
  ]
  assert.deepEqual(filterCatalog(all, 'chopin', null, null).map((p) => p.id), ['Vals en si menor', 'Nocturno'])
  assert.deepEqual(filterCatalog(all, 'frederic vals', null, null).map((p) => p.id), ['Vals en si menor'])
  assert.deepEqual(filterCatalog(all, '', 'difícil', null).map((p) => p.id), ['Nocturno'])
  assert.deepEqual(filterCatalog(all, '', null, 'Christian Petzold').map((p) => p.id), ['Minueto en sol'])
  assert.equal(filterCatalog(all, 'nada', null, null).length, 0)
})
