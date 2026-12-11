import type { Note, OpenSheetMusicDisplay, Staff } from 'opensheetmusicdisplay'
import type { Sampler } from 'tone'
// Con extensión para que las pruebas (`node --test`) puedan importar este archivo.
import {
  addNote,
  BOTH_HANDS,
  clearActiveKeys,
  handForStaff,
  keysGeneration,
  pressKeys,
  releaseKeys,
  type ActiveKey,
  type Hand,
  type StaffClef,
} from './activeKeys.ts'
import { parseFinger } from './fingering.ts'
import type { ToneModule } from './piano'

/** Una nota para tocar. Tiempos en redondas (1 = una redonda). */
export type PlayNote = {
  /** Altura MIDI (60 = do central). */
  midi: number
  /** Duración en redondas, con las ligaduras ya sumadas. */
  length: number
  /** Mano que la toca (ver `handForStaff`). */
  hand: Hand
  /** Dedo (1–5) si la partitura lo tiene (`<fingering>`; E5-05). */
  finger?: number
}

/** Una posición del cursor de OSMD: el reproductor hace `cursor.next()` una vez por paso. */
export type PlayStep = {
  /** Momento del paso, en redondas desde el principio. */
  time: number
  /** Notas que empiezan en este paso (puede estar vacío: silencios o notas ligadas). */
  notes: PlayNote[]
  /** Compás del paso (0 = el primero; `SourceMeasure.measureListIndex`, igual que en `indexNotes`). */
  measure: number
}

export type PlayScore = {
  steps: PlayStep[]
  /** Largo total de la pieza en redondas. */
  totalLength: number
  /** Tempo inicial de la partitura (negras por minuto). */
  bpm: number
}

const DEFAULT_BPM = 100

/**
 * Recorre la partitura con el cursor de OSMD y arma la lista de pasos.
 * Usa el mismo movimiento que `cursor.next()`, así el paso N del reproductor es la posición N del cursor.
 * Deja el cursor escondido y al principio.
 */
export function extractScore(osmd: OpenSheetMusicDisplay): PlayScore {
  const cursor = osmd.cursor
  // Escondido, el cursor no se dibuja ni mueve la pantalla (followCursor) mientras lo recorremos.
  cursor.hide()
  cursor.reset()

  const steps: PlayStep[] = []
  let totalLength = 0
  const handOf = staffHands(osmd)
  // Tope por si el iterador no llega nunca al final (partitura rara).
  for (let guard = 0; !cursor.Iterator.EndReached && guard < 100_000; guard++) {
    const it = cursor.Iterator
    const time = it.currentTimeStamp.RealValue
    const measure = it.CurrentMeasureIndex
    const notes: PlayNote[] = []

    for (const entry of it.CurrentVoiceEntries ?? []) {
      if (entry.IsGrace) continue
      for (const note of entry.Notes) {
        const ownLength = note.Length.RealValue
        totalLength = Math.max(totalLength, time + ownLength)
        if (note.isRest()) continue

        let length = ownLength
        const tie = note.NoteTie
        if (tie) {
          // Solo suena la primera nota de la ligadura, con el largo de todas.
          if (tie.StartNote !== note) continue
          length = tie.Notes.reduce((sum, n) => sum + n.Length.RealValue, 0)
        }
        // Si dos voces de la misma mano tocan la misma nota a la vez, queda la más larga;
        // si son de manos distintas, quedan las dos.
        const play: PlayNote = { midi: note.halfTone + 12, length, hand: handOf(note) }
        const finger = fingerOf(note)
        if (finger !== undefined) play.finger = finger
        addNote(notes, play)
      }
    }

    steps.push({ time, notes, measure })
    cursor.next()
  }

  cursor.reset()

  return { steps, totalLength, bpm: sheetBpm(osmd) }
}

/** El dedo de una nota de OSMD (`Note.Fingering`, leído del `<fingering>` del MusicXML), o `undefined`. */
function fingerOf(note: Note): number | undefined {
  try {
    return parseFinger(note.Fingering?.value)
  } catch {
    return undefined
  }
}

/** Tempo inicial de la partitura en negras por minuto (si no dice, 100). No mueve el cursor. */
export function sheetBpm(osmd: OpenSheetMusicDisplay): number {
  const bpm = osmd.Sheet?.DefaultStartTempoInBpm
  return bpm && Number.isFinite(bpm) && bpm > 0 ? bpm : DEFAULT_BPM
}

/**
 * Arma la función que dice de qué mano es una nota, según su pentagrama (con caché por pentagrama).
 * Con un solo pentagrama en la parte se usa la primera clave de ese pentagrama: un cambio de clave
 * en el medio no cambia la mano.
 */
function staffHands(osmd: OpenSheetMusicDisplay): (note: Note) => Hand {
  const cache = new Map<Staff, Hand>()
  return (note) => {
    let staff: Staff | undefined
    try {
      staff = note.ParentStaff
    } catch {
      staff = undefined
    }
    if (!staff) return 'right'
    const known = cache.get(staff)
    if (known) return known
    const staves = staff.ParentInstrument?.Staves ?? [staff]
    const index = Math.max(0, staves.indexOf(staff))
    const hand = handForStaff(index, staves.length, staves.length >= 2 ? null : firstClef(osmd, staff))
    cache.set(staff, hand)
    return hand
  }
}

