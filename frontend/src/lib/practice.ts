/**
 * Modo Esperar (E4-02): lógica pura, sin Tone ni OSMD (se prueba con `node --test`).
 *
 * Recorre los pasos de `extractScore` (el paso N = la posición N del cursor de OSMD) y espera
 * que se toquen las notas de la mano elegida. Un paso se cumple cuando **todas** sus notas
 * esperadas están apretadas a la vez y cada una fue **atacada** (apretada) después de que el paso
 * pasó a ser el actual: una nota que sigue apretada del paso anterior no vale para el siguiente
 * aunque sea la misma altura (hay que soltarla y volver a tocarla). Las ligaduras ya vienen unidas
 * en `extractScore`, así que una nota ligada no se vuelve a pedir.
 *
 * Con `chordMode: 'any'` (micrófono, E4-11) el paso se cumple con el primer ataque de **cualquier**
 * altura del paso (de las manos practicadas) y cuenta como un acierto (por momento, no por nota).
 *
 * Una nota que no es del paso actual cuenta como equivocada, una vez por ataque, y no frena.
 * Los pasos sin notas de la mano practicada (solo la otra mano o silencios) se saltan solos; sus
 * notas de la otra mano salen en `accompaniment` para que la capa de sonido las toque si el
 * acompañamiento está prendido (el que avanza es el que toca).
 *
 * Uso:
 *   let s = createWaitSession(score, { hands: 'right', fromMeasure: 4, toMeasure: 7, loop: true })
 *   s = waitNoteEvent(s, { type: 'on', midi: 64, source: 'midi' })   // estado nuevo (inmutable)
 *
 * Compases desde 0 (como `PlayStep.measure`, `onMeasureTap` y `firstStepOfMeasure`).
 */
import { handsFor, type Hand, type HandChoice } from './activeKeys.ts'
import { firstStepOfMeasure, type PlayScore } from './playback.ts'

/**
 * `'all'`: todas las notas del paso, apretadas a la vez. `'any'` (micrófono, E4-11): alcanza con
 * una cualquiera de las notas del paso de las manos practicadas (el detector oye una nota por vez
 * y en un acorde no da la más aguda); cada paso cuenta como **un** acierto.
 */
export type ChordMode = 'all' | 'any'

export type WaitOptions = {
  /** Mano que se practica (por defecto las dos). */
  hands?: HandChoice
  /** Primer compás (desde 0; por defecto 0). */
  fromMeasure?: number
  /**
   * Último compás, incluido (desde 0). `null` / sin poner = hasta el final de la pieza.
   * Con un rango se recorren los pasos desde el primero de `fromMeasure` mientras el compás
   * esté entre `fromMeasure` y `toMeasure` (con repeticiones dentro del rango, se repiten).
   */
  toMeasure?: number | null
  /** Al terminar el rango, volver a empezar (los contadores siguen sumando; `round` sube). */
  loop?: boolean
  chordMode?: ChordMode
}

export type ResolvedWaitOptions = {
  hands: HandChoice
  fromMeasure: number
  toMeasure: number | null
  loop: boolean
  chordMode: ChordMode
}

/** Una nota que hay que tocar en el paso actual (para pintarla en el teclado animado). */
export type ExpectedNote = { midi: number; hand: Hand }

/** Aciertos y notas equivocadas de un compás (desde 0). `correct` cuenta notas, no pasos. */
export type MeasureCount = { measure: number; correct: number; wrong: number }

/** La última nota equivocada. `seq` cambia con cada una (para volver a animar la misma tecla). */
export type WrongNote = { midi: number; step: number; measure: number; seq: number }

/** Una tecla apretada ahora: `ok` si su último ataque estuvo bien (o si ya se terminó). */
export type PressedKey = { midi: number; ok: boolean }

/**
 * Una nota de la mano que no se practica, para el acompañamiento. `at` = cuándo tocarla, en
 * redondas desde el momento del avance (0 = ya); `length` en redondas.
 */
