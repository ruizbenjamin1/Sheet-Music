/**
 * Modo Con tempo (E4-04): lógica pura, sin Tone ni OSMD (se prueba con `node --test`,
 * tests/tempo.test.ts). La capa que la conecta con el reloj de Tone, el cursor y la entrada de
 * notas está en `tempoPractice.ts`.
 *
 * El cursor avanza solo, a la velocidad elegida, después de una cuenta de entrada de un compás.
 * Cada nota esperada tiene su **momento ideal** (segundos de la sesión) y cada ataque se aparea
 * con la nota esperada **de esa altura** más cercana dentro de la ventana; se califica a tiempo /
 * temprano / tarde, y la que pasa la ventana sin tocarse, faltó. Un ataque que no se aparea con
 * nada es una nota equivocada.
 *
 * Con `chordMode: 'any'` (micrófono, E4-11) cada **momento** (paso con notas de las manos
 * practicadas) es una sola nota esperada (`alts` = todas las alturas del paso): alcanza con tocar
 * una cualquiera en la ventana, y si no se toca ninguna, falta **una** (no una por nota del acorde).
 *
 * **Tiempo de la sesión** (segundos): 0 = el primer clic de la cuenta de entrada de la vuelta 1.
 * Cada vuelta dura `timing.period` = cuenta de entrada + el rango; la vuelta N empieza en
 * `(N − 1) × period` (con Repetir cada vuelta trae su cuenta de entrada). Los eventos llegan con
 * `time` en esa escala **sin** restar la latencia (la resta esta lógica, con `latencyMs`).
 *
 *   let s = createTempoSession(score, { hands: 'right', speed: 50, latencyMs: 30, meter: { beats: 3, beatLength: 1 / 4 } })
 *   s = tempoNoteEvent(s, { type: 'on', midi: 64, time: 2.43 })   // un ataque
 *   s = tempoTick(s, 2.6)                                         // avanza el reloj: cursor, faltó, vueltas, fin
 *
 * Compases desde 0 (como en `practice.ts`).
 */
import { handsFor, type Hand } from './activeKeys.ts'
import type { PlayScore } from './playback.ts'
import {
  expectedNotes,
  pressedOf,
  rangeOf,
  resolveOptions,
  stepDuration,
  type ExpectedNote,
  type MeasureCount,
  type PressedKey,
  type ResolvedWaitOptions,
  type WaitOptions,
  type WrongNote,
} from './practice.ts'

/** Calificación de una nota esperada. */
export type Grade = 'on-time' | 'early' | 'late' | 'missed'

/** Compás para la cuenta de entrada y el metrónomo: `beats` tiempos de `beatLength` redondas (3/4 = 3 × 1/4). */
export type Meter = { beats: number; beatLength: number }

export type TempoOptions = WaitOptions & {
  /** Velocidad en % (100 = el tempo de la partitura). Se limita a 25–150. */
  speed?: number
  /** Latencia del teclado / adaptador a compensar, en ms (0–300): se resta al momento de cada ataque. */
  latencyMs?: number
  /** Compás de la cuenta de entrada y del metrónomo (por defecto 4/4). */
  meter?: Meter
}

export type ResolvedTempoOptions = ResolvedWaitOptions & { speed: number; latencyMs: number; meter: Meter }

/** Tiempos de la sesión, en segundos (salen del tempo de la partitura × velocidad). */
export type TempoTiming = {
  /** Tempo pedido, en negras por minuto (sin redondear). */
  bpm: number
  secondsPerWhole: number
  /** Una negra. */
  quarter: number
  /** Hasta ± esto del momento ideal es "a tiempo". */
  onTime: number
  /** Hasta ± esto el ataque cuenta para esa nota (temprano / tarde); más lejos, no. */
  window: number
  /** Un tiempo del metrónomo. */
  beat: number
  /** La cuenta de entrada (un compás). */
  countIn: number
  /** El rango de compases. */
  rangeLength: number
  /** Una vuelta: cuenta de entrada + rango. */
  period: number
  /** La latencia a compensar. */
  latency: number
}

