/**
 * Cuentas y textos de la pantalla de práctica (E4-03), sin React ni DOM (se prueban con `node --test`,
 * tests/practiceView.test.ts). La lógica del modo Esperar está en `practice.ts`.
 */
import { handsFor, type HandChoice } from './activeKeys.ts'
import type { PlayScore } from './playback.ts'
import type { MeasureCount, WaitState } from './practice.ts'
import { GRADE_TEXT, type LastGrade, type TempoState } from './tempo.ts'

/** El estado de cualquier sesión (Esperar o Con tempo): la pantalla usa lo que tienen en común. */
export type PracticeState = WaitState | TempoState

/** Con qué se toca. `'mic'` llega en E4-06 (todavía no se muestra). */
export type PracticeInput = 'screen' | 'midi' | 'mic'
export const PRACTICE_INPUTS: readonly PracticeInput[] = ['screen', 'midi', 'mic']

/** Modo de práctica: Esperar (E4-02) o Con tempo (E4-04). */
export type PracticeMode = 'wait' | 'tempo'

/** Opciones del selector de modo. `soon`: se ve apagado ("pronto"). */
export const PRACTICE_MODES: readonly { value: PracticeMode; label: string; soon?: boolean }[] = [
  { value: 'wait', label: 'Esperar' },
  { value: 'tempo', label: 'Con tempo' },
]

/** Opciones del selector de entrada (en ese orden). `hidden`: todavía no se muestra. */
export const INPUT_OPTIONS: readonly { value: PracticeInput; label: string; hidden?: boolean }[] = [
  { value: 'screen', label: 'En pantalla' },
  { value: 'midi', label: 'Teclado MIDI' },
  { value: 'mic', label: 'Micrófono', hidden: true },
]

/**
 * Las alturas que se practican (las de las manos elegidas), para el rango del teclado en pantalla:
 * así todas las teclas que hay que tocar entran y son lo más anchas posible. Si esa mano no tiene
 * notas, todas las de la pieza.
 */
export function practiceMidis(score: PlayScore | null, choice: HandChoice): number[] {
  if (!score) return []
  const hands = handsFor(choice)
  const all: number[] = []
  const mine: number[] = []
  for (const step of score.steps) {
    for (const n of step.notes) {
      all.push(n.midi)
      if (hands.includes(n.hand)) mine.push(n.midi)
    }
  }
  return mine.length > 0 ? mine : all
}

/**
 * Compases con notas equivocadas (y, con tempo, con notas que faltaron), desde 1 (como los
 * dudosos), para marcarlos en la partitura.
 */
export function wrongMeasures(state: { measures: readonly (MeasureCount & { missed?: number })[] } | null): number[] {
  if (!state) return []
  return state.measures.filter((m) => m.wrong > 0 || (m.missed ?? 0) > 0).map((m) => m.measure + 1)
}

const HAND_TEXT: Record<HandChoice, string> = {
  both: 'las dos manos',
  right: 'la mano derecha',
  left: 'la mano izquierda',
}

/** "Mano derecha", "Las dos manos"… (para el resumen de opciones). */
export function handLabel(choice: HandChoice): string {
  const t = HAND_TEXT[choice]
  return t.charAt(0).toUpperCase() + t.slice(1)
}

/** Si la sesión no tiene nada para tocar (esa mano no tiene notas desde ese compás). */
export function emptyText(choice: HandChoice, fromMeasure: number): string {
  const where = fromMeasure > 0 ? `desde el compás ${fromMeasure + 1}` : 'en esta partitura'
  return `No hay notas de ${HAND_TEXT[choice]} ${where}. Elegí otra mano o empezá desde otro compás.`
}

/** "¡Terminaste! 38 de 40 notas bien." (el resultado completo es E4-05). */
export function finishedText(correct: number, wrong: number): string {
  const total = correct + wrong
  if (total === 0) return '¡Terminaste!'
  return `¡Terminaste! ${correct} de ${total} ${total === 1 ? 'nota' : 'notas'} bien.`
}

/** Progreso: paso actual (desde 1) de cuántos, compás (desde 1) y vuelta. */
export type Progress = { position: number; total: number; measure: number | null; round: number; percent: number }

export function progressOf(state: Pick<WaitState, 'practiceSteps' | 'position' | 'finished' | 'measure' | 'round'>): Progress {
  const total = state.practiceSteps.length
  const position = Math.min(state.position + (state.finished ? 0 : 1), total)
  return {
    position,
    total,
    measure: state.measure === null ? null : state.measure + 1,
    round: state.round,
    percent: total === 0 ? 0 : Math.round(((state.finished ? total : state.position) / total) * 100),
  }
}

// ---------- Con tempo (E4-04) ----------

/** "12 bien · 3 mal" con tempo: mal = equivocadas + faltaron. */
export function tempoMistakes(state: Pick<TempoState, 'wrong' | 'missed'>): number {
  return state.wrong + state.missed
}

/** "♩ = 96" (o "♩ = –" si todavía no se puede medir). */
export function tempoText(tempo: number | null): string {
  return `♩ = ${tempo ?? '–'}`
}

/** Qué decir de la última nota: "a tiempo", "temprano (−80 ms)", "tarde (+150 ms)", "faltó", "equivocada". */
export function gradeText(g: LastGrade | null): string {
  if (!g) return ''
  return GRADE_TEXT[g.grade] + gradeMs(g)
}

/** " (+150 ms)" para temprano / tarde; vacío en lo demás. */
export function gradeMs(g: LastGrade | null): string {
  if (!g || (g.grade !== 'early' && g.grade !== 'late') || g.offsetMs === null) return ''
  return ` (${g.offsetMs > 0 ? '+' : '−'}${Math.abs(g.offsetMs)} ms)`
}

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`
}

/**
 * "¡Terminaste! 30 de 35 notas bien: 24 a tiempo, 4 temprano, 2 tarde. Faltaron 5 notas y tocaste
 * 2 equivocadas. Tocaste a ♩ = 96 (pedido: 100)." (el resultado completo es E4-05).
 */
export function tempoFinishedText(
  state: Pick<TempoState, 'correct' | 'wrong' | 'missed' | 'onTime' | 'early' | 'late' | 'tempo' | 'targetTempo'>,
): string {
  const expected = state.correct + state.missed
  if (expected === 0 && state.wrong === 0) return '¡Terminaste!'
  const parts = [`¡Terminaste! ${state.correct} de ${plural(expected, 'nota', 'notas')} bien`]
  if (state.correct > 0) parts[0] += `: ${state.onTime} a tiempo, ${state.early} temprano, ${state.late} tarde`
  parts[0] += '.'
  const bad: string[] = []
  if (state.missed > 0) bad.push(state.missed === 1 ? 'faltó 1 nota' : `faltaron ${state.missed} notas`)
  if (state.wrong > 0) bad.push(`tocaste ${plural(state.wrong, 'equivocada', 'equivocadas')}`)
  if (bad.length > 0) {
    const text = bad.join(' y ')
    parts.push(`${text.charAt(0).toUpperCase()}${text.slice(1)}.`)
  }
  if (state.tempo !== null) parts.push(`Tocaste a ♩ = ${state.tempo} (pedido: ${state.targetTempo}).`)
  return parts.join(' ')
}

/** La ayuda de una línea de la latencia. */
export const LATENCY_HELP = 'Subila si te marca «tarde» aunque toques justo.'
