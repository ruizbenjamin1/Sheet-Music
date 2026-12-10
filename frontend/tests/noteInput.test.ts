// Pruebas de src/lib/noteInput.ts (entrada de notas, E4-01): eventos y notas apretadas, teclado en
// pantalla, teclado de la compu y teclado MIDI con un MIDIAccess de mentira.
// Correr con `npm test` (node --test, sin navegador).
import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import {
  computerKeyToMidi,
  connectMidi,
  getComputerBaseNote,
  getHeldNotes,
  getMidiState,
  isTypingTarget,
  MIDI_MESSAGES,
  parseMidiMessage,
  pressNote,
  pressScreenNote,
  releaseAllNotes,
  releaseScreenNote,
  selectMidiInput,
  startComputerKeyboard,
  stopMidi,
  subscribeNoteInput,
  type NoteEvent,
} from '../src/lib/noteInput.ts'

/** Guarda los eventos que llegan mientras dura la prueba. */
function record() {
  const events: NoteEvent[] = []
  const stop = subscribeNoteInput((e) => events.push(e))
  const short = () => events.map((e) => `${e.source}:${e.type}:${e.midi}`)
  return { events, stop, short }
}

function setGlobal(name: string, value: unknown) {
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true })
}

beforeEach(() => {
  stopMidi()
  selectMidiInput(null)
  releaseAllNotes()
  setGlobal('isSecureContext', true)
})

// --- eventos y notas apretadas -----------------------------------------------------------------

test('teclado en pantalla: on / off, notas apretadas y sin "off" de más', () => {
  const r = record()
  pressScreenNote(64)
  pressScreenNote(60)
  assert.deepEqual(getHeldNotes(), [60, 64])
  const snapshot = getHeldNotes()
  releaseScreenNote(64)
  releaseScreenNote(64) // ya estaba suelta: no avisa
  releaseScreenNote(72) // nunca se apretó
  assert.deepEqual(getHeldNotes(), [60])
  assert.notEqual(getHeldNotes(), snapshot)
  assert.deepEqual(r.short(), ['screen:on:64', 'screen:on:60', 'screen:off:64'])
  const on = r.events[0]
  assert.equal(on.velocity, 100)
  assert.equal(typeof on.time, 'number')
  r.stop()
})

test('la misma altura desde dos fuentes sigue apretada hasta que la sueltan las dos', () => {
  const r = record()
  pressScreenNote(60)
  pressNote(60, 'computer')
  releaseScreenNote(60)
  assert.deepEqual(getHeldNotes(), [60])
  releaseAllNotes('computer')
  assert.deepEqual(getHeldNotes(), [])
  assert.deepEqual(r.short(), ['screen:on:60', 'computer:on:60', 'screen:off:60', 'computer:off:60'])
  r.stop()
})

test('un oyente que falla no corta a los demás; dejar de escuchar anda', () => {
  const quiet = console.error
  console.error = () => {}
  const stopBad = subscribeNoteInput(() => {
    throw new Error('ups')
  })
  const r = record()
  pressScreenNote(62)
  r.stop()
  stopBad()
  pressScreenNote(63)
  console.error = quiet
  assert.deepEqual(r.short(), ['screen:on:62'])
})

// --- teclado de la compu -----------------------------------------------------------------------

class FakeKey extends Event {
  code: string
  repeat: boolean
  ctrlKey = false
  metaKey = false
  altKey = false
  constructor(type: string, code: string, opts: { repeat?: boolean; ctrlKey?: boolean } = {}) {
    super(type, { cancelable: true })
    this.code = code
    this.repeat = opts.repeat ?? false
    this.ctrlKey = opts.ctrlKey ?? false
  }
}

test('computerKeyToMidi: A W S … K = Do a Do', () => {
  assert.equal(computerKeyToMidi('KeyA', 60), 60)
  assert.equal(computerKeyToMidi('KeyW', 60), 61)
  assert.equal(computerKeyToMidi('KeyJ', 60), 71)
  assert.equal(computerKeyToMidi('KeyK', 60), 72)
  assert.equal(computerKeyToMidi('KeyQ', 60), null)
})