/** Una nota esperada de una vuelta. `at`: momento ideal (s de la sesión). `offset`: tocada − ideal (s, ya sin latencia). */
export type TempoNote = {
  readonly id: number
  readonly round: number
  readonly step: number
  readonly measure: number
  readonly midi: number
  readonly hand: Hand
  /** Dedo (1–5) si la partitura lo tiene (E5-05). */
  readonly finger?: number
  readonly at: number
  readonly grade: Grade | null
  readonly offset: number | null
  /** Con `chordMode: 'any'`: todas las alturas del paso (cualquiera sirve). `midi` / `hand` = la más aguda. */
  readonly alts?: readonly ExpectedNote[]
}

/** Las alturas que sirven para una nota esperada. */
function pitchesOf(n: TempoNote): readonly ExpectedNote[] {
  return n.alts ?? [n]
}

/**
 * Lo que hay que tocar en cada paso: una nota por altura o, con `'any'`, una por paso. Si las dos
 * manos tocan la misma altura a la vez (unísono), es **una** nota esperada (una sola tecla: no se
 * puede apretar dos veces a la vez), como en Esperar.
 */
function wantedOf(score: PlayScore, step: number, hands: readonly Hand[], chordMode: ResolvedWaitOptions['chordMode']) {
  // `expectedNotes` viene ordenada por altura: el unísono queda junto.
  const all = expectedNotes(score, step, hands)
  const list = all.filter((n, i) => i === 0 || all[i - 1].midi !== n.midi)
  if (chordMode !== 'any' || list.length <= 1) return list.map((n) => ({ ...n, alts: undefined as readonly ExpectedNote[] | undefined }))
  const top = list.reduce((a, b) => (b.midi > a.midi ? b : a))
  return [{ ...top, alts: list }]
}

/** Cuentas de un compás (desde 0). `correct` = a tiempo + temprano + tarde; `wrong` = equivocadas. */
export type TempoMeasureCount = MeasureCount & { onTime: number; early: number; late: number; missed: number }

/** La última calificación (para mostrarla un rato). `seq` cambia con cada una. `offsetMs`: tocada − ideal. */
export type LastGrade = { grade: Grade | 'wrong'; midi: number; seq: number; offsetMs: number | null }

export type TempoPhase = 'count-in' | 'playing' | 'finished'

/** Lo mínimo de un `NoteEvent`, con `time` en segundos de la sesión (sin restar la latencia). */
export type TempoInput = { type: 'on' | 'off'; midi: number; time: number; source?: string }

/** Sumas para estimar el tempo (regresión de tiempos tocados contra ideales), una por vuelta. */
type FitSums = { round: number; n: number; sx: number; sy: number; sxx: number; sxy: number }

