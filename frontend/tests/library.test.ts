// Pruebas de src/lib/library.ts (guardado en IndexedDB). Correr con `npm test`.
// IndexedDB en Node: fake-indexeddb (solo para las pruebas).
import 'fake-indexeddb/auto'
import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import {
  cleanDoubtful,
  closeLibrary,
  deleteScore,
  getScore,
  listScores,
  musicXmlFilename,
  newScoreId,
  saveScore,
  type SavedScore,
} from '../src/lib/library.ts'

const XML = '<?xml version="1.0"?><score-partwise version="4.0"><part-list/></score-partwise>'

function score(id: string, updatedAt: number, extra: Partial<SavedScore> = {}): SavedScore {
  return {
    id,
    title: `Partitura ${id}`,
    composer: '',
    filename: `${id}.pdf`,
    createdAt: 1000,
    updatedAt,
    originalXml: XML,
    musicxml: XML,
    doubtful: [],
    warnings: [],
    ...extra,
  }
}

beforeEach(async () => {
  closeLibrary()
  await new Promise<void>((resolve, reject) => {
    const req = indexedDB.deleteDatabase('partituras')
    req.onsuccess = () => resolve()
    req.onerror = () => reject(req.error)
  })
})

test('guarda, abre y lista la más reciente primero', async () => {
  await saveScore(score('a', 10))
  await saveScore(score('b', 30, { doubtful: [{ measure: 2, reason: 'x' }], composer: 'Anónimo' }))
  await saveScore(score('c', 20))
  const list = await listScores()
  assert.deepEqual(
    list.map((s) => s.id),
    ['b', 'c', 'a'],
  )
  assert.equal(list[0].doubtfulCount, 1)
  assert.equal(list[0].composer, 'Anónimo')
  assert.equal('musicxml' in list[0], false)
  const b = await getScore('b')
  assert.equal(b?.musicxml, XML)
  assert.deepEqual(b?.doubtful, [{ measure: 2, reason: 'x' }])
})

test('guardar de nuevo reemplaza (corrección) y conserva el original', async () => {
  await saveScore(score('a', 10))
  const corrected = XML.replace('4.0', '4.0" data-x="1')
  await saveScore(score('a', 50, { musicxml: corrected, doubtful: [] }))
  const list = await listScores()
  assert.equal(list.length, 1)
  const a = await getScore('a')
  assert.equal(a?.musicxml, corrected)
  assert.equal(a?.originalXml, XML)
  assert.equal(a?.updatedAt, 50)
})

test('sigue guardado después de cerrar y volver a abrir la base', async () => {
  await saveScore(score('a', 10))
  closeLibrary()
  assert.equal((await getScore('a'))?.title, 'Partitura a')
})

test('borrar', async () => {
  await saveScore(score('a', 10))
  await saveScore(score('b', 20))
  await deleteScore('a')
  assert.equal(await getScore('a'), null)
  assert.deepEqual(
    (await listScores()).map((s) => s.id),
    ['b'],
  )
  // Borrar algo que no está no falla.
  await deleteScore('nada')
})

test('una partitura que no existe da null', async () => {
  assert.equal(await getScore('no-existe'), null)
  assert.deepEqual(await listScores(), [])
})

test('ids distintos', () => {
  const ids = new Set(Array.from({ length: 50 }, () => newScoreId()))
  assert.equal(ids.size, 50)
})

test('nombre de archivo a partir del título', () => {
  assert.equal(musicXmlFilename('Oda a la alegría'), 'Oda a la alegría.musicxml')
  assert.equal(musicXmlFilename('Sonata: 1/2 "lenta"?'), 'Sonata 1 2 lenta.musicxml')
  assert.equal(musicXmlFilename('   '), 'partitura.musicxml')
  assert.equal(musicXmlFilename('...'), 'partitura.musicxml')
  assert.equal(musicXmlFilename('x'.repeat(200)).length, 80 + '.musicxml'.length)
})

