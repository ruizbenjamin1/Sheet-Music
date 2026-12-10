// Pruebas de la capa del modo Esperar (E4-02, src/lib/waitPractice.ts): cursor, acompañamiento con un
// Tone de mentira y liberar al salir. Correr con `npm test` (node --test, sin navegador).
import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import type { OpenSheetMusicDisplay } from 'opensheetmusicdisplay'
import type { Sampler } from 'tone'
import { clearActiveKeys, getActiveKeys, type Hand } from '../src/lib/activeKeys.ts'
import type { NoteEvent } from '../src/lib/noteInput.ts'
import type { ToneModule } from '../src/lib/piano.ts'
import type { PlayScore } from '../src/lib/playback.ts'
import { WaitPractice } from '../src/lib/waitPractice.ts'

beforeEach(() => clearActiveKeys())

/** Cursor de OSMD de mentira: anota la posición y las llamadas. */
function fakeOsmd(steps: number) {
  const calls: string[] = []
  let pos = 0
  const cursor = {
    Iterator: {
      get EndReached() {
        return pos >= steps
      },
    },
    reset() {
      pos = 0
      calls.push('reset')
    },
    next() {
      pos++
    },
    show() {
      calls.push(`show@${pos}`)
    },
    hide() {},
  }
  return { osmd: { cursor } as unknown as OpenSheetMusicDisplay, calls, pos: () => pos }
}

/** Tone de mentira (1 tick = 1 / PPQ s): `run(hasta)` dispara el Transport y después los dibujos. */
function fakeTone() {
  const PPQ = 4
  const events: { tick: number; cb: (time: number) => void }[] = []
  const draws: { time: number; cb: () => void }[] = []
  const played: { midi: number; time: number; seconds: number }[] = []
  const log: string[] = []
  const transport = {
    PPQ,
    bpm: { value: 60 },
    state: 'stopped',
    position: 0 as number | string,
    stop() {
      log.push('stop')
      this.state = 'stopped'
    },
    cancel() {
      events.length = 0
    },
    start() {
      this.state = 'started'
    },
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
    releaseAll() {
      log.push('releaseAll')
    },
    triggerAttackRelease(name: string, seconds: number, time: number) {
      played.push({ midi: Number(name), time, seconds })
    },
  } as unknown as Sampler
  /** Dispara lo programado hasta `until` segundos desde el último arranque. */
  function run(until: number) {
    const due = events.filter((e) => e.tick / PPQ <= until).sort((a, b) => a.tick - b.tick)
    for (const e of due) {
      events.splice(events.indexOf(e), 1)
      e.cb(e.tick / PPQ)
    }
    draws.sort((a, b) => a.time - b.time)
    for (const d of draws.filter((x) => x.time <= until)) {
      draws.splice(draws.indexOf(d), 1)
      d.cb()
    }
  }
  return { tone, sampler, played, run, transport, log, pending: () => events.length }
}

/** Entrada de notas de mentira. */
function fakeInput() {
  const listeners = new Set<(e: NoteEvent) => void>()
  const subscribe = (fn: (e: NoteEvent) => void) => {
    listeners.add(fn)
    return () => {
      listeners.delete(fn)
    }
  }
  const send = (type: 'on' | 'off', midi: number) => {
    for (const l of listeners) l({ type, midi, velocity: 100, time: 0, source: 'computer' })
  }
  return { subscribe, send, count: () => listeners.size }
}

/** Izquierda sola, después derecha + izquierda, izquierda sola (corchea) y derecha. 60 bpm: redonda = 4 s. */
function score(): PlayScore {
  const n = (midi: number, hand: Hand, length = 0.25) => ({ midi, hand, length })
  return {
    bpm: 60,
    totalLength: 1,
    steps: [
      { time: 0, measure: 0, notes: [n(48, 'left')] },
      { time: 0.25, measure: 0, notes: [n(72, 'right'), n(52, 'left')] },
      { time: 0.375, measure: 0, notes: [n(55, 'left', 1 / 8)] },
      { time: 0.5, measure: 1, notes: [n(74, 'right')] },
    ],
  }
}

