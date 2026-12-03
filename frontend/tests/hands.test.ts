// Pruebas de manos separadas (E3-04): handsFor y schedulePlayback con un Tone de mentira.
// Correr con `npm test` (node --test, sin navegador).
import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import type { OpenSheetMusicDisplay } from 'opensheetmusicdisplay'
import type { Sampler } from 'tone'
import { clearActiveKeys, getActiveKeys, handsFor, type Hand, type HandChoice } from '../src/lib/activeKeys.ts'
import { schedulePlayback, type PlayScore } from '../src/lib/playback.ts'
import type { ToneModule } from '../src/lib/piano.ts'

beforeEach(() => clearActiveKeys())

test('handsFor: las dos, solo derecha, solo izquierda', () => {
  assert.deepEqual(handsFor('both'), ['right', 'left'])
  assert.deepEqual(handsFor('right'), ['right'])
  assert.deepEqual(handsFor('left'), ['left'])
  // El mismo arreglo cada vez (no hace falta memorizar en React).
  assert.equal(handsFor('right'), handsFor('right'))
})

/**
 * Un Tone de mentira: el Transport guarda los eventos y `run(hasta)` los dispara en orden, junto
 * con lo que se programó en Draw (en segundos; 1 tick = 1 / PPQ s para simplificar).
 */
function fakeTone() {
  const PPQ = 4
  const events: { tick: number; cb: (time: number) => void }[] = []
  const draws: { time: number; cb: () => void }[] = []
  const played: { midi: number; time: number; seconds: number }[] = []
  const transport = {
    PPQ,
    bpm: { value: 60 },
    position: 0 as number | string,
    stop() {},
    cancel() {
      events.length = 0
    },
    start() {},
    schedule(cb: (time: number) => void, ticks: string) {
      events.push({ tick: Number(ticks.replace('i', '')), cb })
    },
  }
  const draw = {
    expiration: 0.25,
    cancel() {
      draws.length = 0
    },
    schedule(cb: () => void, time: number) {
      draws.push({ time, cb })
    },
  }
  const tone = {
    getTransport: () => transport,
    getDraw: () => draw,
    Frequency: (midi: number) => ({ toNote: () => String(midi) }),
  } as unknown as ToneModule
  const sampler = {
    releaseAll() {},
    triggerAttackRelease(name: string, seconds: number, time: number) {
      played.push({ midi: Number(name), time, seconds })
    },
  } as unknown as Sampler
  let now = -1
  /** Dispara todo lo programado hasta `until` segundos (los eventos del Transport, después los dibujos). */
  function run(until: number) {
    for (;;) {
      const nextEvent = events.filter((e) => e.tick / PPQ > now && e.tick / PPQ <= until).sort((a, b) => a.tick - b.tick)[0]
      const eventTime = nextEvent ? nextEvent.tick / PPQ : Infinity
      // Primero los dibujos que vencen antes del próximo evento.
      draws.sort((a, b) => a.time - b.time)
      const due = draws.find((d) => d.time <= Math.min(eventTime, until))
      if (due && due.time <= eventTime) {
        draws.splice(draws.indexOf(due), 1)
        due.cb()
        continue
      }
      if (!nextEvent) break
      now = eventTime
      nextEvent.cb(eventTime)
    }
  }
  return { tone, sampler, played, run }
}

const osmd = { cursor: { next() {} } } as unknown as OpenSheetMusicDisplay

/** Cuatro negras: en cada una, una nota de la derecha (70 + i) y una de la izquierda (40 + i). */
function score(): PlayScore {
  const steps = [0, 1, 2, 3].map((i) => ({
    time: i / 4,
    measure: 0,
    notes: [
      { midi: 70 + i, length: 1 / 4, hand: 'right' as Hand },
      { midi: 40 + i, length: 1 / 4, hand: 'left' as Hand },
    ],
  }))
  return { steps, totalLength: 1, bpm: 60 }
}

test('schedulePlayback: solo suena y se prende la mano elegida', () => {
  const { tone, sampler, played, run } = fakeTone()
  const lit: Hand[] = []
  let ended = false
  schedulePlayback(tone, sampler, score(), osmd, {
    fromStep: 0,
    speed: 100,
    hands: handsFor('right'),
    isCurrent: () => true,
    onEnd: () => {
      ended = true
    },
  })
  run(0.5)
  for (const k of getActiveKeys()) lit.push(k.hand)
  run(10)
  assert.deepEqual(
    played.map((p) => p.midi),
    [70, 71, 72, 73],
  )
  assert.ok(lit.length > 0 && lit.every((h) => h === 'right'))
  assert.equal(getActiveKeys().length, 0)
  assert.ok(ended)
})

test('schedulePlayback: cambiar de mano mientras suena vale desde la nota siguiente, sin teclas colgadas', () => {
  const { tone, sampler, played, run } = fakeTone()
  let choice: HandChoice = 'right'
  schedulePlayback(tone, sampler, score(), osmd, {
    fromStep: 0,
    speed: 100,
    hands: () => handsFor(choice),
    isCurrent: () => true,
    onEnd: () => {},
  })
  // 60 bpm: una negra = 1 s. Suenan los pasos 0 y 1 con la derecha.
  run(1.5)
  assert.deepEqual(getActiveKeys().map((k) => [k.midi, k.hand]), [[71, 'right']])
  choice = 'left'
  // La nota de la derecha que ya sonaba termina sola (no se corta) y su tecla se apaga.
  run(2.5)
  assert.deepEqual(getActiveKeys().map((k) => [k.midi, k.hand]), [[42, 'left']])
  choice = 'both'
  run(10)
  assert.deepEqual(
    played.map((p) => p.midi),
    [70, 71, 42, 73, 43],
  )
  assert.equal(getActiveKeys().length, 0)
})
