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

// ---------- Figuras (E2-10: como MuseScore, el compás queda completo) ----------

/** Un compás de 4/4 con `divisions` = 2: voz 1 en el pentagrama 1 y redonda en la voz 5 (pentagrama 2). */
const measureXml = (voice1: string, opts: { divisions?: number; time?: [number, number]; extra?: string } = {}) => {
  const [beats, beatType] = opts.time ?? [4, 4]
  const divisions = opts.divisions ?? 2
  const whole = (divisions * 4 * beats) / beatType
  return `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>${divisions}</divisions><key><fifths>0</fifths></key><time><beats>${beats}</beats><beat-type>${beatType}</beat-type></time><staves>2</staves>
        <clef number="1"><sign>G</sign><line>2</line></clef><clef number="2"><sign>F</sign><line>4</line></clef></attributes>
      ${voice1}
      ${opts.extra ?? ''}
      <backup><duration>@@BACKUP@@</duration></backup>
      ${note(`${pitch('C', 3)}<duration>${whole}</duration><voice>5</voice><type>whole</type><staff>2</staff>`)}
    </measure>
  </part>
</score-partwise>`
}
/** Nota de la voz 1. `dur` en unidades de `divisions`. */
const v1 = (step: string, dur: number, type: string, more = '') =>
  note(`${pitch(step, 5)}<duration>${dur}</duration><voice>1</voice><type>${type}</type>${more}<staff>1</staff>`)
/** Arma el compás y pone el `<backup>` justo (lo que dura la voz 1). */
const build = (notes: [string, number, string, string?][], opts: Parameters<typeof measureXml>[1] = {}) =>
  measureXml(notes.map(([s, d, t, m]) => v1(s, d, t, m)).join(''), opts).replace(
    '@@BACKUP@@',
    String(notes.reduce((sum, [, d]) => sum + d, 0)),
  )
const QUARTERS = build([
  ['C', 2, 'quarter'],
  ['D', 2, 'quarter'],
  ['E', 2, 'quarter'],
  ['F', 2, 'quarter'],
])

/** Voz 1 del compás 1 (sin la voz 5): `[nombre, figura, puntillos, silencio]` en orden. */
const voice1 = (doc: Document) =>
  indexNotes(doc)
    .filter((n) => n.measure === 0 && n.voice === '1')
    .map((n) => `${n.rest ? 'silencio' : n.step}${n.chord ? '+' : ''} ${n.type}${'.'.repeat(n.dots)}`)

/**
 * Cada voz de cada compás va de 0 a `length` (en redondas) sin huecos ni encimadas: así los
 * `<backup>` cuadran y las otras voces no se movieron.
 */
function assertComplete(doc: Document, length: number | number[] = 1) {
  const notes = indexNotes(doc).filter((n) => !n.grace && !n.chord)
  const byVoice = new Map<string, NoteInfo[]>()
  for (const n of notes) {
    const key = `${n.measure}/${n.voice}`
    byVoice.set(key, [...(byVoice.get(key) ?? []), n])
  }
  for (const [key, list] of byVoice) {
    const measure = Number(key.split('/')[0])
    const expected = Array.isArray(length) ? length[measure] : length
    let pos = 0
    for (const n of list) {
      assert.ok(Math.abs(n.onset - pos) < 1e-9, `voz ${key}: nota ${n.index} empieza en ${n.onset}, esperaba ${pos}`)
      pos += Number(text(n, 'duration')) / (n.divisions * 4)
    }
    assert.ok(Math.abs(pos - expected) < 1e-9, `voz ${key}: dura ${pos}, esperaba ${expected}`)
  }
}

test('alargar una negra a blanca se come la nota siguiente', () => {
  const doc = load(QUARTERS)
  assert.deepEqual(editDocument(doc, 0, { kind: 'duration', type: 'half' }), { ok: true, selected: 0 })
  assert.deepEqual(voice1(doc), ['C half', 'E quarter', 'F quarter'])
  assert.equal(text(indexNotes(doc)[0], 'duration'), '4')
  assertComplete(doc)
})

test('alargar se come varias notas (redonda: el compás entero)', () => {
  const doc = load(QUARTERS)
  editDocument(doc, 0, { kind: 'duration', type: 'whole' })
  assert.deepEqual(voice1(doc), ['C whole'])
  assertComplete(doc)
})

