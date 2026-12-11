// Pruebas de src/lib/explain.ts (Entender, E5-04) y del final de "Escuchar esta parte"
// (endStepOfMeasure en src/lib/playback.ts). Correr con `npm test` (node --test, sin navegador).
// La partitura de prueba es propia (sin derechos de terceros).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DOMParser, XMLSerializer } from '@xmldom/xmldom'
import { cleanExplanation, contentKey, measuresText, partsAt, rangeText } from '../src/lib/explain.ts'
import { endStepOfMeasure, type PlayScore } from '../src/lib/playback.ts'

Object.assign(globalThis, { DOMParser, XMLSerializer })

const RAW = {
  summary: '  Una pieza en Do mayor.  ',
  key_points: ['Dos frases', '', 3],
  sections: [
    { start: 1, end: 4, label: 'A', title: 'La pregunta', text: 'Sube y baja.' },
    { start: 5, end: 99, label: 'B', title: 'La respuesta', text: 'Cierra.' },
    { start: 0, end: 2, label: 'X', title: 'Fuera', text: 'No existe.' },
    'basura',
  ],
  phrases: [{ start: 1, end: 4, text: 'Primera frase.' }, { start: 3, text: '' }],
  difficulties: [
    { measures: [8, 4, 4, 20], text: 'El puntillo.' },
    { measures: [], text: 'Contar despacio.' },
    { measures: [2], text: '' },
  ],
  practice_tips: ['Manos separadas.'],
  source: 'simple',
  fallback: true,
}

test('cleanExplanation: recorta textos, descarta partes fuera de la partitura y ordena compases', () => {
  const e = cleanExplanation(RAW, 8)
  assert.ok(e)
  assert.equal(e.summary, 'Una pieza en Do mayor.')
  assert.deepEqual(e.key_points, ['Dos frases'])
  assert.deepEqual(
    e.sections.map((s) => [s.label, s.start, s.end]),
    [
      ['A', 1, 4],
      ['B', 5, 8],
    ],
  )
  assert.deepEqual(e.phrases, [{ start: 1, end: 4, text: 'Primera frase.' }])
  assert.deepEqual(e.difficulties, [
    { measures: [4, 8], text: 'El puntillo.' },
    { measures: [], text: 'Contar despacio.' },
  ])
  assert.equal(e.source, 'simple')
  assert.equal(e.fallback, true)
})

test('cleanExplanation: sin resumen o sin objeto no sirve', () => {
  assert.equal(cleanExplanation(null), null)
  assert.equal(cleanExplanation([]), null)
  assert.equal(cleanExplanation({ summary: '   ' }), null)
  const min = cleanExplanation({ summary: 'Hola' })
  assert.deepEqual(min?.sections, [])
  assert.equal(min?.source, 'simple')
  assert.equal(min?.fallback, false)
})

test('partsAt: sección, frase y dificultades de un compás', () => {
  const e = cleanExplanation(RAW, 8)!
  const at4 = partsAt(e, 4)
  assert.equal(at4.section?.label, 'A')
  assert.equal(at4.phrase?.text, 'Primera frase.')
  assert.equal(at4.difficulties.length, 1)
  const at6 = partsAt(e, 6)
  assert.equal(at6.section?.label, 'B')
  assert.equal(at6.phrase, null)
  assert.deepEqual(at6.difficulties, [])
})

test('textos de compases', () => {
  assert.equal(rangeText(3, 3), 'Compás 3')
  assert.equal(rangeText(1, 4), 'Compases 1 a 4')
  assert.equal(measuresText([4]), 'Compás 4')
  assert.equal(measuresText([4, 8]), 'Compases 4 y 8')
  assert.equal(measuresText([2, 4, 8]), 'Compases 2, 4 y 8')
})

const xml = (notes: string, extra = '') => `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0"${extra}>
  <part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>
  <part id="P1"><measure number="1">
    <attributes><divisions>1</divisions><time><beats>2</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
    ${notes}
  </measure></part>
</score-partwise>`
const n = (step: string, extra = '') =>
  `<note><pitch><step>${step}</step><octave>4</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type>${extra}</note>`

test('contentKey: igual si cambia solo la forma de escribir o la digitación; distinto si cambia una nota', () => {
  const base = contentKey(xml(n('C') + n('E')))
  // Otra forma de escribir lo mismo (espacios, atributos) y dedos agregados.
  assert.equal(contentKey(xml(n('C') + '\n\n' + n('E'), ' id="x"')), base)
  const fingered = n('C', '<notations><technical><fingering placement="above">1</fingering></technical></notations>')
  assert.equal(contentKey(xml(fingered + n('E'))), base)
  // Una nota corregida.
  assert.notEqual(contentKey(xml(n('C') + n('F'))), base)
})

test('endStepOfMeasure: corta al terminar el compás pedido (y si vuelve atrás por una repetición)', () => {
  const step = (time: number, measure: number) => ({ time, measure, notes: [] })
  const score: PlayScore = {
    steps: [step(0, 0), step(0.5, 0), step(1, 1), step(1.5, 1), step(2, 2), step(1, 1), step(2, 2)],
    totalLength: 3,
    bpm: 100,
  }
  assert.equal(endStepOfMeasure(score, 0, 0), 2)
  assert.equal(endStepOfMeasure(score, 2, 1), 4)
  // Hasta el compás 2: la repetición (vuelve al compás 1) corta antes.
  assert.equal(endStepOfMeasure(score, 2, 2), 5)
  assert.equal(endStepOfMeasure(score, 4, 9), 5)
})
