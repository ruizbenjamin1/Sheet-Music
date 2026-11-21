import type { OpenSheetMusicDisplay } from 'opensheetmusicdisplay'
import type { Sampler } from 'tone'
import type { ToneModule } from './piano'

/** Una nota para tocar. Tiempos en redondas (1 = una redonda). */
export type PlayNote = {
  /** Altura MIDI (60 = do central). */
  midi: number
  /** Duración en redondas, con las ligaduras ya sumadas. */
  length: number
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
        const midi = note.halfTone + 12
        // Si dos voces tocan la misma nota a la vez, queda la más larga.
        const same = notes.find((n) => n.midi === midi)
        if (same) same.length = Math.max(same.length, length)
        else notes.push({ midi, length })
      }
    }

    steps.push({ time, notes, measure })
    cursor.next()
  }

  cursor.reset()

  const sheetBpm = osmd.Sheet?.DefaultStartTempoInBpm
  const bpm = sheetBpm && Number.isFinite(sheetBpm) && sheetBpm > 0 ? sheetBpm : DEFAULT_BPM
  return { steps, totalLength, bpm }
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

export type ScheduleOptions = {
  /** Paso desde donde empezar (el cursor tiene que estar ahí: ver `moveCursorToStep`). */
  fromStep: number
  /** Velocidad en % (100 = el tempo de la partitura). */
  speed: number
  /** Si la partitura sigue siendo esta (si no, los eventos ya programados no tocan el cursor viejo). */
  isCurrent: () => boolean
  /** Al llegar al final (desde el reloj de dibujo, en el momento en que termina lo que suena). */
  onEnd: () => void
  /** Prefijo del log de desarrollo. */
  logTag?: string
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
  { fromStep, speed, isCurrent, onEnd, logTag = '[player]' }: ScheduleOptions,
) {
  const transport = tone.getTransport()
  const draw = tone.getDraw()
  // Por defecto Draw descarta lo atrasado más de 0,25 s (pestaña en segundo plano, celular lento)
  // y el cursor quedaría corrido: mejor que se ponga al día.
  draw.expiration = 3600
  transport.stop()
  transport.cancel()
  draw.cancel()
  sampler.releaseAll()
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
  for (let index = start; index < score.steps.length; index++) {
    const step = score.steps[index]
    transport.schedule((time) => {
      if (index <= lastIndex) return
      lastIndex = index
      // Segundos por redonda con el tempo de ahora (puede cambiar mientras suena).
      const secondsPerWhole = 240 / transport.bpm.value
      for (const note of step.notes) {
        const name = tone.Frequency(note.midi, 'midi').toNote()
        sampler.triggerAttackRelease(name, note.length * secondsPerWhole, time)
      }
      if (import.meta.env.DEV && step.notes.length > 0) {
        console.debug(`${logTag} paso`, index, 'compás', step.measure + 1, 'redonda', step.time, 'notas', step.notes, 'a los', time)
      }
      // El primer paso es donde el cursor ya está.
      if (index > start) {
        draw.schedule(() => {
          if (isCurrent()) osmd.cursor.next()
        }, time)
      }
    }, toTicks(step.time))
  }

  // Al terminar, avisar (el que llama frena y vuelve el cursor).
  transport.schedule((time) => {
    draw.schedule(() => {
      if (isCurrent()) onEnd()
    }, time)
  }, toTicks(score.totalLength))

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