export type AccompanimentNote = { midi: number; hand: Hand; length: number; at: number; step: number }

/** Lo mínimo de un evento de `noteInput` (`NoteEvent` sirve tal cual). */
export type WaitInput = { type: 'on' | 'off'; midi: number; source?: string }

export type WaitState = {
  readonly score: PlayScore
  readonly options: ResolvedWaitOptions
  /** Manos que se practican. */
  readonly hands: readonly Hand[]
  /** Pasos del rango: desde `startStep` hasta `endStep` (sin incluir). */
  readonly startStep: number
  readonly endStep: number
  /** Pasos del rango con notas para tocar (los demás se saltan solos). */
  readonly practiceSteps: readonly number[]
  /** Cuántos de `practiceSteps` ya se tocaron en esta vuelta (índice del actual en `practiceSteps`). */
  readonly position: number
  /** Paso actual (= posición del cursor de OSMD). `null` si terminó o no hay nada que tocar. */
  readonly step: number | null
  /** Compás del paso actual (desde 0), o `null`. */
  readonly measure: number | null
  /** Notas que hay que tocar ahora, con su mano (ordenadas por altura). Vacío si terminó. */
  readonly expected: readonly ExpectedNote[]
  /** Alturas esperadas que ya se tocaron en este paso (y siguen apretadas). */
  readonly hit: readonly number[]
  /** Teclas apretadas ahora, con si estuvieron bien o mal (ordenadas por altura). */
  readonly pressed: readonly PressedKey[]
  readonly lastWrong: WrongNote | null
  /** Un contador por cada compás con notas para tocar en el rango (ordenados por compás). */
  readonly measures: readonly MeasureCount[]
  readonly correct: number
  readonly wrong: number
  /** Vuelta actual (1 = la primera; sube al repetir el rango). */
  readonly round: number
  /** Terminó el rango (sin repetir), o no había nada que tocar. */
  readonly finished: boolean
  /** Sube con cada avance (también al volver a empezar con un solo paso). */
  readonly moves: number
  /**
   * Notas de la otra mano que se pasaron en la transición que armó este estado (el paso que se
   * acaba de tocar y los que se saltaron hasta el nuevo actual). Vacío si no hubo avance o si se
   * practican las dos manos. En el estado inicial: las de antes del primer paso (introducción).
   */
  readonly accompaniment: readonly AccompanimentNote[]
  // --- interno ---
  /** Qué fuentes tienen apretada cada altura. */
  readonly held: ReadonlyMap<number, ReadonlySet<string>>
  /** Alturas atacadas desde que el paso actual es el actual (y siguen apretadas). */
  readonly fresh: ReadonlySet<number>
  /** Si el último ataque de cada altura apretada estuvo bien. */
  readonly verdict: ReadonlyMap<number, boolean>
  readonly wrongSeq: number
}

const NONE: readonly never[] = []

export function resolveOptions(o: WaitOptions): ResolvedWaitOptions {
  const from = Math.max(0, Math.floor(o.fromMeasure ?? 0))
  const to = o.toMeasure == null ? null : Math.max(from, Math.floor(o.toMeasure))
  return { hands: o.hands ?? 'both', fromMeasure: from, toMeasure: to, loop: o.loop ?? false, chordMode: o.chordMode ?? 'all' }
}

/**
 * Las notas de la mano practicada de un paso (las que se muestran en el teclado). Con `'any'` son
 * las mismas: cualquiera de ellas sirve.
 */
export function expectedNotes(score: PlayScore, step: number, hands: readonly Hand[]): ExpectedNote[] {
  const notes = (score.steps[step]?.notes ?? []).filter((n) => hands.includes(n.hand))
  const list: ExpectedNote[] = notes.map((n) => ({ midi: n.midi, hand: n.hand }))
  return list.sort((a, b) => a.midi - b.midi || (a.hand === b.hand ? 0 : a.hand === 'left' ? -1 : 1))
}