test('alargar comiendo parte de una nota: lo que queda pasa a silencio', () => {
  // Puntillo a la primera negra: se come media negra del re, que queda como silencio de corchea.
  const doc = load(QUARTERS)
  editDocument(doc, 0, { kind: 'dot' })
  assert.deepEqual(voice1(doc), ['C quarter.', 'silencio eighth', 'E quarter', 'F quarter'])
  assertComplete(doc)
  // Blanca sobre una negra y una blanca: de la blanca queda una negra de silencio.
  const other = load(
    build([
      ['C', 2, 'quarter'],
      ['D', 2, 'quarter'],
      ['E', 4, 'half'],
    ]),
  )
  editDocument(other, 1, { kind: 'duration', type: 'half' })
  assert.deepEqual(voice1(other), ['C quarter', 'D half', 'silencio quarter'])
  assertComplete(other)
})

test('no pasa de la barra de compás: avisa qué es lo más largo que entra', () => {
  const doc = load(QUARTERS)
  const before = serialize(doc)
  assert.deepEqual(editDocument(doc, 2, { kind: 'duration', type: 'whole' }), {
    ok: false,
    error: 'Una redonda no entra en lo que queda del compás: como mucho, una blanca.',
  })
  assert.deepEqual(editDocument(doc, 1, { kind: 'duration', type: 'whole' }), {
    ok: false,
    error: 'Una redonda no entra en lo que queda del compás: como mucho, una blanca con puntillo.',
  })
  // Puntillo a la última negra: no entra.
  assert.equal(editDocument(doc, 3, { kind: 'dot' }).ok, false)
  assert.equal(serialize(doc), before)
})

test('acortar deja el hueco como silencio justo después', () => {
  const doc = load(QUARTERS)
  editDocument(doc, 0, { kind: 'duration', type: 'eighth' })
  assert.deepEqual(voice1(doc), ['C eighth', 'silencio eighth', 'D quarter', 'E quarter', 'F quarter'])
  assertComplete(doc)
  // De redonda a negra: silencios de negra y blanca (cada uno en su lugar del compás, como MuseScore).
  const whole = load(QUARTERS)
  editDocument(whole, 0, { kind: 'duration', type: 'whole' })
  editDocument(whole, 0, { kind: 'duration', type: 'quarter' })
  assert.deepEqual(voice1(whole), ['C quarter', 'silencio quarter', 'silencio half'])
  assertComplete(whole)
  // Sacar el puntillo también deja silencio.
  const dotted = load(QUARTERS)
  editDocument(dotted, 0, { kind: 'dot' })
  editDocument(dotted, 0, { kind: 'dot' })
  assert.deepEqual(voice1(dotted), ['C quarter', 'silencio eighth', 'silencio eighth', 'E quarter', 'F quarter'])
  assertComplete(dotted)
})

test('con dos voces: la otra voz no se mueve y los backup cuadran', () => {
  // La negra la (voz 1) pasa a blanca: se come la mitad del acorde do-mi, que queda como silencio.
  const { result, notes, doc } = run({ kind: 'duration', type: 'half' }, 3)
  assert.ok(result.ok)
  assert.equal(text(notes[3], 'duration'), '12')
  assert.equal(text(notes[3], 'type'), 'half')
  assert.ok(notes[4].rest)
  assert.equal(text(notes[4], 'type'), 'quarter')
  assert.deepEqual(
    notes.filter((n) => n.voice !== '1').map((n) => [n.voice, n.onset]),
    [
      ['2', 0],
      ['2', 0.5],
      ['5', 0],
    ],
  )
  assertComplete(doc)
  // Acortar en la voz 1 tampoco mueve las otras.
  const short = run({ kind: 'duration', type: 'eighth' }, 3)
  assert.deepEqual(
    short.notes.filter((n) => n.voice !== '1').map((n) => n.onset),
    [0, 0.5, 0],
  )
  assertComplete(short.doc)
})

test('acordes: cambia todo el acorde y se come o deja silencio igual', () => {
  const { notes, doc } = run({ kind: 'duration', type: 'quarter' }, 5)
  assert.equal(text(notes[4], 'type'), 'quarter')
  assert.equal(text(notes[5], 'type'), 'quarter')
  assert.equal(text(notes[5], 'duration'), '6')
  assert.ok(notes[6].rest)
  assert.equal(notes[7].voice, '2')
  assertComplete(doc)
  // Un acorde que se alarga se come la nota siguiente.
  const chordDoc = load(QUARTERS)
  editDocument(chordDoc, 0, { kind: 'chordAdd' })
  editDocument(chordDoc, 1, { kind: 'duration', type: 'half' })
  assert.deepEqual(voice1(chordDoc), ['C half', 'E+ half', 'E quarter', 'F quarter'])
  assertComplete(chordDoc)
  // Y se avisa si no entra.
  assert.equal(run({ kind: 'duration', type: 'whole' }, 4).result.ok, false)
})

