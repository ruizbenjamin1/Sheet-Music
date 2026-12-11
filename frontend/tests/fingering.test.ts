// Pruebas de la digitación (E5-05): src/lib/fingering.ts, que una corrección saque el dedo sugerido
// (src/lib/scoreEdit.ts) y que el dedo llegue hasta las teclas (extractScore, activeKeys, práctica).
// Correr con `npm test` (node --test, sin navegador). La partitura de prueba es propia.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DOMParser, XMLSerializer } from '@xmldom/xmldom'
import type { OpenSheetMusicDisplay } from 'opensheetmusicdisplay'
import {
  countSuggestedFingerings,
  fingerOfNote,
  parseFinger,
  removeSuggestedFingering,
  stripSuggestedFingerings,
  withoutFingerings,
} from '../src/lib/fingering.ts'
import { applyEdit } from '../src/lib/scoreEdit.ts'
import { clearActiveKeys, getActiveKeys, keysGeneration, pressKeys, addNote } from '../src/lib/activeKeys.ts'
import { extractScore } from '../src/lib/playback.ts'
import { expectedNotes } from '../src/lib/practice.ts'

Object.assign(globalThis, { DOMParser, XMLSerializer })

let ids = 0
// Como lo escribe el backend: cada dedo sugerido en su propio <technical id="sug-N">.
const suggested = (n: number, placement = 'above') =>
  `<notations><technical id="sug-${++ids}"><fingering placement="${placement}">${n}</fingering></technical></notations>`
const note = (step: string, extra = '', chord = false) =>
  `<note>${chord ? '<chord/>' : ''}<pitch><step>${step}</step><octave>4</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type><staff>1</staff>${extra}</note>`

// Do (dedo sugerido 1) · acorde Mi-Sol (2 y 4 sugeridos) · La con dedo escrito a mano (3, con
// placement, como los de MuseScore) y una ligadura · Si sin dedo.
const XML = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>
  <part id="P1"><measure number="1">
    <attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
    ${note('C', suggested(1))}
    ${note('E', suggested(2))}
    ${note('G', suggested(4), true)}
    ${note('A', `<notations><tied type="start"/><technical><fingering placement="below">3</fingering></technical></notations>`)}
    ${note('B')}
  </measure></part>