/** La primera clave de un pentagrama (la del principio de la pieza). */
function firstClef(osmd: OpenSheetMusicDisplay, staff: Staff): StaffClef {
  const sheet = osmd.Sheet
  const staffIndex = sheet?.Staves?.indexOf(staff) ?? -1
  if (!sheet || staffIndex < 0) return null
  for (const measure of sheet.SourceMeasures ?? []) {
    const instructions = measure.FirstInstructionsStaffEntries?.[staffIndex]?.Instructions ?? []
    for (const instruction of instructions) {
      // ClefInstruction (sin importar OSMD acá: se carga aparte). ClefEnum: G = 0, F = 1.
      const clefType = (instruction as { ClefType?: unknown }).ClefType
      if (typeof clefType === 'number') return clefType === 0 ? 'G' : clefType === 1 ? 'F' : 'other'
    }
  }
  return null
}

/**
 * El primer paso del compás pedido (0 = el primero). Si el compás no tiene pasos (o no existe),
 * el primero que venga después; si no hay ninguno, `0`. Con repeticiones, la primera vez que pasa.
 */
export function firstStepOfMeasure(score: PlayScore, measure: number): number {
  const exact = score.steps.findIndex((s) => s.measure === measure)
  if (exact >= 0) return exact
  const after = score.steps.findIndex((s) => s.measure > measure)
  return after >= 0 ? after : 0
}

/**
 * Hasta qué paso (sin incluirlo) se toca para terminar al final del compás `toMeasure` (0 = el
 * primero), empezando en `fromStep`: el primer paso de después que cae en un compás mayor, o que
 * vuelve atrás (una repetición). Sin ninguno, la cantidad de pasos (el final).
 */
export function endStepOfMeasure(score: PlayScore, fromStep: number, toMeasure: number): number {
  const steps = score.steps
  const from = steps[fromStep]?.measure ?? 0
  let end = Math.max(0, fromStep)
  while (end < steps.length && steps[end].measure >= from && steps[end].measure <= toMeasure) {
    // Una repetición vuelve atrás en el tiempo: la parte termina ahí.
    if (end > fromStep && steps[end].time < steps[end - 1].time) break
    end++
  }
  return end
}

/**
 * Lleva el cursor de OSMD al paso pedido (escondido, para que no mueva la pantalla en cada salto)
 * y lo muestra ahí (con `followCursor` la pantalla va a ese lugar).
 */
export function moveCursorToStep(osmd: OpenSheetMusicDisplay, step: number) {
  const cursor = osmd.cursor
  cursor.hide()
  cursor.reset()
  for (let i = 0; i < step && !cursor.Iterator.EndReached; i++) cursor.next()
  cursor.show()
}

/**
 * Frena el Transport, pero solo si no está frenado ya.
 *
 * En Tone 15, `stop()` sobre un Transport que ya está frenado **borra el stop anterior**
 * (`TickSource.stop`, "cancel the previous stop") y pone uno nuevo ahora: para Tone, el reloj
 * siguió andando desde el último arranque hasta este momento. Al volver a arrancar, la primera
 * vuelta del reloj recorre ese pedazo "fantasma" con los ticks viejos y puede disparar un paso
 * de más adelante (con la pausa y Detener del revisor, el paso 8 del compás 3); como cada paso se
 * toca una sola vez y en orden (`lastIndex`), todos los anteriores se salteaban (E3-11).
 */
export function stopTransport(transport: { readonly state: string; stop(): unknown }) {
  if (transport.state !== 'stopped') transport.stop()
}

export type ScheduleOptions = {
  /** Paso desde donde empezar (el cursor tiene que estar ahí: ver `moveCursorToStep`). */
  fromStep: number
  /**
   * Hasta qué paso (sin incluirlo) tocar; por defecto, hasta el final. Termina (`onEnd`) cuando
   * llega el momento de ese paso (ver `endStepOfMeasure`; E5-04, "Escuchar esta parte").
   */
  toStep?: number
  /** Velocidad en % (100 = el tempo de la partitura). */
  speed: number
  /** Si la partitura sigue siendo esta (si no, los eventos ya programados no tocan el cursor viejo). */
  isCurrent: () => boolean
  /** Al llegar al final (desde el reloj de dibujo, en el momento en que termina lo que suena). */
  onEnd: () => void
  /** Prefijo del log de desarrollo. */
  logTag?: string
  /**
   * Manos que suenan y se iluminan (por defecto las dos). Las notas de la otra mano no suenan
   * ni prenden teclas, pero el cursor avanza igual. Si es una función, se consulta en cada paso
   * (cuando el Transport lo dispara): así se puede cambiar de mano mientras suena y vale desde la
   * nota siguiente, sin reprogramar ni cortar lo que ya está sonando.
   */
  hands?: readonly Hand[] | (() => readonly Hand[])
}

