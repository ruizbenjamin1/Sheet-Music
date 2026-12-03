// Pruebas de src/lib/activeKeys.ts y de la mano de cada nota en extractScore (src/lib/playback.ts).
// Correr con `npm test` (node --test, sin navegador). extractScore se prueba con un OSMD de mentira
// que imita lo que usa (cursor, iterador, notas, pentagramas y claves).
import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import type { OpenSheetMusicDisplay } from 'opensheetmusicdisplay'
import {
  addNote,
  clearActiveKeys,
  getActiveKeys,
  handForStaff,
  keysGeneration,
  pressKeys,
  releaseKeys,
  subscribeActiveKeys,
  type ActiveKey,
} from '../src/lib/activeKeys.ts'
import { extractScore } from '../src/lib/playback.ts'

beforeEach(() => clearActiveKeys())

/** Las teclas sin el número de ataque (para comparar). */
const plain = (keys: readonly ActiveKey[]) => keys.map(({ midi, hand }) => ({ midi, hand }))

test('handForStaff: dos pentagramas = arriba derecha, abajo izquierda', () => {
  assert.equal(handForStaff(0, 2, null), 'right')
  assert.equal(handForStaff(1, 2, null), 'left')
  // La clave no importa con dos pentagramas (por ejemplo, las dos en sol).
  assert.equal(handForStaff(1, 2, 'G'), 'left')
  assert.equal(handForStaff(0, 2, 'F'), 'right')
})

test('handForStaff: un pentagrama, por la clave', () => {
  assert.equal(handForStaff(0, 1, 'G'), 'right')
  assert.equal(handForStaff(0, 1, 'F'), 'left')
  assert.equal(handForStaff(0, 1, 'other'), 'right')
  assert.equal(handForStaff(0, 1, null), 'right')
})

test('addNote: misma altura y mano se junta (la más larga); otra mano queda aparte', () => {
  const notes: { midi: number; hand: 'right' | 'left'; length: number }[] = []
  addNote(notes, { midi: 60, hand: 'right', length: 0.25 })
  addNote(notes, { midi: 60, hand: 'right', length: 0.5 })
  addNote(notes, { midi: 60, hand: 'left', length: 1 })
  assert.deepEqual(notes, [
    { midi: 60, hand: 'right', length: 0.5 },
    { midi: 60, hand: 'left', length: 1 },
  ])
})

test('store: prender, apagar y avisar', () => {
  const seen: (readonly ActiveKey[])[] = []
  const off = subscribeActiveKeys((keys) => seen.push(keys))
  const gen = keysGeneration()
  pressKeys([{ midi: 64, hand: 'right' }], gen)
  pressKeys([{ midi: 48, hand: 'left' }, { midi: 64, hand: 'left' }], gen)
  // Ordenadas por altura; en la misma altura, izquierda primero.
  assert.deepEqual(plain(getActiveKeys()), [
    { midi: 48, hand: 'left' },
    { midi: 64, hand: 'left' },
    { midi: 64, hand: 'right' },
  ])
  releaseKeys([{ midi: 64, hand: 'right' }], gen)
  assert.deepEqual(plain(getActiveKeys()), [
    { midi: 48, hand: 'left' },
    { midi: 64, hand: 'left' },
  ])
  assert.equal(seen.length, 3)
  off()
  releaseKeys([{ midi: 48, hand: 'left' }], gen)
  assert.equal(seen.length, 3) // ya no escucha
})

test('store: el mismo arreglo mientras no cambia (useSyncExternalStore)', () => {
  const gen = keysGeneration()
  pressKeys([{ midi: 60, hand: 'right' }], gen)
  assert.equal(getActiveKeys(), getActiveKeys())
})

test('store: una nota que vuelve a empezar antes de terminar la anterior queda prendida', () => {
  const gen = keysGeneration()
  const key: ActiveKey[] = [{ midi: 60, hand: 'right' }]
  pressKeys(key, gen)
  pressKeys(key, gen)
  releaseKeys(key, gen)
  assert.deepEqual(plain(getActiveKeys()), key)
  releaseKeys(key, gen)
  assert.deepEqual(plain(getActiveKeys()), [])
  // Apagar de más no deja la cuenta negativa.
  releaseKeys(key, gen)
  pressKeys(key, gen)
  assert.deepEqual(plain(getActiveKeys()), key)
})

test('store: cada ataque tiene su número (nota repetida en el mismo cuadro)', () => {
  const gen = keysGeneration()
  const key: ActiveKey[] = [{ midi: 64, hand: 'right' }]
  pressKeys(key, gen)
  const first = getActiveKeys()[0].attack
  // Mi Mi: la primera termina y la segunda empieza a la vez. La tecla sigue prendida, con otro ataque.
  releaseKeys(key, gen)
  pressKeys(key, gen)
  const second = getActiveKeys()[0].attack
  assert.notEqual(second, first)
  // Si vuelve a empezar antes de terminar la anterior, también cambia.
  pressKeys(key, gen)
  assert.notEqual(getActiveKeys()[0].attack, second)
  // La otra mano en la misma altura tiene su propio ataque.
  pressKeys([{ midi: 64, hand: 'left' }], gen)
  const [left, right] = getActiveKeys()
  assert.equal(left.hand, 'left')
  assert.notEqual(left.attack, right.attack)
})

