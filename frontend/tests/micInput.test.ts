// Pruebas de src/lib/micInput.ts (micrófono como entrada, E4-06): del audio a las notas con la
// fuente 'mic' y el momento del ataque en la escala de performance.now(), permisos y mensajes con
// un getUserMedia de mentira, liberar el micrófono. `npm test`.
import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import {
  ClockOffset,
  connectMic,
  getMicLevel,
  getMicState,
  levelFromDb,
  MIC_CONSTRAINTS,
  MIC_MESSAGES,
  MicAnalyzer,
  stopMic,
  type MicDeps,
  type MicLevel,
  type StreamLike,
} from '../src/lib/micInput.ts'
import { getHeldNotes, releaseAllNotes, subscribeNoteInput, type NoteEvent } from '../src/lib/noteInput.ts'
import { nativeAudioContext } from '../src/lib/piano.ts'
import { unlockAppleAudio } from '../src/lib/audioUnlock.ts'
import { renderPiano } from './helpers/pianoSynth.ts'

const SR = 48000

function setGlobal(name: string, value: unknown) {
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true })
}

function record() {
  const events: NoteEvent[] = []
  const stop = subscribeNoteInput((e) => events.push(e))
  return { events, stop }
}

/** Un MediaStream de mentira con una pista. */
function fakeStream(label = 'Micrófono (USB)', latency?: number) {
  const listeners = new Set<() => void>()
  let stopped = 0
  const track = {
    label,
    stop: () => {
      stopped++
    },
    getSettings: () => (latency === undefined ? {} : { latency }),
    addEventListener: (_t: 'ended', fn: () => void) => listeners.add(fn),
    removeEventListener: (_t: 'ended', fn: () => void) => listeners.delete(fn),
  }
  const stream: StreamLike = { getAudioTracks: () => [track] }
  return { stream, stopped: () => stopped, end: () => [...listeners].forEach((fn) => fn()), listeners }
}

/** Dependencias de mentira: el "worklet" es una función que la prueba llama con audio. */
function fakeDeps(getUserMedia: MicDeps['getUserMedia'], now = { perf: 0 }) {
  const context = { currentTime: 0, sampleRate: SR } as unknown as AudioContext & { currentTime: number }
  let feed: ((s: Float32Array, end: number) => void) | null = null
  let graphStops = 0
  const deps: MicDeps = {
    getUserMedia,
    getContext: async () => context,
    attach: async (_ctx, _stream, onChunk) => {
      feed = onChunk
      return {
        sampleRate: SR,
        stop: () => {
          graphStops++
          feed = null
        },
      }
    },
    now: () => now.perf,
  }
  /** Manda audio como el worklet: pedazos de 512, con el reloj del contexto y performance.now() 1000 ms adelante. */
  const play = (audio: Float32Array, from = 0) => {
    for (let i = 0; i < audio.length; i += 512) {
      const chunk = audio.slice(i, i + 512)
      const end = (from + i + chunk.length - 1) / SR
      ;(context as { currentTime: number }).currentTime = end + 512 / SR
      now.perf = 1000 + (end + 512 / SR) * 1000
      feed?.(chunk, end)
    }
  }
  return { deps, play, graphStops: () => graphStops, hasFeed: () => feed !== null }
}

beforeEach(() => {
  stopMic()
  releaseAllNotes()
  setGlobal('isSecureContext', true)
  setGlobal('navigator', { mediaDevices: { getUserMedia: () => Promise.reject(new Error('no')) } })
  setGlobal('AudioWorkletNode', function AudioWorkletNode() {})
})

test('MicAnalyzer: notas con la fuente "mic", el momento del ataque y el medidor', () => {
  const levels: MicLevel[] = []
  const got: { type: string; midi: number; time: number }[] = []
  const a = new MicAnalyzer(SR, { emit: (e) => got.push(e), onLevel: (l) => levels.push(l) })
  const audio = renderPiano(
    [
      { midi: 64, start: 0.2, dur: 0.4 },
      { midi: 67, start: 0.8, dur: 0.4 },
    ],
    1.6,
  )
  for (let i = 0; i < audio.length; i += 512) a.push(audio.subarray(i, i + 512), (i + 511) / SR, 5000)
  const ons = got.filter((e) => e.type === 'on')
  assert.deepEqual(
    ons.map((e) => e.midi),
    [64, 67],
  )
  // perf = contexto × 1000 + 5000; el ataque a los 0,2 s y 0,8 s.
  assert.ok(Math.abs(ons[0].time - 5200) < 15, `${ons[0].time}`)
  assert.ok(Math.abs(ons[1].time - 5800) < 15, `${ons[1].time}`)
  assert.ok(levels.some((l) => l.note === 64 && l.level > 0.3))
  assert.ok(levels.length < 40, `el medidor se actualiza de más: ${levels.length}`)
})

