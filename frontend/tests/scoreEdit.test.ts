// Pruebas de src/lib/scoreEdit.ts. Correr con `npm test` (node --test, sin navegador).
// La partitura de prueba es propia (no tiene derechos de terceros).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DOMParser, XMLSerializer } from '@xmldom/xmldom'
import { editDocument, indexNotes, describeNote, type EditOp, type NoteInfo } from '../src/lib/scoreEdit.ts'

const note = (body: string) => `<note>${body}</note>`
const pitch = (step: string, octave: number, alter = 0) =>
  `<pitch><step>${step}</step>${alter ? `<alter>${alter}</alter>` : ''}<octave>${octave}</octave></pitch>`
const tuplet = '<time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification>'

// Compás 1: voz 1 = tresillo de corcheas (do mi sol, con barra) + negra la + blanca (do-mi acorde).
//           voz 2 = blanca do + blanca re (con backup).
//           Pentagrama 2, voz 5 = redonda do3.
// Compás 2: voz 1 = negra re ligada a negra re, silencio de blanca.
const XML = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>6</divisions><key><fifths>1</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><staves>2</staves>
        <clef number="1"><sign>G</sign><line>2</line></clef><clef number="2"><sign>F</sign><line>4</line></clef></attributes>
      ${note(`${pitch('C', 5)}<duration>2</duration><voice>1</voice><type>eighth</type>${tuplet}<staff>1</staff><beam number="1">begin</beam><notations><tuplet type="start"/></notations>`)}
      ${note(`${pitch('E', 5)}<duration>2</duration><voice>1</voice><type>eighth</type>${tuplet}<staff>1</staff><beam number="1">continue</beam>`)}
      ${note(`${pitch('G', 5)}<duration>2</duration><voice>1</voice><type>eighth</type>${tuplet}<staff>1</staff><beam number="1">end</beam><notations><tuplet type="stop"/></notations>`)}
      ${note(`${pitch('A', 4)}<duration>6</duration><voice>1</voice><type>quarter</type><staff>1</staff>`)}
      ${note(`${pitch('C', 5)}<duration>12</duration><voice>1</voice><type>half</type><staff>1</staff>`)}
      ${note(`<chord/>${pitch('E', 5)}<duration>12</duration><voice>1</voice><type>half</type><staff>1</staff>`)}
      <backup><duration>24</duration></backup>
      ${note(`${pitch('C', 4)}<duration>12</duration><voice>2</voice><type>half</type><staff>1</staff>`)}
      ${note(`${pitch('D', 4)}<duration>12</duration><voice>2</voice><type>half</type><staff>1</staff>`)}
      <backup><duration>24</duration></backup>
      ${note(`${pitch('C', 3)}<duration>24</duration><voice>5</voice><type>whole</type><staff>2</staff>`)}
    </measure>
    <measure number="2">
      ${note(`${pitch('D', 5)}<duration>6</duration><tie type="start"/><voice>1</voice><type>quarter</type><staff>1</staff><notations><tied type="start"/></notations>`)}
      ${note(`${pitch('D', 5)}<duration>6</duration><tie type="stop"/><voice>1</voice><type>quarter</type><staff>1</staff><notations><tied type="stop"/></notations>`)}
      ${note(`<rest/><duration>12</duration><voice>1</voice><type>half</type><staff>1</staff>`)}
    </measure>
  </part>