test('store: al pausar / detener / saltar se apaga todo y lo programado antes no hace nada', () => {
  const before = keysGeneration()
  pressKeys([{ midi: 60, hand: 'right' }], before)
  clearActiveKeys()
  assert.deepEqual(plain(getActiveKeys()), [])
  // Encendidos y apagados que estaban programados de antes: sin efecto.
  pressKeys([{ midi: 62, hand: 'right' }], before)
  assert.deepEqual(plain(getActiveKeys()), [])
  // Lo que se programa después anda normal, y un apagado viejo no lo apaga.
  const after = keysGeneration()
  pressKeys([{ midi: 60, hand: 'right' }], after)
  releaseKeys([{ midi: 60, hand: 'right' }], before)
  assert.deepEqual(plain(getActiveKeys()), [{ midi: 60, hand: 'right' }])
})

// ---------- extractScore con un OSMD de mentira ----------

type FakeStaff = { ParentInstrument: { Staves: FakeStaff[] } }
type FakeNote = { midi: number; len: number; staff: FakeStaff; rest?: boolean }

function staves(count: number): FakeStaff[] {
  const instrument = { Staves: [] as FakeStaff[] }
  for (let i = 0; i < count; i++) instrument.Staves.push({ ParentInstrument: instrument })
  return instrument.Staves
}

/** Un OSMD mínimo: `steps` = pasos del cursor (momento en redondas y notas). `clefs` por pentagrama de la hoja. */
function fakeOsmd(sheetStaves: FakeStaff[], clefs: (number | null)[], steps: { time: number; notes: FakeNote[] }[]) {
  let pos = 0
  const iterator = {
    get EndReached() {
      return pos >= steps.length
    },
    get currentTimeStamp() {
      return { RealValue: steps[pos].time }
    },
    get CurrentMeasureIndex() {
      return Math.floor(steps[pos].time)
    },
    get CurrentVoiceEntries() {
      return steps[pos].notes.map((n) => ({
        IsGrace: false,
        Notes: [
          {
            halfTone: n.midi - 12,
            Length: { RealValue: n.len },
            isRest: () => n.rest === true,
            NoteTie: undefined,
            ParentStaff: n.staff,
          },
        ],
      }))
    },
  }
  return {
    cursor: {
      Iterator: iterator,
      hide() {},
      reset() {
        pos = 0
      },
      next() {
        pos++
      },
    },
    Sheet: {
      DefaultStartTempoInBpm: 90,
      Staves: sheetStaves,
      SourceMeasures: [
        {
          FirstInstructionsStaffEntries: clefs.map((c) => ({
            Instructions: c === null ? [] : [{ Key: 0 }, { ClefType: c }],
          })),
        },
      ],
    },
  } as unknown as OpenSheetMusicDisplay
}

test('extractScore: piano con dos pentagramas (arriba derecha, abajo izquierda)', () => {
  const [top, bottom] = staves(2)
  const osmd = fakeOsmd([top, bottom], [0, 1], [
    {
      time: 0,
      notes: [
        { midi: 64, len: 0.25, staff: top },
        { midi: 48, len: 0.5, staff: bottom },
        // La misma altura en las dos manos a la vez: quedan las dos.
        { midi: 60, len: 0.25, staff: top },
        { midi: 60, len: 0.5, staff: bottom },
        // Dos voces de la misma mano con la misma altura: una sola, la más larga.
        { midi: 64, len: 0.5, staff: top },
      ],
    },
    { time: 0.25, notes: [{ midi: 0, len: 0.25, staff: top, rest: true }] },
  ])
  const score = extractScore(osmd)
  assert.equal(score.bpm, 90)
  assert.equal(score.steps.length, 2)
  assert.deepEqual(score.steps[0].notes, [
    { midi: 64, length: 0.5, hand: 'right' },
    { midi: 48, length: 0.5, hand: 'left' },
    { midi: 60, length: 0.25, hand: 'right' },
    { midi: 60, length: 0.5, hand: 'left' },
  ])
  assert.deepEqual(score.steps[1].notes, [])
})

test('extractScore: partes de un pentagrama, por la clave', () => {
  const [treble] = staves(1)
  const [bass] = staves(1)
  const [alto] = staves(1)
  const [noClef] = staves(1)
  // ClefEnum de OSMD: G = 0, F = 1, C = 2.
  const osmd = fakeOsmd([treble, bass, alto, noClef], [0, 1, 2, null], [
    {
      time: 0,
      notes: [
        { midi: 72, len: 1, staff: treble },
        { midi: 43, len: 1, staff: bass },
        { midi: 60, len: 1, staff: alto },
        { midi: 55, len: 1, staff: noClef },
      ],
    },
  ])
  assert.deepEqual(
    extractScore(osmd).steps[0].notes.map((n) => [n.midi, n.hand]),
    [
      [72, 'right'],
      [43, 'left'],
      [60, 'right'],
      [55, 'right'],
    ],
  )
})
