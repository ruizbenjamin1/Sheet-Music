/**
 * Entrada de notas para practicar (E4-01): una sola interfaz de "nota apretada / soltada" con
 * varias fuentes: teclado MIDI (Web MIDI), teclado en pantalla, teclado de la compu y el
 * micrófono (E4-06, `micInput.ts`).
 *
 * Esta capa NO hace sonar nada. La pantalla de práctica hace sonar el piano solo para las notas
 * de 'screen' y 'computer'; con 'midi' suena el teclado de verdad (el Casio). Ver `docs/audio.md`,
 * "Entrada de notas (E4-01)".
 */
import { useSyncExternalStore } from 'react'
import { readPref, setPref } from './prefs.ts'

// ---------------------------------------------------------------------------------------------
// Eventos y notas apretadas
// ---------------------------------------------------------------------------------------------

export type NoteSource = 'midi' | 'screen' | 'computer' | 'mic'

export type NoteEvent = {
  type: 'on' | 'off'
  /** Altura MIDI (60 = Do central). */
  midi: number
  /** Fuerza 1–127 al apretar; al soltar, 0 (o la del note-off del teclado MIDI). */
  velocity: number
  /** Momento en ms, en la misma escala que `performance.now()`. */
  time: number
  source: NoteSource
}

/** Fuerza que usan el teclado en pantalla y el de la compu (no saben cuán fuerte se apretó). */
export const DEFAULT_VELOCITY = 100

const noteListeners = new Set<(e: NoteEvent) => void>()
const heldListeners = new Set<() => void>()
/** Qué fuentes tienen apretada cada altura. */
const held = new Map<number, Set<NoteSource>>()
let heldSnapshot: readonly number[] = []

function now(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now()
}

function publishHeld() {
  heldSnapshot = [...held.keys()].sort((a, b) => a - b)
  for (const l of heldListeners) l()
}

function emit(e: NoteEvent) {
  for (const l of noteListeners) {
    try {
      l(e)
    } catch (err) {
      console.error('[noteInput] error en un oyente', err)
    }
  }
}

function validMidi(midi: number): boolean {
  return Number.isInteger(midi) && midi >= 0 && midi <= 127
}

/**
 * Aprieta una nota desde una fuente. Si esa fuente ya la tenía apretada se avisa igual (un nuevo
 * ataque); el auto-repeat del teclado de la compu se filtra antes de llegar acá.
 */
export function pressNote(midi: number, source: NoteSource, velocity = DEFAULT_VELOCITY, time = now()) {
  if (!validMidi(midi)) return
  let sources = held.get(midi)
  const isNew = !sources
  if (!sources) {
    sources = new Set()
    held.set(midi, sources)
  }
  sources.add(source)
  if (isNew) publishHeld()
  emit({ type: 'on', midi, velocity: Math.max(1, Math.min(127, Math.round(velocity))), time, source })
}

/** Suelta una nota de una fuente. Si esa fuente no la tenía apretada, no hace nada. */
export function releaseNote(midi: number, source: NoteSource, velocity = 0, time = now()) {
  const sources = held.get(midi)
  if (!sources || !sources.has(source)) return
  sources.delete(source)
  if (sources.size === 0) {
    held.delete(midi)
    publishHeld()
  }
  emit({ type: 'off', midi, velocity, time, source })
}

/** Suelta todas las notas (de una fuente, o de todas). Avisa un 'off' por cada una. */
export function releaseAllNotes(source?: NoteSource) {
  const time = now()
  for (const [midi, sources] of [...held]) {
    for (const s of [...sources]) {
      if (source === undefined || s === source) releaseNote(midi, s, 0, time)
    }
  }
}

/** Escucha cada nota apretada o soltada. Devuelve la función para dejar de escuchar. */
export function subscribeNoteInput(listener: (e: NoteEvent) => void): () => void {
  noteListeners.add(listener)
  return () => {
    noteListeners.delete(listener)
  }
}

/** Las alturas apretadas ahora (por cualquier fuente), ordenadas; el mismo arreglo mientras no cambie. */
export function getHeldNotes(): readonly number[] {
  return heldSnapshot
}