test('compases dudosos: limpia lo que manda el servidor', () => {
  assert.deepEqual(cleanDoubtful(undefined), [])
  assert.deepEqual(
    cleanDoubtful([
      { measure: 5, reason: 'b' },
      { measure: 2, reason: 'a' },
      { measure: 5, reason: 'repetido' },
      { measure: 0, reason: 'cero' },
      { measure: 1.5, reason: 'no entero' },
      { measure: '3', reason: 'texto' },
      { measure: 7 },
      null,
    ]),
    [
      { measure: 2, reason: 'a' },
      { measure: 5, reason: 'b' },
      { measure: 7, reason: '' },
    ],
  )
})

test('compases dudosos: saca los que no existen en la partitura', () => {
  const list = [
    { measure: 2, reason: 'a' },
    { measure: 4, reason: 'el último' },
    { measure: 5, reason: 'no existe' },
    { measure: 40, reason: 'tampoco' },
  ]
  assert.deepEqual(
    cleanDoubtful(list, 4).map((d) => d.measure),
    [2, 4],
  )
  assert.deepEqual(cleanDoubtful(list, 0), [])
})

// Para simular que el navegador cierra la conexión (Safari la pierde), se agarra la que abre la app.
function captureConnections(): { last: () => IDBDatabase | null; count: () => number; restore: () => void } {
  const factory = indexedDB as IDBFactory & { open: IDBFactory['open'] }
  const realOpen = factory.open
  let last: IDBDatabase | null = null
  let count = 0
  factory.open = function (this: IDBFactory, ...args: Parameters<IDBFactory['open']>) {
    const req = realOpen.apply(this, args)
    req.addEventListener('success', () => {
      last = req.result
      count++
    })
    return req
  }
  return { last: () => last, count: () => count, restore: () => (factory.open = realOpen) }
}

test('si la conexión se cerró sola, la reabre y guarda igual (un reintento)', async () => {
  const conn = captureConnections()
  try {
    await saveScore(score('a', 10))
    const first = conn.last()
    assert.ok(first)
    // Cerrada sin avisar: `transaction` tira InvalidStateError.
    first.close()
    await saveScore(score('a', 20, { title: 'Corregida' }))
    assert.equal(conn.count(), 2)
    assert.equal((await getScore('a'))?.title, 'Corregida')
  } finally {
    conn.restore()
  }
})

test('con el evento close (o versionchange), la próxima operación abre una conexión nueva', async () => {
  const conn = captureConnections()
  try {
    await saveScore(score('a', 10))
    const first = conn.last()!
    first.close()
    first.onclose?.(new Event('close'))
    assert.equal((await getScore('a'))?.updatedAt, 10)
    assert.equal(conn.count(), 2)
    const second = conn.last()!
    assert.notEqual(second, first)
    second.onversionchange?.(new Event('versionchange') as IDBVersionChangeEvent)
    await saveScore(score('b', 30))
    assert.equal(conn.count(), 3)
    assert.deepEqual((await listScores()).map((s) => s.id), ['b', 'a'])
  } finally {
    conn.restore()
  }
})

test('explicaciones (E5-04): se guardan por clave y se reemplazan', async () => {
  const { getExplanation, saveExplanation } = await import('../src/lib/library.ts')
  assert.equal(await getExplanation('k1'), null)
  const explanation = {
    summary: 'Hola',
    key_points: [],
    sections: [],
    phrases: [],
    difficulties: [],
    practice_tips: [],
    source: 'simple',
    fallback: false,
  }
  await saveExplanation({ key: 'k1', contentKey: 'a', explanation, warnings: [], savedAt: 1 })
  await saveExplanation({ key: 'k1', contentKey: 'b', explanation, warnings: ['x'], savedAt: 2 })
  const found = await getExplanation('k1')
  assert.equal(found?.contentKey, 'b')
  assert.deepEqual(found?.warnings, ['x'])
  // No se mezcla con las partituras.
  assert.deepEqual(await listScores(), [])
})