test('start: escucha, lleva el cursor al primer paso de la mano y avanza con cada paso tocado', () => {
  const { osmd, calls, pos } = fakeOsmd(4)
  const input = fakeInput()
  const practice = new WaitPractice(osmd, score(), { hands: 'right' }, { getTone: () => null, getSampler: () => null, subscribe: input.subscribe })
  let changes = 0
  practice.subscribe(() => changes++)
  practice.start()
  assert.equal(input.count(), 1)
  assert.equal(pos(), 1)
  assert.equal(practice.getState().step, 1)
  input.send('on', 72)
  assert.equal(practice.getState().step, 3)
  assert.equal(pos(), 3, 'el cursor va al paso que hay que tocar')
  assert.ok(calls.includes('show@3'))
  input.send('on', 74)
  assert.equal(practice.getState().finished, true)
  assert.ok(changes >= 3)
  practice.dispose()
  assert.equal(input.count(), 0, 'dispose deja de escuchar')
  input.send('on', 74)
})

test('acompañamiento: suena la otra mano con el reloj de Tone y sus teclas se prenden y apagan a tiempo', () => {
  const { osmd } = fakeOsmd(4)
  const input = fakeInput()
  const fake = fakeTone()
  const practice = new WaitPractice(
    osmd,
    score(),
    { hands: 'right', accompaniment: true },
    { getTone: () => fake.tone, getSampler: () => fake.sampler, subscribe: input.subscribe },
  )
  practice.start()
  // Introducción: la izquierda del paso 0, ya.
  fake.run(0)
  assert.deepEqual(fake.played, [{ midi: 48, time: 0, seconds: 1 }])
  assert.deepEqual(getActiveKeys().map((k) => [k.midi, k.hand]), [[48, 'left']])
  fake.run(1)
  assert.deepEqual(getActiveKeys(), [], 'se apaga cuando termina')

  fake.played.length = 0
  input.send('on', 72)
  fake.run(10)
  // La izquierda del paso tocado (ya) y la del salteado, una corchea después (0,5 s a 60 bpm).
  assert.deepEqual(fake.played, [
    { midi: 52, time: 0, seconds: 1 },
    { midi: 55, time: 0.5, seconds: 0.5 },
  ])
  assert.deepEqual(getActiveKeys(), [])
  practice.dispose()
})

test('acompañamiento: lo pendiente se descarta al avanzar de nuevo, y apagado no suena', () => {
  const { osmd } = fakeOsmd(4)
  const input = fakeInput()
  const fake = fakeTone()
  const practice = new WaitPractice(
    osmd,
    score(),
    { hands: 'right', accompaniment: true },
    { getTone: () => fake.tone, getSampler: () => fake.sampler, subscribe: input.subscribe },
  )
  practice.start()
  fake.run(0) // la introducción (48)
  input.send('on', 72)
  fake.run(0) // suena el 52; el 55 queda programado
  input.send('on', 74) // avanza antes: el 55 se descarta
  fake.run(10)
  assert.deepEqual(fake.played.map((p) => p.midi), [48, 52])
  assert.equal(practice.getState().finished, true)

  // Con el acompañamiento apagado no se programa nada.
  fake.played.length = 0
  practice.setAccompaniment(false)
  practice.restart()
  input.send('on', 72)
  fake.run(10)
  assert.deepEqual(fake.played, [])
  assert.equal(practice.getState().step, 3)

  practice.dispose()
  assert.equal(fake.pending(), 0)
  assert.ok(fake.log.includes('releaseAll'))
})

test('restart con otro rango vuelve el cursor desde el principio', () => {
  const { osmd, pos } = fakeOsmd(4)
  const input = fakeInput()
  const practice = new WaitPractice(osmd, score(), { hands: 'right' }, { getTone: () => null, getSampler: () => null, subscribe: input.subscribe })
  practice.start()
  input.send('on', 72)
  assert.equal(pos(), 3)
  practice.restart({ fromMeasure: 0, toMeasure: 0, loop: true })
  assert.equal(pos(), 1)
  input.send('off', 72)
  input.send('on', 72)
  assert.equal(practice.getState().round, 2)
  assert.equal(pos(), 1)
  practice.dispose()
})