test('figuras que no entran en las divisions las agrandan', () => {
  // Semicorchea con divisions = 6 no da entero (1,5): se agrandan las divisions de la parte.
  const { notes, doc } = run({ kind: 'duration', type: '16th' }, 3)
  assert.equal(notes[3].divisions, 12)
  assert.equal(text(notes[3], 'duration'), '3')
  assert.equal(text(notes[0], 'duration'), '4') // la corchea de tresillo sigue durando lo mismo
  assert.equal(text(notes[10], 'duration'), '48')
  // Silencios de semicorchea y corchea hasta el acorde.
  assert.deepEqual(
    [notes[4], notes[5]].map((n) => [n.rest, text(n, 'type'), text(n, 'duration')]),
    [
      [true, '16th', '3'],
      [true, 'eighth', '6'],
    ],
  )
  assert.equal(notes[6].onset, 0.5)
  assertComplete(doc)
})

test('tresillos: se mantienen completos', () => {
  // Primera corchea del tresillo → negra de tresillo: se come la segunda.
  const first = run({ kind: 'duration', type: 'quarter' }, 0)
  assert.equal(text(first.notes[0], 'duration'), '4') // negra de tresillo = 6 × 2/3
  assert.ok(first.notes[0].tuplet)
  assert.deepEqual(
    first.notes.slice(0, 3).map((n) => n.step),
    ['C', 'G', 'A'],
  )
  assertComplete(first.doc)
  // La del medio → negra: se come la última, y el fin del tresillo pasa a ella.
  const middle = run({ kind: 'duration', type: 'quarter' }, 1)
  assert.equal(middle.notes[1].el.getElementsByTagName('tuplet')[0]?.getAttribute('type'), 'stop')
  assert.equal(middle.notes[2].step, 'A')
  assertComplete(middle.doc)
  // La última no se puede alargar: el tresillo se terminaría.
  assert.deepEqual(run({ kind: 'duration', type: 'quarter' }, 2).result, {
    ok: false,
    error: 'Una negra no entra dentro del tresillo: como mucho, una corchea.',
  })
  // Acortar dentro del tresillo: silencio de semicorchea de tresillo, con el tresillo.
  const short = run({ kind: 'duration', type: '16th' }, 2)
  const rest = short.notes[3]
  assert.ok(rest.rest)
  assert.deepEqual(rest.tuplet, [3, 2])
  assert.equal(text(rest, 'duration'), '1')
  assert.equal(rest.el.getElementsByTagName('tuplet')[0]?.getAttribute('type'), 'stop')
  assert.equal(short.notes[2].el.getElementsByTagName('tuplet').length, 0)
  assertComplete(short.doc)
})

test('una nota común no corta un tresillo por la mitad', () => {
  const xml = build([
    ['C', 6, 'quarter'],
    ['D', 2, 'eighth', `${tuplet}`],
    ['E', 2, 'eighth', `${tuplet}`],
    ['F', 2, 'eighth', `${tuplet}`],
    ['G', 12, 'half'],
  ], { divisions: 6 })
  const doc = load(xml)
  const cut = editDocument(doc, 0, { kind: 'dot' })
  assert.equal(cut.ok, false)
  assert.match((cut as { error: string }).error, /tresillo por la mitad/)
  // Se come el tresillo entero: está bien.
  assert.ok(editDocument(doc, 0, { kind: 'duration', type: 'half' }).ok)
  assert.deepEqual(voice1(doc), ['C half', 'G half'])
  assertComplete(doc)
})

test('compás largo o corto por la lectura: no empeora', () => {
  const long = build([
    ['C', 2, 'quarter'],
    ['D', 2, 'quarter'],
    ['E', 2, 'quarter'],
    ['F', 2, 'quarter'],
    ['G', 2, 'quarter'],
  ])
  // Alargar se come lo que sigue: la voz sigue durando 5/4 (no 6/4).
  const a = load(long)
  editDocument(a, 0, { kind: 'duration', type: 'half' })
  assert.deepEqual(voice1(a), ['C half', 'E quarter', 'F quarter', 'G quarter'])
  // Acortar en un compás largo achica lo que sobra en vez de poner silencio.
  const b = load(long)
  editDocument(b, 0, { kind: 'duration', type: 'eighth' })
  assert.deepEqual(voice1(b), ['C eighth', 'D quarter', 'E quarter', 'F quarter', 'G quarter'])
  // En los dos, la redonda de la otra voz sigue en su lugar.
  for (const doc of [a, b]) assert.equal(indexNotes(doc).find((n) => n.voice === '5')!.onset, 0)
  // Compás corto: la última nota puede alargarse hasta la barra y lo completa.
  const short = load(
    build([
      ['C', 2, 'quarter'],
      ['D', 2, 'quarter'],
      ['E', 2, 'quarter'],
    ]),
  )
  assert.ok(editDocument(short, 2, { kind: 'duration', type: 'half' }).ok)
  assertComplete(short)
})