test('ClockOffset: se queda con la diferencia más chica (currentTime avanza a saltos)', () => {
  const c = new ClockOffset(4)
  assert.equal(c.update(1010, 0), 1010)
  assert.equal(c.update(1015, 0.01), 1005)
  assert.equal(c.update(1030, 0.02), 1005)
  c.update(1040, 0.035)
  c.update(1050, 0.045)
  assert.equal(c.update(1060, 0.055), 1005)
})

test('nivel del medidor: −60 dB a 0 dB, de a 0,05', () => {
  assert.equal(levelFromDb(-80), 0)
  assert.equal(levelFromDb(-30), 0.5)
  assert.equal(levelFromDb(3), 1)
  assert.equal(levelFromDb(-41), 0.3)
})

test('conectar: pide el sonido tal cual, escucha, manda notas "mic" y al parar libera el micrófono', async () => {
  const s = fakeStream('Micrófono (USB)', 0.01)
  let asked: MediaStreamConstraints | null = null
  const f = fakeDeps(async (c) => {
    asked = c
    return s.stream
  })
  const rec = record()
  const state = await connectMic(f.deps)
  assert.equal(state.status, 'ready')
  assert.equal(state.label, 'Micrófono (USB)')
  assert.equal(state.message, null)
  assert.deepEqual(asked, MIC_CONSTRAINTS)
  assert.deepEqual(MIC_CONSTRAINTS.audio, { echoCancellation: false, noiseSuppression: false, autoGainControl: false })

  f.play(renderPiano([{ midi: 60, start: 0.3, dur: 2 }], 1))
  const on = rec.events.find((e) => e.type === 'on')!
  assert.equal(on.source, 'mic')
  assert.equal(on.midi, 60)
  // performance.now() va 1000 ms adelante del contexto; se resta la latencia de entrada (10 ms).
  assert.ok(Math.abs(on.time - (1000 + 300 - 10)) < 15, `${on.time}`)
  assert.deepEqual(getHeldNotes(), [60])
  assert.equal(getMicLevel().note, 60)

  stopMic()
  assert.equal(s.stopped(), 1)
  assert.equal(f.graphStops(), 1)
  assert.deepEqual(getHeldNotes(), [])
  assert.equal(rec.events.at(-1)?.type, 'off')
  assert.equal(getMicState().status, 'idle')
  assert.equal(getMicLevel().level, 0)
  rec.stop()
})

test('dos pedidos seguidos comparten el permiso; ya escuchando, no pide otra vez', async () => {
  let calls = 0
  const s = fakeStream()
  const f = fakeDeps(async () => {
    calls++
    return s.stream
  })
  const [a, b] = await Promise.all([connectMic(f.deps), connectMic(f.deps)])
  assert.equal(a.status, 'ready')
  assert.equal(b.status, 'ready')
  await connectMic(f.deps)
  assert.equal(calls, 1)
})

test('sin HTTPS, sin getUserMedia o sin AudioWorklet: el mensaje, sin pedir nada', async () => {
  let calls = 0
  const f = fakeDeps(async () => {
    calls++
    return fakeStream().stream
  })
  setGlobal('isSecureContext', false)
  assert.equal((await connectMic(f.deps)).status, 'insecure')
  assert.match(getMicState().message!, /HTTPS/)
  setGlobal('isSecureContext', true)
  setGlobal('navigator', {})
  assert.equal((await connectMic(f.deps)).status, 'unsupported')
  setGlobal('navigator', { mediaDevices: { getUserMedia: () => {} } })
  setGlobal('AudioWorkletNode', undefined)
  assert.equal((await connectMic(f.deps)).status, 'unsupported')
  assert.equal(calls, 0)
})

for (const [name, status] of [
  ['NotAllowedError', 'denied'],
  ['SecurityError', 'denied'],
  ['NotFoundError', 'no-device'],
  ['OverconstrainedError', 'no-device'],
  ['NotReadableError', 'busy'],
  ['NotSupportedError', 'unsupported'],
] as const) {
  test(`getUserMedia falla con ${name}: ${status} y su mensaje`, async () => {
    const f = fakeDeps(async () => {
      throw Object.assign(new Error('x'), { name })
    })
    const state = await connectMic(f.deps)
    assert.equal(state.status, status)
    assert.equal(state.message, MIC_MESSAGES[status])
  })
}

