// Pruebas de E2-11 y E2-13 (MusicXML roto, acordes sin <voice>, <divisions> inválido).
// Correr con `npm test`. Las partituras de prueba son propias (no tienen derechos de terceros).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DOMParser as XmlDomParser, XMLSerializer } from '@xmldom/xmldom'
import { applyEdit, checkMusicXml, indexNotes, parseMusicXml, serializeMusicXml } from '../src/lib/scoreEdit.ts'

// En el navegador, un XML mal formado nunca se lee bien: acá cualquier error de xmldom corta la lectura.
class StrictParser {
  parseFromString(text: string, type: string) {
    return new XmlDomParser({
      onError: (level: string, message: string) => {
        if (level !== 'warning') throw new Error(message)
      },
    }).parseFromString(text, type as 'application/xml')
  }
}
Object.assign(globalThis, { DOMParser: StrictParser, XMLSerializer })

const head = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0"><part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list><part id="P1">`
const attrs = (divisions: string) =>
  `<attributes><divisions>${divisions}</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>`
const quarter = (step: string) =>
  `<note><pitch><step>${step}</step><octave>5</octave></pitch><duration>2</duration><voice>1</voice><type>quarter</type></note>`
const GOOD = `${head}<measure number="1">${attrs('2')}${quarter('C')}${quarter('D')}${quarter('E')}${quarter('F')}</measure><measure number="2">${quarter('G')}${quarter('A')}${quarter('B')}${quarter('C')}</measure></part></score-partwise>`

// Lo que Chrome mete en la raíz cuando el XML está cortado (y quedaba guardado antes de E2-11).
const CHROME_ERROR =
  '<parsererror xmlns="http://www.w3.org/1999/xhtml" style="display: block"><h3>This page contains the following errors:</h3><div style="font-family:monospace;font-size:12px">error on line 2 at column 900: Premature end of data in tag note</div><h3>Below is a rendering of the page up to the first error.</h3></parsererror>'
const WITH_ERROR = GOOD.replace('<part-list>', `${CHROME_ERROR}<part-list>`)

test('MusicXML entero: se abre tal cual, con la cantidad de compases', () => {
  assert.deepEqual(checkMusicXml(GOOD), { ok: true, xml: GOOD, cleaned: false, measures: 2 })
})

test('MusicXML cortado: no se abre', () => {
  const cut = GOOD.slice(0, GOOD.indexOf('<measure number="2">') + 40)
  assert.deepEqual(checkMusicXml(cut), { ok: false, reason: 'malformed' })
})

test('no es MusicXML o no tiene compases', () => {
  assert.deepEqual(checkMusicXml('<html><body>hola</body></html>'), { ok: false, reason: 'not-score' })
  assert.deepEqual(checkMusicXml(`${head}</part></score-partwise>`), { ok: false, reason: 'empty' })
  const timewise = '<score-timewise><part-list/><measure number="1"><part id="P1"/></measure></score-timewise>'
  assert.deepEqual(checkMusicXml(timewise), { ok: true, xml: timewise, cleaned: false, measures: 1 })
})

test('una guardada con restos de <parsererror>: se limpian', () => {
  const result = checkMusicXml(WITH_ERROR)
  assert.equal(result.ok, true)
  if (!result.ok) return
  assert.equal(result.cleaned, true)
  assert.equal(result.xml, GOOD)
  assert.equal(result.measures, 2)
})

test('al corregir: nunca se guarda un documento con <parsererror>', () => {
  const edit = applyEdit(WITH_ERROR, 0, { kind: 'step', delta: 1 })
  assert.equal(edit.ok, false)
  if (!edit.ok) assert.match(edit.error, /cortada o dañada/)
  assert.equal(applyEdit(GOOD.slice(0, 600), 0, { kind: 'step', delta: 1 }).ok, false)
  assert.throws(() => serializeMusicXml(parseMusicXml(WITH_ERROR)), /parsererror/)
  // Una sana sigue andando y no le aparece nada raro.
  const ok = applyEdit(GOOD, 0, { kind: 'step', delta: 1 })
  assert.equal(ok.ok, true)
  if (ok.ok) assert.equal(ok.xml.includes('parsererror'), false)
})

test('nota de acorde sin <voice>: hereda la voz de la primera del acorde', () => {
  const xml = `${head}<measure number="1">${attrs('2')}
    <note><pitch><step>E</step><octave>5</octave></pitch><duration>8</duration><voice>1</voice><type>whole</type></note>
    <backup><duration>8</duration></backup>
    <note><pitch><step>C</step><octave>4</octave></pitch><duration>8</duration><voice>2</voice><type>whole</type></note>
    <note><chord/><pitch><step>G</step><octave>4</octave></pitch><duration>8</duration><type>whole</type></note>
  </measure></part></score-partwise>`
  const notes = indexNotes(parseMusicXml(xml))
  assert.deepEqual(
    notes.map((n) => [n.step, n.voice, n.chord]),
    [
      ['E', '1', false],
      ['C', '2', false],
      ['G', '2', true],
    ],
  )
  // Una nota común sin <voice> sigue siendo de la voz 1.
  const plain = indexNotes(parseMusicXml(GOOD.replace('<voice>1</voice>', '')))
  assert.equal(plain[0].voice, '1')
})

test('<divisions> en 0, negativo o vacío: sin NaN y sin cambiar figuras', () => {
  for (const bad of ['0', '-2', '']) {
    const xml = `${head}<measure number="1">${attrs(bad)}<note><pitch><step>C</step><octave>5</octave></pitch><duration>0</duration><voice>1</voice><type>whole</type></note></measure></part></score-partwise>`
    const [n] = indexNotes(parseMusicXml(xml))
    assert.equal(n.divisionsOk, false, bad)
    assert.equal(n.divisions, 1)
    assert.ok(Number.isFinite(n.onset))
    for (const op of [{ kind: 'duration', type: 'half' }, { kind: 'dot' }, { kind: 'rest' }, { kind: 'delete' }] as const) {
      const r = applyEdit(xml, 0, op)
      assert.equal(r.ok, false, `${bad} ${op.kind}`)
      if (!r.ok) assert.match(r.error, /divisions/)
    }
    // Cambiar la altura sí se puede.
    const up = applyEdit(xml, 0, { kind: 'step', delta: 1 })
    assert.equal(up.ok, true)
    if (up.ok) assert.equal(up.xml.includes('NaN'), false)
  }
  // Un <divisions> bueno más adelante vuelve a habilitar todo.
  const later = `${head}<measure number="1">${attrs('0')}${quarter('C')}</measure><measure number="2">${attrs('2')}${quarter('D')}${quarter('E')}${quarter('F')}${quarter('G')}</measure></part></score-partwise>`
  const notes = indexNotes(parseMusicXml(later))
  assert.deepEqual(
    notes.map((n) => n.divisionsOk),
    [false, true, true, true, true],
  )
  assert.equal(applyEdit(later, 1, { kind: 'duration', type: 'half' }).ok, true)
})
