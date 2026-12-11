// Pruebas de src/lib/router.ts (D-06): rutas con el hash. Correr con `npm test`.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isTab, parseRoute, routeHref, sameRoute, TABS, type Route } from '../src/lib/router.ts'

test('parseRoute: cada sección y las pantallas de herramienta', () => {
  assert.deepEqual(parseRoute(''), { name: 'inicio' })
  assert.deepEqual(parseRoute('#/'), { name: 'inicio' })
  assert.deepEqual(parseRoute('#/descubrir'), { name: 'descubrir' })
  assert.deepEqual(parseRoute('#/mis-partituras'), { name: 'mis-partituras' })
  assert.deepEqual(parseRoute('#/progreso'), { name: 'progreso' })
  assert.deepEqual(parseRoute('#/partitura'), { name: 'partitura' })
  assert.deepEqual(parseRoute('#/leyendo'), { name: 'leyendo' })
})

test('parseRoute: aguanta variantes y manda lo desconocido al inicio', () => {
  assert.deepEqual(parseRoute('#progreso'), { name: 'progreso' })
  assert.deepEqual(parseRoute('#/Progreso/'), { name: 'progreso' })
  assert.deepEqual(parseRoute('#/descubrir?q=bach'), { name: 'descubrir' })
  assert.deepEqual(parseRoute('#/cualquier-cosa'), { name: 'inicio' })
  assert.deepEqual(parseRoute('#/%E0%A4%A'), { name: 'inicio' })
})

test('routeHref es la inversa de parseRoute', () => {
  const all: Route[] = [...TABS.map((name) => ({ name })), { name: 'partitura' }, { name: 'leyendo' }]
  for (const r of all) assert.deepEqual(parseRoute(routeHref(r)), r)
  assert.equal(routeHref({ name: 'inicio' }), '#/')
})

test('isTab: solo las cuatro secciones llevan navegación', () => {
  assert.equal(isTab({ name: 'inicio' }), true)
  assert.equal(isTab({ name: 'progreso' }), true)
  assert.equal(isTab({ name: 'partitura' }), false)
  assert.equal(isTab({ name: 'leyendo' }), false)
})

test('partitura guardada: el id va en la URL y vuelve igual (D-06)', () => {
  const id = '3f2b8c1e-9a4d-4e6f-8b2a-1c0d9e8f7a6b'
  assert.equal(routeHref({ name: 'partitura', id }), `#/partitura/${id}`)
  assert.deepEqual(parseRoute(`#/partitura/${id}`), { name: 'partitura', id })
  // El id armado a mano (sin https) y con mayúsculas se respeta tal cual.
  assert.deepEqual(parseRoute('#/partitura/lq3x9a-Ab12cd/'), { name: 'partitura', id: 'lq3x9a-Ab12cd' })
  assert.deepEqual(parseRoute('#/Partitura/abc'), { name: 'partitura', id: 'abc' })
  // Sin id (ejemplo, catálogo) o con algo que no es un id: la partitura sin id.
  assert.deepEqual(parseRoute('#/partitura'), { name: 'partitura' })
  assert.deepEqual(parseRoute('#/partitura/<script>'), { name: 'partitura' })
  assert.deepEqual(parseRoute('#/partitura/a/b'), { name: 'partitura' })
  assert.deepEqual(parseRoute(`#/partitura/${'x'.repeat(81)}`), { name: 'partitura' })
  assert.equal(routeHref({ name: 'partitura', id: '' }), '#/partitura')
})

test('sameRoute compara nombre e id', () => {
  assert.equal(sameRoute({ name: 'partitura', id: 'a' }, { name: 'partitura', id: 'a' }), true)
  assert.equal(sameRoute({ name: 'partitura', id: 'a' }, { name: 'partitura', id: 'b' }), false)
  assert.equal(sameRoute({ name: 'partitura' }, { name: 'partitura', id: 'a' }), false)
  assert.equal(sameRoute({ name: 'progreso' }, { name: 'progreso' }), true)
})