</score-partwise>`

const parse = (xml: string) => new DOMParser().parseFromString(xml, 'application/xml') as unknown as Document
const notesOf = (xml: string) => Array.from(parse(xml).getElementsByTagName('note'))

test('parseFinger: 1 a 5; con sustitución vale el primero; lo demás no', () => {
  assert.equal(parseFinger('3'), 3)
  assert.equal(parseFinger(' 2-1 '), 2)
  assert.equal(parseFinger(5), 5)
  for (const bad of ['0', '6', '12', '', 'x', null, undefined]) assert.equal(parseFinger(bad), undefined)
})

test('fingerOfNote y countSuggestedFingerings', () => {
  const notes = notesOf(XML)
  assert.deepEqual(
    notes.map((n) => fingerOfNote(n)),
    [1, 2, 4, 3, undefined],
  )
  assert.equal(countSuggestedFingerings(XML), 3)
})

test('quitar los sugeridos deja los escritos a mano y la ligadura', () => {
  const doc = parse(XML)
  assert.equal(stripSuggestedFingerings(doc), 3)
  const notes = Array.from(doc.getElementsByTagName('note'))
  assert.deepEqual(
    notes.map((n) => fingerOfNote(n)),
    [undefined, undefined, undefined, 3, undefined],
  )
  // Sin <notations> vacíos en las que solo tenían el dedo.
  assert.equal(notes[0].getElementsByTagName('notations').length, 0)
  assert.equal(notes[3].getElementsByTagName('tied').length, 1)
  assert.equal(removeSuggestedFingering(notes[3]), 0)
})

test('withoutFingerings: la copia para dibujar no tiene ningún dedo y las notas son las mismas', () => {
  const copy = withoutFingerings(XML)
  assert.equal(/<fingering/.test(copy), false)
  assert.equal(notesOf(copy).length, notesOf(XML).length)
  assert.equal(copy.includes('<tied type="start"/>'), true)
})

test('corregir una nota le saca el dedo sugerido (a todo su acorde) y deja los demás', () => {
  // Subir el Mi (índice 1) un grado: el acorde Mi-Sol pierde los dedos sugeridos.
  const r = applyEdit(XML, 1, { kind: 'step', delta: 1 })
  assert.ok(r.ok)
  assert.deepEqual(
    notesOf(r.xml).map((n) => fingerOfNote(n)),
    [1, undefined, undefined, 3, undefined],
  )
  // Corregir el La (dedo a mano): queda.
  const r2 = applyEdit(XML, 3, { kind: 'semitone', delta: 1 })
  assert.ok(r2.ok)
  assert.equal(fingerOfNote(notesOf(r2.xml)[3]), 3)
  assert.equal(countSuggestedFingerings(r2.xml), 3)
  // Pasar a silencio el Do: sin dedo.
  const r3 = applyEdit(XML, 0, { kind: 'rest' })
  assert.ok(r3.ok)
  assert.equal(fingerOfNote(notesOf(r3.xml)[0]), undefined)
})

test('addNote: al juntar dos voces queda el dedo que haya', () => {
  const notes: { midi: number; hand: 'right' | 'left'; length: number; finger?: number }[] = []
  addNote(notes, { midi: 60, hand: 'right', length: 0.25 })
  addNote(notes, { midi: 60, hand: 'right', length: 0.5, finger: 2 })
  assert.deepEqual(notes, [{ midi: 60, hand: 'right', length: 0.5, finger: 2 }])
})

test('teclas que suenan: llevan el dedo si la nota lo tiene', () => {
  clearActiveKeys()
  const gen = keysGeneration()
  pressKeys([{ midi: 60, hand: 'right', finger: 1 }, { midi: 48, hand: 'left' }], gen)
  assert.deepEqual(
    getActiveKeys().map(({ midi, finger }) => ({ midi, finger })),
    [
      { midi: 48, finger: undefined },
      { midi: 60, finger: 1 },
    ],
  )
  assert.equal('finger' in getActiveKeys()[0], false)
  clearActiveKeys()
})

test('extractScore y la práctica: el dedo de OSMD (Note.Fingering) llega a las notas esperadas', () => {
  const instrument = { Staves: [] as unknown[] }
  const staff = { ParentInstrument: instrument }
  instrument.Staves.push(staff)
  const steps = [
    [
      { midi: 60, finger: '1' },
      { midi: 64, finger: undefined },
    ],
  ]
  let pos = 0
  const osmd = {
    cursor: {
      Iterator: {
        get EndReached() {
          return pos >= steps.length
        },
        currentTimeStamp: { RealValue: 0 },
        CurrentMeasureIndex: 0,
        get CurrentVoiceEntries() {
          return steps[pos].map((n) => ({
            IsGrace: false,
            Notes: [
              {
                halfTone: n.midi - 12,
                Length: { RealValue: 0.25 },
                isRest: () => false,
                NoteTie: undefined,
                ParentStaff: staff,
                Fingering: n.finger === undefined ? undefined : { value: n.finger },
              },
            ],
          }))
        },
      },
      hide() {},
      reset() {
        pos = 0
      },
      next() {
        pos++
      },
    },
    Sheet: { DefaultStartTempoInBpm: 100, Staves: [staff], SourceMeasures: [] },
  } as unknown as OpenSheetMusicDisplay
  const score = extractScore(osmd)
  assert.deepEqual(score.steps[0].notes, [
    { midi: 60, length: 0.25, hand: 'right', finger: 1 },
    { midi: 64, length: 0.25, hand: 'right' },
  ])
  assert.deepEqual(expectedNotes(score, 0, ['right']), [
    { midi: 60, hand: 'right', finger: 1 },
    { midi: 64, hand: 'right' },
  ])
})
