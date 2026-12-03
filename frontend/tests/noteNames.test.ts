// Pruebas de src/lib/noteNames.ts (nombres de notas del teclado y de la partitura). `npm test`.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { accidentalText, noteName, pieceSpellings, pitchClass, spellMidi } from '../src/lib/noteNames.ts'

test('noteName: Do Re Mi y C D E, con alteraciones', () => {
  assert.equal(noteName({ step: 'C', alter: 0 }, 'es'), 'Do')
  assert.equal(noteName({ step: 'G', alter: 0 }, 'es'), 'Sol')
  assert.equal(noteName({ step: 'F', alter: 1 }, 'es'), 'Fa♯')
  assert.equal(noteName({ step: 'B', alter: -1 }, 'es'), 'Si♭')
  assert.equal(noteName({ step: 'F', alter: 1 }, 'en'), 'F♯')
  assert.equal(noteName({ step: 'B', alter: -1 }, 'en'), 'B♭')
  assert.equal(noteName({ step: 'C', alter: 2 }, 'es'), 'Do♯♯')
  assert.equal(noteName({ step: 'C', alter: 0 }, 'es', 4), 'Do4')
  assert.equal(noteName({ step: 'A', alter: 0 }, 'en', 0), 'A0')
})

test('accidentalText', () => {
  assert.equal(accidentalText(0), '')
  assert.equal(accidentalText(-2), '♭♭')
  assert.equal(accidentalText(0.5), '♯') // microtono: se redondea
})

test('pitchClass', () => {
  assert.equal(pitchClass(60), 0)
  assert.equal(pitchClass(71), 11)
  assert.equal(pitchClass(-1), 11)
})

test('spellMidi: sin datos de la pieza, ♯ o ♭ según la armadura', () => {
  assert.deepEqual(spellMidi(60), { step: 'C', alter: 0, octave: 4 })
  assert.deepEqual(spellMidi(66), { step: 'F', alter: 1, octave: 4 })
  assert.deepEqual(spellMidi(70, new Map(), -2), { step: 'B', alter: -1, octave: 4 })
  assert.deepEqual(spellMidi(61, new Map(), -1), { step: 'D', alter: -1, octave: 4 })
  assert.deepEqual(spellMidi(21), { step: 'A', alter: 0, octave: 0 })
  assert.deepEqual(spellMidi(108), { step: 'C', alter: 0, octave: 8 })
})

test('pieceSpellings: la forma más usada en la pieza manda', () => {
  const notes = [
    { midi: 66, step: 'F', alter: 1 },
    { midi: 78, step: 'F', alter: 1 },
    { midi: 66, step: 'G', alter: -1 },
    { midi: 70, step: 'B', alter: -1 },
    { midi: 60, step: 'B', alter: 1 }, // Si♯3 suena como Do4
    { midi: null, step: null, alter: 0 }, // silencio
  ]
  const sp = pieceSpellings(notes)
  assert.deepEqual(sp.get(6), { step: 'F', alter: 1 })
  assert.deepEqual(sp.get(10), { step: 'B', alter: -1 })
  // Con la pieza, la tecla 70 es Si♭ aunque la armadura no tenga bemoles.
  assert.deepEqual(spellMidi(70, sp, 0), { step: 'B', alter: -1, octave: 4 })
  // La octava sale del grado escrito: Si♯3 = 60.
  assert.deepEqual(spellMidi(60, sp), { step: 'B', alter: 1, octave: 3 })
  // Sin datos para esa clase: lo de siempre.
  assert.deepEqual(spellMidi(61, sp), { step: 'C', alter: 1, octave: 4 })
})