test('isTypingTarget: inputs, textarea, select y contentEditable', () => {
  assert.equal(isTypingTarget({ tagName: 'INPUT' }), true)
  assert.equal(isTypingTarget({ tagName: 'textarea' }), true)
  assert.equal(isTypingTarget({ tagName: 'SELECT' }), true)
  assert.equal(isTypingTarget({ tagName: 'DIV', isContentEditable: true }), true)
  assert.equal(isTypingTarget({ tagName: 'BUTTON' }), false)
  assert.equal(isTypingTarget(null), false)
})

test('teclado de la compu: notas, sin auto-repeat, octavas, y nada si no está activo', () => {
  const target = new EventTarget()
  const r = record()
  target.dispatchEvent(new FakeKey('keydown', 'KeyA')) // todavía no está activo
  const stop = startComputerKeyboard(target)
  const down = new FakeKey('keydown', 'KeyA')
  target.dispatchEvent(down)
  assert.equal(down.defaultPrevented, true)
  target.dispatchEvent(new FakeKey('keydown', 'KeyA', { repeat: true }))
  target.dispatchEvent(new FakeKey('keydown', 'KeyA', { ctrlKey: true })) // Ctrl+A: no
  target.dispatchEvent(new FakeKey('keyup', 'KeyA'))
  // Subir una octava con la tecla apretada: suelta la altura con que sonó.
  target.dispatchEvent(new FakeKey('keydown', 'KeyK'))
  target.dispatchEvent(new FakeKey('keydown', 'KeyX'))
  assert.equal(getComputerBaseNote(), 72)
  target.dispatchEvent(new FakeKey('keyup', 'KeyK'))
  target.dispatchEvent(new FakeKey('keydown', 'KeyA'))
  target.dispatchEvent(new FakeKey('keyup', 'KeyA'))
  target.dispatchEvent(new FakeKey('keydown', 'KeyZ'))
  assert.equal(getComputerBaseNote(), 60)
  assert.deepEqual(r.short(), [
    'computer:on:60',
    'computer:off:60',
    'computer:on:72',
    'computer:off:72',
    'computer:on:72',
    'computer:off:72',
  ])
  // Al desactivar se suelta lo apretado y ya no escucha.
  target.dispatchEvent(new FakeKey('keydown', 'KeyD'))
  stop()
  target.dispatchEvent(new FakeKey('keydown', 'KeyF'))
  assert.deepEqual(r.short().slice(-2), ['computer:on:64', 'computer:off:64'])
  assert.deepEqual(getHeldNotes(), [])
  r.stop()
})

test('teclado de la compu: la octava no pasa de Do1 a Do7', () => {
  const target = new EventTarget()
  const stop = startComputerKeyboard(target)
  for (let i = 0; i < 10; i++) target.dispatchEvent(new FakeKey('keydown', 'KeyX'))
  assert.equal(getComputerBaseNote(), 96)
  for (let i = 0; i < 10; i++) target.dispatchEvent(new FakeKey('keydown', 'KeyZ'))
  assert.equal(getComputerBaseNote(), 24)
  for (let i = 0; i < 3; i++) target.dispatchEvent(new FakeKey('keydown', 'KeyX'))
  assert.equal(getComputerBaseNote(), 60)
  stop()
})

test('teclado de la compu: al perder el foco suelta todo', () => {
  const target = new EventTarget()
  const stop = startComputerKeyboard(target)
  target.dispatchEvent(new FakeKey('keydown', 'KeyA'))
  target.dispatchEvent(new FakeKey('keydown', 'KeyG'))
  assert.deepEqual(getHeldNotes(), [60, 67])
  target.dispatchEvent(new Event('blur'))
  assert.deepEqual(getHeldNotes(), [])
  stop()
})

test('teclado de la compu: no toca si el foco está en un campo de texto', () => {
  const input = new EventTarget() as EventTarget & { tagName: string }
  input.tagName = 'INPUT'
  const stop = startComputerKeyboard(input)
  input.dispatchEvent(new FakeKey('keydown', 'KeyA'))
  assert.deepEqual(getHeldNotes(), [])
  stop()
})

// --- MIDI ---------------------------------------------------------------------------------------