/** Avisa cuando cambia el conjunto de notas apretadas (para `useSyncExternalStore`). */
export function subscribeHeldNotes(listener: () => void): () => void {
  heldListeners.add(listener)
  return () => {
    heldListeners.delete(listener)
  }
}

/** Hook de React: las alturas apretadas ahora. */
export function useHeldNotes(): readonly number[] {
  return useSyncExternalStore(subscribeHeldNotes, getHeldNotes, getHeldNotes)
}

// ---------------------------------------------------------------------------------------------
// Teclado en pantalla
// ---------------------------------------------------------------------------------------------

/** El teclado en pantalla (E4-03) llama esto al apoyar el dedo / clic sobre una tecla. */
export function pressScreenNote(midi: number) {
  pressNote(midi, 'screen')
}

/** …y esto al levantarlo (o al salir de la tecla / cancelar el toque). */
export function releaseScreenNote(midi: number) {
  releaseNote(midi, 'screen')
}

// ---------------------------------------------------------------------------------------------
// Teclado de la compu (para probar sin el Casio)
// ---------------------------------------------------------------------------------------------

/** Tecla física (`KeyboardEvent.code`) → semitonos sobre el Do de la octava elegida. */
const COMPUTER_KEYS: Readonly<Record<string, number>> = {
  KeyA: 0, KeyW: 1, KeyS: 2, KeyE: 3, KeyD: 4, KeyF: 5, KeyT: 6,
  KeyG: 7, KeyY: 8, KeyH: 9, KeyU: 10, KeyJ: 11, KeyK: 12,
}
const OCTAVE_DOWN = 'KeyZ'
const OCTAVE_UP = 'KeyX'
/** Do más grave y más agudo para la tecla A (la K queda una octava arriba: hasta Do8 = 108). */
export const COMPUTER_LOWEST_C = 24
export const COMPUTER_HIGHEST_C = 96
const COMPUTER_DEFAULT_C = 60

let computerBase = COMPUTER_DEFAULT_C
const computerListeners = new Set<() => void>()

/** Altura MIDI de una tecla de la compu con la A en `baseC`, o `null` si no es una tecla de nota. */
export function computerKeyToMidi(code: string, baseC: number): number | null {
  const offset = COMPUTER_KEYS[code]
  return offset === undefined ? null : baseC + offset
}

/** El Do que toca la tecla A ahora (60 = Do central; Z / X lo bajan / suben una octava). */
export function getComputerBaseNote(): number {
  return computerBase
}

/** ¿El evento viene de un lugar donde se escribe (input, textarea, select, contentEditable)? */
export function isTypingTarget(target: unknown): boolean {
  if (!target || typeof target !== 'object') return false
  const el = target as { tagName?: unknown; isContentEditable?: unknown }
  if (el.isContentEditable === true) return true
  const tag = typeof el.tagName === 'string' ? el.tagName.toUpperCase() : ''
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT'
}

type KeyLike = {
  code?: string
  repeat?: boolean
  ctrlKey?: boolean
  metaKey?: boolean
  altKey?: boolean
  target?: unknown
}

let stopComputer: (() => void) | null = null

/**
 * Activa el teclado de la compu como entrada (lo llama la pantalla de práctica al montarse).
 * Mapeo tipo DAW: A W S E D F T G Y H U J K = Do a Do; Z / X bajan / suben una octava. No anda
 * si el foco está en un campo de texto ni con Ctrl / Cmd / Alt, y no repite al dejar apretado.
 * Devuelve la función para desactivarlo (suelta lo que quedó apretado). Si ya estaba activo, el
 * anterior se desactiva primero.
 */
