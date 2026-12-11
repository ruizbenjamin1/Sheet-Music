// Pruebas de la capa del modo Con tempo (E4-04, src/lib/tempoPractice.ts): reloj de Tone de mentira,
// cursor, metrónomo, acompañamiento, entrada con su momento y liberar al salir.
// Correr con `npm test` (node --test, sin navegador).
import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import type { OpenSheetMusicDisplay } from 'opensheetmusicdisplay'
import type { Sampler } from 'tone'
import { clearActiveKeys, getActiveKeys, type Hand } from '../src/lib/activeKeys.ts'
import type { NoteEvent } from '../src/lib/noteInput.ts'
import type { ToneModule } from '../src/lib/piano.ts'
import type { PlayScore } from '../src/lib/playback.ts'
import { defaultContextTime, meterAt, TempoPractice } from '../src/lib/tempoPractice.ts'

beforeEach(() => clearActiveKeys())

function fakeOsmd(steps: number) {
  let pos = 0
  const cursor = {
    Iterator: {
      get EndReached() {
        return pos >= steps
      },
    },
    reset() {
      pos = 0
    },
    next() {
      pos++
    },
    show() {},
    hide() {},
  }
  return { osmd: { cursor } as unknown as OpenSheetMusicDisplay, pos: () => pos }
}

/**
 * Tone de mentira. El Transport arranca en `t0` (tiempo del contexto) y los eventos se programan en
 * segundos del Transport; `run(hasta)` dispara (en segundos del Transport) lo programado y después los dibujos.
 */