export type TempoState = {
  readonly mode: 'tempo'
  readonly score: PlayScore
  readonly options: ResolvedTempoOptions
  readonly timing: TempoTiming
  readonly hands: readonly Hand[]
  readonly startStep: number
  readonly endStep: number
  /** Momento de cada paso del rango desde el principio del rango (s), índice `paso − startStep`. */
  readonly offsets: readonly number[]
  /** Pasos del rango con notas para tocar. */
  readonly practiceSteps: readonly number[]
  /** Hasta dónde llegó el reloj (s de la sesión). */
  readonly now: number
  readonly phase: TempoPhase
  /** Cuenta de entrada: 4, 3, 2, 1 (con 3/4: 3, 2, 1); `null` fuera de la cuenta. */
  readonly countdown: number | null
  /** Paso donde está el cursor (durante la cuenta, el primero del rango); `null` si terminó o no hay nada. */
  readonly step: number | null
  readonly measure: number | null
  /** Cuántos de `practiceSteps` quedaron antes del cursor (índice del actual o del próximo). */
  readonly position: number
  /** Las próximas notas para tocar (las del primer paso con notas sin tocar y todavía a tiempo). */
  readonly expected: readonly ExpectedNote[]
  readonly pressed: readonly PressedKey[]
  readonly lastWrong: WrongNote | null
  readonly lastGrade: LastGrade | null
  readonly measures: readonly TempoMeasureCount[]
  /** Notas tocadas (a tiempo + temprano + tarde). */
  readonly correct: number
  /** Notas equivocadas (ataques que no son de ninguna nota esperada en su ventana). */
  readonly wrong: number
  readonly onTime: number
  readonly early: number
  readonly late: number
  readonly missed: number
  /** Tempo medido en negras por minuto (redondeado), o `null` si todavía no alcanza para estimarlo. */
  readonly tempo: number | null
  /** El tempo pedido (partitura × velocidad), redondeado. */
  readonly targetTempo: number
  readonly round: number
  readonly finished: boolean
  /** Sube cada vez que el cursor cambia de paso. */
  readonly moves: number
  /** Notas de la vuelta actual y la anterior (las de antes ya están calificadas y se descartan). */
  readonly notes: readonly TempoNote[]
  // --- interno ---
  readonly held: ReadonlyMap<number, ReadonlySet<string>>
  readonly verdict: ReadonlyMap<number, boolean>
  readonly wrongSeq: number
  readonly gradeSeq: number
  readonly fits: readonly FitSums[]
  /** Corrimiento del acento del metrónomo (tiempos) si el primer compás del rango es de anacrusa. */
  readonly accentShift: number
}

const NONE: readonly never[] = []
const EPS = 1e-9

export const MIN_TEMPO_SPEED = 25
export const MAX_TEMPO_SPEED = 150
export const MAX_LATENCY_MS = 300

/** "A tiempo": ± max(120 ms, 12 % de una negra). */
export const ON_TIME_MIN = 0.12
export const ON_TIME_QUARTER = 0.12
/** Ventana para contar la nota: ± max(250 ms, 30 % de una negra). */
export const WINDOW_MIN = 0.25
export const WINDOW_QUARTER = 0.3

function clamp(n: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, n))
}

export function resolveTempoOptions(o: TempoOptions): ResolvedTempoOptions {
  const speed = clamp(Number.isFinite(o.speed) ? (o.speed as number) : 100, MIN_TEMPO_SPEED, MAX_TEMPO_SPEED)
  const latencyMs = clamp(Number.isFinite(o.latencyMs) ? Math.round(o.latencyMs as number) : 0, 0, MAX_LATENCY_MS)
  const m = o.meter
  const meter: Meter =
    m && Number.isFinite(m.beats) && m.beats >= 1 && Number.isFinite(m.beatLength) && m.beatLength > 0
      ? { beats: Math.min(32, Math.round(m.beats)), beatLength: m.beatLength }
      : { beats: 4, beatLength: 1 / 4 }
  return { ...resolveOptions(o), speed, latencyMs, meter }
}

/** Las ventanas y los tiempos para un tempo de partitura (negras por minuto) y estas opciones. */
export function tempoTiming(scoreBpm: number, o: ResolvedTempoOptions, rangeWholes: number): TempoTiming {
  const bpm = (scoreBpm > 0 ? scoreBpm : 100) * (o.speed / 100)
  const secondsPerWhole = 240 / bpm
  const quarter = 60 / bpm
  const beat = o.meter.beatLength * secondsPerWhole
  const countIn = o.meter.beats * beat
  const rangeLength = rangeWholes * secondsPerWhole
  return {
    bpm,
    secondsPerWhole,
    quarter,
    onTime: Math.max(ON_TIME_MIN, ON_TIME_QUARTER * quarter),
    window: Math.max(WINDOW_MIN, WINDOW_QUARTER * quarter),
    beat,
    countIn,
    rangeLength,
    period: countIn + rangeLength,
    latency: o.latencyMs / 1000,
  }
}

/** Cuándo empieza la vuelta N (s de la sesión). */
export function roundStart(state: Pick<TempoState, 'timing'>, round: number): number {
  return (round - 1) * state.timing.period
}