export function startComputerKeyboard(target: EventTarget = globalThis as unknown as EventTarget): () => void {
  stopComputer?.()
  /** Tecla física → altura con que sonó (si se cambia de octava apretando, suelta la correcta). */
  const down = new Map<string, number>()

  const onKeyDown = (ev: Event) => {
    const e = ev as unknown as KeyLike
    if (!e.code || e.ctrlKey || e.metaKey || e.altKey || isTypingTarget(e.target)) return
    if (e.repeat) {
      if (COMPUTER_KEYS[e.code] !== undefined || e.code === OCTAVE_DOWN || e.code === OCTAVE_UP) ev.preventDefault()
      return
    }
    if (e.code === OCTAVE_DOWN || e.code === OCTAVE_UP) {
      const next = computerBase + (e.code === OCTAVE_UP ? 12 : -12)
      if (next >= COMPUTER_LOWEST_C && next <= COMPUTER_HIGHEST_C) {
        computerBase = next
        for (const l of computerListeners) l()
      }
      ev.preventDefault()
      return
    }
    const midi = computerKeyToMidi(e.code, computerBase)
    if (midi === null || down.has(e.code)) return
    ev.preventDefault()
    down.set(e.code, midi)
    pressNote(midi, 'computer')
  }

  const onKeyUp = (ev: Event) => {
    const e = ev as unknown as KeyLike
    if (!e.code) return
    const midi = down.get(e.code)
    if (midi === undefined) return
    down.delete(e.code)
    // Si la misma altura sigue apretada con otra tecla (cambio de octava en el medio), no soltarla.
    if (![...down.values()].includes(midi)) releaseNote(midi, 'computer')
  }

  // Al perder el foco (cambiar de ventana) no llegan los keyup: soltar todo.
  const onBlur = () => {
    down.clear()
    releaseAllNotes('computer')
  }

  target.addEventListener('keydown', onKeyDown)
  target.addEventListener('keyup', onKeyUp)
  target.addEventListener('blur', onBlur)

  const stop = () => {
    target.removeEventListener('keydown', onKeyDown)
    target.removeEventListener('keyup', onKeyUp)
    target.removeEventListener('blur', onBlur)
    onBlur()
    if (stopComputer === stop) stopComputer = null
  }
  stopComputer = stop
  return stop
}

/** Avisa cuando cambia la octava del teclado de la compu. */
export function subscribeComputerOctave(listener: () => void): () => void {
  computerListeners.add(listener)
  return () => {
    computerListeners.delete(listener)
  }
}

/** Hook de React: el Do de la tecla A (para mostrar "A = Do4"). */
export function useComputerBaseNote(): number {
  return useSyncExternalStore(subscribeComputerOctave, getComputerBaseNote, getComputerBaseNote)
}

// ---------------------------------------------------------------------------------------------
// Teclado MIDI (Web MIDI)
// ---------------------------------------------------------------------------------------------

/** Lo que se usa de `MIDIInput` (así las pruebas pueden pasar uno de mentira). */
export type MidiInputLike = EventTarget & {
  id: string
  name?: string | null
  manufacturer?: string | null
  state?: string
  open?: () => Promise<unknown>
  close?: () => Promise<unknown>
}

/** Lo que se usa de `MIDIAccess`. */
export type MidiAccessLike = EventTarget & {
  inputs: { forEach(cb: (input: MidiInputLike) => void): void }
}

export type MidiStatus =
  | 'idle' // todavía no se pidió
  | 'unsupported' // el navegador no tiene Web MIDI (iPhone, Safari, Firefox viejo)
  | 'insecure' // la página no está en HTTPS ni localhost
  | 'asking' // esperando que se acepte el permiso
  | 'denied' // el permiso se negó
  | 'error' // otro error al pedir acceso
  | 'no-devices' // anda, pero no hay nada enchufado
  | 'ready' // escuchando al menos un teclado

export type MidiDevice = { id: string; name: string }

export type MidiState = {
  status: MidiStatus
  /** Teclados enchufados ahora. */
  devices: readonly MidiDevice[]
  /** El elegido (recordado en el dispositivo), aunque ahora no esté enchufado; `null` = ninguno. */
  selectedId: string | null
  /** A cuáles se está escuchando: el elegido si está; si no, todos los enchufados. */
  listeningIds: readonly string[]
  /** Mensaje para mostrar (o `null` si todo está bien). */
  message: string | null
}

/** Último teclado MIDI elegido (id de Web MIDI). */
export const MIDI_INPUT_PREF = 'partituras.entradaMidi'