/** Pasos del rango: `[start, end)`. */
export function rangeOf(score: PlayScore, o: ResolvedWaitOptions): { start: number; end: number } {
  const steps = score.steps
  if (!steps.some((s) => s.measure >= o.fromMeasure)) return { start: steps.length, end: steps.length }
  const start = firstStepOfMeasure(score, o.fromMeasure)
  if (o.toMeasure === null) return { start, end: steps.length }
  let end = start
  while (end < steps.length && steps[end].measure >= o.fromMeasure && steps[end].measure <= o.toMeasure) end++
  return { start, end }
}

/** Cuánto dura un paso (hasta el siguiente), en redondas. Si el siguiente vuelve atrás (repetición), la nota más larga. */
export function stepDuration(score: PlayScore, i: number): number {
  const steps = score.steps
  const next = i + 1 < steps.length ? steps[i + 1].time : score.totalLength
  const d = next - steps[i].time
  if (d > 0) return d
  return Math.max(0, ...steps[i].notes.map((n) => n.length))
}

/** Las notas de la otra mano de estos pasos, con su momento relativo al primero. */
function accompanimentOf(score: PlayScore, passed: readonly number[], hands: readonly Hand[]): AccompanimentNote[] {
  const out: AccompanimentNote[] = []
  let at = 0
  for (const i of passed) {
    for (const n of score.steps[i].notes) {
      if (!hands.includes(n.hand)) out.push({ midi: n.midi, hand: n.hand, length: n.length, at, step: i })
    }
    at += stepDuration(score, i)
  }
  return out
}

function range(from: number, to: number): number[] {
  const out: number[] = []
  for (let i = from; i < to; i++) out.push(i)
  return out
}

/** Arma una sesión nueva del modo Esperar. */
export function createWaitSession(score: PlayScore, options: WaitOptions = {}): WaitState {
  const o = resolveOptions(options)
  const hands = handsFor(o.hands)
  const { start, end } = rangeOf(score, o)
  const practiceSteps = range(start, end).filter((i) => expectedNotes(score, i, hands).length > 0)
  const measureSet = [...new Set(practiceSteps.map((i) => score.steps[i].measure))].sort((a, b) => a - b)
  const first = practiceSteps[0]
  const base: WaitState = {
    score,
    options: o,
    hands,
    startStep: start,
    endStep: end,
    practiceSteps,
    position: 0,
    step: null,
    measure: null,
    expected: NONE,
    hit: NONE,
    pressed: NONE,
    lastWrong: null,
    measures: measureSet.map((measure) => ({ measure, correct: 0, wrong: 0 })),
    correct: 0,
    wrong: 0,
    round: 1,
    finished: true,
    moves: 0,
    accompaniment: NONE,
    held: new Map(),
    fresh: new Set(),
    verdict: new Map(),
    wrongSeq: 0,
  }
  if (first === undefined) return base
  return {
    ...base,
    step: first,
    measure: score.steps[first].measure,
    expected: expectedNotes(score, first, hands),
    finished: false,
    accompaniment: accompanimentOf(score, range(start, first), hands),
  }
}

export function pressedOf(held: ReadonlyMap<number, unknown>, verdict: ReadonlyMap<number, boolean>): PressedKey[] {
  return [...held.keys()].sort((a, b) => a - b).map((midi) => ({ midi, ok: verdict.get(midi) ?? true }))
}

function addCount(measures: readonly MeasureCount[], measure: number, field: 'correct' | 'wrong', n: number): MeasureCount[] {
  const out = measures.map((m) => (m.measure === measure ? { ...m, [field]: m[field] + n } : m))
  if (!out.some((m) => m.measure === measure)) {
    out.push({ measure, correct: field === 'correct' ? n : 0, wrong: field === 'wrong' ? n : 0 })
    out.sort((a, b) => a.measure - b.measure)
  }
  return out
}

/**
 * Recibe una nota apretada o soltada y devuelve el estado nuevo (no cambia el anterior).
 * Si el estado no cambia en nada que importe, igual devuelve uno nuevo con `accompaniment` vacío.
 */