/** Las notas esperadas de una vuelta, con su momento ideal. */
function notesOfRound(state: Omit<TempoState, 'notes'> | TempoState, round: number): TempoNote[] {
  const { score, hands, options, practiceSteps, offsets, startStep, timing } = state
  const base = roundStart(state, round) + timing.countIn
  const out: TempoNote[] = []
  let k = 0
  const perRound = practiceSteps.reduce((n, i) => n + wantedOf(score, i, hands, options.chordMode).length, 0)
  for (const i of practiceSteps) {
    for (const n of wantedOf(score, i, hands, options.chordMode)) {
      out.push({
        ...(n.alts ? { alts: n.alts } : {}),
        ...(n.finger !== undefined ? { finger: n.finger } : {}),
        id: (round - 1) * perRound + k++,
        round,
        step: i,
        measure: score.steps[i].measure,
        midi: n.midi,
        hand: n.hand,
        at: base + offsets[i - startStep],
        grade: null,
        offset: null,
      })
    }
  }
  return out
}

/**
 * Si el primer compás del rango es más corto que el compás entero (anacrusa), cuántos tiempos
 * correr el acento para que caiga en el primer tiempo del compás siguiente.
 */
function accentShiftOf(score: PlayScore, start: number, end: number, meter: Meter): number {
  if (start >= end) return 0
  const first = score.steps[start]
  let next = start + 1
  while (next < end && score.steps[next].measure === first.measure) next++
  if (next >= end) return 0
  const actual = score.steps[next].time - first.time
  const full = meter.beats * meter.beatLength
  if (!(actual > EPS) || actual >= full - EPS) return 0
  const pickupBeats = Math.round(actual / meter.beatLength)
  return (((meter.beats - pickupBeats) % meter.beats) + meter.beats) % meter.beats
}

function emptyCount(measure: number): TempoMeasureCount {
  return { measure, correct: 0, wrong: 0, onTime: 0, early: 0, late: 0, missed: 0 }
}

/** Arma una sesión nueva del modo Con tempo (el reloj en 0: empieza la cuenta de entrada). */
export function createTempoSession(score: PlayScore, options: TempoOptions = {}): TempoState {
  const o = resolveTempoOptions(options)
  const hands = handsFor(o.hands)
  const { start, end } = rangeOf(score, o)
  const offsets: number[] = []
  let wholes = 0
  for (let i = start; i < end; i++) {
    offsets.push(wholes)
    wholes += stepDuration(score, i)
  }
  const timing = tempoTiming(score.bpm, o, wholes)
  const offsetsSec = offsets.map((w) => w * timing.secondsPerWhole)
  const practiceSteps: number[] = []
  for (let i = start; i < end; i++) if (expectedNotes(score, i, hands).length > 0) practiceSteps.push(i)
  const measureSet = [...new Set(practiceSteps.map((i) => score.steps[i].measure))].sort((a, b) => a - b)
  const empty = practiceSteps.length === 0
  const base: Omit<TempoState, 'notes'> = {
    mode: 'tempo',
    score,
    options: o,
    timing,
    hands,
    startStep: start,
    endStep: end,
    offsets: offsetsSec,
    practiceSteps,
    now: 0,
    phase: empty ? 'finished' : 'count-in',
    countdown: empty ? null : o.meter.beats,
    step: empty ? null : start,
    measure: empty ? null : score.steps[start].measure,
    position: 0,
    expected: NONE,
    pressed: NONE,
    lastWrong: null,
    lastGrade: null,
    measures: measureSet.map(emptyCount),
    correct: 0,
    wrong: 0,
    onTime: 0,
    early: 0,
    late: 0,
    missed: 0,
    tempo: null,
    targetTempo: Math.round(timing.bpm),
    round: 1,
    finished: empty,
    moves: 0,
    held: new Map(),
    verdict: new Map(),
    wrongSeq: 0,
    gradeSeq: 0,
    fits: NONE,
    accentShift: accentShiftOf(score, start, end, o.meter),
  }
  if (empty) return { ...base, notes: NONE }
  const state: TempoState = { ...base, notes: notesOfRound(base, 1) }
  return { ...state, expected: expectedOf(state, 0) }
}