function fakeTone() {
  const events: { at: number; cb: (time: number) => void }[] = []
  const draws: { time: number; cb: () => void }[] = []
  const played: { midi: number; time: number; seconds: number }[] = []
  const clicks: { note: string; time: number }[] = []
  const log: string[] = []
  let t0 = 0
  let contextNow = 10
  const transport = {
    PPQ: 192,
    bpm: { value: 120 },
    state: 'stopped',
    position: 0 as number | string,
    stop() {
      log.push('stop')
      this.state = 'stopped'
    },
    cancel() {
      log.push('cancel')
      events.length = 0
    },
    start(time: number) {
      t0 = time
      this.state = 'started'
    },
    schedule(cb: (time: number) => void, at: number) {
      events.push({ at, cb })
    },
  }
  const draw = {
    expiration: 0.25,
    cancel() {
      log.push('draw.cancel')
      draws.length = 0
    },
    schedule(cb: () => void, time: number) {
      draws.push({ time, cb })
    },
  }
  const tone = {
    getTransport: () => transport,
    getDraw: () => draw,
    now: () => contextNow,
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
  const clicker = {
    triggerAttackRelease(note: string, _d: number, time: number) {
      clicks.push({ note, time })
    },
    dispose() {
      log.push('clicker.dispose')
    },
  }
  function run(until: number) {
    for (;;) {
      const due = events.filter((e) => e.at <= until + 1e-9).sort((a, b) => a.at - b.at)
      if (due.length === 0) break
      for (const e of due) {
        events.splice(events.indexOf(e), 1)
        e.cb(t0 + e.at)
      }
      draws.sort((a, b) => a.time - b.time)
      for (const d of draws.filter((x) => x.time <= t0 + until + 1e-9)) {
        draws.splice(draws.indexOf(d), 1)
        d.cb()
      }
    }
    draws.sort((a, b) => a.time - b.time)
    for (const d of draws.filter((x) => x.time <= t0 + until + 1e-9)) {
      draws.splice(draws.indexOf(d), 1)
      d.cb()
    }
  }
  return {
    tone,
    sampler,
    clicker,
    played,
    clicks,
    log,
    run,
    transport,
    t0: () => t0,
    /** Dispara ya, con este `time` del contexto, el evento programado en `at` (como el evento viejo de Tone). */
    fireNow: (at: number, time: number) => events.filter((e) => Math.abs(e.at - at) < 1e-9).forEach((e) => e.cb(time)),
    setNow: (n: number) => (contextNow = n),
    pending: () => events.length,
  }
}

function fakeInput() {
  const listeners = new Set<(e: NoteEvent) => void>()
  return {
    subscribe(fn: (e: NoteEvent) => void) {
      listeners.add(fn)
      return () => {
        listeners.delete(fn)
      }
    },
    /** `time` en ms de "performance.now()" (en estas pruebas, ms del contexto). */
    send(type: 'on' | 'off', midi: number, timeMs: number) {
      for (const l of listeners) l({ type, midi, velocity: 100, time: timeMs, source: 'midi' })
    },
    count: () => listeners.size,
  }
}

const R: Hand = 'right'
const L: Hand = 'left'
/** 60 bpm. Izquierda Do3 + derecha Mi4, derecha Fa4, derecha Sol4, izquierda Sol2. Un compás de 4/4. */
function score(): PlayScore {
  return {
    bpm: 60,
    totalLength: 1,
    steps: [
      { time: 0, measure: 0, notes: [{ midi: 48, hand: L, length: 1 / 4 }, { midi: 64, hand: R, length: 1 / 4 }] },
      { time: 1 / 4, measure: 0, notes: [{ midi: 65, hand: R, length: 1 / 4 }] },
      { time: 2 / 4, measure: 0, notes: [{ midi: 67, hand: R, length: 1 / 4 }] },
      { time: 3 / 4, measure: 0, notes: [{ midi: 43, hand: L, length: 1 / 4 }] },
    ],
  }
}

function setup(options: ConstructorParameters<typeof TempoPractice>[2] = {}) {
  const t = fakeTone()
  const input = fakeInput()
  const o = fakeOsmd(4)
  const p = new TempoPractice(o.osmd, score(), options, {
    getTone: () => t.tone,
    getSampler: () => t.sampler,
    subscribe: input.subscribe,
    toContextTime: (ms) => ms / 1000,
    makeClicker: () => t.clicker,
  })
  return { t, input, o, p }
}

test('arranca con la cuenta de entrada y el cursor avanza con el reloj de Tone', () => {
  const { t, o, p } = setup({ hands: 'right' })
  p.start()
  assert.equal(t.transport.state, 'started')
  assert.ok(Math.abs(t.t0() - 10.1) < 1e-9, 'arranca un poquito después de ahora')
  assert.equal(p.getState().countdown, 4)
  t.run(1)
  assert.equal(p.getState().countdown, 3)
  t.run(3)
  assert.equal(p.getState().countdown, 1)
  t.run(4)
  assert.equal(p.getState().phase, 'playing')
  assert.equal(o.pos(), 0)
  t.run(5)
  assert.equal(o.pos(), 1, 'el cursor va al paso que suena')
  t.run(7)
  assert.equal(o.pos(), 3)
  // cuenta (4) + metrónomo (4), en el reloj del contexto
  assert.equal(t.clicks.length, 8)
  assert.deepEqual(
    t.clicks.slice(0, 5).map((c) => Math.round((c.time - t.t0()) * 1000) / 1000),
    [0, 1, 2, 3, 4],
  )
  assert.equal(t.clicks[0].note, 'G5', 'el primero de cada compás, acentuado')
  assert.equal(t.clicks[1].note, 'C5')
})

test('metrónomo apagado: suena solo la cuenta de entrada', () => {
  const { t, p } = setup({ hands: 'right', metronome: false })
  p.start()
  t.run(20)
  assert.equal(t.clicks.length, 4)
  assert.equal(p.getState().finished, true)
})

test('ataques con su momento: a tiempo, tarde, faltó; latencia compensada; tempo medido', () => {
  const { t, input, p } = setup({ hands: 'right', latencyMs: 100 })
  p.start()
  const at = (sessionSeconds: number) => (t.t0() + sessionSeconds) * 1000
  t.run(4)
  input.send('on', 64, at(4.1)) // con 100 ms de latencia: justo
  input.send('off', 64, at(4.3))
  assert.equal(p.getState().onTime, 1)
  t.run(5)
  input.send('on', 65, at(5.32)) // 220 ms tarde (pasada la ventana "a tiempo" de 120)
  input.send('off', 65, at(5.5))
  assert.equal(p.getState().late, 1)
  t.run(20)
  const s = p.getState()
  assert.equal(s.missed, 1, 'Sol4 no se tocó')
  assert.equal(s.finished, true)
  assert.equal(t.transport.state, 'stopped', 'al terminar se frena el reloj')
})

test('acompañamiento: la otra mano suena en su momento y prende sus teclas; sin él, no', () => {
  const a = setup({ hands: 'right', accompaniment: true })
  a.p.start()
  a.t.run(4)
  assert.deepEqual(
    a.t.played.map((n) => [n.midi, Math.round((n.time - a.t.t0()) * 1000) / 1000, n.seconds]),
    [[48, 4, 1]],
  )
  assert.deepEqual(getActiveKeys().map((k) => k.midi), [48])
  a.t.run(8)
  assert.deepEqual(
    a.t.played.map((n) => n.midi),
    [48, 43],
  )
  a.p.dispose()

  const b = setup({ hands: 'right', accompaniment: false })
  b.p.start()
  b.t.run(10)
  assert.equal(b.t.played.length, 0)
  b.p.dispose()
})

test('Repetir: después del rango vuelve la cuenta de entrada y el cursor al principio', () => {
  const { t, o, p } = setup({ hands: 'right', loop: true })
  p.start()
  t.run(7.5)
  assert.equal(o.pos(), 3)
  t.run(8.05) // la vuelta 2 empieza a los 8 s (4 de cuenta + 4 del compás)
  assert.equal(p.getState().round, 2)
  assert.equal(p.getState().countdown, 4)
  assert.equal(o.pos(), 0)
  t.run(17)
  assert.equal(p.getState().round, 3, 'la vuelta siguiente se programa sola')
  assert.equal(p.getState().finished, false)
})

test('volver a empezar y salir: frena el Transport, cancela todo y suelta las teclas', () => {
  const { t, input, p } = setup({ hands: 'right', accompaniment: true })
  p.start()
  t.run(4.5)
  assert.ok(getActiveKeys().length > 0)
  p.restart({ fromMeasure: 0 })
  assert.ok(t.log.includes('stop') && t.log.includes('cancel') && t.log.includes('draw.cancel') && t.log.includes('releaseAll'))
  assert.deepEqual(getActiveKeys(), [])
  assert.equal(p.getState().countdown, 4)
  assert.equal(p.getState().correct, 0)
  p.dispose()
  assert.equal(input.count(), 0)
  assert.equal(t.pending(), 0)
  assert.ok(t.log.includes('clicker.dispose'))
  // lo que quedaba en cola no hace nada
  t.run(30)
  assert.equal(p.getState().finished, false)
})

test('meterAt: el compás de la partitura, o 4/4', () => {
  const osmd = {
    Sheet: { SourceMeasures: [{ ActiveTimeSignature: { Numerator: 3, Denominator: 4 } }, { ActiveTimeSignature: { Numerator: 6, Denominator: 8 } }] },
  } as unknown as OpenSheetMusicDisplay
  assert.deepEqual(meterAt(osmd, 0), { beats: 3, beatLength: 1 / 4 })
  assert.deepEqual(meterAt(osmd, 1), { beats: 6, beatLength: 1 / 8 })
  assert.deepEqual(meterAt({} as OpenSheetMusicDisplay, 0), { beats: 4, beatLength: 1 / 4 })
})

test('volver a empezar: un evento que Tone dispara fuera de hora no adelanta la sesión (E4-12)', () => {
  const { t, input, p } = setup({ hands: 'right' })
  p.start()
  t.run(5.5)
  p.restart({ fromMeasure: 0 })
  // Medido en el navegador: justo después de volver a empezar corre un tick de la sesión nueva
  // (at = 5 s) con el Transport en 0. Se ignora; corre cuando de verdad le toca.
  t.fireNow(5, t.t0())
  t.run(0.05)
  assert.equal(p.getState().phase, 'count-in')
  assert.equal(p.getState().missed, 0)
  assert.equal(p.getState().step, 0)
  t.run(4)
  input.send('on', 64, (t.t0() + 4) * 1000)
  t.run(5)
  assert.equal(p.getState().step, 1, 'el evento de verdad corre a su hora')
  assert.equal(p.getState().onTime, 1)
  assert.equal(p.getState().missed, 0)
})

test('"Otra vez" con el AudioContext frenado: lo retoma; si no arranca, avisa con getAudio() (E4-12)', async () => {
  const { t, p } = setup({ hands: 'right' })
  const context = { state: 'suspended' as string }
  let resumes = 0
  let works = true
  Object.assign(t.tone, {
    getContext: () => context,
    start: () => {
      resumes++
      if (works) context.state = 'running'
      return Promise.resolve()
    },
  })
  p.start()
  assert.equal(p.getAudio(), 'ok')
  p.restart()
  assert.equal(resumes, 1)
  assert.equal(p.getAudio(), 'waking')
  await new Promise((r) => setTimeout(r, 0))
  assert.equal(p.getAudio(), 'ok')

  context.state = 'interrupted'
  works = false
  let notified = 0
  p.subscribe(() => notified++)
  p.restart()
  await new Promise((r) => setTimeout(r, 0))
  assert.equal(p.getAudio(), 'blocked')
  assert.ok(notified > 0, 'la pantalla se entera')
  assert.equal(t.transport.state, 'started', 'el reloj queda armado: arranca cuando se retome')
  p.dispose()
})

test('defaultContextTime: con y sin `_nativeAudioContext` (E4-12)', () => {
  const ts = { contextTime: 5, performanceTime: 2000 }
  const native = { currentTime: 5.2, getOutputTimestamp: () => ts }
  const wrapped = { getContext: () => ({ rawContext: { currentTime: 5.2, _nativeAudioContext: native } }) } as unknown as ToneModule
  assert.ok(Math.abs(defaultContextTime(wrapped, 2500) - 5.5) < 1e-9)
  // Sin el contexto de adentro: el mismo rawContext.
  const plain = { getContext: () => ({ rawContext: native }) } as unknown as ToneModule
  assert.ok(Math.abs(defaultContextTime(plain, 2500) - 5.5) < 1e-9)
  // Sin getOutputTimestamp (ni de adentro ni de afuera): currentTime − latencias.
  const old = { getContext: () => ({ rawContext: { currentTime: 3, baseLatency: 0.01, outputLatency: 0.02 } }) } as unknown as ToneModule
  const now = performance.now()
  assert.ok(Math.abs(defaultContextTime(old, now) - 2.97) < 0.01)
  assert.equal(defaultContextTime(null, 1500), 1.5)
})