export function waitNoteEvent(state: WaitState, e: WaitInput): WaitState {
  const source = e.source ?? 'any'
  const held = new Map(state.held)
  const fresh = new Set(state.fresh)
  const verdict = new Map(state.verdict)

  if (e.type === 'off') {
    const sources = held.get(e.midi)
    if (!sources || !sources.has(source)) return state.accompaniment.length ? { ...state, accompaniment: NONE } : state
    const left = new Set(sources)
    left.delete(source)
    if (left.size > 0) held.set(e.midi, left)
    else {
      held.delete(e.midi)
      fresh.delete(e.midi)
      verdict.delete(e.midi)
    }
    return {
      ...state,
      held,
      fresh,
      verdict,
      hit: state.hit.filter((m) => fresh.has(m)),
      pressed: pressedOf(held, verdict),
      accompaniment: NONE,
    }
  }

  // 'on': un ataque nuevo (aunque esa fuente ya la tuviera apretada).
  held.set(e.midi, new Set([...(held.get(e.midi) ?? []), source]))
  if (state.finished || state.step === null) {
    verdict.set(e.midi, true)
    return { ...state, held, verdict, pressed: pressedOf(held, verdict), accompaniment: NONE }
  }

  const step = state.step
  const measure = state.score.steps[step].measure
  const required = new Set(state.expected.map((n) => n.midi))
  const any = state.options.chordMode === 'any'

  let next: WaitState
  if (required.has(e.midi)) {
    fresh.add(e.midi)
    verdict.set(e.midi, true)
    next = { ...state, held, fresh, verdict, accompaniment: NONE }
  } else {
    verdict.set(e.midi, false)
    const wrongSeq = state.wrongSeq + 1
    next = {
      ...state,
      held,
      fresh,
      verdict,
      wrong: state.wrong + 1,
      measures: addCount(state.measures, measure, 'wrong', 1),
      lastWrong: { midi: e.midi, step, measure, seq: wrongSeq },
      wrongSeq,
      accompaniment: NONE,
    }
  }

  // Con 'any', la primera altura del paso que se toca alcanza (y es un acierto por el paso entero).
  const complete = any ? [...required].some((m) => fresh.has(m)) : [...required].every((m) => fresh.has(m))
  if (!complete) {
    return { ...next, hit: [...required].filter((m) => fresh.has(m)).sort((a, b) => a - b), pressed: pressedOf(held, verdict) }
  }
  const count = any ? 1 : required.size
  return advance({ ...next, correct: next.correct + count, measures: addCount(next.measures, measure, 'correct', count) })
}

/** Pasa al siguiente paso con notas para tocar (o vuelve a empezar, o termina). */
function advance(state: WaitState): WaitState {
  const { score, practiceSteps, hands, options } = state
  const done = state.step as number
  const nextPos = state.position + 1
  let passed: number[]
  let position = nextPos
  let round = state.round
  let step: number | null
  if (nextPos < practiceSteps.length) {
    step = practiceSteps[nextPos]
    passed = range(done, step)
  } else if (options.loop) {
    step = practiceSteps[0]
    position = 0
    round++
    passed = [...range(done, state.endStep), ...range(state.startStep, step)]
  } else {
    step = null
    passed = range(done, state.endStep)
  }
  const fresh = new Set<number>()
  return {
    ...state,
    position: step === null ? practiceSteps.length : position,
    round,
    step,
    measure: step === null ? null : score.steps[step].measure,
    expected: step === null ? NONE : expectedNotes(score, step, hands),
    hit: NONE,
    fresh,
    pressed: pressedOf(state.held, state.verdict),
    finished: step === null,
    moves: state.moves + 1,
    accompaniment: accompanimentOf(score, passed, hands),
  }
}

/** Porcentaje de notas bien (aciertos / (aciertos + equivocadas)); `null` si todavía no hay nada. */
export function accuracy(state: Pick<WaitState, 'correct' | 'wrong'>): number | null {
  const total = state.correct + state.wrong
  return total === 0 ? null : Math.round((state.correct / total) * 100)
}