/** Hasta cuándo una nota se puede tocar (después, faltó). */
function deadline(state: Pick<TempoState, 'timing'>, n: TempoNote): number {
  return n.at + state.timing.window + state.timing.latency
}

/** Las próximas notas: las sin tocar del primer paso que todavía se puede tocar. */
function expectedOf(state: TempoState, now: number): ExpectedNote[] {
  let first: TempoNote | null = null
  for (const n of state.notes) {
    if (n.grade !== null || deadline(state, n) < now) continue
    if (!first || n.at < first.at - EPS) first = n
  }
  if (!first) return []
  const f = first
  return state.notes
    .filter((n) => n.grade === null && n.round === f.round && n.step === f.step)
    .flatMap((n) =>
      pitchesOf(n).map((p) => (p.finger !== undefined ? { midi: p.midi, hand: p.hand, finger: p.finger } : { midi: p.midi, hand: p.hand })),
    )
    .sort((a, b) => a.midi - b.midi || (a.hand === b.hand ? 0 : a.hand === 'left' ? -1 : 1))
}

function bump(
  measures: readonly TempoMeasureCount[],
  measure: number,
  changes: Partial<Record<Exclude<keyof TempoMeasureCount, 'measure'>, number>>,
): TempoMeasureCount[] {
  const out = measures.some((m) => m.measure === measure) ? [...measures] : [...measures, emptyCount(measure)]
  out.sort((a, b) => a.measure - b.measure)
  return out.map((m) => {
    if (m.measure !== measure) return m
    const next = { ...m }
    for (const [k, v] of Object.entries(changes) as [Exclude<keyof TempoMeasureCount, 'measure'>, number][]) next[k] += v
    return next
  })
}

const GRADE_FIELD: Record<Exclude<Grade, 'missed'>, 'onTime' | 'early' | 'late'> = {
  'on-time': 'onTime',
  early: 'early',
  late: 'late',
}

/** Califica una diferencia tocada − ideal (s), ya sin latencia, que cayó dentro de la ventana. */
export function gradeOf(offset: number, timing: Pick<TempoTiming, 'onTime'>): Exclude<Grade, 'missed'> {
  if (Math.abs(offset) <= timing.onTime + EPS) return 'on-time'
  return offset < 0 ? 'early' : 'late'
}

/**
 * Tempo medido (negras por minuto): regresión de los momentos tocados contra los ideales, dentro
 * de cada vuelta (cada vuelta vuelve a arrancar con la cuenta de entrada). Pendiente `p` = cuánto
 * duró lo tocado por cada segundo ideal → tempo = tempo pedido / p. Hace falta al menos 3
 * aciertos que abarquen una negra o más; si da algo disparatado (p fuera de 0,5–2), `null`.
 */
export function measuredTempo(fits: readonly FitSums[], timing: Pick<TempoTiming, 'bpm' | 'quarter'>): number | null {
  let n = 0
  let sxx = 0
  let sxy = 0
  for (const f of fits) {
    if (f.n < 2) continue
    n += f.n
    sxx += f.sxx - (f.sx * f.sx) / f.n
    sxy += f.sxy - (f.sx * f.sy) / f.n
  }
  if (n < 3 || sxx < (timing.quarter * timing.quarter) / 4) return null
  const slope = sxy / sxx
  if (!(slope >= 0.5 && slope <= 2)) return null
  return Math.round(timing.bpm / slope)
}

function addFit(fits: readonly FitSums[], round: number, x: number, y: number): FitSums[] {
  const out = fits.map((f) => (f.round === round ? { ...f, n: f.n + 1, sx: f.sx + x, sy: f.sy + y, sxx: f.sxx + x * x, sxy: f.sxy + x * y } : f))
  if (!fits.some((f) => f.round === round)) out.push({ round, n: 1, sx: x, sy: y, sxx: x * x, sxy: x * y })
  return out
}