test('error raro: "error"; y si falla el AudioWorklet, se libera el micrófono', async () => {
  const s = fakeStream()
  const f = fakeDeps(async () => s.stream)
  f.deps.attach = async () => {
    throw new Error('addModule falló')
  }
  const origError = console.error
  console.error = () => {}
  try {
    assert.equal((await connectMic(f.deps)).status, 'error')
  } finally {
    console.error = origError
  }
  assert.equal(s.stopped(), 1)
})

test('el permiso llega después de salir: no arranca y libera el micrófono', async () => {
  const s = fakeStream()
  let resolve: (v: StreamLike) => void = () => {}
  const f = fakeDeps(() => new Promise<StreamLike>((r) => (resolve = r)))
  const p = connectMic(f.deps)
  assert.equal(getMicState().status, 'asking')
  assert.match(getMicState().message!, /permiso/)
  stopMic()
  resolve(s.stream)
  await p
  assert.equal(getMicState().status, 'idle')
  assert.equal(s.stopped(), 1)
  assert.equal(f.hasFeed(), false)
})

test('se desenchufa el micrófono: "lost", suelta la nota y libera todo', async () => {
  const s = fakeStream()
  const f = fakeDeps(async () => s.stream)
  await connectMic(f.deps)
  f.play(renderPiano([{ midi: 67, start: 0.1, dur: 2 }], 0.6))
  assert.deepEqual(getHeldNotes(), [67])
  s.end()
  assert.equal(getMicState().status, 'lost')
  assert.match(getMicState().message!, /Probar de nuevo/)
  assert.deepEqual(getHeldNotes(), [])
  assert.equal(s.stopped(), 1)
  assert.equal(s.listeners.size, 0)
  // Se puede volver a conectar.
  const s2 = fakeStream()
  const f2 = fakeDeps(async () => s2.stream)
  assert.equal((await connectMic(f2.deps)).status, 'ready')
})

/** Un pedido de micrófono que la prueba resuelve cuando quiere. */
function deferredDeps() {
  let resolve: (s: StreamLike) => void = () => {}
  const p = new Promise<StreamLike>((r) => (resolve = r))
  return { f: fakeDeps(() => p), resolve: () => resolve(fakeStream().stream) }
}

test('iPhone: cambiar rápido de entrada no deja la sesión de audio mal (E4-12)', async () => {
  const session = { type: 'auto' }
  setGlobal('navigator', { userAgent: 'x', maxTouchPoints: 0, audioSession: session, mediaDevices: { getUserMedia() {} } })

  // Pide, sale enseguida, vuelve a pedir: el primero se cancela después.
  const a = deferredDeps()
  const pa = connectMic(a.f.deps)
  assert.equal(session.type, 'play-and-record')
  stopMic()
  assert.equal(session.type, 'auto', 'al salir se restaura aunque el pedido siga pendiente')
  const b = deferredDeps()
  const pb = connectMic(b.f.deps)
  assert.equal(session.type, 'play-and-record')
  a.resolve()
  await pa
  assert.equal(session.type, 'play-and-record', 'el pedido viejo cancelado no restaura nada')
  b.resolve()
  assert.equal((await pb).status, 'ready')
  assert.equal(session.type, 'play-and-record')
  stopMic()
  assert.equal(session.type, 'auto', 'se restaura la de antes del primer pedido')
  stopMic()
  assert.equal(session.type, 'auto')
})

test('iPhone: unlockAppleAudio no pisa "play-and-record" mientras se escucha y al salir queda "playback" (E4-12)', async () => {
  const session = { type: 'auto' }
  const played: string[] = []
  setGlobal('navigator', { userAgent: 'iPhone', maxTouchPoints: 5, audioSession: session, mediaDevices: { getUserMedia() {} } })
  setGlobal('document', {
    createElement: () => ({ setAttribute() {}, play: () => (played.push('silencio'), Promise.resolve()) }),
  })
  setGlobal('btoa', (b: string) => Buffer.from(b, 'binary').toString('base64'))
  const s = fakeStream()
  await connectMic(fakeDeps(async () => s.stream).deps)
  assert.equal(session.type, 'play-and-record')
  unlockAppleAudio()
  assert.equal(session.type, 'play-and-record', 'no corta el micrófono')
  assert.deepEqual(played, ['silencio'])
  stopMic()
  assert.equal(session.type, 'playback', 'al dejar de escuchar queda como pidió el desbloqueo')
})

test('el AudioContext del navegador: el de adentro de standardized-audio-context o, si no está, el mismo (E4-12)', () => {
  const inner = { sampleRate: 48000 } as unknown as AudioContext
  assert.equal(nativeAudioContext({ _nativeAudioContext: inner }), inner)
  const plain = { sampleRate: 44100 }
  assert.equal(nativeAudioContext(plain), plain)
})