test('compases compuestos: silencios con puntillo', () => {
  const doc = load(
    build(
      [
        ['C', 3, 'quarter', '<dot/>'],
        ['D', 3, 'quarter', '<dot/>'],
      ],
      { time: [6, 8] },
    ),
  )
  editDocument(doc, 0, { kind: 'duration', type: 'eighth' })
  assert.deepEqual(voice1(doc), ['C eighth', 'silencio quarter', 'D quarter.'])
  editDocument(doc, 2, { kind: 'duration', type: 'eighth' })
  assert.deepEqual(voice1(doc), ['C eighth', 'silencio quarter', 'D eighth', 'silencio quarter'])
  assertComplete(doc, 0.75)
})

const BEAMED = build([
  ['C', 1, 'eighth', '<beam number="1">begin</beam>'],
  ['D', 1, 'eighth', '<beam number="1">continue</beam>'],
  ['E', 1, 'eighth', '<beam number="1">continue</beam>'],
  ['F', 1, 'eighth', '<beam number="1">end</beam>'],
  ['G', 4, 'half'],
])
const beams = (n: NoteInfo) => Array.from(n.el.getElementsByTagName('beam')).map((b) => b.textContent)

test('las barras se rearman al cambiar una corchea', () => {
  // Corchea → negra: se come la siguiente y las otras dos siguen unidas.
  const doc = load(BEAMED)
  editDocument(doc, 0, { kind: 'duration', type: 'quarter' })
  const notes = indexNotes(doc)
  assert.deepEqual(voice1(doc), ['C quarter', 'E eighth', 'F eighth', 'G half'])
  assert.deepEqual(notes.slice(0, 3).map(beams), [[], ['begin'], ['end']])
  assertComplete(doc)
  // Con semicorcheas, segundo nivel (y el silencio corta la barra).
  const sixteenth = load(BEAMED)
  editDocument(sixteenth, 1, { kind: 'duration', type: '16th' })
  const n2 = indexNotes(sixteenth)
  assert.deepEqual(voice1(sixteenth).slice(0, 3), ['C eighth', 'D 16th', 'silencio 16th'])
  assert.deepEqual(n2.slice(0, 5).map(beams), [['begin'], ['end', 'backward hook'], [], ['begin'], ['end']])
  assertComplete(sixteenth)
})

test('una negra que vuelve a ser corchea se une otra vez con sus vecinas', () => {
  const doc = load(
    build([
      ['C', 1, 'eighth', '<beam number="1">begin</beam>'],
      ['D', 1, 'eighth', '<beam number="1">end</beam>'],
      ['E', 2, 'quarter'],
      ['F', 4, 'half'],
    ]),
  )
  editDocument(doc, 1, { kind: 'duration', type: 'quarter' })
  // Se comió la mitad de la negra mi: queda silencio de corchea.
  assert.deepEqual(voice1(doc), ['C eighth', 'D quarter', 'silencio eighth', 'F half'])
  assert.deepEqual(indexNotes(doc).slice(0, 3).map(beams), [[], [], []])
  editDocument(doc, 1, { kind: 'duration', type: 'eighth' })
  assert.deepEqual(voice1(doc), ['C eighth', 'D eighth', 'silencio eighth', 'silencio eighth', 'F half'])
  assert.deepEqual(indexNotes(doc).slice(0, 2).map(beams), [['begin'], ['end']])
  assertComplete(doc)
})

test('cambiar la figura de un adorno no mueve nada', () => {
  const doc = load(
    build([
      ['C', 2, 'quarter'],
      ['D', 2, 'quarter'],
      ['E', 2, 'quarter'],
      ['F', 2, 'quarter'],
    ]).replace('<note><pitch><step>D', `<note><grace/>${pitch('B', 4)}<voice>1</voice><type>eighth</type><staff>1</staff></note><note><pitch><step>D`),
  )
  const grace = indexNotes(doc).findIndex((n) => n.grace)
  assert.ok(editDocument(doc, grace, { kind: 'duration', type: '16th' }).ok)
  assert.equal(text(indexNotes(doc)[grace], 'type'), '16th')
  assertComplete(doc)
  // Y una nota que se come la siguiente se lleva su adorno.
  editDocument(doc, 0, { kind: 'duration', type: 'half' })
  assert.deepEqual(voice1(doc), ['C half', 'E quarter', 'F quarter'])
  assertComplete(doc)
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