function nearestNote(notes: readonly TempoNote[], t: number): TempoNote | null {
  let best: TempoNote | null = null
  for (const n of notes) if (!best || Math.abs(n.at - t) < Math.abs(best.at - t)) best = n
  return best
}

/**
 * Recibe una nota apretada o soltada y devuelve el estado nuevo (no cambia el anterior).
 *
 * Un ataque (`time` − latencia) se aparea con la nota esperada de esa altura más cercana que
 * todavía no se tocó (o que se dio por faltante pero cae en su ventana: pasa si el evento llega
 * tarde) y está dentro de ± `window`. Si no hay ninguna:
 * - con `chordMode: 'any'`, otra altura del paso de alguna nota en esa ventana (la segunda nota de
 *   un acorde que ya se dio por tocado) no es error: equivocada es solo una altura que no está en el paso;
 * - si cae entre la ventana de la primera y la de la última nota de alguna vuelta, es equivocada
 *   (en el compás de la nota esperada más cercana);
 * - si no (durante la cuenta de entrada, antes de la primera nota o después de la última), no cuenta.
 */
export function tempoNoteEvent(state: TempoState, e: TempoInput): TempoState {
  const source = e.source ?? 'any'
  const held = new Map(state.held)
  const verdict = new Map(state.verdict)

  if (e.type === 'off') {
    const sources = held.get(e.midi)
    if (!sources || !sources.has(source)) return state
    const left = new Set(sources)
    left.delete(source)
    if (left.size > 0) held.set(e.midi, left)
    else {
      held.delete(e.midi)
      verdict.delete(e.midi)
    }
    return { ...state, held, verdict, pressed: pressedOf(held, verdict) }
  }

  held.set(e.midi, new Set([...(held.get(e.midi) ?? []), source]))
  if (state.finished) {
    verdict.set(e.midi, true)
    return { ...state, held, verdict, pressed: pressedOf(held, verdict) }
  }

  const { timing } = state
  const t = e.time - timing.latency
  let match: TempoNote | null = null
  for (const n of state.notes) {
    if (!pitchesOf(n).some((p) => p.midi === e.midi) || (n.grade !== null && n.grade !== 'missed')) continue
    if (Math.abs(t - n.at) > timing.window + EPS) continue
    if (!match || Math.abs(t - n.at) < Math.abs(t - match.at)) match = n
  }

  if (match) {
    const offset = t - match.at
    const grade = gradeOf(offset, timing)
    const field = GRADE_FIELD[grade]
    const wasMissed = match.grade === 'missed'
    const m = match
    const notes = state.notes.map((n) => (n.id === m.id ? { ...n, grade, offset } : n))
    const changes: Partial<Record<Exclude<keyof TempoMeasureCount, 'measure'>, number>> = { correct: 1, [field]: 1 }
    if (wasMissed) changes.missed = -1
    const fits = addFit(state.fits, m.round, m.at, t)
    verdict.set(e.midi, true)
    const gradeSeq = state.gradeSeq + 1
    const next: TempoState = {
      ...state,
      held,
      verdict,
      notes,
      pressed: pressedOf(held, verdict),
      measures: bump(state.measures, m.measure, changes),
      correct: state.correct + 1,
      [field]: state[field] + 1,
      missed: state.missed - (wasMissed ? 1 : 0),
      fits,
      tempo: measuredTempo(fits, timing),
      gradeSeq,
      lastGrade: { grade, midi: e.midi, seq: gradeSeq, offsetMs: Math.round(offset * 1000) },
    }
    return { ...next, expected: expectedOf(next, state.now) }
  }

  // ¿Otra altura de un paso que ya se tocó (solo con 'any')?
  if (state.options.chordMode === 'any') {
    const allowed = state.notes.some(
      (n) => Math.abs(t - n.at) <= timing.window + EPS && pitchesOf(n).some((x) => x.midi === e.midi),
    )
    if (allowed) {
      verdict.set(e.midi, true)
      return { ...state, held, verdict, pressed: pressedOf(held, verdict) }
    }
  }

  // ¿Dentro de la parte tocable de alguna vuelta?
  const rounds = new Map<number, { first: number; last: number }>()
  for (const n of state.notes) {
    const r = rounds.get(n.round)
    if (!r) rounds.set(n.round, { first: n.at, last: n.at })
    else {
      r.first = Math.min(r.first, n.at)
      r.last = Math.max(r.last, n.at)
    }
  }
  const inside = [...rounds.values()].some((r) => t >= r.first - timing.window - EPS && t <= r.last + timing.window + EPS)
  if (!inside) {
    verdict.set(e.midi, true)
    return { ...state, held, verdict, pressed: pressedOf(held, verdict) }
  }

  const near = nearestNote(state.notes, t) as TempoNote
  verdict.set(e.midi, false)
  const wrongSeq = state.wrongSeq + 1
  const gradeSeq = state.gradeSeq + 1
  return {
    ...state,
    held,
    verdict,
    pressed: pressedOf(held, verdict),
    wrong: state.wrong + 1,
    measures: bump(state.measures, near.measure, { wrong: 1 }),
    lastWrong: { midi: e.midi, step: near.step, measure: near.measure, seq: wrongSeq },
    wrongSeq,
    gradeSeq,
    lastGrade: { grade: 'wrong', midi: e.midi, seq: gradeSeq, offsetMs: null },
  }
}

