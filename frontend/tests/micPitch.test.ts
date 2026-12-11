// Pruebas de src/lib/micPitch.ts (detector de altura del micrófono, E4-06) con audio sintético
// tipo piano (tests/helpers/pianoSynth.ts): alturas de Do2 a Do7, secuencias con notas repetidas,
// ruido, errores de octava. Las grabaciones con los samples Salamander se prueban en el navegador
// (docs/audio.md, "Micrófono (E4-06)"). `npm test`.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  analyzeFrame,
  createMicDetector,
  DETECTOR_DEFAULTS,
  freqToMidi,
  velocityFromDb,
  type MicNoteEvent,
} from '../src/lib/micPitch.ts'
import { renderPiano, sine, type SynthNote } from './helpers/pianoSynth.ts'

const SR = 48000

/** Pasa el audio por el detector de a 128 muestras (como un AudioWorklet); guarda cuándo salió cada evento. */
function detect(audio: Float32Array, sampleRate = SR) {
  const det = createMicDetector(sampleRate)
  const events: (MicNoteEvent & { at: number })[] = []
  for (let i = 0; i < audio.length; i += 128) {
    const chunk = audio.subarray(i, i + 128)
    const end = (i + chunk.length - 1) / sampleRate
    for (const e of det.process(chunk, end)) events.push({ ...e, at: end })
  }
  return events
}

/** Aparea las notas tocadas con los 'on' detectados (misma altura, ±100 ms). */
function score(notes: readonly SynthNote[], events: (MicNoteEvent & { at: number })[]) {
  const ons = events.filter((e) => e.type === 'on')
  const used = new Set<number>()
  const timing: number[] = []
  const delays: number[] = []
  for (const n of notes) {
    const i = ons.findIndex((e, k) => !used.has(k) && e.midi === n.midi && Math.abs(e.time - n.start) < 0.1)
    if (i < 0) continue
    used.add(i)
    timing.push((ons[i].time - n.start) * 1000)
    delays.push((ons[i].at - n.start) * 1000)
  }
  return { found: used.size, extra: ons.length - used.size, timing, delays }
}

const ODA = [64, 64, 65, 67, 67, 65, 64, 62, 60, 60, 62, 64, 64, 62, 62]

test('una senoidal: la altura exacta y claridad casi 1', () => {
  for (const f of [65.41, 110, 261.63, 440, 1046.5, 2093]) {
    const r = analyzeFrame(sine(f, 0.05), SR)
    assert.ok(r.freq !== null, `${f} Hz sin altura`)
    assert.ok(Math.abs(freqToMidi(r.freq) - freqToMidi(f)) < 0.05, `${f} Hz → ${r.freq}`)
    assert.ok(r.clarity > 0.95)
  }
})

test('silencio y ruido: sin altura ni notas', () => {
  assert.equal(analyzeFrame(new Float32Array(2048), SR).freq, null)
  const noise = renderPiano([], 2, { noise: 0.05 })
  assert.deepEqual(detect(noise), [])
  assert.deepEqual(detect(new Float32Array(SR)), [])
})

test('un bloque de piano sintético de Do2 a Do7 da la nota justa (sin errores de octava)', () => {
  const wrong: string[] = []
  for (let midi = 36; midi <= 96; midi++) {
    const audio = renderPiano([{ midi, start: 0, dur: 0.3 }], 0.15, { seed: midi })
    const r = analyzeFrame(audio.subarray(2400, 2400 + DETECTOR_DEFAULTS.frameSize), SR)
    const got = r.freq === null ? null : Math.round(freqToMidi(r.freq))
    if (got !== midi) wrong.push(`${midi}→${got}`)
  }
  assert.deepEqual(wrong, [])
})

test('límite grave con bloques de 2048: La1 a 48 kHz y Sol1 a 44,1 kHz; más abajo, ninguna nota clara', () => {
  /** La nota que daría el detector (con claridad suficiente), o `null`. */
  const at = (midi: number, sr: number) => {
    const audio = renderPiano([{ midi, start: 0, dur: 0.3 }], 0.15, { seed: midi, sampleRate: sr })
    const r = analyzeFrame(audio.subarray(Math.round(sr * 0.05), Math.round(sr * 0.05) + 2048), sr)
    return r.freq === null || r.clarity < DETECTOR_DEFAULTS.minClarity ? null : Math.round(freqToMidi(r.freq))
  }
  assert.equal(at(33, 48000), 33)
  assert.equal(at(31, 44100), 31)
  for (let m = 24; m <= 31; m++) assert.equal(at(m, 48000), null, `${m} a 48 kHz`)
  for (let m = 24; m <= 30; m++) assert.equal(at(m, 44100), null, `${m} a 44,1 kHz`)
})