export const MIDI_MESSAGES: Readonly<Record<MidiStatus, string | null>> = {
  idle: null,
  unsupported:
    'Este navegador no puede usar un teclado MIDI. Probá con Chrome o Edge (en la compu o en Android). En el iPhone y en Safari no anda: ahí usá el micrófono o el teclado en pantalla.',
  insecure:
    'Para usar el teclado MIDI la página tiene que estar abierta con HTTPS o desde localhost. Abierta por la IP de la red (http://192.168…) el navegador no lo permite.',
  asking: 'Aceptá el permiso que pide el navegador para usar dispositivos MIDI.',
  denied:
    'No hay permiso para usar el teclado MIDI. Tocá el candado al lado de la dirección, permití "Dispositivos MIDI" y probá de nuevo.',
  error: 'No pude conectar con el teclado MIDI. Probá de nuevo.',
  'no-devices':
    'No encontré ningún teclado MIDI. Enchufalo (el Casio necesita el adaptador USB-MIDI) y prendelo: aparece solo, sin recargar la página.',
  ready: null,
}

const IDLE: MidiState = { status: 'idle', devices: [], selectedId: null, listeningIds: [], message: null }

let midiState: MidiState = IDLE
const midiListeners = new Set<() => void>()
let access: MidiAccessLike | null = null
/** Entradas a las que se les puso el oyente de mensajes. */
const listening = new Map<string, MidiInputLike>()
/** Sube con cada `connectMidi` / `stopMidi`: un permiso que llega tarde no arranca nada. */
let midiRun = 0
let pending: Promise<MidiState> | null = null

function setMidiState(next: Omit<MidiState, 'message'>) {
  midiState = { ...next, message: MIDI_MESSAGES[next.status] }
  for (const l of midiListeners) l()
}

/** Estado del teclado MIDI (el mismo objeto mientras no cambie). */
export function getMidiState(): MidiState {
  return midiState
}

export function subscribeMidiState(listener: () => void): () => void {
  midiListeners.add(listener)
  return () => {
    midiListeners.delete(listener)
  }
}

/** Hook de React: estado del teclado MIDI. */
export function useMidiState(): MidiState {
  return useSyncExternalStore(subscribeMidiState, getMidiState, getMidiState)
}

/**
 * ¿Se puede usar Web MIDI acá? Sin contexto seguro, Chrome ni siquiera expone
 * `requestMIDIAccess`, así que eso se mira primero (para dar el mensaje correcto).
 */
export function midiSupport(): 'ok' | 'insecure' | 'unsupported' {
  const g = globalThis as { isSecureContext?: boolean; navigator?: { requestMIDIAccess?: unknown } }
  if (g.isSecureContext === false) return 'insecure'
  if (typeof g.navigator?.requestMIDIAccess !== 'function') return 'unsupported'
  return 'ok'
}

/**
 * Un mensaje MIDI crudo → nota apretada / soltada, o `null` si no es una nota que interese.
 * Ignora el canal 10 (batería) y todo lo que no sea note-on / note-off. Note-on con velocity 0
 * es soltar.
 */
export function parseMidiMessage(
  data: ArrayLike<number> | null | undefined,
): { type: 'on' | 'off'; midi: number; velocity: number } | null {
  if (!data || data.length < 3) return null
  const status = data[0]
  const command = status & 0xf0
  const channel = status & 0x0f
  if (channel === 9) return null
  const midi = data[1] & 0x7f
  const velocity = data[2] & 0x7f
  if (command === 0x90) return velocity > 0 ? { type: 'on', midi, velocity } : { type: 'off', midi, velocity: 0 }
  if (command === 0x80) return { type: 'off', midi, velocity }
  return null
}

function onMidiMessage(ev: Event) {
  const e = ev as Event & { data?: Uint8Array | null }
  const note = parseMidiMessage(e.data)
  if (!note) return
  // `timeStamp` del mensaje está en la misma escala que `performance.now()` y es más preciso
  // que medir cuando llega al código.
  const time = typeof e.timeStamp === 'number' && e.timeStamp > 0 ? e.timeStamp : now()
  if (note.type === 'on') pressNote(note.midi, 'midi', note.velocity, time)
  else releaseNote(note.midi, 'midi', note.velocity, time)
}

function connectedInputs(acc: MidiAccessLike): MidiInputLike[] {
  const list: MidiInputLike[] = []
  acc.inputs.forEach((input) => {
    if (input.state !== 'disconnected') list.push(input)
  })
  return list
}