</score-partwise>`

function load(xml = XML): Document {
  return new DOMParser().parseFromString(xml, 'application/xml') as unknown as Document
}

function run(op: EditOp, index: number, doc = load()) {
  const result = editDocument(doc, index, op)
  return { doc, result, notes: indexNotes(doc) }
}

const text = (n: NoteInfo, name: string) => n.el.getElementsByTagName(name)[0]?.textContent ?? null
const serialize = (doc: Document) => new XMLSerializer().serializeToString(doc as unknown as Node)

test('indexa notas con voces, acordes, tresillos y pentagramas', () => {
  const notes = indexNotes(load())
  assert.equal(notes.length, 12)
  assert.deepEqual(
    notes.slice(0, 6).map((n) => [n.voice, Math.round(n.onset * 1000) / 1000, n.chord]),
    [
      ['1', 0, false],
      ['1', 0.083, false],
      ['1', 0.167, false],
      ['1', 0.25, false],
      ['1', 0.5, false],
      ['1', 0.5, true],
    ],
  )
  assert.deepEqual([notes[6].voice, notes[6].onset, notes[7].onset], ['2', 0, 0.5])
  assert.deepEqual([notes[8].staff, notes[8].voice, notes[8].midi], [2, '5', 48])
  assert.deepEqual(notes[0].tuplet, [3, 2])
  assert.equal(describeNote(notes[0]), 'Do5 · corchea · tresillo')
  assert.equal(describeNote(notes[11]), 'Silencio de blanca')
})

test('subir un grado usa la armadura (mi → fa♯ en sol mayor)', () => {
  const { result, notes } = run({ kind: 'step', delta: 1 }, 1)
  assert.deepEqual(result, { ok: true, selected: 1 })
  assert.deepEqual([notes[1].step, notes[1].alter, notes[1].octave], ['F', 1, 5])
})

test('bajar un grado de do pasa a si de la octava de abajo', () => {
  const { notes } = run({ kind: 'step', delta: -1 }, 0)
  assert.deepEqual([notes[0].step, notes[0].octave, notes[0].midi], ['B', 4, 71])
})

test('semitono arriba y abajo', () => {
  assert.equal(run({ kind: 'semitone', delta: 1 }, 3).notes[3].midi, 70)
  const down = run({ kind: 'semitone', delta: -1 }, 0).notes[0]
  assert.deepEqual([down.step, down.alter, down.octave], ['B', 0, 4])
})

test('alteraciones', () => {
  const sharp = run({ kind: 'alter', alter: 1 }, 3).notes[3]
  assert.deepEqual([sharp.step, sharp.alter, sharp.midi], ['A', 1, 70])
  const doc = load()
  editDocument(doc, 3, { kind: 'alter', alter: -1 })
  editDocument(doc, 3, { kind: 'alter', alter: 0 })
  assert.equal(indexNotes(doc)[3].midi, 69)
})

test('cambiar la figura corre el backup y no mueve las otras voces', () => {
  const { result, notes } = run({ kind: 'duration', type: 'half' }, 3)
  assert.ok(result.ok)
  assert.equal(text(notes[3], 'duration'), '12')
  assert.equal(text(notes[3], 'type'), 'half')
  // La voz 2 sigue empezando en 0 y la del pentagrama 2 también.
  assert.equal(notes[6].onset, 0)
  assert.equal(notes[8].onset, 0)
  // El acorde que seguía se corre en la voz 1.
  assert.equal(notes[4].onset, 0.75)
})

test('cambiar la figura de un acorde cambia todas sus notas', () => {
  const { notes } = run({ kind: 'duration', type: 'quarter' }, 5)
  assert.equal(text(notes[4], 'type'), 'quarter')
  assert.equal(text(notes[5], 'type'), 'quarter')
  assert.equal(text(notes[5], 'duration'), '6')
  assert.equal(notes[6].onset, 0)
})

test('puntillo, y figuras que no entran en las divisions', () => {
  const dotted = run({ kind: 'dot' }, 3).notes
  assert.equal(text(dotted[3], 'duration'), '9')
  assert.equal(dotted[3].el.getElementsByTagName('dot').length, 1)
  // Una semicorchea con divisions = 6 no da entero (1,5): se agrandan las divisions de la parte.
  const { notes } = run({ kind: 'duration', type: '16th' }, 3)
  assert.equal(notes[3].divisions, 12)
  assert.equal(text(notes[3], 'duration'), '3')
  assert.equal(text(notes[0], 'duration'), '4') // la corchea de tresillo sigue durando lo mismo
  assert.equal(text(notes[8], 'duration'), '48')
  assert.equal(notes[6].onset, 0)
  assert.equal(notes[4].onset, 0.3125)
})

test('el tresillo se mantiene al cambiar la figura', () => {
  const { notes } = run({ kind: 'duration', type: 'quarter' }, 0)
  assert.equal(text(notes[0], 'duration'), '4') // negra de tresillo = 6 × 2/3
  assert.ok(notes[0].tuplet)
})

test('las barras se rearman al cambiar una corchea', () => {
  const { notes } = run({ kind: 'duration', type: 'quarter' }, 2)
  const beams = (n: NoteInfo) => Array.from(n.el.getElementsByTagName('beam')).map((b) => b.textContent)
  assert.deepEqual(beams(notes[0]), ['begin'])
  assert.deepEqual(beams(notes[1]), ['end'])
  assert.deepEqual(beams(notes[2]), [])
  // Con semicorcheas, segundo nivel.
  const doc = load()
  editDocument(doc, 0, { kind: 'duration', type: '16th' })
  editDocument(doc, 1, { kind: 'duration', type: '16th' })
  const n2 = indexNotes(doc)
  assert.deepEqual(beams(n2[0]), ['begin', 'begin'])
  assert.deepEqual(beams(n2[1]), ['continue', 'end'])
  assert.deepEqual(beams(n2[2]), ['end'])
})

test('una negra que vuelve a ser corchea se une otra vez con sus vecinas', () => {
  const doc = load()
  editDocument(doc, 1, { kind: 'duration', type: 'quarter' })
  const beams = (n: NoteInfo) => Array.from(n.el.getElementsByTagName('beam')).map((b) => b.textContent)
  assert.deepEqual(indexNotes(doc).slice(0, 3).map(beams), [[], [], []])
  editDocument(doc, 1, { kind: 'duration', type: 'eighth' })
  assert.deepEqual(indexNotes(doc).slice(0, 3).map(beams), [['begin'], ['continue'], ['end']])
  // Una negra que pasa a blanca no toca las barras de nadie.
  const other = load()
  editDocument(other, 3, { kind: 'duration', type: 'half' })
  assert.deepEqual(indexNotes(other).slice(0, 4).map(beams), [['begin'], ['continue'], ['end'], []])
})

test('pasar a silencio y volver a nota', () => {
  const { result, notes } = run({ kind: 'rest' }, 3)
  assert.deepEqual(result, { ok: true, selected: 3 })
  assert.ok(notes[3].rest)
  assert.equal(text(notes[3], 'duration'), '6')
  const back = editDocument(notes[3].el.ownerDocument!, 3, { kind: 'rest' })
  assert.ok(back.ok)
  const again = indexNotes(notes[3].el.ownerDocument!)[3]
  assert.deepEqual([again.step, again.octave, again.rest], ['B', 4, false]) // línea del medio en clave de sol
})

test('silencio en un acorde: todo el acorde queda en silencio', () => {
  const { notes } = run({ kind: 'rest' }, 5)
  assert.equal(notes.length, 11)
  assert.ok(notes[4].rest)
  assert.equal(notes[5].voice, '2')
})

test('borrar: nota sola → silencio; nota de acorde → se saca', () => {
  const single = run({ kind: 'delete' }, 3)
  assert.ok(single.notes[3].rest)
  const chord = run({ kind: 'delete' }, 5)
  assert.equal(chord.notes.length, 11)
  assert.deepEqual(chord.result, { ok: true, selected: 4 })
  assert.equal(chord.notes[4].midi, 72)
  // Borrar la primera del acorde: queda la otra, con las barras/tresillos de la primera.
  const head = run({ kind: 'delete' }, 4)
  assert.equal(head.notes[4].midi, 76)
  assert.equal(head.notes[4].chord, false)
  assert.equal(run({ kind: 'delete' }, 11).result.ok, false)
})

test('agregar y sacar notas del acorde', () => {
  const { result, notes } = run({ kind: 'chordAdd' }, 3)
  assert.deepEqual(result, { ok: true, selected: 4 })
  assert.equal(notes.length, 13)
  assert.deepEqual([notes[4].chord, notes[4].step, notes[4].octave, text(notes[4], 'duration')], [true, 'C', 5, '6'])
  // En un acorde: una tercera arriba de la más aguda (mi5 → sol5).
  const add = run({ kind: 'chordAdd' }, 4)
  assert.deepEqual(add.result, { ok: true, selected: 6 })
  assert.equal(add.notes[6].midi, 79)
  assert.equal(run({ kind: 'chordRemove' }, 3).result.ok, false)
  const removed = run({ kind: 'chordRemove' }, 5)
  assert.equal(removed.notes.length, 11)
})

test('cambiar la altura de una nota ligada saca la ligadura de las dos', () => {
  const { notes } = run({ kind: 'step', delta: 1 }, 9)
  assert.equal(notes[9].el.getElementsByTagName('tie').length, 0)
  assert.equal(notes[9].el.getElementsByTagName('tied').length, 0)
  assert.equal(notes[10].el.getElementsByTagName('tie').length, 0)
  assert.equal(notes[10].el.getElementsByTagName('notations').length, 0)
})

test('el resto del documento no cambia', () => {
  const doc = load()
  const before = serialize(doc)
  editDocument(doc, 3, { kind: 'semitone', delta: 1 })
  editDocument(doc, 3, { kind: 'semitone', delta: -1 })
  // El la volvió a ser la natural: el XML es igual salvo espacios.
  assert.equal(serialize(doc).replace(/\s+/g, ''), before.replace(/\s+/g, ''))
})

test('el orden de los elementos de <note> respeta la DTD', () => {
  const { notes } = run({ kind: 'chordAdd' }, 0)
  const names = Array.from(notes[1].el.childNodes)
    .filter((n) => n.nodeType === 1)
    .map((n) => n.nodeName)
  assert.deepEqual(names, ['chord', 'pitch', 'duration', 'voice', 'type', 'time-modification', 'staff'])
})