test('parseMidiMessage: note-on, note-off, velocity 0, canal 10 y otros mensajes', () => {
  assert.deepEqual(parseMidiMessage([0x90, 60, 80]), { type: 'on', midi: 60, velocity: 80 })
  assert.deepEqual(parseMidiMessage([0x93, 61, 1]), { type: 'on', midi: 61, velocity: 1 })
  assert.deepEqual(parseMidiMessage([0x90, 60, 0]), { type: 'off', midi: 60, velocity: 0 })
  assert.deepEqual(parseMidiMessage([0x80, 60, 40]), { type: 'off', midi: 60, velocity: 40 })
  assert.equal(parseMidiMessage([0x99, 36, 100]), null) // canal 10 (batería)
  assert.equal(parseMidiMessage([0x89, 36, 0]), null)
  assert.equal(parseMidiMessage([0xb0, 64, 127]), null) // pedal (control change)
  assert.equal(parseMidiMessage([0xf8]), null) // reloj
  assert.equal(parseMidiMessage(null), null)
})

class FakeInput extends EventTarget {
  id: string
  name: string
  state = 'connected'
  opened = 0
  closed = 0
  constructor(id: string, name: string) {
    super()
    this.id = id
    this.name = name
  }
  open() {
    this.opened++
    return Promise.resolve(this)
  }
  close() {
    this.closed++
    return Promise.resolve(this)
  }
  send(data: number[]) {
    const e = new Event('midimessage') as Event & { data: Uint8Array }
    e.data = new Uint8Array(data)
    this.dispatchEvent(e)
  }
}

class FakeAccess extends EventTarget {
  inputs = new Map<string, FakeInput>()
  plug(input: FakeInput) {
    input.state = 'connected'
    this.inputs.set(input.id, input)
    this.dispatchEvent(new Event('statechange'))
  }
  unplug(input: FakeInput) {
    // Chrome deja la entrada en el mapa, desconectada.
    input.state = 'disconnected'
    this.dispatchEvent(new Event('statechange'))
  }
}

function fakeNavigator(request: () => Promise<unknown>) {
  setGlobal('navigator', { requestMIDIAccess: request })
}

test('MIDI: sin Web MIDI (iPhone / Safari) avisa que el navegador no puede', async () => {
  setGlobal('navigator', {})
  const s = await connectMidi()
  assert.equal(s.status, 'unsupported')
  assert.equal(s.message, MIDI_MESSAGES.unsupported)
  assert.match(s.message ?? '', /Chrome o Edge/)
})

test('MIDI: sin contexto seguro (http por IP) avisa que hace falta HTTPS o localhost', async () => {
  setGlobal('isSecureContext', false)
  fakeNavigator(() => Promise.reject(new Error('no debería pedirse')))
  const s = await connectMidi()
  assert.equal(s.status, 'insecure')
  assert.match(s.message ?? '', /HTTPS/)
  assert.match(s.message ?? '', /localhost/)
})

test('MIDI: permiso negado y otros errores', async () => {
  fakeNavigator(() => Promise.reject(new DOMException('no', 'SecurityError')))
  assert.equal((await connectMidi()).status, 'denied')
  stopMidi()
  fakeNavigator(() => Promise.reject(new DOMException('no', 'NotAllowedError')))
  assert.equal((await connectMidi()).status, 'denied')
  stopMidi()
  const quiet = console.error
  console.error = () => {}
  fakeNavigator(() => Promise.reject(new DOMException('raro', 'InvalidStateError')))
  const s = await connectMidi()
  console.error = quiet
  assert.equal(s.status, 'error')
  assert.ok(s.message)
})

test('MIDI: sin nada enchufado, y al enchufar aparece solo', async () => {
  const acc = new FakeAccess()
  fakeNavigator(() => Promise.resolve(acc))
  const s = await connectMidi()
  assert.equal(s.status, 'no-devices')
  assert.match(s.message ?? '', /No encontré ningún teclado MIDI/)
  const casio = new FakeInput('casio', 'USB MIDI Interface')
  acc.plug(casio)
  assert.equal(getMidiState().status, 'ready')
  assert.equal(getMidiState().message, null)
  assert.deepEqual(getMidiState().devices, [{ id: 'casio', name: 'USB MIDI Interface' }])
  assert.deepEqual(getMidiState().listeningIds, ['casio'])
  assert.equal(casio.opened, 1)
  const r = record()
  casio.send([0x90, 60, 90])
  assert.deepEqual(r.short(), ['midi:on:60'])
  assert.equal(r.events[0].velocity, 90)
  r.stop()
})

