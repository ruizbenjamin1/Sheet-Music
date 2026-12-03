// Pruebas de E3-11: "Reproducir" después de Detener tiene que empezar desde el principio.
// En Tone 15, `transport.stop()` sobre un Transport ya frenado borra el stop anterior y el reloj
// "sigue andando" hasta ese momento: al volver a arrancar podía dispararse un paso de más adelante.
// Correr con `npm test` (node --test, sin navegador).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { OpenSheetMusicDisplay } from 'opensheetmusicdisplay'
import type { Sampler } from 'tone'
import { schedulePlayback, stopTransport, type PlayScore } from '../src/lib/playback.ts'
import type { ToneModule } from '../src/lib/piano.ts'

/** Un Transport de mentira que anota cada llamada y lleva el estado como Tone. */
function fakeTransport(state: 'started' | 'paused' | 'stopped') {
  const calls: string[] = []
  const transport = {
    PPQ: 4,
    bpm: { value: 60 },
    state,
    _position: 7 as number | string,
    get position() {
      return this._position
    },
    set position(p: number | string) {
      calls.push(`position=${p}`)
      this._position = p
    },
    stop() {
      calls.push('stop')
      this.state = 'stopped'
    },
    pause() {
      calls.push('pause')
      this.state = 'paused'
    },
    cancel() {
      calls.push('cancel')
    },
    start() {
      calls.push('start')
      this.state = 'started'
    },
    schedule() {},
  }
  return { transport, calls }
}

test('stopTransport: frena si suena o está en pausa', () => {
  for (const state of ['started', 'paused'] as const) {
    const { transport, calls } = fakeTransport(state)
    stopTransport(transport)
    assert.deepEqual(calls, ['stop'])
    assert.equal(transport.state, 'stopped')
  }
})

test('stopTransport: no vuelve a frenar un Transport ya frenado (no borra el stop anterior)', () => {
  const { transport, calls } = fakeTransport('stopped')
  stopTransport(transport)
  stopTransport(transport)
  assert.deepEqual(calls, [])
})

test('schedulePlayback después de Detener: no llama stop() otra vez y arranca desde 0', () => {
  // Secuencia del revisor: sonaba, pausa, seguir, Detener (ya frenado) y "Reproducir".
  const { transport, calls } = fakeTransport('started')
  transport.pause()
  transport.start()
  stopTransport(transport) // Detener
  calls.length = 0

  const tone = {
    getTransport: () => transport,
    getDraw: () => ({ expiration: 0.25, cancel() {}, schedule() {} }),
    Frequency: (midi: number) => ({ toNote: () => String(midi) }),
  } as unknown as ToneModule
  const sampler = { releaseAll() {}, triggerAttackRelease() {} } as unknown as Sampler
  const osmd = { cursor: { next() {} } } as unknown as OpenSheetMusicDisplay
  const score: PlayScore = {
    steps: [0, 1, 2].map((i) => ({ time: i / 4, measure: 0, notes: [] })),
    totalLength: 0.75,
    bpm: 60,
  }
  schedulePlayback(tone, sampler, score, osmd, { fromStep: 0, speed: 100, isCurrent: () => true, onEnd: () => {} })

  assert.ok(!calls.includes('stop'), `no tiene que volver a frenar: ${calls.join(', ')}`)
  assert.deepEqual(calls, ['cancel', 'position=0', 'start'])
})

test('schedulePlayback mientras suena (saltar de compás): sí frena antes de reprogramar', () => {
  const { transport, calls } = fakeTransport('started')
  const tone = {
    getTransport: () => transport,
    getDraw: () => ({ expiration: 0.25, cancel() {}, schedule() {} }),
    Frequency: (midi: number) => ({ toNote: () => String(midi) }),
  } as unknown as ToneModule
  const sampler = { releaseAll() {}, triggerAttackRelease() {} } as unknown as Sampler
  const osmd = { cursor: { next() {} } } as unknown as OpenSheetMusicDisplay
  const score: PlayScore = { steps: [{ time: 0, measure: 0, notes: [] }], totalLength: 0.25, bpm: 60 }
  schedulePlayback(tone, sampler, score, osmd, { fromStep: 0, speed: 100, isCurrent: () => true, onEnd: () => {} })
  assert.deepEqual(calls, ['stop', 'cancel', 'position=0', 'start'])
})
