// Pruebas de src/lib/practiceSound.ts (sonido de lo que toca el usuario al practicar, E4-03). `npm test`.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { NoteEvent, NoteSource } from '../src/lib/noteInput.ts'
import { startUserNoteSound } from '../src/lib/practiceSound.ts'

function setup(loaded = true) {
  const log: string[] = []
  let listener: ((e: NoteEvent) => void) | null = null
  const tone = { Frequency: (m: number) => ({ toNote: () => `n${m}` }), now: () => 0 }
  const sampler = {
    triggerAttack: (n: string, _t: number, v: number) => log.push(`+${n}@${v.toFixed(2)}`),
    triggerRelease: (n: string) => log.push(`-${n}`),
  }
  const stop = startUserNoteSound({
    getTone: () => (loaded ? (tone as never) : null),
    getSampler: () => (loaded ? (sampler as never) : null),
    subscribe: (fn) => {
      listener = fn
      return () => {
        listener = null
      }
    },
  })
  const send = (type: 'on' | 'off', midi: number, source: NoteSource, velocity = type === 'on' ? 100 : 0) =>
    listener?.({ type, midi, source, velocity, time: 0 })
  return { log, stop, send, listening: () => listener !== null }
}

test('suenan la pantalla y la compu mientras están apretadas; el MIDI no', () => {
  const { log, send } = setup()
  send('on', 60, 'screen')
  send('on', 62, 'midi')
  send('off', 62, 'midi')
  send('on', 64, 'computer', 127)
  send('off', 60, 'screen')
  send('off', 64, 'computer')
  assert.deepEqual(log, ['+n60@0.79', '+n64@1.00', '-n60', '-n64'])
})

test('la misma altura con dos fuentes se suelta con la última', () => {
  const { log, send } = setup()
  send('on', 60, 'screen')
  send('on', 60, 'computer')
  send('off', 60, 'screen')
  assert.deepEqual(log, ['+n60@0.79', '+n60@0.79'])
  send('off', 60, 'computer')
  assert.deepEqual(log.at(-1), '-n60')
})

test('sin piano cargado no suena ni queda nada pendiente; al parar se suelta lo que suena', () => {
  const quiet = setup(false)
  quiet.send('on', 60, 'screen')
  quiet.send('off', 60, 'screen')
  assert.deepEqual(quiet.log, [])

  const { log, send, stop, listening } = setup()
  send('on', 67, 'screen')
  stop()
  assert.deepEqual(log, ['+n67@0.79', '-n67'])
  assert.equal(listening(), false)
})
