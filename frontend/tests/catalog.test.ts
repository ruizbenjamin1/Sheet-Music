// Pruebas de src/lib/catalog.ts (E6-03). Correr con `npm test`.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { catalogQuery, parsePieces, pieceDetails, safeUrl, searchCatalog } from '../src/lib/catalog.ts'

test('catalogQuery: solo manda lo que hay', () => {
  assert.equal(catalogQuery('', null), '/api/catalog')
  assert.equal(catalogQuery(' bach ', 'fácil'), '/api/catalog?q=bach&level=f%C3%A1cil')
  assert.equal(catalogQuery('', null, ' Erik Satie '), '/api/catalog?composer=Erik+Satie')
})

test('safeUrl: solo http(s)', () => {
  assert.equal(safeUrl('https://musescore.com/x'), 'https://musescore.com/x')
  assert.equal(safeUrl('javascript:alert(1)'), null)
  assert.equal(safeUrl(undefined), null)
})

test('parsePieces: descarta lo mal formado y falla si no hay lista', () => {
  const ok = { id: 'a', title: 'A', difficulty: { level: 'fácil' } }
  assert.deepEqual(parsePieces({ pieces: [ok, { id: 3 }, null] }), [ok])
  assert.throws(() => parsePieces({}))
})

test('pieceDetails', () => {
  const p = { key: 'Do mayor', time_signature: '4/4', measures: 34 } as never
  assert.equal(pieceDetails(p), 'Do mayor · 4/4 · 34 compases')
})

test('searchCatalog: sin servidor da un aviso en español', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => {
    throw new TypeError('fail')
  })
  await assert.rejects(searchCatalog('x', null), /No pude cargar el catálogo/)
})