/** Marca como faltantes las notas cuya ventana (más la latencia) ya pasó. */
function markMissed(state: TempoState, now: number): TempoState {
  let measures = state.measures
  let missed = state.missed
  let changed = false
  const notes = state.notes.map((n) => {
    if (n.grade !== null || deadline(state, n) >= now) return n
    changed = true
    missed++
    measures = bump(measures, n.measure, { missed: 1 })
    return { ...n, grade: 'missed' as const }
  })
  return changed ? { ...state, notes, measures, missed } : state
}

/** El último paso del rango cuyo momento ya llegó (`rel` = s desde el principio del rango). */
function stepAt(state: TempoState, rel: number): number {
  const { offsets, startStep } = state
  let lo = 0
  let hi = offsets.length - 1
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (offsets[mid] <= rel + EPS) lo = mid
    else hi = mid - 1
  }
  return startStep + lo
}

/**
 * Avanza el reloj hasta `now` (s de la sesión; no va para atrás): da por faltantes las notas cuya
 * ventana pasó, mueve el cursor al paso que suena, lleva la cuenta de entrada, pasa de vuelta con
 * Repetir (los contadores siguen sumando) y, sin Repetir, termina cuando pasó el rango y la
 * ventana de la última nota.
 */
export function tempoTick(state: TempoState, now: number): TempoState {
  if (state.finished) return state
  now = Math.max(now, state.now)
  const { timing, options } = state
  let s = markMissed(state, now)

  // Vueltas (con Repetir): la vuelta N empieza con su cuenta de entrada.
  if (options.loop && timing.period > EPS) {
    const target = Math.floor((now + EPS) / timing.period) + 1
    while (s.round < target) {
      const round = s.round + 1
      s = { ...dropRounds(s, round - 1), round }
      s = { ...s, notes: [...s.notes, ...notesOfRound(s, round)] }
    }
    s = markMissed(s, now)
  }

  const local = now - roundStart(s, s.round)
  const pending = s.notes.some((n) => n.grade === null)
  let next: TempoState
  if (!options.loop && local >= timing.countIn + timing.rangeLength - EPS && !pending) {
    next = { ...s, now, phase: 'finished', countdown: null, step: null, measure: null, expected: NONE, position: s.practiceSteps.length, finished: true }
  } else if (local < timing.countIn - EPS) {
    const beat = Math.floor((local + EPS) / timing.beat)
    next = {
      ...s,
      now,
      phase: 'count-in',
      countdown: Math.min(options.meter.beats, Math.max(1, options.meter.beats - beat)),
      step: s.startStep,
      measure: s.score.steps[s.startStep].measure,
      position: 0,
    }
  } else {
    const step = stepAt(s, local - timing.countIn)
    let position = 0
    while (position < s.practiceSteps.length && s.practiceSteps[position] < step) position++
    next = { ...s, now, phase: 'playing', countdown: null, step, measure: s.score.steps[step].measure, position }
  }
  if (next.step !== state.step || next.round !== state.round) next = { ...next, moves: state.moves + 1 }
  if (!next.finished) next = { ...next, expected: expectedOf(next, now) }
  return next
}