test('MIDI: notas, velocity 0 = soltar, canal 10 ignorado; desenchufar suelta todo', async () => {
  const acc = new FakeAccess()
  const casio = new FakeInput('casio', 'Casio')
  acc.inputs.set('casio', casio)
  fakeNavigator(() => Promise.resolve(acc))
  await connectMidi()
  const r = record()
  casio.send([0x90, 60, 100])
  casio.send([0x90, 64, 70])
  casio.send([0x90, 60, 0])
  casio.send([0x99, 38, 100]) // batería: no
  assert.deepEqual(getHeldNotes(), [64])
  acc.unplug(casio)
  assert.deepEqual(getHeldNotes(), [])
  assert.equal(getMidiState().status, 'no-devices')
  assert.deepEqual(r.short(), ['midi:on:60', 'midi:on:64', 'midi:off:60', 'midi:off:64'])
  // Desenchufado ya no se escucha; al volver a enchufar, sí (sin recargar).
  casio.send([0x90, 67, 100])
  assert.deepEqual(getHeldNotes(), [])
  acc.plug(casio)
  casio.send([0x90, 67, 100])
  assert.deepEqual(getHeldNotes(), [67])
  r.stop()
})

test('MIDI: con varios escucha todos; elegido por id, se recuerda y escucha solo ese', async () => {
  const acc = new FakeAccess()
  const a = new FakeInput('a', 'Casio')
  const b = new FakeInput('b', 'Otro')
  acc.inputs.set('a', a)
  acc.inputs.set('b', b)
  fakeNavigator(() => Promise.resolve(acc))
  await connectMidi()
  assert.deepEqual([...getMidiState().listeningIds].sort(), ['a', 'b'])
  const r = record()
  b.send([0x90, 50, 100])
  selectMidiInput('a') // cambia a quién se escucha: suelta lo de antes
  assert.deepEqual(getHeldNotes(), [])
  assert.equal(getMidiState().selectedId, 'a')
  assert.deepEqual(getMidiState().listeningIds, ['a'])
  assert.equal(b.closed, 1)
  b.send([0x90, 52, 100])
  a.send([0x90, 53, 100])
  assert.deepEqual(r.short(), ['midi:on:50', 'midi:off:50', 'midi:on:53'])
  // Se recuerda: al volver a conectar sigue elegido.
  stopMidi()
  await connectMidi()
  assert.deepEqual(getMidiState().listeningIds, ['a'])
  // Si el elegido no está enchufado, escucha los que haya; cuando vuelve, solo ese.
  acc.unplug(a)
  assert.deepEqual(getMidiState().listeningIds, ['b'])
  assert.equal(getMidiState().selectedId, 'a')
  acc.plug(a)
  assert.deepEqual(getMidiState().listeningIds, ['a'])
  r.stop()
})

test('MIDI: stopMidi suelta las notas, deja de escuchar y un permiso que llega tarde no arranca nada', async () => {
  const acc = new FakeAccess()
  const casio = new FakeInput('casio', 'Casio')
  acc.inputs.set('casio', casio)
  fakeNavigator(() => Promise.resolve(acc))
  await connectMidi()
  casio.send([0x90, 60, 100])
  stopMidi()
  assert.deepEqual(getHeldNotes(), [])
  assert.equal(getMidiState().status, 'idle')
  casio.send([0x90, 62, 100])
  assert.deepEqual(getHeldNotes(), [])

  let resolve: (v: unknown) => void = () => {}
  fakeNavigator(() => new Promise((res) => (resolve = res)))
  const p = connectMidi()
  assert.equal(getMidiState().status, 'asking')
  assert.equal(connectMidi(), p) // dos clics: un solo pedido
  stopMidi()
  resolve(acc)
  await p
  assert.equal(getMidiState().status, 'idle')
  casio.send([0x90, 64, 100])
  assert.deepEqual(getHeldNotes(), [])
})
