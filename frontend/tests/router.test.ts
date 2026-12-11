// Pruebas de src/lib/router.ts (D-06): rutas con el hash. Correr con `npm test`.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isTab, parseRoute, routeHref, TABS, type Route } from '../src/lib/router.ts'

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