/**
 * Descarta las notas de las vueltas anteriores a `keepFrom` (las que quedaban sin calificar se
 * cuentan como faltantes; en la práctica ya lo estaban: su ventana pasó hace más de una vuelta).
 */
function dropRounds(state: TempoState, keepFrom: number): TempoState {
  let measures = state.measures
  let missed = state.missed
  for (const n of state.notes) {
    if (n.round < keepFrom && n.grade === null) {
      missed++
      measures = bump(measures, n.measure, { missed: 1 })
    }
  }
  return {
    ...state,
    measures,
    missed,
    notes: state.notes.filter((n) => n.round >= keepFrom),
    fits: state.fits.filter((f) => f.round >= keepFrom),
  }
}

/** Lo que la capa de sonido tiene que programar en una vuelta (s de la sesión). */
export type RoundPlan = {
  /** Clics: `countIn` los de la cuenta de entrada (suenan siempre), los demás solo con metrónomo. `beat` desde 0. */
  clicks: { at: number; accent: boolean; countIn: boolean }[]
  /** Notas de la mano que no se practica (vacío con "Las dos"). */
  accompaniment: { midi: number; hand: Hand; at: number; seconds: number; step: number }[]
  /** Momentos en que hay que llamar `tempoTick` (tiempos de la cuenta, pasos, fin de ventanas, fin de la vuelta). */
  ticks: number[]
}

/** Arma lo que suena y los momentos de reloj de la vuelta N. */
export function roundPlan(state: TempoState, round: number): RoundPlan {
  const { timing, options, score, hands, startStep, endStep, offsets } = state
  const start = roundStart(state, round)
  const body = start + timing.countIn
  const clicks: RoundPlan['clicks'] = []
  const ticks: number[] = []
  if (state.practiceSteps.length === 0) return { clicks, accompaniment: [], ticks }
  const { beats } = options.meter
  for (let k = 0; k < beats; k++) {
    clicks.push({ at: start + k * timing.beat, accent: k === 0, countIn: true })
    ticks.push(start + k * timing.beat)
  }
  for (let k = 0; timing.beat > EPS && k * timing.beat < timing.rangeLength - EPS; k++) {
    clicks.push({ at: body + k * timing.beat, accent: (k + state.accentShift) % beats === 0, countIn: false })
  }
  const accompaniment: RoundPlan['accompaniment'] = []
  for (let i = startStep; i < endStep; i++) {
    const at = body + offsets[i - startStep]
    ticks.push(at)
    for (const n of score.steps[i].notes) {
      if (!hands.includes(n.hand)) accompaniment.push({ midi: n.midi, hand: n.hand, at, seconds: n.length * timing.secondsPerWhole, step: i })
    }
  }
  // Fin de la ventana de cada paso con notas (ahí se da por faltante lo que no se tocó).
  const lateBy = timing.window + timing.latency + 0.01
  for (const i of state.practiceSteps) ticks.push(body + offsets[i - startStep] + lateBy)
  ticks.push(start + timing.period)
  const sorted = [...new Set(ticks.map((t) => Math.round(t * 1e6) / 1e6))].sort((a, b) => a - b)
  return { clicks, accompaniment, ticks: sorted }
}

/** Texto corto de una calificación ("a tiempo", "temprano"…). */
export const GRADE_TEXT: Record<Grade | 'wrong', string> = {
  'on-time': 'a tiempo',
  early: 'temprano',
  late: 'tarde',
  missed: 'faltó',
  wrong: 'equivocada',
}