/**
 * Programa los pasos en el Transport de Tone desde `fromStep` hasta el final y lo arranca.
 * El cursor avanza con `Draw.schedule` en el mismo tiempo que suena cada paso.
 * Antes de llamarla, el AudioContext tiene que estar andando y el sampler cargado.
 */
export function schedulePlayback(
  tone: ToneModule,
  sampler: Sampler,
  score: PlayScore,
  osmd: OpenSheetMusicDisplay,
  { fromStep, toStep, speed, isCurrent, onEnd, logTag = '[player]', hands = BOTH_HANDS }: ScheduleOptions,
) {
  const handsNow = typeof hands === 'function' ? hands : () => hands
  const transport = tone.getTransport()
  const draw = tone.getDraw()
  // Por defecto Draw descarta lo atrasado más de 0,25 s (pestaña en segundo plano, celular lento)
  // y el cursor quedaría corrido: mejor que se ponga al día.
  draw.expiration = 3600
  // Si ya estaba frenado (Detener, final de la pieza), un `stop()` de más corre el reloj: ver `stopTransport`.
  stopTransport(transport)
  transport.cancel()
  draw.cancel()
  sampler.releaseAll()
  clearActiveKeys()
  transport.position = 0
  // La velocidad se maneja con el tempo del Transport: los pasos se programan en ticks.
  transport.bpm.value = score.bpm * (speed / 100)
  const ticksPerWhole = transport.PPQ * 4
  const start = Math.min(Math.max(0, fromStep), Math.max(0, score.steps.length - 1))
  const offset = score.steps[start]?.time ?? 0
  const toTicks = (wholes: number) => `${Math.max(0, Math.round((wholes - offset) * ticksPerWhole))}i`

  // Tone 15 a veces dispara dos veces el mismo evento (redondeo de ticks entre dos vueltas del reloj):
  // cada paso se toca una sola vez y en orden.
  let lastIndex = start - 1
  const stop = Math.min(score.steps.length, Math.max(start + 1, toStep ?? score.steps.length))
  for (let index = start; index < stop; index++) {
    const step = score.steps[index]
    transport.schedule((time) => {
      if (index <= lastIndex) return
      lastIndex = index
      // Segundos por redonda con el tempo de ahora (puede cambiar mientras suena).
      const secondsPerWhole = 240 / transport.bpm.value
      // Las teclas se prenden y apagan con el reloj de dibujo, al mismo tiempo que el sonido.
      // Si antes de que lleguen se pausa, detiene o salta (`clearActiveKeys`), no hacen nada.
      const gen = keysGeneration()
      const playing = handsNow()
      const notes = step.notes.filter((n) => playing.includes(n.hand))
      for (const note of notes) {
        const name = tone.Frequency(note.midi, 'midi').toNote()
        const seconds = note.length * secondsPerWhole
        sampler.triggerAttackRelease(name, seconds, time)
        const key: ActiveKey[] = [
          note.finger !== undefined ? { midi: note.midi, hand: note.hand, finger: note.finger } : { midi: note.midi, hand: note.hand },
        ]
        draw.schedule(() => {
          if (isCurrent()) pressKeys(key, gen)
        }, time)
        // Apagar no depende de `isCurrent`: si cambió la partitura ya se limpió todo (y `gen` no coincide).
        draw.schedule(() => releaseKeys(key, gen), time + seconds)
      }
      // `?.`: en las pruebas (node --test) no hay `import.meta.env`.
      if (import.meta.env?.DEV && notes.length > 0) {
        console.debug(`${logTag} paso`, index, 'compás', step.measure + 1, 'redonda', step.time, 'notas', notes, 'a los', time)
      }
      // El primer paso es donde el cursor ya está.
      if (index > start) {
        draw.schedule(() => {
          if (isCurrent()) osmd.cursor.next()
        }, time)
      }
    }, toTicks(step.time))
  }

  // Al terminar, avisar (el que llama frena y vuelve el cursor). Con `toStep`, en el momento del
  // paso donde se corta (las notas largas del último compás se cortan ahí).
  const last = score.steps[stop - 1]
  const endTime =
    stop >= score.steps.length
      ? score.totalLength
      : score.steps[stop].time > last.time
        ? score.steps[stop].time
        : // El paso siguiente vuelve atrás (repetición): hasta que termina la nota más larga del último.
          last.time + Math.max(0, ...last.notes.map((n) => n.length))
  transport.schedule((time) => {
    draw.schedule(() => {
      if (isCurrent()) onEnd()
    }, time)
  }, toTicks(endTime))

  transport.start()
}

/** Samples Salamander Grand Piano (CC-BY 3.0, Alexander Holm): uno cada tercera menor, de A0 a C8. */
export const SALAMANDER_BASE_URL = 'https://tonejs.github.io/audio/salamander/'

export function salamanderUrls(): Record<string, string> {
  const urls: Record<string, string> = { A0: 'A0.mp3' }
  for (let octave = 1; octave <= 7; octave++) {
    for (const name of ['C', 'D#', 'F#', 'A']) {
      urls[`${name}${octave}`] = `${name.replace('#', 's')}${octave}.mp3`
    }
  }
  urls.C8 = 'C8.mp3'
  return urls
}