function savedInputId(): string | null {
  const id = readPref(MIDI_INPUT_PREF)
  return id ? id : null
}

/** Vuelve a mirar qué hay enchufado y a quién escuchar (al conectar, al enchufar / desenchufar, al elegir). */
function refreshMidi() {
  const acc = access
  if (!acc) return
  const inputs = connectedInputs(acc)
  const selectedId = savedInputId()
  const chosen = inputs.find((i) => i.id === selectedId)
  const wanted = chosen ? [chosen] : inputs
  const wantedIds = new Set(wanted.map((i) => i.id))

  let dropped = false
  for (const [id, input] of listening) {
    if (wantedIds.has(id) && input.state !== 'disconnected') continue
    input.removeEventListener('midimessage', onMidiMessage)
    listening.delete(id)
    dropped = true
    if (input.state !== 'disconnected') input.close?.().catch(() => {})
  }
  // Se desenchufó o se dejó de escuchar un teclado: lo que tenía apretado no va a soltarse nunca.
  if (dropped) releaseAllNotes('midi')

  for (const input of wanted) {
    if (listening.has(input.id)) continue
    input.addEventListener('midimessage', onMidiMessage)
    listening.set(input.id, input)
    input.open?.().catch(() => {})
  }

  setMidiState({
    status: inputs.length > 0 ? 'ready' : 'no-devices',
    devices: inputs.map((i) => ({ id: i.id, name: (i.name ?? '').trim() || 'Teclado MIDI' })),
    selectedId,
    listeningIds: [...listening.keys()],
  })
}

function onStateChange() {
  refreshMidi()
}

/**
 * Pide permiso para usar MIDI y empieza a escuchar. Lo llama la pantalla de práctica (mejor desde
 * un clic, así el aviso de permiso aparece cuando se espera). Si ya está conectado, solo vuelve a
 * mirar los dispositivos. Enchufar y desenchufar después se nota solo (`statechange`).
 */
export function connectMidi(): Promise<MidiState> {
  if (access) {
    refreshMidi()
    return Promise.resolve(midiState)
  }
  if (pending) return pending
  const support = midiSupport()
  if (support !== 'ok') {
    setMidiState({ ...IDLE, status: support })
    return Promise.resolve(midiState)
  }
  const run = ++midiRun
  setMidiState({ ...IDLE, status: 'asking', selectedId: savedInputId() })
  const nav = globalThis.navigator as unknown as {
    requestMIDIAccess: (opts?: { sysex?: boolean }) => Promise<MidiAccessLike>
  }
  const p = (async (): Promise<MidiState> => {
    try {
      const acc = await nav.requestMIDIAccess({ sysex: false })
      if (run !== midiRun) return midiState
      access = acc
      acc.addEventListener('statechange', onStateChange)
      refreshMidi()
    } catch (err) {
      if (run !== midiRun) return midiState
      const name = (err as { name?: string } | null)?.name
      const denied = name === 'SecurityError' || name === 'NotAllowedError'
      if (!denied) console.error('[noteInput] requestMIDIAccess falló', err)
      setMidiState({ ...IDLE, status: denied ? 'denied' : 'error' })
    } finally {
      if (run === midiRun) pending = null
    }
    return midiState
  })()
  pending = p
  return p
}

/**
 * Elige el teclado MIDI por id (se recuerda en el dispositivo); `null` = escuchar todos. Suelta lo
 * que estaba apretado si cambia a quién se escucha.
 */
export function selectMidiInput(id: string | null) {
  setPref(MIDI_INPUT_PREF, id ?? '')
  if (access) refreshMidi()
  else setMidiState({ ...midiState, selectedId: id })
}

/** Deja de escuchar el teclado MIDI y suelta sus notas (al salir de la pantalla de práctica). */
export function stopMidi() {
  midiRun++
  pending = null
  if (access) access.removeEventListener('statechange', onStateChange)
  access = null
  for (const input of listening.values()) {
    input.removeEventListener('midimessage', onMidiMessage)
    if (input.state !== 'disconnected') input.close?.().catch(() => {})
  }
  listening.clear()
  releaseAllNotes('midi')
  setMidiState(IDLE)
}