for (const [label, shift] of [
  ['Oda en Do4', 0],
  ['Oda una octava abajo (Do3)', -12],
  ['Oda dos octavas abajo (Do2)', -24],
  ['Oda una octava arriba (Do5)', 12],
  ['Oda dos octavas arriba (Do6)', 24],
] as const) {
  test(`${label}: todas las notas (también las repetidas), ninguna de más, ataque a ±15 ms`, () => {
    const notes = ODA.map((m, i) => ({ midi: m + shift, start: 0.3 + i * 0.6, dur: 0.57 }))
    const r = score(notes, detect(renderPiano(notes, 9.8, { seed: 7 })))
    assert.equal(r.found, notes.length)
    assert.equal(r.extra, 0)
    for (const t of r.timing) assert.ok(Math.abs(t) <= 15, `ataque corrido ${t} ms`)
    // Demora hasta que sale la nota: 3 análisis coincidentes (cada 512 muestras) y el bloque de 2048.
    const avg = r.delays.reduce((s, d) => s + d, 0) / r.delays.length
    assert.ok(avg < 80, `demora promedio ${avg} ms`)
  })
}

test('notas rápidas pegadas (corcheas a ♩ = 100) y con ruido de fondo', () => {
  const fast = ODA.map((m, i) => ({ midi: m, start: 0.3 + i * 0.3, dur: 0.3 }))
  let r = score(fast, detect(renderPiano(fast, 5, { seed: 3 })))
  assert.deepEqual([r.found, r.extra], [fast.length, 0])

  const noisy = ODA.map((m, i) => ({ midi: m, start: 0.3 + i * 0.6, dur: 0.57 }))
  r = score(noisy, detect(renderPiano(noisy, 9.8, { seed: 5, noise: 0.01 })))
  assert.deepEqual([r.found, r.extra], [noisy.length, 0])
})

test('cada nota termina: off después del on, y al final no queda nada sonando', () => {
  const notes = [60, 62, 64].map((m, i) => ({ midi: m, start: 0.2 + i * 0.5, dur: 0.4 }))
  const events = detect(renderPiano(notes, 2.5))
  const open = new Set<number>()
  for (const e of events) {
    if (e.type === 'on') {
      assert.ok(!open.has(e.midi))
      open.add(e.midi)
    } else open.delete(e.midi)
  }
  assert.equal(open.size, 0)
  assert.deepEqual(
    events.map((e) => `${e.type}${e.midi}`),
    ['on60', 'off60', 'on62', 'off62', 'on64', 'off64'],
  )
})

test('un salto de octava sin ataque es un error del detector; otro intervalo, no', () => {
  // Sin golpe: una senoidal pasa a otra de a poco (mismo volumen).
  const glide = (from: number, to: number) => {
    const n = SR
    const out = new Float32Array(n)
    let ph1 = 0
    let ph2 = 0
    for (let i = 0; i < n; i++) {
      const x = Math.min(1, Math.max(0, (i / SR - 0.4) / 0.05))
      ph1 += (2 * Math.PI * from) / SR
      ph2 += (2 * Math.PI * to) / SR
      out[i] = 0.2 * ((1 - x) * Math.sin(ph1) + x * Math.sin(ph2))
    }
    // Entrada suave (sin ataque) para que la primera nota tampoco tenga golpe.
    for (let i = 0; i < 480; i++) out[i] *= i / 480
    return out
  }
  const ons = (a: Float32Array) => detect(a).filter((e) => e.type === 'on').map((e) => e.midi)
  assert.deepEqual(ons(glide(220, 440)), [57])
  assert.deepEqual(ons(glide(220, 329.63)), [57, 64])
})

test('fuerza según el volumen', () => {
  assert.equal(velocityFromDb(-60), 1)
  assert.equal(velocityFromDb(-6), 127)
  assert.ok(velocityFromDb(-20) > velocityFromDb(-40))
})

test('a 44,1 kHz también', () => {
  const sr = 44100
  const notes = ODA.slice(0, 8).map((m, i) => ({ midi: m - 12, start: 0.3 + i * 0.5, dur: 0.48 }))
  const r = score(notes, detect(renderPiano(notes, 4.5, { sampleRate: sr }), sr))
  assert.deepEqual([r.found, r.extra], [notes.length, 0])
})

test('bloque vacío o con NaN: silencio, sin envenenar el volumen ni el ruido de fondo (E4-12)', () => {
  const empty = analyzeFrame(new Float32Array(0), 48000)
  assert.equal(empty.freq, null)
  assert.equal(empty.rms, 0)
  assert.ok(Number.isFinite(empty.db))
  const nan = analyzeFrame(new Float32Array(2048).fill(Number.NaN), 48000)
  assert.equal(nan.freq, null)
  assert.ok(Number.isFinite(nan.rms) && Number.isFinite(nan.db))

  // Un pedazo con NaN en el medio no rompe el detector: la nota de después se oye igual.
  const d = createMicDetector(48000)
  d.process(new Float32Array(0), 0)
  d.process(new Float32Array(4096).fill(Number.NaN), 4096 / 48000)
  assert.ok(Number.isFinite(d.reading().db))
  const audio = renderPiano([{ midi: 69, start: 0.1, dur: 0.6 }], 1, { seed: 3 })
  const events = d.process(audio, 4096 / 48000 + audio.length / 48000)
  assert.ok(Number.isFinite(d.reading().db))
  assert.deepEqual(
    events.filter((e) => e.type === 'on').map((e) => e.midi),
    [69],
  )
})
